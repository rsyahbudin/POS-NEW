import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { dateId, rupiah } from '@/lib/format';
import type { Order } from '@/types/pos';

type Deposit = {
    id: number;
    code: string;
    name: string;
    date: string;
    pax: number;
    left: number;
    order_id: number | null;
    lines: { qty: number; name: string }[];
    menu_sent: boolean;
};

/** Picks the dine-in booking that belongs to the guest at this order. */
export function DepositPicker({
    order,
    onClose,
    onChanged,
}: {
    order: Order;
    onClose: () => void;
    onChanged: (order: Order) => void;
}) {
    const [list, setList] = useState<Deposit[] | null>(null);
    const [today, setToday] = useState('');
    const [failed, setFailed] = useState(false);
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        api<{ today: string; deposits: Deposit[] }>(
            'GET',
            `/pos/orders/${order.id}/dp`,
        )
            .then((res) => {
                setToday(res.today);
                setList(res.deposits);
            })
            .catch(() => setFailed(true));
    }, [order.id]);

    const change = async (
        deposit: Deposit,
        attached: boolean,
        withMenu = false,
    ) => {
        setBusy(true);

        try {
            const res = await api<{ order: Order }>(
                attached ? 'DELETE' : 'POST',
                `/pos/orders/${order.id}/dp/${deposit.id}`,
                attached ? undefined : { with_menu: withMenu },
            );
            onChanged(res.order);
        } catch (e) {
            toast.error(
                e instanceof ApiError ? e.message : 'Gagal menyimpan booking.',
            );
            setBusy(false);
        }
    };

    const needle = query.trim().toLowerCase();
    // already on this bill first, then today's guests
    const rank = (d: Deposit) =>
        d.order_id === order.id ? 0 : d.date === today ? 1 : 2;
    const shown = (list ?? [])
        .filter((d) => `${d.name} ${d.code}`.toLowerCase().includes(needle))
        .sort((a, b) => rank(a) - rank(b));

    return (
        <Modal open onClose={onClose} title="Pilih booking">
            <Input
                aria-label="Cari nama atau kode booking"
                placeholder="Cari nama atau kode"
                className="h-11"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            {failed && (
                <p className="text-sm text-destructive">
                    Daftar booking gagal dimuat. Tutup lalu coba lagi.
                </p>
            )}
            {!failed && list === null && (
                <p className="text-sm text-muted-foreground">Memuat…</p>
            )}
            {list !== null && shown.length === 0 && (
                <p className="text-sm text-muted-foreground">
                    Tidak ada booking yang bisa dipilih.
                </p>
            )}
            <ul className="divide-y">
                {shown.map((d) => {
                    const attached = d.order_id === order.id;

                    return (
                        <li key={d.id} className="grid gap-2 py-3">
                            <div className="min-w-0">
                                <p className="truncate font-semibold">
                                    {d.name}
                                </p>
                                <p className="text-sm text-muted-foreground">
                                    {d.code} ·{' '}
                                    {d.date === today
                                        ? 'hari ini'
                                        : dateId(d.date)}{' '}
                                    · {d.pax} orang
                                </p>
                                <p className="text-sm font-semibold tabular-nums">
                                    {d.left > 0
                                        ? `DP ${rupiah(d.left)}`
                                        : 'Tanpa DP'}
                                </p>
                                {d.lines.length > 0 && (
                                    <p className="text-sm text-muted-foreground">
                                        {d.menu_sent
                                            ? 'Menu sudah masuk: '
                                            : 'Pesan: '}
                                        {d.lines
                                            .map((l) => `${l.qty}× ${l.name}`)
                                            .join(', ')}
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap justify-end gap-2">
                                {attached ? (
                                    <Button
                                        className="h-11"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => void change(d, true)}
                                    >
                                        Lepas
                                    </Button>
                                ) : d.lines.length > 0 && !d.menu_sent ? (
                                    <>
                                        <Button
                                            className="h-11"
                                            variant="outline"
                                            disabled={busy}
                                            onClick={() =>
                                                void change(d, false)
                                            }
                                        >
                                            Tanpa menu
                                        </Button>
                                        <Button
                                            className="h-11"
                                            disabled={busy}
                                            onClick={() =>
                                                void change(d, false, true)
                                            }
                                        >
                                            Pakai + masukkan menu
                                        </Button>
                                    </>
                                ) : (
                                    <Button
                                        className="h-11"
                                        disabled={busy}
                                        onClick={() => void change(d, false)}
                                    >
                                        Pakai
                                    </Button>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>
        </Modal>
    );
}
