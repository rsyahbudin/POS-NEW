import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    BarList,
    ChartCard,
    ColumnChart,
    LineChart,
} from '@/components/pos/charts';
import {
    Field,
    PageHeader,
    ResponsiveTable,
    Tabs,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { SubNav, salesReportTabs } from '@/components/pos/sub-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/format';

const LABELS: Record<string, string> = {
    day: 'Per hari',
    hour: 'Per jam',
    product: 'Per produk',
    menu_all: 'Menu + isi paket',
    variant: 'Per varian',
    modifier: 'Per modifier / opsi',
    category: 'Per kategori',
    method: 'Per metode bayar',
    cashier: 'Per pencatat order',
    receiver: 'Per penerima pembayaran',
    type: 'Per tipe order',
};

type Row = {
    label: string;
    display: string;
    orders: number;
    total: number;
    subtotal: number;
    discount: number;
    charges: number;
    rounding: number;
    refunds: number;
    average: number;
    net_sales: number;
    gross_sales: number;
    direct: number;
    bundle: number;
};

type Props = {
    filters: {
        from: string;
        to: string;
        dimension: string;
        product: number | null;
    };
    menus: { id: number; name: string }[];
    summary: {
        orders: number;
        subtotal: number;
        discounts: number;
        charges: number;
        rounding: number;
        gross: number;
        refunds: number;
        net: number;
        average: number;
        gross_sales: number;
        tax: number;
        service: number;
        net_sales: number;
        items: number;
    };
    members: {
        orders: number;
        spent: number;
        share: number;
        new_members: number;
        points_earned: number;
        points_redeemed: number;
        redeemed_amount: number;
    } | null;
    rows: Row[];
    detailed: boolean;
    dimensions: string[];
};

/** The figures behind one bar or point, shown when it is pointed at. */
const figures = (row: Row, detailed: boolean): [string, string][] => [
    ['Order', String(row.orders)],
    ...(detailed
        ? ([
              ['Gross Sales', rupiah(row.gross_sales)],
              ['Diskon', rupiah(row.discount)],
              ['Refund', rupiah(row.refunds)],
          ] as [string, string][])
        : []),
];

export default function SalesReport({
    filters,
    menus,
    summary,
    members,
    rows,
    detailed,
    dimensions,
}: Props) {
    const sum = (k: keyof Row) =>
        rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const totalOrders = sum('orders');
    const user = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;
    const canReceipts =
        !!user?.roles?.includes('owner') ||
        !!user?.permissions?.includes('export-receipts');
    const qs = (extra: Record<string, string> = {}) => {
        const { product, ...rest } = filters;

        return new URLSearchParams({
            ...rest,
            ...(product ? { product: String(product) } : {}),
            ...extra,
        }).toString();
    };
    const menuFilterable = ['variant', 'modifier'];

    return (
        <>
            <Head title="Laporan Penjualan" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Laporan penjualan"
                    subtitle="Sales Recapitulation"
                    actions={
                        <>
                            {canReceipts && (
                                <Button
                                    asChild
                                    variant="outline"
                                    className="h-11"
                                >
                                    <Link href="/admin/receipt-exports">
                                        Struk bulanan (PDF)
                                    </Link>
                                </Button>
                            )}
                            <Button asChild className="h-11">
                                <a
                                    href={`/admin/reports/export?${qs({ format: 'xlsx' })}`}
                                >
                                    Excel lengkap
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/admin/reports/export?${qs({ format: 'pdf' })}`}
                                >
                                    PDF ringkas
                                </a>
                            </Button>
                        </>
                    }
                />
                <SubNav tabs={salesReportTabs} />
                <form
                    className="grid grid-cols-2 items-end gap-3 rounded-[14px] border bg-card p-3 sm:flex sm:flex-wrap [&>button]:col-span-2 sm:[&>button]:col-span-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        const d = new FormData(e.currentTarget);
                        router.get(
                            '/admin/reports/sales',
                            Object.fromEntries(d.entries()),
                            { preserveState: true },
                        );
                    }}
                >
                    <Field label="Dari">
                        <Input
                            className="h-11"
                            type="date"
                            name="from"
                            defaultValue={filters.from}
                        />
                    </Field>
                    <Field label="Sampai">
                        <Input
                            className="h-11"
                            type="date"
                            name="to"
                            defaultValue={filters.to}
                        />
                    </Field>
                    <Button className="h-11" type="submit" variant="outline">
                        Tampilkan
                    </Button>
                </form>
                <StatGrid className="lg:grid-cols-3">
                    <Stat
                        emphasis
                        label="Net Sales"
                        value={rupiah(summary.net_sales)}
                        info="Penjualan menu setelah diskon, tanpa pajak dan service charge."
                    />
                    <Stat
                        label="Gross Sales"
                        value={rupiah(summary.gross_sales)}
                        info="Seluruh nilai transaksi sebelum potongan apa pun: menu, service, pajak, pembulatan, sebelum diskon dan refund."
                    />
                    <Stat label="Order" value={summary.orders} />
                    <Stat
                        label="Net Sales per order"
                        value={rupiah(summary.average)}
                    />
                    <Stat label="Diskon" value={rupiah(summary.discounts)} />
                    <Stat label="Total diterima" value={rupiah(summary.net)} />
                </StatGrid>
                <Tabs
                    value={filters.dimension}
                    onChange={(d) =>
                        router.get(
                            '/admin/reports/sales',
                            {
                                from: filters.from,
                                to: filters.to,
                                dimension: d,
                                // the menu filter only makes sense for option and variant views
                                ...(menuFilterable.includes(d) &&
                                filters.product
                                    ? { product: filters.product }
                                    : {}),
                            },
                            { preserveState: true },
                        )
                    }
                    tabs={dimensions.map((d) => ({
                        id: d,
                        label: LABELS[d] ?? d,
                    }))}
                />
                {menuFilterable.includes(filters.dimension) && (
                    <div className="flex flex-wrap items-center gap-3 rounded-[14px] border bg-card p-3">
                        <label
                            htmlFor="menu-filter"
                            className="text-sm font-semibold"
                        >
                            Menu
                        </label>
                        <select
                            id="menu-filter"
                            className="h-11 min-w-56 rounded-md border bg-background px-3 text-sm"
                            value={filters.product ?? ''}
                            onChange={(e) =>
                                router.get(
                                    '/admin/reports/sales',
                                    {
                                        from: filters.from,
                                        to: filters.to,
                                        dimension: filters.dimension,
                                        ...(e.target.value
                                            ? { product: e.target.value }
                                            : {}),
                                    },
                                    { preserveState: true },
                                )
                            }
                        >
                            <option value="">Semua menu</option>
                            {menus.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {m.name}
                                </option>
                            ))}
                        </select>
                        <span className="text-xs text-muted-foreground">
                            Lihat opsi atau varian yang dipilih untuk satu menu
                            saja.
                        </span>
                    </div>
                )}
                <div className="grid items-start gap-4 lg:grid-cols-2">
                    <section className="rounded-[14px] border bg-card p-4">
                        <h2 className="mb-2 text-sm font-semibold">
                            Dari Gross Sales ke Net Sales
                        </h2>
                        <dl className="grid gap-1 text-sm">
                            {(
                                [
                                    ['Gross Sales', summary.gross_sales, true],
                                    ['Diskon', -summary.discounts, false],
                                    ['Total ditagih', summary.gross, true],
                                    ['Refund', -summary.refunds, false],
                                    ['Total diterima', summary.net, true],
                                    ['Pajak', -summary.tax, false],
                                    ['Service charge', -summary.service, false],
                                    ['Pembulatan', -summary.rounding, false],
                                    ['Net Sales', summary.net_sales, true],
                                ] as [string, number, boolean][]
                            ).map(([k, v, strong]) => (
                                <div
                                    key={k}
                                    className={`flex justify-between gap-3 ${strong ? 'border-t pt-1 font-semibold' : ''}`}
                                >
                                    <dt
                                        className={
                                            strong
                                                ? ''
                                                : 'text-muted-foreground'
                                        }
                                    >
                                        {k}
                                    </dt>
                                    <dd className="tabular-nums">
                                        {v < 0 ? '−' : ''}
                                        {rupiah(Math.abs(v))}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                    {members && (
                        <section className="rounded-[14px] border bg-card p-4">
                            <h2 className="mb-2 text-sm font-semibold">
                                Member
                            </h2>
                            <dl className="grid gap-1 text-sm">
                                {(
                                    [
                                        [
                                            'Order oleh member',
                                            `${members.orders} (${members.share}%)`,
                                        ],
                                        [
                                            'Belanja member',
                                            rupiah(members.spent),
                                        ],
                                        [
                                            'Member baru',
                                            String(members.new_members),
                                        ],
                                        [
                                            'Poin diberikan',
                                            String(members.points_earned),
                                        ],
                                        [
                                            'Poin ditukar',
                                            String(members.points_redeemed),
                                        ],
                                        [
                                            'Potongan dari tukar poin',
                                            rupiah(members.redeemed_amount),
                                        ],
                                    ] as [string, string][]
                                ).map(([k, v]) => (
                                    <div
                                        key={k}
                                        className="flex justify-between gap-3"
                                    >
                                        <dt className="text-muted-foreground">
                                            {k}
                                        </dt>
                                        <dd className="tabular-nums">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            <p className="mt-2 text-xs text-muted-foreground">
                                Potongan tukar poin sudah termasuk di angka
                                Diskon di atas.
                            </p>
                        </section>
                    )}
                </div>
                <ChartCard
                    title={`Penjualan ${LABELS[filters.dimension].toLowerCase()}`}
                >
                    {filters.dimension === 'day' ? (
                        <LineChart
                            title="Penjualan per hari"
                            data={rows.map((r) => ({
                                label: r.label,
                                value: detailed ? r.net_sales : r.total,
                                detail: figures(r, detailed),
                            }))}
                        />
                    ) : filters.dimension === 'hour' ? (
                        <ColumnChart
                            title="Penjualan per jam"
                            data={rows.map((r) => ({
                                label: r.label.slice(0, 2),
                                value: detailed ? r.net_sales : r.total,
                                detail: figures(r, detailed),
                            }))}
                        />
                    ) : (
                        <BarList
                            title={`Penjualan ${LABELS[filters.dimension].toLowerCase()}`}
                            data={rows.map((r) => ({
                                label: r.display,
                                // options are often free: rank them by how often they were chosen
                                value:
                                    filters.dimension === 'modifier'
                                        ? r.orders
                                        : detailed
                                          ? r.net_sales
                                          : r.total,
                            }))}
                        />
                    )}
                </ChartCard>
                {detailed ? (
                    <ResponsiveTable
                        headers={[
                            LABELS[filters.dimension],
                            'Order',
                            'Gross Sales',
                            'Diskon',
                            'Refund',
                            'Total diterima',
                            'Pajak & service',
                            'Pembulatan',
                            'Net Sales',
                            'Net Sales/order',
                        ]}
                        numeric={[1, 2, 3, 4, 5, 6, 7, 8, 9]}
                        rows={rows.map((r) => [
                            r.display,
                            r.orders,
                            rupiah(r.gross_sales),
                            rupiah(r.discount),
                            rupiah(r.refunds),
                            rupiah(r.total),
                            rupiah(r.charges),
                            rupiah(r.rounding),
                            rupiah(r.net_sales),
                            rupiah(r.average),
                        ])}
                        footer={[
                            'Total',
                            totalOrders,
                            rupiah(sum('gross_sales')),
                            rupiah(sum('discount')),
                            rupiah(sum('refunds')),
                            rupiah(sum('total')),
                            rupiah(sum('charges')),
                            rupiah(sum('rounding')),
                            rupiah(sum('net_sales')),
                            rupiah(
                                totalOrders > 0
                                    ? Math.floor(sum('net_sales') / totalOrders)
                                    : 0,
                            ),
                        ]}
                    />
                ) : filters.dimension === 'menu_all' ? (
                    <>
                        <p className="text-sm text-muted-foreground">
                            Setiap menu dihitung sekali: yang dijual sendiri
                            ditambah yang ada di dalam paket. Paket tidak jadi
                            baris sendiri, dan rupiah hanya dari penjualan
                            langsung karena harga paket tidak dibagi ke isinya.
                        </p>
                        <ResponsiveTable
                            headers={[
                                'Menu',
                                'Qty total',
                                'Langsung',
                                'Lewat paket',
                                'Penjualan langsung',
                            ]}
                            numeric={[1, 2, 3, 4]}
                            rows={rows.map((r) => [
                                r.display,
                                r.orders,
                                r.direct,
                                r.bundle,
                                rupiah(r.total),
                            ])}
                            footer={[
                                'Total',
                                totalOrders,
                                sum('direct'),
                                sum('bundle'),
                                rupiah(sum('total')),
                            ]}
                        />
                    </>
                ) : (
                    <ResponsiveTable
                        headers={[
                            LABELS[filters.dimension],
                            [
                                'product',
                                'variant',
                                'modifier',
                                'category',
                            ].includes(filters.dimension)
                                ? 'Qty'
                                : 'Transaksi',
                            filters.dimension === 'modifier'
                                ? 'Tambahan harga'
                                : 'Total',
                        ]}
                        numeric={[1, 2]}
                        rows={rows.map((r) => [
                            r.display,
                            r.orders,
                            rupiah(r.total),
                        ])}
                        footer={['Total', totalOrders, rupiah(sum('total'))]}
                    />
                )}
            </div>
        </>
    );
}
