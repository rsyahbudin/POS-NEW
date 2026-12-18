import { router } from '@inertiajs/react';
import { CloudOff, Minus, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Field, MoneyInput } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { enqueue, onQueueChange, queue, syncQueue } from '@/lib/offline';
import type { OfflineSale } from '@/lib/offline';
import { rupiah } from '@/lib/format';
import { printReceipt } from '@/lib/print';
import type { Category, Receipt } from '@/types/pos';

type Tile = {
    key: string;
    product_id: number;
    variant_id: number | null;
    name: string;
    price: number;
};

/** Simple items only: no bundle and no required option, because there is no server to check a choice against. */
function tiles(menu: Category[]): Tile[] {
    const out: Tile[] = [];

    for (const c of menu) {
        for (const p of c.products) {
            const simple =
                p.is_available &&
                !p.bundle &&
                !p.modifier_groups.some((g) => g.required);

            if (!simple) {
                continue;
            }

            if (p.variants.length > 1) {
                for (const v of p.variants.filter((v) => v.is_available)) {
                    out.push({
                        key: `${p.id}-${v.id}`,
                        product_id: p.id,
                        variant_id: v.id,
                        name: `${p.name} · ${v.name}`,
                        price: v.price,
                    });
                }
            } else {
                out.push({
                    key: `${p.id}`,
                    product_id: p.id,
                    variant_id: p.variants[0]?.id ?? null,
                    name: p.name,
                    price: p.variants[0]?.price ?? p.price,
                });
            }
        }
    }

    return out;
}

function receiptOf(s: OfflineSale, outlet: string): Receipt {
    return {
        copy: false,
        outlet: { name: outlet, address: null, npwp: null },
        header: 'STRUK SEMENTARA (offline)',
        show_link: false,
        order_number: s.uuid.slice(0, 8).toUpperCase(),
        label: null,
        is_split: false,
        date: new Date(s.offline_at).toLocaleString('id-ID'),
        cashier: null,
        table: null,
        call_number: null,
        items: s.items.map((i) => ({
            name: i.name,
            qty: i.qty,
            unit_price: i.price,
            line_total: i.price * i.qty,
            modifiers: [],
        })),
        subtotal: s.total,
        discount_total: 0,
        points_redeemed: null,
        member: null,
        charges: [],
        rounding: 0,
        grand_total: s.total,
        payments: [
            {
                method: 'Tunai',
                amount: s.total,
                tendered: s.tendered,
                change: Math.max(0, s.tendered - s.total),
            },
        ],
        change: Math.max(0, s.tendered - s.total),
        footer: 'Pajak dan promo dihitung saat data terkirim.',
        public_url: '',
    };
}

/** Header chip + emergency sale sheet. Sales live on the device and go to the server by themselves when the internet is back. */
function useBrowserOnline(): boolean {
    const [on, setOn] = useState(() => navigator.onLine);

    useEffect(() => {
        const up = () => setOn(true);
        const down = () => setOn(false);
        window.addEventListener('online', up);
        window.addEventListener('offline', down);

        return () => {
            window.removeEventListener('online', up);
            window.removeEventListener('offline', down);
        };
    }, []);

    return on;
}

export function OfflineSales({
    menu,
    outlet,
}: {
    menu: Category[];
    outlet: string;
}) {
    // the network itself, not the websocket: a dead websocket alone must not switch the cashier to offline sales
    const online = useBrowserOnline();
    const [pending, setPending] = useState<OfflineSale[]>(() => queue());
    const [open, setOpen] = useState(false);
    const [cart, setCart] = useState<Record<string, number>>({});
    const [name, setName] = useState('');
    const [tendered, setTendered] = useState<number | ''>('');
    const [busy, setBusy] = useState(false);
    const list = useMemo(() => tiles(menu), [menu]);

    useEffect(() => onQueueChange(() => setPending(queue())), []);

    const send = async (quiet = false) => {
        if (busy || queue().length === 0) {
            return;
        }

        setBusy(true);
        const r = await syncQueue();
        setBusy(false);

        if (r.sent > 0) {
            toast.success(
                `${r.sent} penjualan offline terkirim.${r.differs ? ` ${r.differs} total berbeda dari struk sementara.` : ''}`,
            );
            router.reload();
        } else if (!quiet && r.failed > 0) {
            toast.error('Belum terkirim. Cek koneksi atau buka shift.');
        }
    };

    // back online: send what is waiting
    useEffect(() => {
        if (online && queue().length > 0) {
            void send(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [online]);

    const lines = list.filter((t) => cart[t.key]);
    const total = lines.reduce((n, t) => n + t.price * cart[t.key], 0);
    const set = (k: string, d: number) =>
        setCart((c) => ({ ...c, [k]: Math.max(0, (c[k] ?? 0) + d) }));

    const save = () => {
        const cash = Number(tendered || 0);
        const sale: OfflineSale = {
            uuid: crypto.randomUUID(),
            offline_at: new Date().toISOString(),
            customer_name: name.trim() || null,
            tendered: cash,
            total,
            items: lines.map((t) => ({
                product_id: t.product_id,
                variant_id: t.variant_id,
                qty: cart[t.key],
                name: t.name,
                price: t.price,
            })),
        };
        enqueue(sale);
        void printReceipt(receiptOf(sale, outlet)).catch(() => undefined);
        toast.success('Penjualan disimpan di perangkat.');
        setCart({});
        setName('');
        setTendered('');
        setOpen(false);

        if (online) {
            void send(true);
        }
    };

    if (online && pending.length === 0) {
        return null;
    }

    return (
        <>
            <Button
                type="button"
                variant={online ? 'outline' : 'default'}
                size="sm"
                className="h-11 md:h-10 xl:h-11"
                onClick={() => (online ? void send() : setOpen(true))}
            >
                {online ? (
                    <RefreshCw className={busy ? 'animate-spin' : ''} />
                ) : (
                    <CloudOff />
                )}
                {online ? `Kirim ${pending.length} offline` : 'Jual darurat'}
                {!online && pending.length > 0 && (
                    <span className="rounded-full bg-background/20 px-1.5 text-xs">
                        {pending.length}
                    </span>
                )}
            </Button>
            <Modal
                open={open}
                onClose={() => setOpen(false)}
                title="Penjualan darurat (tunai)"
                description="Tersimpan di perangkat ini, dikirim otomatis saat internet kembali."
            >
                <div className="grid max-h-[40dvh] grid-cols-2 gap-2 overflow-y-auto">
                    {list.map((t) => (
                        <div
                            key={t.key}
                            className={`grid gap-1 rounded-xl border p-2.5 ${cart[t.key] ? 'border-primary bg-accent/40' : ''}`}
                        >
                            <b className="text-sm leading-tight break-words">
                                {t.name}
                            </b>
                            <span className="text-xs text-muted-foreground">
                                {rupiah(t.price)}
                            </span>
                            <div className="flex items-center justify-between">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-10"
                                    aria-label={`Kurangi ${t.name}`}
                                    onClick={() => set(t.key, -1)}
                                >
                                    <Minus />
                                </Button>
                                <b className="tabular-nums">
                                    {cart[t.key] ?? 0}
                                </b>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-10"
                                    aria-label={`Tambah ${t.name}`}
                                    onClick={() => set(t.key, 1)}
                                >
                                    <Plus />
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
                <Field label="Nama pemesan (opsional)">
                    <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={60}
                        className="h-11"
                    />
                </Field>
                <Field label="Uang diterima">
                    <MoneyInput value={tendered} onChange={setTendered} />
                </Field>
                <div className="flex items-baseline justify-between">
                    <span className="text-sm text-muted-foreground">Total</span>
                    <b className="font-display text-2xl tabular-nums">
                        {rupiah(total)}
                    </b>
                </div>
                <Button
                    type="button"
                    className="h-12"
                    disabled={total === 0 || Number(tendered || 0) < total}
                    onClick={save}
                >
                    Simpan & cetak struk sementara
                </Button>
                <p className="text-xs text-muted-foreground">
                    Hanya menu sederhana (tanpa pilihan wajib atau paket). Pajak
                    dan promo dihitung server saat terkirim.
                </p>
            </Modal>
        </>
    );
}
