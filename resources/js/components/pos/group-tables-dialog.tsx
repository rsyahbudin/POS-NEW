import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Floor, FloorTable, PosState } from '@/types/pos';

/**
 * Gabung meja kosong (atau sudah ada order) tanpa wajib bill dulu.
 * Waiter bisa nyatakan Meja 1+2 digabung sebelum tamu pesan.
 */
export function GroupTablesDialog({
    floor: initialFloor,
    onClose,
    onDone,
}: {
    floor: Floor;
    onClose: () => void;
    onDone: (floor: Floor, message: string) => void;
}) {
    const [floor, setFloor] = useState<Floor>(initialFloor);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [selected, setSelected] = useState<number[]>([]);
    const [confirm, setConfirm] = useState(false);

    useEffect(() => {
        let alive = true;
        void (async () => {
            try {
                const state = await api<PosState>('GET', '/pos/state');
                if (alive) {
                    setFloor(state.floor);
                }
            } catch {
                // pakai floor awal
            } finally {
                if (alive) {
                    setLoading(false);
                }
            }
        })();

        return () => {
            alive = false;
        };
    }, []);

    const tables = useMemo(() => {
        const list: FloorTable[] = [];
        for (const area of floor) {
            for (const tb of area.tables) {
                list.push(tb);
            }
        }

        return list;
    }, [floor]);

    const picked = tables.filter((tb) => selected.includes(tb.id));
    const names = picked.map((tb) => tb.name).join(', ');

    const toggle = (id: number) => {
        setSelected((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
        setConfirm(false);
    };

    const submitGroup = async () => {
        if (selected.length < 2 || busy) {
            return;
        }
        setBusy(true);
        try {
            const res = await api<{ message: string; floor: Floor }>(
                'POST',
                '/pos/tables/group',
                { table_ids: selected },
            );
            onDone(res.floor, res.message);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
            setBusy(false);
        }
    };

    const ungroup = async (tb: FloorTable) => {
        if (busy) {
            return;
        }
        setBusy(true);
        try {
            const res = await api<{ message: string; floor: Floor }>(
                'POST',
                `/pos/tables/${tb.id}/ungroup`,
            );
            setFloor(res.floor);
            setSelected([]);
            setConfirm(false);
            toast.success(res.message);
            setBusy(false);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
            setBusy(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={t('Gabung meja')}
            description={t(
                'Pilih 2 atau lebih (boleh 3, 4, …). Boleh kosong — tidak perlu bill dulu.',
            )}
            className="sm:max-w-2xl"
        >
            {confirm ? (
                <div className="grid gap-4">
                    <div className="rounded-xl border bg-muted/40 p-4 text-sm leading-relaxed">
                        <p className="font-medium">{t('Gabung meja ini?')}</p>
                        <p className="mt-2 text-muted-foreground">
                            <span className="font-medium text-foreground">
                                {names}
                            </span>
                            .{' '}
                            {t(
                                'Order / QR dari meja mana saja masuk bill yang sama. Digabung sampai lunas atau dipisah manual.',
                            )}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-12 flex-1"
                            disabled={busy}
                            onClick={() => setConfirm(false)}
                        >
                            {t('Batal')}
                        </Button>
                        <Button
                            type="button"
                            className="h-12 flex-1"
                            disabled={busy}
                            onClick={() => void submitGroup()}
                        >
                            {t('Ya, gabung')}
                        </Button>
                    </div>
                </div>
            ) : (
                <>
                    {loading ? (
                        <p className="text-sm text-muted-foreground">
                            {t('Memuat denah…')}
                        </p>
                    ) : (
                        <div className="grid max-h-[50dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                            {tables.map((tb) => {
                                const on = selected.includes(tb.id);
                                const mates = tb.grouped_with ?? [];

                                return (
                                    <div key={tb.id} className="grid gap-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            disabled={busy}
                                            aria-pressed={on}
                                            className={cn(
                                                'h-auto min-h-16 min-w-0 flex-col gap-0.5 px-1 whitespace-normal',
                                                on &&
                                                    'border-primary/40 bg-primary/5',
                                            )}
                                            onClick={() => toggle(tb.id)}
                                        >
                                            <span className="font-semibold">
                                                {tb.name}
                                            </span>
                                            <span className="text-[10px] text-muted-foreground">
                                                {tb.order
                                                    ? t('ada bill')
                                                    : t('kosong')}
                                                {mates.length > 0
                                                    ? ` · ${mates.join(', ')}`
                                                    : ''}
                                            </span>
                                        </Button>
                                        {mates.length > 0 && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                                onClick={() =>
                                                    void ungroup(tb)
                                                }
                                            >
                                                {t('Pisah')}
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-12 flex-1"
                            disabled={busy}
                            onClick={onClose}
                        >
                            {t('Tutup')}
                        </Button>
                        <Button
                            type="button"
                            className="h-12 flex-1"
                            disabled={busy || selected.length < 2}
                            onClick={() => setConfirm(true)}
                        >
                            {selected.length < 2
                                ? t('Pilih ≥2 meja')
                                : `${t('Gabung')} (${selected.length})`}
                        </Button>
                    </div>
                </>
            )}
        </Modal>
    );
}
