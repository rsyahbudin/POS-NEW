import { Head, Link, router, usePage } from '@inertiajs/react';
import { ArrowDownToLine, Plus, Receipt, ShoppingBasket } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    Field,
    MoneyInput,
    PageHeader,
    ResponsiveTable,
    Select,
    Stat,
    StatGrid,
    Tabs,
} from '@/components/pos/ui';
import { ReceiptPhoto } from '@/components/pos/receipt-photo';
import { InfoTip } from '@/components/pos/info-tip';
import { Modal } from '@/components/pos/modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lang';
import { dateId, rupiah, timeId, uuid } from '@/lib/format';

type Summary = {
    opening: number;
    cash_sales: number;
    cash_in: number;
    cash_out: number;
    cash_refunds: number;
    expected: number;
};
type ShiftData = {
    id: number;
    opened_at: string;
    closed_at: string | null;
    opening_cash: number;
    counted_cash: number | null;
    difference: number | null;
    cash_left: number | null;
    cash_deposited: number | null;
    difference_reason: string | null;
    summary: Summary;
    by_method: { name: string; type: string; total: number; count: number }[];
    orders: number;
    voids: number;
    discounts: number;
    comps: number;
    opened_by: string | null;
    closed_by: string | null;
    movements: {
        direction: 'in' | 'out';
        amount: number;
        reason: string;
        created_at: string;
        by: string | null;
        receipt: string | null;
    }[];
};
type Acc = { id: number; code: string; name: string; type?: string };

type Props = {
    shift: ShiftData | null;
    suggestedOpening: number;
    accounts: { expense: Acc[]; other: Acc[]; bank: Acc[] };
    categories: { id: number; name: string }[];
    can_free_form: boolean;
    recent: ShiftData[];
    transactions: {
        id: number;
        number: string;
        where: string;
        at: string | null;
        status: string;
        total: number;
        paid_by: string;
    }[];
    unsettled: {
        id: number;
        number: string;
        where: string;
        total: number;
        paid: number;
        status: string;
    }[];
    can: { view: boolean; operate: boolean; reopen_id: number | null };
    notes: StationNote[] | null;
};

type StationNote = {
    station: string;
    label: string;
    body: string;
    previous: { date: string; body: string } | null;
};

export default function ShiftPage({
    shift,
    suggestedOpening,
    accounts,
    categories,
    can_free_form,
    recent,
    unsettled,
    transactions,
    can,
    notes,
}: Props) {
    // kept here so a note typed on one tab is still there on the other
    const [bodies, setBodies] = useState<Record<string, string>>(() =>
        Object.fromEntries((notes ?? []).map((n) => [n.station, n.body])),
    );
    const errors = usePage().props.errors as Record<string, string> | undefined;
    const [tab, setTab] = useState<'summary' | 'cash' | 'close'>('summary');

    return (
        <>
            <Head title="Shift" />
            <div className="mx-auto grid max-w-5xl gap-5 p-4 md:p-6">
                <PageHeader
                    title="Shift & Kas"
                    subtitle={
                        !can.view
                            ? t('Catatan station')
                            : shift
                              ? `${shift.opened_by ?? '-'} · ${t('dibuka')} ${dateId(shift.opened_at)} ${timeId(shift.opened_at)} · ${openFor(shift.opened_at)}`
                              : t('Belum ada shift terbuka')
                    }
                    actions={
                        <Button asChild variant="outline" className="h-11">
                            <Link href="/pos">← {t('Kasir')}</Link>
                        </Button>
                    }
                />
                {errors && Object.values(errors).length > 0 && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}
                {!can.view ? (
                    notes ? (
                        <StationNotes
                            notes={notes}
                            bodies={bodies}
                            onChange={(station, body) =>
                                setBodies((b) => ({ ...b, [station]: body }))
                            }
                        />
                    ) : (
                        <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                            {t('Belum ada shift terbuka.')}
                        </p>
                    )
                ) : shift ? (
                    <Open
                        shift={shift}
                        accounts={accounts}
                        categories={categories}
                        canFreeForm={can_free_form}
                        operate={can.operate}
                        unsettled={unsettled}
                        tab={tab}
                        onTab={setTab}
                        notes={
                            notes && (
                                <StationNotes
                                    notes={notes}
                                    bodies={bodies}
                                    onChange={(station, body) =>
                                        setBodies((b) => ({
                                            ...b,
                                            [station]: body,
                                        }))
                                    }
                                />
                            )
                        }
                    />
                ) : can.operate ? (
                    <>
                        {can.reopen_id !== null && (
                            <ReopenCard id={can.reopen_id} />
                        )}
                        <OpenForm suggested={suggestedOpening} />
                    </>
                ) : (
                    <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                        {t(
                            'Belum ada shift terbuka. Minta kasir atau manager membukanya.',
                        )}
                    </p>
                )}
                {shift && tab === 'summary' && (
                    <p className="text-xs text-muted-foreground">
                        {t(
                            'Satu shift dipakai bersama oleh semua staf toko. Tiap pembayaran dan kas tercatat atas nama orang yang melakukannya.',
                        )}
                    </p>
                )}

                {shift && tab === 'summary' && (
                    <section
                        aria-label={t('Transaksi shift ini')}
                        className="grid gap-2"
                    >
                        <h2 className="font-semibold">
                            {t('Transaksi shift ini')}
                        </h2>
                        <ResponsiveTable
                            headers={[
                                t('Order'),
                                t('Waktu'),
                                t('Status'),
                                t('Diterima oleh'),
                                t('Total'),
                            ]}
                            numeric={[4]}
                            empty={t('Belum ada transaksi di shift ini.')}
                            rows={transactions.map((o) => [
                                `${o.where} · ${o.number}`,
                                o.at ? timeId(o.at) : '-',
                                o.status,
                                o.paid_by || '-',
                                rupiah(o.total),
                            ])}
                        />
                    </section>
                )}

                {recent.length > 0 && (!shift || tab === 'summary') && (
                    <section aria-label={t('Shift sebelumnya')}>
                        <h2 className="mb-2 font-semibold">
                            {t('Shift sebelumnya')}
                        </h2>
                        <ul className="divide-y overflow-hidden rounded-[14px] border bg-card">
                            {recent.map((s) => (
                                <li
                                    key={s.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-[18px] py-3 text-sm"
                                >
                                    <span>
                                        <b className="font-semibold">
                                            {dateId(s.opened_at)} ·{' '}
                                            {s.opened_by ?? '-'}
                                        </b>{' '}
                                        <span className="text-muted-foreground">
                                            {timeId(s.opened_at)}–
                                            {timeId(s.closed_at)} · {s.orders}{' '}
                                            order
                                        </span>
                                    </span>
                                    <Badge
                                        variant={
                                            s.difference ? 'danger' : 'success'
                                        }
                                    >
                                        {s.difference
                                            ? rupiah(s.difference)
                                            : `${t('Selisih')} Rp0`}
                                    </Badge>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </>
    );
}

function openFor(at: string) {
    const mins = Math.max(
        0,
        Math.floor((Date.now() - new Date(at).getTime()) / 60000),
    );

    return `${Math.floor(mins / 60)} jam ${mins % 60} mnt`;
}

/** Undo a close pressed by mistake: the last closed shift opens again, its cash variance and deposit entries are reversed. */
function ReopenCard({ id }: { id: number }) {
    const [asking, setAsking] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);

    return (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
            <p className="min-w-0 flex-1">
                <strong>{t('Salah tutup shift?')}</strong>{' '}
                {t(
                    'Shift terakhir bisa dibuka kembali, penutupan dan setorannya dibatalkan.',
                )}
            </p>
            <Button
                variant="outline"
                className="h-11 bg-white dark:bg-card"
                onClick={() => setAsking(true)}
            >
                {t('Buka kembali shift')}
            </Button>
            <Modal
                open={asking}
                onClose={() => setAsking(false)}
                title={t('Buka kembali shift terakhir?')}
                description={t(
                    'Hasil hitung kas, selisih, dan setoran saat menutup akan dibatalkan. Shift terbuka lagi untuk semua staf, dan tutup shift perlu diisi ulang.',
                )}
            >
                <Field label={t('Alasan (opsional)')}>
                    <Input
                        className="h-11"
                        value={reason}
                        maxLength={200}
                        onChange={(e) => setReason(e.target.value)}
                    />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        variant="outline"
                        className="h-12"
                        onClick={() => setAsking(false)}
                    >
                        {t('Batal')}
                    </Button>
                    <Button
                        className="h-12"
                        disabled={busy}
                        onClick={() => {
                            setBusy(true);
                            router.post(
                                `/shift/${id}/reopen`,
                                { reason: reason || null },
                                {
                                    onFinish: () => {
                                        setBusy(false);
                                        setAsking(false);
                                    },
                                },
                            );
                        }}
                    >
                        {t('Ya, buka kembali')}
                    </Button>
                </div>
            </Modal>
        </section>
    );
}

function OpenForm({ suggested }: { suggested: number }) {
    const [cash, setCash] = useState<number | ''>(suggested);
    const [busy, setBusy] = useState(false);

    return (
        <section className="grid gap-3 rounded-[14px] border bg-card p-4">
            <h2 className="font-semibold">{t('Buka shift')}</h2>
            <Field
                label={t('Modal kembalian di laci')}
                hint={
                    suggested > 0
                        ? `${t('Terisi dari shift sebelumnya')}: ${rupiah(suggested)}. ${t('Hitung uang, koreksi jika berbeda.')}`
                        : t('Hitung uang di laci lalu isi.')
                }
            >
                <MoneyInput value={cash} onChange={setCash} autoFocus />
            </Field>
            <div className="flex flex-wrap gap-2">
                {[200000, 300000, 500000].map((v) => (
                    <button
                        key={v}
                        type="button"
                        onClick={() => setCash(v)}
                        className={`h-11 rounded-xl border px-4 text-[15px] font-semibold ${cash === v ? 'border-primary bg-accent text-accent-foreground' : 'bg-card'}`}
                    >
                        {rupiah(v)}
                    </button>
                ))}
            </div>
            <Button
                size="lg"
                className="h-12"
                disabled={busy || cash === ''}
                onClick={() => {
                    setBusy(true);
                    router.post(
                        '/shift/open',
                        {
                            opening_cash: cash,
                            device_label: navigator.userAgent.slice(0, 50),
                        },
                        { onFinish: () => setBusy(false) },
                    );
                }}
            >
                {t('Buka shift')}
                {cash !== '' && ` · ${rupiah(cash)}`}
            </Button>
        </section>
    );
}

function SalesBreakdown({ shift }: { shift: ShiftData }) {
    const total = shift.by_method.reduce((a, m) => a + m.total, 0);

    return (
        <section
            className="rounded-[14px] border bg-card p-3 text-sm"
            aria-label={t('Penerimaan per metode bayar')}
        >
            <h2 className="mb-2 font-semibold">
                {t('Penerimaan dari penjualan')}
            </h2>
            {shift.by_method.length === 0 ? (
                <p className="text-muted-foreground">
                    {t('Belum ada pembayaran.')}
                </p>
            ) : (
                <table className="w-full">
                    <thead>
                        <tr className="text-xs text-muted-foreground">
                            <th className="py-1 text-left font-normal">
                                {t('Metode')}
                            </th>
                            <th className="py-1 text-right font-normal">
                                {t('Transaksi')}
                            </th>
                            <th className="py-1 text-right font-normal">
                                {t('Jumlah')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {shift.by_method.map((m) => (
                            <tr key={m.name} className="border-t">
                                <td className="py-1.5">
                                    {m.name}
                                    {m.type !== 'cash' && (
                                        <span className="ml-1 text-xs text-muted-foreground">
                                            ({t('tidak masuk laci')})
                                        </span>
                                    )}
                                </td>
                                <td className="py-1.5 text-right tabular-nums">
                                    {m.count}
                                </td>
                                <td className="py-1.5 text-right tabular-nums">
                                    {rupiah(m.total)}
                                </td>
                            </tr>
                        ))}
                        <tr className="border-t font-semibold">
                            <td className="py-1.5" colSpan={2}>
                                {t('Total penjualan')}
                            </td>
                            <td className="py-1.5 text-right tabular-nums">
                                {rupiah(total)}
                            </td>
                        </tr>
                    </tbody>
                </table>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
                {shift.orders} order · {shift.voids} void · {t('diskon')}{' '}
                {rupiah(shift.discounts)} · {shift.comps} {t('komplimen')}
            </p>
        </section>
    );
}

function Open({
    shift,
    accounts,
    categories,
    canFreeForm,
    operate,
    unsettled,
    tab,
    onTab,
    notes,
}: {
    notes: React.ReactNode;
    shift: ShiftData;
    accounts: Props['accounts'];
    categories: Props['categories'];
    canFreeForm: boolean;
    operate: boolean;
    unsettled: Props['unsettled'];
    tab: 'summary' | 'cash' | 'close';
    onTab: (t: 'summary' | 'cash' | 'close') => void;
}) {
    const s = shift.summary;

    return (
        <>
            <Tabs
                value={tab}
                onChange={onTab}
                tabs={[
                    { id: 'summary', label: t('Ringkasan') },
                    { id: 'cash', label: t('Uang laci') },
                    ...(operate
                        ? [{ id: 'close' as const, label: t('Tutup shift') }]
                        : []),
                ]}
            />
            {tab === 'summary' && (
                <>
                    <section className="grid gap-1 rounded-[14px] border border-primary/30 bg-primary/[.06] p-5">
                        <p className="text-sm opacity-75">
                            {t('Kas seharusnya di laci')}
                        </p>
                        <p className="font-display text-4xl font-semibold tabular-nums">
                            {rupiah(s.expected)}
                        </p>
                        <p className="text-xs opacity-75">
                            {t('Modal awal')} {rupiah(s.opening)} ＋{' '}
                            {t('tunai')} {rupiah(s.cash_sales)} ＋{' '}
                            {t('kas masuk')} {rupiah(s.cash_in)} －{' '}
                            {t('kas keluar')} {rupiah(s.cash_out)}
                            {s.cash_refunds
                                ? ` － ${t('refund')} ${rupiah(s.cash_refunds)}`
                                : ''}
                        </p>
                    </section>
                    <StatGrid>
                        <Stat
                            label={t('Tunai masuk')}
                            value={`+${rupiah(s.cash_sales + s.cash_in)}`}
                            hint={`${shift.by_method.find((m) => m.type === 'cash')?.count ?? 0} ${t('transaksi tunai')}`}
                        />
                        <Stat
                            label={t('Keluar dari laci')}
                            value={`−${rupiah(s.cash_out + s.cash_refunds)}`}
                            hint={`${shift.movements.filter((m) => m.direction === 'out').length} ${t('pengeluaran')}`}
                        />
                    </StatGrid>
                    {unsettled.length > 0 && (
                        <p className="flex items-center gap-2 rounded-xl bg-warning-soft px-4 py-3 text-sm font-semibold text-warning">
                            {unsettled.length} {t('order belum dibayar')}
                        </p>
                    )}
                    {notes}
                    <SalesBreakdown shift={shift} />
                </>
            )}
            {tab === 'cash' && (
                <Movement
                    accounts={accounts}
                    categories={categories}
                    canFreeForm={canFreeForm}
                    movements={shift.movements}
                    summary={s}
                    operate={operate}
                />
            )}
            {tab === 'close' && operate && (
                <>
                    {notes}
                    <CloseForm
                        shift={shift}
                        accounts={accounts.bank}
                        unsettled={unsettled}
                    />
                </>
            )}
        </>
    );
}

/** One note per station for today. Saves on leaving the field, so closing the shift never loses one. */
function StationNotes({
    notes,
    bodies,
    onChange,
}: {
    notes: StationNote[];
    bodies: Record<string, string>;
    onChange: (station: string, body: string) => void;
}) {
    const [state, setState] = useState<Record<string, string>>({});
    const saved = useRef<Record<string, string>>(
        Object.fromEntries(notes.map((n) => [n.station, n.body])),
    );

    const save = async (station: string, body: string) => {
        if (body === saved.current[station]) {
            return;
        }

        setState((s) => ({ ...s, [station]: t('Menyimpan…') }));

        try {
            const res = await fetch('/shift/notes', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': decodeURIComponent(
                        document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
                    ),
                },
                body: JSON.stringify({ station, body }),
            });

            if (!res.ok) {
                throw new Error('save failed');
            }

            saved.current[station] = body;
            setState((s) => ({ ...s, [station]: t('Tersimpan') }));
        } catch {
            setState((s) => ({
                ...s,
                [station]: t('Gagal disimpan, ketuk di luar kolom lagi'),
            }));
        }
    };

    return (
        <section
            aria-label={t('Catatan hari ini')}
            className="grid gap-3 rounded-[14px] border bg-card p-4"
        >
            <h2 className="font-semibold">{t('Catatan hari ini')}</h2>
            <div className="grid gap-3 md:grid-cols-3">
                {notes.map((n) => (
                    <div key={n.station} className="grid content-start gap-1.5">
                        <label
                            htmlFor={`note-${n.station}`}
                            className="text-sm font-medium"
                        >
                            {n.label}
                        </label>
                        <textarea
                            id={`note-${n.station}`}
                            className="min-h-28 rounded-lg border bg-background p-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
                            maxLength={1000}
                            value={bodies[n.station] ?? ''}
                            onChange={(e) =>
                                onChange(n.station, e.target.value)
                            }
                            onBlur={(e) => save(n.station, e.target.value)}
                        />
                        <span
                            role="status"
                            className="min-h-4 text-xs text-muted-foreground"
                        >
                            {state[n.station]}
                        </span>
                        {n.previous && (
                            <Button
                                type="button"
                                variant="outline"
                                className="h-11 justify-start"
                                onClick={() => {
                                    const now = (
                                        bodies[n.station] ?? ''
                                    ).trim();
                                    const body = now
                                        ? `${now}\n${n.previous!.body}`
                                        : n.previous!.body;
                                    onChange(n.station, body);
                                    void save(n.station, body);
                                }}
                            >
                                {t('Ambil catatan')} {dateId(n.previous.date)}
                            </Button>
                        )}
                    </div>
                ))}
            </div>
        </section>
    );
}

type Mode = 'spend' | 'in' | 'other';

/**
 * Money going in or out of the drawer outside of sales. Ops staff record what they bought during the shift (an amount,
 * a category and a receipt photo taken with the phone) or money they put in; whoever runs the store's shifts can also
 * book other costs against an account. The entry form opens as a sheet so the list stays the page's content.
 */
function Movement({
    accounts,
    categories,
    canFreeForm,
    movements,
    summary,
    operate,
}: {
    accounts: Props['accounts'];
    categories: Props['categories'];
    canFreeForm: boolean;
    movements: ShiftData['movements'];
    summary: Summary;
    operate: boolean;
}) {
    const [open, setOpen] = useState<Mode | null>(null);
    const [viewing, setViewing] = useState<string | null>(null);
    const spent = movements
        .filter((m) => m.direction === 'out')
        .reduce((sum, m) => sum + m.amount, 0);

    return (
        <section className="grid gap-4">
            <div className="flex items-center gap-1.5">
                <h2 className="text-[17px] font-bold">{t('Uang laci')}</h2>
                <InfoTip label={t('Info uang laci')}>
                    {t(
                        'Catat uang yang keluar dari laci untuk belanja kecil, atau uang yang kamu tambahkan ke laci. Penjualan tidak dicatat di sini. Foto nota membantu manager mencocokkan.',
                    )}
                </InfoTip>
            </div>

            <StatGrid>
                <Stat
                    label={t('Keluar dari laci')}
                    value={`−${rupiah(spent)}`}
                    hint={`${movements.filter((m) => m.direction === 'out').length} ${t('catatan')}`}
                />
                <Stat
                    label={t('Kas seharusnya di laci')}
                    value={rupiah(summary.expected)}
                />
            </StatGrid>

            {operate && (
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                    <Button
                        className="col-span-2 h-14 text-base sm:col-span-1 sm:h-12"
                        onClick={() => setOpen('spend')}
                    >
                        <ShoppingBasket className="size-5" />
                        {t('Catat belanja')}
                    </Button>
                    <Button
                        variant="outline"
                        className="h-12"
                        onClick={() => setOpen('in')}
                    >
                        <Plus className="size-4" />
                        {t('Tambah uang')}
                    </Button>
                    {canFreeForm && (
                        <Button
                            variant="outline"
                            className="h-12"
                            onClick={() => setOpen('other')}
                        >
                            {t('Biaya lain')}
                        </Button>
                    )}
                </div>
            )}

            <div className="grid gap-2">
                <h3 className="text-sm font-semibold text-muted-foreground">
                    {t('Tercatat di shift ini')}
                </h3>
                {movements.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                        {t('Belum ada uang masuk atau keluar.')}
                    </p>
                ) : (
                    <ul className="grid gap-2">
                        {movements.map((m, i) => (
                            <li
                                key={i}
                                className="flex items-center gap-3 rounded-[14px] border bg-card p-3"
                            >
                                {m.receipt ? (
                                    <button
                                        type="button"
                                        aria-label={t('Lihat nota')}
                                        onClick={() => setViewing(m.receipt)}
                                        className="size-14 shrink-0 overflow-hidden rounded-lg border"
                                    >
                                        <img
                                            src={m.receipt}
                                            alt=""
                                            loading="lazy"
                                            className="size-full object-cover"
                                        />
                                    </button>
                                ) : (
                                    <span
                                        aria-hidden
                                        className={`grid size-14 shrink-0 place-items-center rounded-lg ${m.direction === 'in' ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}
                                    >
                                        {m.direction === 'in' ? (
                                            <ArrowDownToLine className="size-5" />
                                        ) : (
                                            <Receipt className="size-5" />
                                        )}
                                    </span>
                                )}
                                <span className="min-w-0 flex-1 text-sm">
                                    <span className="block font-medium break-words">
                                        {m.reason}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {timeId(m.created_at)}
                                        {m.by ? ` · ${m.by}` : ''}
                                        {!m.receipt && m.direction === 'out'
                                            ? ` · ${t('tanpa nota')}`
                                            : ''}
                                    </span>
                                </span>
                                <span
                                    className={`shrink-0 font-semibold tabular-nums ${m.direction === 'in' ? 'text-success' : ''}`}
                                >
                                    {m.direction === 'in' ? '＋' : '－'}
                                    {rupiah(m.amount)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {open && (
                <MovementSheet
                    mode={open}
                    accounts={accounts}
                    categories={categories}
                    canFreeForm={canFreeForm}
                    onClose={() => setOpen(null)}
                />
            )}
            {viewing && (
                <Modal
                    open
                    onClose={() => setViewing(null)}
                    title={t('Foto nota')}
                    className="sm:max-w-2xl"
                >
                    <img
                        src={viewing}
                        alt={t('Foto nota')}
                        className="max-h-[70dvh] w-full rounded-xl object-contain"
                    />
                </Modal>
            )}
        </section>
    );
}

function MovementSheet({
    mode,
    accounts,
    categories,
    canFreeForm,
    onClose,
}: {
    mode: Mode;
    accounts: Props['accounts'];
    categories: Props['categories'];
    canFreeForm: boolean;
    onClose: () => void;
}) {
    const [amount, setAmount] = useState<number | ''>('');
    const [reason, setReason] = useState('');
    const [account, setAccount] = useState<number | ''>('');
    const [category, setCategory] = useState<number | ''>('');
    const [receipt, setReceipt] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const errors = usePage().props.errors as Record<string, string> | undefined;
    const supplyHint = usePage().props.supply_hint as
        | { link: string | null }
        | null
        | undefined;
    const spend = mode === 'spend';
    // Plain words for the books: money put in comes from the owner unless told otherwise, and a cost defaults to "other".
    const sources = canFreeForm
        ? accounts.other
        : accounts.other.filter((a) => a.type === 'equity');
    // the system's own accounts (cost of goods, waste, differences) are booked by the app, never picked by hand
    const costs = accounts.expense.filter(
        (a) => !/^(Selisih|Harga Pokok|Beban Bahan Terbuang)/i.test(a.name),
    );
    // money that comes back (a loan paid back, a refund of a spend) cancels the cost it was booked as, so it is neither capital nor income
    const returned = costs.find((a) => /lain-lain/i.test(a.name));
    const options = mode === 'other' ? costs : returned ? [returned] : sources;
    const plain = (name: string) =>
        name === returned?.name && mode === 'in'
            ? 'Pengembalian uang kas'
            : name
                  .replace(/^Beban\s+/i, '')
                  .replace(/^Modal Pemilik$/i, 'Modal pemilik');
    const defaultAccount: number | '' =
        mode === 'other'
            ? (costs.find((a) => /lain-lain/i.test(a.name))?.id ?? '')
            : (returned?.id ??
              sources.find((a) => a.type === 'equity')?.id ??
              '');
    const ready =
        !!amount &&
        (spend
            ? !!category
            : !!reason.trim() && (account !== '' || defaultAccount !== ''));
    const title = spend
        ? t('Catat belanja')
        : mode === 'in'
          ? t('Tambah uang ke laci')
          : t('Biaya lain');
    const first = Object.values(errors ?? {})[0];

    const submit = () => {
        setBusy(true);
        router.post(
            '/shift/movements',
            {
                direction: mode === 'in' ? 'in' : 'out',
                amount,
                reason,
                ...(spend
                    ? {
                          category_id: category,
                          receipt: receipt ?? undefined,
                      }
                    : {
                          account_id: account === '' ? defaultAccount : account,
                      }),
            },
            {
                forceFormData: true,
                preserveScroll: true,
                onSuccess: onClose,
                onFinish: () => setBusy(false),
            },
        );
    };

    return (
        <Modal open onClose={onClose} title={title}>
            <div className="grid gap-4">
                <Field label={t('Nominal')}>
                    <MoneyInput value={amount} onChange={setAmount} autoFocus />
                </Field>

                {spend && (
                    <Field label={t('Untuk apa?')}>
                        {categories.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                {t(
                                    'Belum ada kategori belanja. Minta manager mengaturnya di Pengeluaran.',
                                )}
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {categories.map((c) => (
                                    <Button
                                        key={c.id}
                                        type="button"
                                        aria-pressed={category === c.id}
                                        variant={
                                            category === c.id
                                                ? 'default'
                                                : 'outline'
                                        }
                                        className="h-11 rounded-full"
                                        onClick={() => setCategory(c.id)}
                                    >
                                        {c.name}
                                    </Button>
                                ))}
                            </div>
                        )}
                    </Field>
                )}

                {spend && supplyHint && (
                    <div className="rounded-xl border bg-muted/60 p-3 text-sm">
                        <p className="font-medium">
                            {t('Belanja bahan baku?')}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">
                            {supplyHint.link
                                ? t(
                                      'Catat lewat Stok › Belanja dan pilih bayar dari laci kas: uang keluar dan stok bertambah sekaligus.',
                                  )
                                : t(
                                      'Minta staf gudang atau manager mencatatnya di Stok › Belanja supaya stoknya bertambah.',
                                  )}
                        </p>
                        {supplyHint.link && (
                            <Button
                                asChild
                                variant="outline"
                                className="mt-2 h-10"
                            >
                                <Link href={supplyHint.link}>
                                    {t('Buka Stok › Belanja')}
                                </Link>
                            </Button>
                        )}
                    </div>
                )}

                {spend && (
                    <Field
                        label={t('Foto nota')}
                        hint={
                            receipt
                                ? undefined
                                : t(
                                      'Foto nota membantu manager mencocokkan uang laci.',
                                  )
                        }
                    >
                        <ReceiptPhoto file={receipt} onChange={setReceipt} />
                    </Field>
                )}

                <Field label={spend ? t('Catatan (opsional)') : t('Alasan')}>
                    <Input
                        className="h-11"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={
                            spend
                                ? t('mis. galon 2 buah')
                                : mode === 'in'
                                  ? t('mis. kembali pinjaman Eko')
                                  : t('mis. servis AC')
                        }
                    />
                    {mode === 'in' && (
                        <div className="mt-2 flex flex-wrap gap-2">
                            {[t('Kembali pinjaman'), t('Retur belanja')].map(
                                (r) => (
                                    <Button
                                        key={r}
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-9 rounded-full"
                                        onClick={() => setReason(r)}
                                    >
                                        {r}
                                    </Button>
                                ),
                            )}
                        </div>
                    )}
                </Field>

                {!spend &&
                    options.length > 0 &&
                    !(mode === 'in' && returned) && (
                        <Field
                            label={
                                mode === 'other'
                                    ? t('Jenis biaya')
                                    : t('Uang tambahan ini dari mana?')
                            }
                            hint={
                                mode === 'other'
                                    ? t(
                                          'Pilih jenis biayanya supaya masuk ke laporan keuangan di pos yang benar. Bingung? Pilih Lain-lain.',
                                      )
                                    : t(
                                          'Uang yang kembali (pinjaman, retur) pilih Pengembalian uang kas. Uang baru dari pemilik pilih Modal pemilik.',
                                      )
                            }
                        >
                            <Select
                                value={
                                    account === '' ? defaultAccount : account
                                }
                                onChange={(e) =>
                                    setAccount(Number(e.target.value))
                                }
                            >
                                {options.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {plain(a.name)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    )}

                {first && (
                    <p role="alert" className="text-sm text-destructive">
                        {first}
                    </p>
                )}

                <Button
                    className="h-12"
                    disabled={!ready || busy}
                    onClick={submit}
                >
                    {busy
                        ? t('Menyimpan…')
                        : mode === 'in'
                          ? t('Catat uang masuk')
                          : t('Simpan')}
                </Button>
            </div>
        </Modal>
    );
}

function CloseForm({
    shift,
    accounts,
    shiftId,
    unsettled = [],
}: {
    shift: ShiftData;
    accounts: Acc[];
    shiftId?: number;
    unsettled?: Props['unsettled'];
}) {
    const blocked = unsettled.length > 0;
    const expected = shift.summary.expected;
    const [counted, setCounted] = useState<number | ''>('');
    const [left, setLeft] = useState<number | ''>('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [byNote, setByNote] = useState(false);
    const [notes, setNotes] = useState<Record<number, number>>({});
    const key = useRef(uuid());
    const setNote = (d: number, n: number) => {
        const next = { ...notes, [d]: Math.max(0, n) };
        setNotes(next);
        setCounted(
            Object.entries(next).reduce((a, [k, v]) => a + Number(k) * v, 0),
        );
    };

    const c = typeof counted === 'number' ? counted : 0;
    const diff = c - expected;
    const leftN = typeof left === 'number' ? left : 0;
    const bad = leftN > c;
    const nonCash = shift.by_method.filter((m) => m.type !== 'cash');

    return (
        <section className="grid gap-3 rounded-[14px] border bg-card p-4">
            <h2 className="font-semibold">{t('Tutup shift')}</h2>

            {blocked && (
                <div
                    role="alert"
                    className="grid gap-2 rounded-xl border border-warning/40 bg-warning-soft p-3 text-sm text-warning"
                >
                    <p className="font-semibold">
                        {t('Belum bisa menutup shift')}: {unsettled.length}{' '}
                        {t('pesanan belum dibayar')}
                    </p>
                    <ul className="grid gap-1">
                        {unsettled.map((o) => (
                            <li
                                key={o.id}
                                className="flex justify-between gap-3"
                            >
                                <span>
                                    {o.where} · {o.number}
                                    {o.paid > 0 &&
                                        ` (${t('dibayar sebagian')})`}
                                </span>
                                <span className="tabular-nums">
                                    {rupiah(o.total - o.paid)}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <p>
                        {t(
                            'Lunasi atau batalkan di Kasir dulu. Pesanan yang sudah dibayar sebagian harus dilunasi.',
                        )}
                    </p>
                    <Button
                        asChild
                        variant="outline"
                        className="h-11 bg-background"
                    >
                        <Link href="/pos">{t('Buka Kasir')}</Link>
                    </Button>
                </div>
            )}

            <dl className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
                <div className="flex justify-between">
                    <dt>{t('Modal awal')}</dt>
                    <dd className="tabular-nums">
                        {rupiah(shift.summary.opening)}
                    </dd>
                </div>
                <div className="flex justify-between">
                    <dt>＋ {t('Penjualan tunai')}</dt>
                    <dd className="tabular-nums">
                        {rupiah(shift.summary.cash_sales)}
                    </dd>
                </div>
                <div className="flex justify-between">
                    <dt>＋ {t('Kas masuk')}</dt>
                    <dd className="tabular-nums">
                        {rupiah(shift.summary.cash_in)}
                    </dd>
                </div>
                <div className="flex justify-between">
                    <dt>－ {t('Kas keluar')}</dt>
                    <dd className="tabular-nums">
                        {rupiah(shift.summary.cash_out)}
                    </dd>
                </div>
                <div className="flex justify-between">
                    <dt>－ {t('Refund tunai')}</dt>
                    <dd className="tabular-nums">
                        {rupiah(shift.summary.cash_refunds)}
                    </dd>
                </div>
                <div className="flex justify-between border-t pt-1 font-semibold">
                    <dt>{t('Kas seharusnya di laci')}</dt>
                    <dd className="tabular-nums">{rupiah(expected)}</dd>
                </div>
                {nonCash.map((m) => (
                    <div
                        key={m.name}
                        className="flex justify-between text-xs text-muted-foreground"
                    >
                        <dt>
                            {m.name} ({t('masuk rekening, bukan laci')})
                        </dt>
                        <dd className="tabular-nums">{rupiah(m.total)}</dd>
                    </div>
                ))}
            </dl>

            <Field
                label={t('Uang tunai di laci (hasil hitung kasir)')}
                hint={t(
                    'Isi total nominal uang tunai yang benar-benar ada, tidak perlu per pecahan.',
                )}
            >
                <MoneyInput value={counted} onChange={setCounted} autoFocus />
            </Field>
            <button
                type="button"
                className="justify-self-start text-sm font-semibold text-primary"
                onClick={() => setByNote((v) => !v)}
            >
                {byNote ? t('Tutup hitung pecahan') : t('Hitung per pecahan')}
            </button>
            {byNote && (
                <ul className="divide-y overflow-hidden rounded-[14px] border bg-card">
                    {[100000, 50000, 20000, 10000, 5000, 2000, 1000, 500].map(
                        (d) => (
                            <li
                                key={d}
                                className="flex items-center gap-3 px-4 py-2 text-sm"
                            >
                                <span className="w-24 font-semibold tabular-nums">
                                    {rupiah(d)}
                                </span>
                                <button
                                    type="button"
                                    aria-label={`Kurangi ${rupiah(d)}`}
                                    className="size-10 rounded-lg border text-lg"
                                    onClick={() =>
                                        setNote(d, (notes[d] ?? 0) - 1)
                                    }
                                >
                                    −
                                </button>
                                <span className="w-8 text-center font-semibold tabular-nums">
                                    {notes[d] ?? 0}
                                </span>
                                <button
                                    type="button"
                                    aria-label={`Tambah ${rupiah(d)}`}
                                    className="size-10 rounded-lg border text-lg"
                                    onClick={() =>
                                        setNote(d, (notes[d] ?? 0) + 1)
                                    }
                                >
                                    +
                                </button>
                                <span className="ml-auto text-muted-foreground tabular-nums">
                                    {rupiah(d * (notes[d] ?? 0))}
                                </span>
                            </li>
                        ),
                    )}
                </ul>
            )}
            <div
                className={`flex justify-between rounded-lg p-3 text-sm font-semibold ${counted === '' ? 'bg-muted' : diff === 0 ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}
                aria-live="polite"
            >
                <span>{t('Selisih')}</span>
                <span className="tabular-nums">
                    {counted === ''
                        ? '—'
                        : `${diff > 0 ? '+' : ''}${rupiah(diff)}`}
                </span>
            </div>
            {counted !== '' && diff !== 0 && (
                <Field label={t('Alasan selisih (wajib)')}>
                    <Input
                        className="h-11"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                    />
                </Field>
            )}
            <Field label={t('Uang ditinggal di laci (modal shift berikutnya)')}>
                <MoneyInput value={left} onChange={setLeft} />
            </Field>
            <p className="text-sm">
                {t('Disetor')}:{' '}
                <strong className="tabular-nums">
                    {rupiah(Math.max(0, c - leftN))}
                </strong>
            </p>
            {c - leftN > 0 && (
                <Field label={t('Setor ke')}>
                    <DepositTo accounts={accounts} />
                </Field>
            )}
            {bad && (
                <p className="text-sm text-destructive" role="alert">
                    {t('Uang yang ditinggal melebihi kas fisik.')}
                </p>
            )}
            <Button
                variant="destructive"
                className="h-12"
                disabled={
                    blocked ||
                    busy ||
                    bad ||
                    counted === '' ||
                    left === '' ||
                    (diff !== 0 && !reason.trim())
                }
                onClick={() => setConfirming(true)}
            >
                {t('Tutup shift')}
            </Button>
            <Modal
                open={confirming}
                onClose={() => setConfirming(false)}
                title={t('Tutup shift sekarang?')}
                description={t(
                    'Setelah ditutup, transaksi baru perlu membuka shift baru, dan kamu keluar dari sesi.',
                )}
            >
                <dl className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
                    <div className="flex justify-between">
                        <dt>{t('Kas seharusnya')}</dt>
                        <dd className="tabular-nums">{rupiah(expected)}</dd>
                    </div>
                    <div className="flex justify-between">
                        <dt>{t('Kas dihitung')}</dt>
                        <dd className="tabular-nums">{rupiah(c)}</dd>
                    </div>
                    <div
                        className={`flex justify-between font-semibold ${diff === 0 ? 'text-success' : 'text-danger'}`}
                    >
                        <dt>{t('Selisih')}</dt>
                        <dd className="tabular-nums">
                            {diff > 0 ? '+' : ''}
                            {rupiah(diff)}
                        </dd>
                    </div>
                    <div className="flex justify-between border-t pt-1">
                        <dt>{t('Ditinggal di laci')}</dt>
                        <dd className="tabular-nums">{rupiah(leftN)}</dd>
                    </div>
                    <div className="flex justify-between">
                        <dt>{t('Disetor')}</dt>
                        <dd className="tabular-nums">
                            {rupiah(Math.max(0, c - leftN))}
                        </dd>
                    </div>
                </dl>
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        variant="outline"
                        className="h-12"
                        onClick={() => setConfirming(false)}
                    >
                        {t('Kembali')}
                    </Button>
                    <Button
                        variant="destructive"
                        className="h-12"
                        disabled={busy}
                        onClick={() => {
                            setBusy(true);
                            const target = (
                                document.getElementById(
                                    'deposit-to',
                                ) as HTMLSelectElement | null
                            )?.value;
                            router.post(
                                '/shift/close',
                                {
                                    shift_id: shiftId ?? null,
                                    counted_cash: counted,
                                    cash_left: left,
                                    deposit_account_id: target
                                        ? Number(target)
                                        : null,
                                    difference_reason: reason || null,
                                    close_key: key.current,
                                },
                                {
                                    onError: () =>
                                        toast.error(t('Gagal menutup shift.')),
                                    onFinish: () => {
                                        setBusy(false);
                                        setConfirming(false);
                                    },
                                },
                            );
                        }}
                    >
                        {t('Ya, tutup shift')}
                    </Button>
                </div>
            </Modal>
        </section>
    );
}

function DepositTo({ accounts }: { accounts: Acc[] }) {
    return (
        <Select id="deposit-to" defaultValue="">
            <option value="">{t('Owner (tunai)')}</option>
            {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                    {t('Bank')}: {a.name}
                </option>
            ))}
        </Select>
    );
}
