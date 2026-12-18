import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    BarList,
    ChartCard,
    ColumnChart,
    LineChart,
} from '@/components/pos/charts';
import { Field, PageHeader, ResponsiveTable, Tabs } from '@/components/pos/ui';
import { SubNav, salesReportTabs } from '@/components/pos/sub-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/format';

const LABELS: Record<string, string> = {
    day: 'Per hari',
    hour: 'Per jam',
    product: 'Per produk',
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
};

type Props = {
    filters: { from: string; to: string; dimension: string };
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

export default function SalesReport({
    filters,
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
    const qs = (extra: Record<string, string> = {}) =>
        new URLSearchParams({ ...filters, ...extra }).toString();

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
                <section className="grid grid-cols-2 overflow-hidden rounded-[14px] border bg-card lg:grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))]">
                    {(
                        [
                            ['Net Sales', rupiah(summary.net_sales), true],
                            ['Gross Sales', rupiah(summary.gross_sales), false],
                            ['Order', String(summary.orders), false],
                            [
                                'Net Sales per order',
                                rupiah(summary.average),
                                false,
                            ],
                            [
                                'Diskon diberikan',
                                rupiah(summary.discounts),
                                false,
                            ],
                            ['Total diterima', rupiah(summary.net), false],
                        ] as [string, string, boolean][]
                    ).map(([k, v, dark]) => (
                        <div
                            key={k}
                            className={`grid min-w-0 gap-1 px-4 py-3.5 ${dark ? 'bg-foreground text-background' : ''}`}
                        >
                            <span
                                className={`text-sm leading-snug ${dark ? 'opacity-75' : 'text-muted-foreground'}`}
                            >
                                {k}
                            </span>
                            <b className="min-w-0 font-display text-xl font-semibold break-words tabular-nums">
                                {v}
                            </b>
                        </div>
                    ))}
                </section>
                <Tabs
                    value={filters.dimension}
                    onChange={(d) =>
                        router.get(
                            '/admin/reports/sales',
                            {
                                from: filters.from,
                                to: filters.to,
                                dimension: d,
                            },
                            { preserveState: true },
                        )
                    }
                    tabs={dimensions.map((d) => ({
                        id: d,
                        label: LABELS[d] ?? d,
                    }))}
                />
                <section className="rounded-[14px] border bg-card p-4">
                    <h2 className="mb-2 text-sm font-semibold">
                        Dari Gross Sales ke Total diterima
                    </h2>
                    <dl className="grid gap-1 text-sm sm:max-w-md">
                        {(
                            [
                                ['Gross Sales', summary.gross_sales, false],
                                ['Diskon', -summary.discounts, false],
                                ['Net Sales', summary.net_sales, true],
                                ['Pajak', summary.tax, false],
                                ['Service charge', summary.service, false],
                                ['Pembulatan', summary.rounding, false],
                                ['Total ditagih', summary.gross, true],
                                ['Refund', -summary.refunds, false],
                                ['Total diterima', summary.net, true],
                            ] as [string, number, boolean][]
                        ).map(([k, v, strong]) => (
                            <div
                                key={k}
                                className={`flex justify-between gap-3 ${strong ? 'border-t pt-1 font-semibold' : ''}`}
                            >
                                <dt
                                    className={
                                        strong ? '' : 'text-muted-foreground'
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
                        <h2 className="mb-2 text-sm font-semibold">Member</h2>
                        <dl className="grid gap-1 text-sm sm:max-w-md">
                            {(
                                [
                                    [
                                        'Order oleh member',
                                        `${members.orders} (${members.share}%)`,
                                    ],
                                    ['Belanja member', rupiah(members.spent)],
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
                            Potongan tukar poin sudah termasuk di angka Diskon
                            di atas.
                        </p>
                    </section>
                )}
                <ChartCard
                    title={`Penjualan ${LABELS[filters.dimension].toLowerCase()}`}
                >
                    {filters.dimension === 'day' ? (
                        <LineChart
                            title="Penjualan per hari"
                            data={rows.map((r) => ({
                                label: r.label,
                                value: detailed ? r.net_sales : r.total,
                            }))}
                        />
                    ) : filters.dimension === 'hour' ? (
                        <ColumnChart
                            title="Penjualan per jam"
                            data={rows.map((r) => ({
                                label: r.label.slice(0, 2),
                                value: detailed ? r.net_sales : r.total,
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
                            'Net Sales',
                            'Pajak & service',
                            'Pembulatan',
                            'Refund',
                            'Total diterima',
                            'Net Sales/order',
                        ]}
                        numeric={[1, 2, 3, 4, 5, 6, 7, 8, 9]}
                        rows={rows.map((r) => [
                            r.display,
                            r.orders,
                            rupiah(r.subtotal),
                            rupiah(r.discount),
                            rupiah(r.net_sales),
                            rupiah(r.charges),
                            rupiah(r.rounding),
                            rupiah(r.refunds),
                            rupiah(r.total),
                            rupiah(r.average),
                        ])}
                        footer={[
                            'Total',
                            totalOrders,
                            rupiah(sum('subtotal')),
                            rupiah(sum('discount')),
                            rupiah(sum('net_sales')),
                            rupiah(sum('charges')),
                            rupiah(sum('rounding')),
                            rupiah(sum('refunds')),
                            rupiah(sum('total')),
                            rupiah(
                                totalOrders > 0
                                    ? Math.floor(sum('net_sales') / totalOrders)
                                    : 0,
                            ),
                        ]}
                    />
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
