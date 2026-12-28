import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';
import {
    Check,
    Circle,
    TrendingDown,
    TrendingUp,
    Banknote,
    Calculator,
    ReceiptText,
    Wallet,
} from 'lucide-react';
import { BarList, ChartCard, ColumnChart } from '@/components/pos/charts';
import {
    PageHeader,
    ResponsiveTable,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';

type Row = {
    label: string;
    display: string;
    orders: number;
    total: number;
    net_sales: number;
    gross_sales: number;
    discount: number;
    refunds: number;
};
type Day = {
    label: string;
    display: string;
    net_sales: number;
    orders: number;
    gross_sales: number;
    discount: number;
    refunds: number;
};
type Sum = {
    orders: number;
    gross_sales: number;
    discounts: number;
    tax: number;
    service: number;
    net_sales: number;
    net: number;
    items: number;
    average: number;
    refunds: number;
};
type Setup = {
    steps: {
        key: string;
        label: string;
        hint: string;
        href: string;
        done: boolean;
    }[];
    done: number;
    total: number;
};
type Props = {
    setup: Setup | null;
    period: string;
    filters: { from: string; to: string };
    overview: {
        now: Sum;
        previous: Sum;
        growth: Record<string, number | null>;
        previous_from: string;
        previous_to: string;
    };
    hourly: Row[];
    daily: Day[];
    topProducts: Row[];
    methods: Row[];
    types: Row[];
};

const PERIODS: [string, string][] = [
    ['today', 'Hari ini'],
    ['yesterday', 'Kemarin'],
    ['week', '7 hari'],
    ['month', 'Bulan ini'],
    ['last_month', 'Bulan lalu'],
];

/** Growth against the period right before it: green up, red down, and plain words when there is nothing to compare. */
function Growth({
    value,
    vs,
}: {
    value: number | null | undefined;
    vs: string;
}) {
    if (value === null || value === undefined) {
        return <span>Belum ada pembanding</span>;
    }

    return (
        <span
            className={`inline-flex items-center gap-1 font-medium ${value >= 0 ? 'text-success' : 'text-danger'}`}
        >
            {value >= 0 ? (
                <TrendingUp className="size-3.5" />
            ) : (
                <TrendingDown className="size-3.5" />
            )}
            {value >= 0 ? '+' : '−'}
            {Math.abs(value)}% {vs}
        </span>
    );
}

/** The figures behind one bar, shown when it is pointed at. */
const figures = (row: Day | Row): [string, string][] => [
    ['Order', String(row.orders)],
    ['Gross Sales', rupiah(row.gross_sales)],
    ['Diskon', rupiah(row.discount)],
    ['Refund', rupiah(row.refunds)],
];

export default function Dashboard({
    setup,
    period,
    filters,
    overview,
    hourly,
    daily,
    topProducts,
    methods,
    types,
}: Props) {
    const { now, previous, growth } = overview;
    const single = filters.from === filters.to;
    const vs = `vs ${dateId(overview.previous_from)}${single ? '' : ` – ${dateId(overview.previous_to)}`}`;
    const go = (q: Record<string, string>) =>
        router.get('/dashboard', q, {
            preserveState: true,
            preserveScroll: true,
        });
    // The date fields follow the page: pressing a shortcut moves both of them, not only the end date.
    const [range, setRange] = useState({ key: '', from: '', to: '' });
    const key = `${filters.from}|${filters.to}`;
    if (range.key !== key) {
        setRange({ key, from: filters.from, to: filters.to });
    }
    const dirty = range.from !== filters.from || range.to !== filters.to;

    return (
        <>
            <Head title="Dashboard" />
            <div className="mx-auto grid w-full max-w-[1400px] grid-cols-1 gap-5 p-4 md:p-6">
                <PageHeader
                    title="Dashboard"
                    subtitle={
                        single
                            ? `Hari bisnis ${dateId(filters.from)}`
                            : `${dateId(filters.from)} – ${dateId(filters.to)}`
                    }
                    actions={
                        <Button asChild variant="outline" className="h-11">
                            <Link
                                href={`/admin/reports/sales?from=${filters.from}&to=${filters.to}`}
                            >
                                Laporan penjualan
                            </Link>
                        </Button>
                    }
                />

                <section className="flex flex-wrap items-center justify-between gap-3">
                    <div
                        role="group"
                        aria-label="Periode"
                        className="flex w-fit max-w-full [scrollbar-width:none] gap-0.5 overflow-x-auto rounded-xl border bg-muted p-1 [&::-webkit-scrollbar]:hidden max-sm:w-full max-sm:flex-wrap max-sm:*:flex-1"
                    >
                        {PERIODS.map(([k, label]) => (
                            <button
                                key={k}
                                type="button"
                                className={`h-9 shrink-0 rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap ${period === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                                aria-pressed={period === k}
                                onClick={() => go({ period: k })}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <form
                        className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto"
                        onSubmit={(e) => {
                            e.preventDefault();
                            go({
                                period: 'custom',
                                from: range.from,
                                to: range.to,
                            });
                        }}
                    >
                        <Input
                            aria-label="Dari tanggal"
                            className="h-10 w-full min-w-0 bg-card sm:w-40"
                            type="date"
                            value={range.from}
                            max={range.to || undefined}
                            onChange={(e) =>
                                setRange({ ...range, from: e.target.value })
                            }
                        />
                        <Input
                            aria-label="Sampai tanggal"
                            className="h-10 w-full min-w-0 bg-card sm:w-40"
                            type="date"
                            value={range.to}
                            min={range.from || undefined}
                            onChange={(e) =>
                                setRange({ ...range, to: e.target.value })
                            }
                        />
                        <Button
                            type="submit"
                            className="h-10 max-sm:col-span-2"
                            variant={
                                period === 'custom' || dirty
                                    ? 'default'
                                    : 'outline'
                            }
                            disabled={!range.from || !range.to}
                        >
                            Terapkan
                        </Button>
                    </form>
                </section>

                <StatGrid>
                    <Stat
                        emphasis
                        icon={Wallet}
                        label="Net Sales"
                        value={rupiah(now.net_sales)}
                        hint={<Growth value={growth.net_sales} vs={vs} />}
                        info={`Penjualan menu setelah diskon, tanpa pajak dan service charge. Pembanding: ${previous.orders} order, Net Sales ${rupiah(previous.net_sales)}.`}
                    />
                    <Stat
                        icon={Banknote}
                        label="Gross Sales"
                        value={rupiah(now.gross_sales)}
                        hint={<Growth value={growth.gross_sales} vs={vs} />}
                        info="Seluruh nilai transaksi sebelum potongan apa pun: menu, service, pajak, pembulatan, sebelum diskon dan refund."
                    />
                    <Stat
                        icon={ReceiptText}
                        label="Order"
                        value={now.orders}
                        hint={<Growth value={growth.orders} vs={vs} />}
                    />
                    <Stat
                        icon={Calculator}
                        label="Rata-rata per order"
                        value={rupiah(now.average)}
                        hint={<Growth value={growth.average} vs={vs} />}
                    />
                </StatGrid>
                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border bg-border shadow-xs lg:grid-cols-4">
                    {(
                        [
                            ['Item terjual', String(now.items)],
                            ['Diskon', rupiah(now.discounts)],
                            ['Pajak & service', rupiah(now.tax + now.service)],
                            ['Total diterima', rupiah(now.net)],
                        ] as [string, string][]
                    ).map(([k, v]) => (
                        <div key={k} className="min-w-0 bg-card px-4 py-3">
                            <dt className="text-xs text-muted-foreground">
                                {k}
                            </dt>
                            <dd className="font-semibold break-words tabular-nums">
                                {v}
                            </dd>
                        </div>
                    ))}
                </dl>

                <div className="grid gap-4 lg:grid-cols-3">
                    <div className="lg:col-span-2">
                        {single ? (
                            <ChartCard title="Net Sales per jam">
                                <ColumnChart
                                    title="Net Sales per jam"
                                    data={hourly.map((h) => ({
                                        label: h.label.slice(0, 2),
                                        value: h.net_sales,
                                        detail: figures(h),
                                    }))}
                                />
                            </ChartCard>
                        ) : (
                            <ChartCard title="Net Sales per hari">
                                <ColumnChart
                                    title="Net Sales per hari"
                                    data={daily.map((d) => ({
                                        label: d.display,
                                        value: d.net_sales,
                                        detail: figures(d),
                                    }))}
                                />
                            </ChartCard>
                        )}
                    </div>
                    <ChartCard title="Metode bayar">
                        <BarList
                            title="Pembayaran per metode"
                            data={methods.map((m) => ({
                                label: m.label,
                                value: m.total,
                            }))}
                        />
                    </ChartCard>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                    {single ? (
                        <ChartCard title="Net Sales 14 hari terakhir">
                            <ColumnChart
                                title="Net Sales per hari"
                                data={daily.map((d) => ({
                                    label: d.display,
                                    value: d.net_sales,
                                    detail: figures(d),
                                }))}
                            />
                        </ChartCard>
                    ) : (
                        <ChartCard title="Per tipe order">
                            <BarList
                                title="Net Sales per tipe order"
                                data={types.map((t) => ({
                                    label: t.display,
                                    value: t.net_sales,
                                }))}
                            />
                        </ChartCard>
                    )}
                    <ChartCard title="Produk terlaris">
                        <BarList
                            title="Produk terlaris"
                            data={topProducts.map((p) => ({
                                label: p.label,
                                value: p.total,
                            }))}
                        />
                    </ChartCard>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-base font-semibold">Rincian produk</h2>
                    <Link
                        href={`/admin/reports/sales?from=${filters.from}&to=${filters.to}`}
                        className="text-sm font-semibold text-primary"
                    >
                        Lihat laporan penjualan
                    </Link>
                </div>
                <ResponsiveTable
                    headers={['Produk', 'Qty', 'Nilai']}
                    numeric={[1, 2]}
                    empty="Belum ada penjualan pada periode ini."
                    rows={topProducts.map((p) => [
                        p.label,
                        p.orders,
                        rupiah(p.total),
                    ])}
                />

                {setup && (
                    <section
                        aria-labelledby="setup-title"
                        className="grid gap-3 rounded-[14px] border bg-card p-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2
                                    id="setup-title"
                                    className="font-display text-base font-semibold"
                                >
                                    Panduan setup awal
                                </h2>
                                <p className="text-sm text-muted-foreground">
                                    {setup.done} dari {setup.total} langkah
                                    selesai. Ikuti urutan ini supaya toko siap
                                    berjualan.
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                className="h-11"
                                onClick={() =>
                                    router.post(
                                        '/dashboard/dismiss-setup',
                                        {},
                                        { preserveScroll: true },
                                    )
                                }
                            >
                                Sembunyikan
                            </Button>
                        </div>
                        <div
                            role="progressbar"
                            aria-valuenow={setup.done}
                            aria-valuemax={setup.total}
                            className="h-2 overflow-hidden rounded-full bg-muted"
                        >
                            <div
                                className="h-full rounded-full bg-primary"
                                style={{
                                    width: `${(setup.done / setup.total) * 100}%`,
                                }}
                            />
                        </div>
                        <ol className="grid gap-2 md:grid-cols-2">
                            {setup.steps.map((st) => (
                                <li key={st.key}>
                                    <Link
                                        href={st.href}
                                        className={`flex min-h-14 items-start gap-3 rounded-xl border p-3 ${st.done ? 'bg-muted/40 text-muted-foreground' : 'hover:bg-accent'}`}
                                    >
                                        {st.done ? (
                                            <Check className="mt-0.5 size-5 shrink-0 text-success" />
                                        ) : (
                                            <Circle className="mt-0.5 size-5 shrink-0" />
                                        )}
                                        <span className="grid">
                                            <b
                                                className={`text-sm ${st.done ? 'line-through' : ''}`}
                                            >
                                                {st.label}
                                            </b>
                                            <span className="text-xs text-muted-foreground">
                                                {st.hint}
                                            </span>
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}
            </div>
        </>
    );
}
