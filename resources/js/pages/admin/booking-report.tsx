import { Head, Link, router } from '@inertiajs/react';
import { ArrowLeft, Download } from 'lucide-react';
import {
    PageHeader,
    ResponsiveTable,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { dateId, rupiah } from '@/lib/format';

type Props = {
    from: string;
    to: string;
    summary: {
        bookings: number;
        cancelled: number;
        pax: number;
        total: number;
        paid: number;
        forfeited: number;
    };
    bookings: {
        date: string;
        code: string;
        name: string;
        pax: number;
        status: string;
        total: number;
        paid: number;
        dp: string;
    }[];
    menu: {
        date: string;
        name: string;
        options: string;
        qty: number;
        total: number;
    }[];
    payments: {
        paid_at: string;
        code: string;
        name: string;
        method: string;
        amount: number;
    }[];
};

function presets() {
    const iso = (d: Date) => d.toLocaleDateString('en-CA');
    const now = new Date();
    const week = new Date(now);
    week.setDate(now.getDate() + 6);

    return [
        { label: 'Hari ini', from: iso(now), to: iso(now) },
        { label: '7 hari ke depan', from: iso(now), to: iso(week) },
        {
            label: 'Bulan ini',
            from: iso(new Date(now.getFullYear(), now.getMonth(), 1)),
            to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
        },
    ];
}

export default function BookingReport({
    from,
    to,
    summary,
    bookings,
    menu,
    payments,
}: Props) {
    const range = (next: { from?: string; to?: string }) =>
        router.get(
            '/admin/bookings-report',
            { from, to, ...next },
            { preserveScroll: true },
        );
    // one line per menu and choice over the whole range, biggest first
    const ranked = Object.values(
        menu.reduce<
            Record<
                string,
                { key: string; name: string; options: string; qty: number }
            >
        >((all, m) => {
            const key = `${m.name}|${m.options}`;
            all[key] ??= { key, name: m.name, options: m.options, qty: 0 };
            all[key].qty += m.qty;

            return all;
        }, {}),
    ).sort((a, b) => b.qty - a.qty);
    const file = (format: string) =>
        `/admin/bookings-report/export?from=${from}&to=${to}&format=${format}`;

    return (
        <>
            <Head title="Laporan booking" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Laporan booking"
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" className="h-11" asChild>
                                <Link href="/admin/bookings">
                                    <ArrowLeft /> Booking
                                </Link>
                            </Button>
                            {bookings.length <= 300 && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    asChild
                                >
                                    <a href={file('pdf')}>
                                        <Download /> PDF
                                    </a>
                                </Button>
                            )}
                            <Button className="h-11" asChild>
                                <a href={file('xlsx')}>
                                    <Download /> Excel
                                </a>
                            </Button>
                        </div>
                    }
                />
                <div className="flex flex-wrap items-center gap-2">
                    {presets().map((p) => {
                        const on = p.from === from && p.to === to;

                        return (
                            <button
                                key={p.label}
                                type="button"
                                aria-pressed={on}
                                onClick={() => range(p)}
                                className={`h-11 rounded-xl border px-3.5 text-sm font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${on ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
                            >
                                {p.label}
                            </button>
                        );
                    })}
                    <div className="flex items-center gap-1 rounded-xl border bg-card px-3 text-sm">
                        <input
                            type="date"
                            aria-label="Dari tanggal datang"
                            className="h-11 bg-transparent tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            value={from}
                            onChange={(e) =>
                                e.target.value &&
                                range({ from: e.target.value })
                            }
                        />
                        <span className="text-muted-foreground">s/d</span>
                        <input
                            type="date"
                            aria-label="Sampai tanggal datang"
                            className="h-11 bg-transparent tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            value={to}
                            onChange={(e) =>
                                e.target.value && range({ to: e.target.value })
                            }
                        />
                    </div>
                </div>
                {bookings.length > 300 && (
                    <p className="text-sm text-muted-foreground">
                        Lebih dari 300 booking: unduh Excel, atau persempit
                        tanggal untuk PDF.
                    </p>
                )}
                <StatGrid>
                    <Stat
                        label="Booking"
                        value={String(summary.bookings)}
                        hint={`${summary.cancelled} batal`}
                    />
                    <Stat label="Orang" value={String(summary.pax)} />
                    <Stat
                        label="Nilai pesanan"
                        value={rupiah(summary.total)}
                        hint="termasuk pajak"
                    />
                    <Stat
                        label="DP masuk"
                        value={rupiah(summary.paid)}
                        hint={`${rupiah(summary.forfeited)} hangus`}
                    />
                </StatGrid>

                <section className="grid gap-1 rounded-2xl border bg-card p-4">
                    <h2 className="mb-1 font-semibold">Menu disiapkan</h2>
                    {ranked.length === 0 && (
                        <p className="py-4 text-center text-sm text-muted-foreground">
                            Belum ada pesanan.
                        </p>
                    )}
                    {ranked.map((m) => (
                        <div key={m.key} className="py-2">
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="min-w-0">
                                    {m.name}
                                    {m.options && (
                                        <span className="block text-[13px] text-muted-foreground">
                                            {m.options}
                                        </span>
                                    )}
                                </span>
                                <b className="tabular-nums">{m.qty}</b>
                            </div>
                            <div
                                aria-hidden
                                className="mt-1.5 h-[3px] rounded-full bg-muted"
                            >
                                <div
                                    className="h-full rounded-full bg-primary/60"
                                    style={{
                                        width: `${(m.qty / ranked[0].qty) * 100}%`,
                                    }}
                                />
                            </div>
                        </div>
                    ))}
                </section>

                <h2 className="font-semibold">Daftar booking</h2>
                <ResponsiveTable
                    headers={[
                        'Tanggal',
                        'Kode',
                        'Nama',
                        'Orang',
                        'Status',
                        'Total',
                        'Dibayar',
                    ]}
                    numeric={[3, 5, 6]}
                    empty="Belum ada booking."
                    rows={bookings.map((b) => [
                        dateId(b.date),
                        b.code,
                        b.name,
                        b.pax,
                        b.dp
                            ? `${b.status}, DP ${b.dp.toLowerCase()}`
                            : b.status,
                        rupiah(b.total),
                        rupiah(b.paid),
                    ])}
                />

                <h2 className="font-semibold">Pembayaran DP</h2>
                <ResponsiveTable
                    headers={['Dibayar', 'Kode', 'Nama', 'Lewat', 'Jumlah']}
                    numeric={[4]}
                    empty="Belum ada pembayaran."
                    rows={payments.map((p) => [
                        p.paid_at,
                        p.code,
                        p.name,
                        p.method,
                        rupiah(p.amount),
                    ])}
                />
            </div>
        </>
    );
}
