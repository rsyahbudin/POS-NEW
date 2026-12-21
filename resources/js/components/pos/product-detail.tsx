import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/pos/modal';
import { api } from '@/lib/api';
import { dateId, rupiah } from '@/lib/format';

type Cost = {
    cost: number;
    real_cost: number;
    margin_pct: number | null;
    suggested_price: number | null;
    price: number;
};

type Detail = {
    id: number;
    name: string;
    sku: string | null;
    description: string | null;
    image: string | null;
    category: string;
    station: string | null;
    printers: string[];
    base_price: number;
    stock_qty: number | null;
    is_bundle: boolean;
    is_favorite: boolean;
    is_active: boolean;
    is_available: boolean;
    show_in_qr: boolean;
    tax_exempt: boolean;
    sell_from: string | null;
    sell_until: string | null;
    category_sell_from: string | null;
    category_sell_until: string | null;
    on_sale_today: boolean;
    variants: { name: string; price: number }[];
    option_groups: {
        name: string;
        min: number;
        max: number;
        required: boolean;
        options: { name: string; price_delta: number; is_default: boolean }[];
    }[];
    components: {
        name: string;
        variant: string | null;
        qty: number;
        ask_modifiers: boolean;
    }[];
    cost: {
        target_margin: number;
        lines: {
            ingredient: string;
            unit: string;
            qty: number;
            variant: string | null;
            cost: number;
        }[];
        base: Cost;
        variants: (Cost & { name: string })[];
    } | null;
    sales: {
        days: number;
        qty: number;
        direct: number;
        bundle: number;
        revenue: number;
        rank: number | null;
        of: number;
        last_sold: string | null;
    } | null;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="grid gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {title}
            </h3>
            {children}
        </section>
    );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 text-sm">
            <span className="text-muted-foreground">{label}</span>
            <span className="text-right font-medium">{value}</span>
        </div>
    );
}

/** "1 Jan 2027 – 31 Jan 2027", "mulai 1 Jan 2027", "sampai 31 Jan 2027" or "Tanpa batas". */
function windowText(from: string | null, until: string | null): string {
    if (from && until) {
        return `${dateId(from)} – ${dateId(until)}`;
    }

    if (from) {
        return `Mulai ${dateId(from)}`;
    }

    return until ? `Sampai ${dateId(until)}` : 'Tanpa batas';
}

function pick(min: number, max: number, required: boolean): string {
    if (max <= 1 && required) {
        return 'Wajib pilih 1';
    }

    if (required) {
        return `Wajib pilih ${min === max ? min : `${min}–${max}`}`;
    }

    return max > 1 ? `Boleh pilih sampai ${max}` : 'Boleh pilih 1';
}

export function ProductDetailSheet({
    productId,
    onClose,
    onEdit,
}: {
    productId: number;
    onClose: () => void;
    onEdit: (id: number) => void;
}) {
    const [data, setData] = useState<Detail | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let live = true;
        api<Detail>('GET', `/admin/products/${productId}/detail`)
            .then((d) => live && setData(d))
            .catch(() => live && setFailed(true));

        return () => {
            live = false;
        };
    }, [productId]);

    return (
        <Modal
            open
            onClose={onClose}
            title={data?.name ?? 'Detail menu'}
            className="sm:max-w-xl"
        >
            {failed && (
                <p className="text-sm text-destructive">
                    Detail menu tidak bisa dimuat. Coba lagi.
                </p>
            )}
            {!data && !failed && (
                <p className="text-sm text-muted-foreground">Memuat…</p>
            )}
            {data && (
                <div className="grid gap-5">
                    <div className="flex gap-3">
                        {data.image && (
                            <img
                                src={data.image}
                                alt=""
                                className="size-20 shrink-0 rounded-xl object-cover"
                            />
                        )}
                        <div className="grid min-w-0 gap-1.5">
                            <p className="text-sm text-muted-foreground">
                                {data.category}
                                {data.sku ? ` · ${data.sku}` : ''}
                            </p>
                            <p className="text-lg font-semibold">
                                {rupiah(data.base_price)}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                <Badge
                                    variant={
                                        data.on_sale_today && data.is_active
                                            ? 'success'
                                            : 'danger'
                                    }
                                >
                                    {!data.is_active
                                        ? 'Nonaktif'
                                        : !data.on_sale_today
                                          ? 'Di luar periode jual'
                                          : data.is_available
                                            ? 'Dijual sekarang'
                                            : 'Habis'}
                                </Badge>
                                {data.is_bundle && <Badge>Paket</Badge>}
                                {data.is_favorite && <Badge>Favorit</Badge>}
                            </div>
                        </div>
                    </div>

                    {data.description && (
                        <p className="text-sm leading-snug">
                            {data.description}
                        </p>
                    )}

                    <Section title="Dijual di">
                        <Row label="Kasir" value="Ya" />
                        <Row
                            label="QR meja"
                            value={
                                data.show_in_qr ? 'Ya' : 'Tidak, hanya kasir'
                            }
                        />
                        <Row
                            label="Pajak"
                            value={
                                data.tax_exempt
                                    ? 'Bebas pajak dan service'
                                    : 'Kena pajak sesuai pengaturan'
                            }
                        />
                        <Row
                            label="Periode jual menu"
                            value={windowText(data.sell_from, data.sell_until)}
                        />
                        {(data.category_sell_from ||
                            data.category_sell_until) && (
                            <Row
                                label="Periode jual kategori"
                                value={windowText(
                                    data.category_sell_from,
                                    data.category_sell_until,
                                )}
                            />
                        )}
                        <Row
                            label="Stok porsi"
                            value={data.stock_qty ?? 'Tidak terbatas'}
                        />
                        {(data.station || data.printers.length > 0) && (
                            <Row
                                label="Dikirim ke"
                                value={
                                    [data.station, ...data.printers]
                                        .filter(Boolean)
                                        .join(', ') || '-'
                                }
                            />
                        )}
                    </Section>

                    {data.variants.length > 0 && (
                        <Section title="Varian">
                            {data.variants.map((v) => (
                                <Row
                                    key={v.name}
                                    label={v.name}
                                    value={rupiah(v.price)}
                                />
                            ))}
                        </Section>
                    )}

                    {data.option_groups.length > 0 && (
                        <Section title="Pilihan (sambal, level, dll.)">
                            {data.option_groups.map((g) => (
                                <div
                                    key={g.name}
                                    className="rounded-lg border bg-card p-3"
                                >
                                    <p className="text-sm font-medium">
                                        {g.name}
                                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                                            {pick(g.min, g.max, g.required)}
                                        </span>
                                    </p>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        {g.options
                                            .map(
                                                (o) =>
                                                    `${o.name}${o.price_delta ? ` (+${rupiah(o.price_delta)})` : ''}${o.is_default ? ' ★' : ''}`,
                                            )
                                            .join(', ')}
                                    </p>
                                </div>
                            ))}
                        </Section>
                    )}

                    {data.components.length > 0 && (
                        <Section title="Isi paket">
                            {data.components.map((c, i) => (
                                <Row
                                    key={i}
                                    label={`${c.qty}× ${c.name}${c.variant ? ` (${c.variant})` : ''}`}
                                    value={
                                        c.ask_modifiers
                                            ? 'Pilih opsi'
                                            : 'Tanpa pilihan'
                                    }
                                />
                            ))}
                        </Section>
                    )}

                    {data.cost && (
                        <Section title="Resep dan HPP">
                            {data.cost.lines.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Belum ada resep, jadi HPP belum dihitung.
                                </p>
                            ) : (
                                <>
                                    {data.cost.lines.map((l, i) => (
                                        <Row
                                            key={i}
                                            label={`${l.ingredient}${l.variant ? ` (${l.variant})` : ''}`}
                                            value={`${l.qty} ${l.unit} · ${rupiah(l.cost)}`}
                                        />
                                    ))}
                                    {[
                                        {
                                            name: 'Harga dasar',
                                            ...data.cost.base,
                                        },
                                        ...data.cost.variants,
                                    ].map((c) => (
                                        <div
                                            key={c.name}
                                            className="rounded-lg border bg-card p-3 text-sm"
                                        >
                                            <p className="font-medium">
                                                {c.name} · {rupiah(c.price)}
                                            </p>
                                            <p className="text-muted-foreground">
                                                HPP {rupiah(c.cost)}, setelah
                                                cadangan {rupiah(c.real_cost)}
                                                {c.margin_pct !== null &&
                                                    ` · margin ${c.margin_pct}%`}
                                            </p>
                                            {c.suggested_price !== null && (
                                                <p className="text-muted-foreground">
                                                    Harga saran untuk margin{' '}
                                                    {data.cost?.target_margin}%:{' '}
                                                    {rupiah(c.suggested_price)}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </>
                            )}
                        </Section>
                    )}

                    {data.sales && (
                        <Section
                            title={`Penjualan ${data.sales.days} hari terakhir`}
                        >
                            <Row
                                label="Porsi terjual"
                                value={`${data.sales.qty}${data.sales.bundle > 0 ? ` (${data.sales.direct} langsung, ${data.sales.bundle} lewat paket)` : ''}`}
                            />
                            <Row
                                label="Penjualan langsung"
                                value={rupiah(data.sales.revenue)}
                            />
                            <Row
                                label="Peringkat"
                                value={
                                    data.sales.rank
                                        ? `${data.sales.rank} dari ${data.sales.of} menu`
                                        : 'Belum ada penjualan'
                                }
                            />
                            <Row
                                label="Terakhir terjual"
                                value={
                                    data.sales.last_sold
                                        ? dateId(data.sales.last_sold)
                                        : 'Belum pernah'
                                }
                            />
                        </Section>
                    )}

                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={onClose}>
                            Tutup
                        </Button>
                        <Button onClick={() => onEdit(data.id)}>Ubah</Button>
                    </div>
                </div>
            )}
        </Modal>
    );
}
