import { Head, router } from '@inertiajs/react';
import { Field, PageHeader, ResponsiveTable } from '@/components/pos/ui';
import { SubNav, salesReportTabs } from '@/components/pos/sub-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah, timeId } from '@/lib/format';

type Day = {
    date: string;
    orders: number;
    net_sales: number;
    tax: number;
    service: number;
};
type Pay = {
    paid_at: string;
    date: string;
    order: string;
    table: string | null;
    reference: string | null;
    gross: number;
    fee: number;
    net: number;
    refunded: number;
    payable_from: string;
};
type Props = {
    filters: { from: string; to: string };
    days: Day[];
    payments: Pay[];
    gateway: {
        count: number;
        gross: number;
        fee: number;
        net: number;
        refunded: number;
    };
    payoutDays: number;
};

const sum = (rows: Day[], k: keyof Day) =>
    rows.reduce((a, r) => a + Number(r[k]), 0);

export default function TaxReport({
    filters,
    days,
    payments,
    gateway,
    payoutDays,
}: Props) {
    const q = new URLSearchParams(filters).toString();

    return (
        <>
            <Head title="Rekap PB1 & Pembayaran Online" />
            <div className="grid gap-5 p-4">
                <PageHeader
                    title="Rekap PB1 & pembayaran online"
                    subtitle="Pajak yang dipungut untuk disetor, dan uang yang masuk lewat gateway."
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/admin/reports/tax/export?${q}&format=xlsx`}
                                >
                                    Unduh Excel
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/admin/reports/tax/export?${q}&format=pdf`}
                                >
                                    Unduh PDF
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
                        router.get(
                            '/admin/reports/tax',
                            Object.fromEntries(
                                new FormData(e.currentTarget).entries(),
                            ),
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
                    <Button className="h-11" type="submit">
                        Tampilkan
                    </Button>
                </form>

                <section className="grid gap-3">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <Stat
                            label="Pajak dipungut"
                            value={rupiah(sum(days, 'tax'))}
                            strong
                        />
                        <Stat
                            label="Service charge"
                            value={rupiah(sum(days, 'service'))}
                        />
                        <Stat
                            label="Penjualan bersih"
                            value={rupiah(sum(days, 'net_sales'))}
                        />
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Pajak ini titipan pemda, bukan pendapatan. Angka sudah
                        dikurangi refund. Biaya payment gateway tidak mengurangi
                        pajak.
                    </p>
                    <ResponsiveTable
                        headers={[
                            'Tanggal',
                            'Order',
                            'Penjualan bersih',
                            'Pajak',
                            'Service',
                        ]}
                        numeric={[1, 2, 3, 4]}
                        empty="Belum ada penjualan pada periode ini."
                        rows={days.map((d) => [
                            dateId(d.date),
                            d.orders,
                            rupiah(d.net_sales),
                            rupiah(d.tax),
                            rupiah(d.service),
                        ])}
                        footer={
                            days.length > 0
                                ? [
                                      'Total',
                                      String(sum(days, 'orders')),
                                      rupiah(sum(days, 'net_sales')),
                                      rupiah(sum(days, 'tax')),
                                      rupiah(sum(days, 'service')),
                                  ]
                                : undefined
                        }
                    />
                </section>

                <section className="grid gap-3">
                    <h2 className="font-semibold">
                        Pembayaran online (gateway)
                    </h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <Stat
                            label="Dibayar pelanggan"
                            value={rupiah(gateway.gross)}
                        />
                        <Stat
                            label="Biaya gateway"
                            value={rupiah(gateway.fee)}
                        />
                        <Stat
                            label="Diterima bersih"
                            value={rupiah(gateway.net)}
                            strong
                        />
                        <Stat label="Transaksi" value={String(gateway.count)} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Uang bisa ditarik sekitar {payoutDays} hari kerja
                        setelah pembayaran (tidak termasuk libur nasional).
                        Cocokkan total ini dengan laporan pencairan di dashboard
                        Midtrans (Billings).
                    </p>
                    <ResponsiveTable
                        headers={[
                            'Waktu',
                            'Order',
                            'Meja',
                            'Dibayar',
                            'Biaya',
                            'Bersih',
                            'Bisa ditarik mulai',
                        ]}
                        numeric={[3, 4, 5]}
                        empty="Belum ada pembayaran online pada periode ini."
                        rows={payments.map((p) => [
                            `${dateId(p.paid_at)} ${timeId(p.paid_at)}`,
                            p.order,
                            p.table ?? '-',
                            rupiah(p.gross),
                            rupiah(p.fee),
                            rupiah(p.net),
                            dateId(p.payable_from),
                        ])}
                        footer={
                            payments.length > 0
                                ? [
                                      'Total',
                                      '',
                                      '',
                                      rupiah(gateway.gross),
                                      rupiah(gateway.fee),
                                      rupiah(gateway.net),
                                      '',
                                  ]
                                : undefined
                        }
                    />
                </section>
            </div>
        </>
    );
}

function Stat({
    label,
    value,
    strong,
}: {
    label: string;
    value: string;
    strong?: boolean;
}) {
    return (
        <div className="rounded-[14px] border bg-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p
                className={`mt-1 text-lg ${strong ? 'font-bold' : 'font-semibold'}`}
            >
                {value}
            </p>
        </div>
    );
}
