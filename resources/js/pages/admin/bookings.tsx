import { QtyInput } from '@/components/pos/qty-input';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    ChevronLeft,
    ChevronRight,
    Copy,
    FileSpreadsheet,
    Plus,
    Settings,
} from 'lucide-react';
import type { ReactNode } from 'react';
import {
    BookingTable,
    ramadanStatus,
    useLayout,
} from '@/components/booking/table';
import { useState } from 'react';
import { toast } from 'sonner';
import {
    AreaSeats,
    matches,
    OrderLines,
    SearchBox,
    TablePicker,
    tableNames,
} from '@/components/pos/booking-seating';
import type { Seating } from '@/components/pos/booking-seating';
import { Modal } from '@/components/pos/modal';
import { Switch } from '@/components/pos/switch';
import {
    Field,
    MoneyInput,
    PageHeader,
    RowMenu,
    Tabs,
    Select,
    TextArea,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';
import { Picker } from '@/pages/qr/menu';
import type { Line } from '@/pages/qr/menu';
import type { Category, Product } from '@/types/pos';

type Request = Record<string, unknown> & { qty: number };
type BookingLine = {
    request: Request;
    name: string;
    qty: number;
    total: number;
    options: string[];
    note: string | null;
};
export type Booking = {
    id: number;
    code: string;
    token: string;
    status: 'pending' | 'confirmed' | 'cancelled';
    source: string;
    name: string;
    phone: string;
    instagram: string | null;
    pax: number;
    note: string | null;
    area_choice_1: number | null;
    area_choice_2: number | null;
    areas: string[];
    table_ids: number[];
    total: number;
    dp_required: number;
    paid: number;
    proofs: { id: number; amount: number }[];
    sent: boolean;
    order: string | null;
    dp_outcome: string | null;
    cancel_reason: string | null;
    lines: BookingLine[];
};
type Config = {
    enabled: boolean;
    start_date: string | null;
    end_date: string | null;
    cutoff_time: string;
    print_time: string;
    dp_percent: number;
    package_categories: number[];
    addon_categories: number[];
    rules: string;
    transfer_info: string;
    headline: string;
    strict_package: boolean;
};
type Props = {
    photos: { path: string; url: string }[];
    date: string;
    config: Config;
    link: string;
    day: { cutoff_time: string | null; closed: boolean };
    bookings: Booking[];
    areas: { id: number; name: string }[];
    seating: Seating;
    categories: { id: number; name: string }[];
    menu: Category[];
    methods: { id: number; name: string; type: string }[];
};

const keep = { preserveScroll: true };

/** `navigator.clipboard` only exists on HTTPS, so plain HTTP falls back to the old copy command. */
async function copyLink(link: string, message = 'Link disalin.') {
    try {
        await navigator.clipboard.writeText(link);
    } catch {
        const box = document.createElement('textarea');
        box.value = link;
        document.body.appendChild(box);
        box.select();
        const done = document.execCommand('copy');
        box.remove();

        if (!done) {
            window.prompt('Salin:', link);

            return;
        }
    }

    toast.success(message);
}

/** The 62… form wa.me wants, also for numbers saved before they were normalised. */
function waNumber(number: string) {
    return number
        .replace(/\D/g, '')
        .replace(/^(0062|620|0)/, '62')
        .replace(/^8/, '628');
}

function waUrl(number: string) {
    return `https://wa.me/${waNumber(number)}`;
}

export default function Bookings(props: Props) {
    const { date, bookings, day, config } = props;
    const { errors, flash } = usePage().props as unknown as {
        errors: Record<string, string>;
        flash?: { error?: string };
    };
    const [editing, setEditing] = useState<Booking | 'new' | null>(null);
    const [settings, setSettings] = useState(false);
    const [paying, setPaying] = useState<Booking | null>(null);
    const [checking, setChecking] = useState<Booking | null>(null);
    const [seatingFor, setSeating] = useState<Booking | null>(null);
    const [cancelling, setCancelling] = useState<Booking | null>(null);
    const [cutoff, setCutoff] = useState(day.cutoff_time ?? '');
    const [filter, setFilter] = useState<FilterId>('all');
    const [view, setView] = useState<'guests' | 'tables'>('guests');
    const [layout, setLayout] = useLayout();
    const active = bookings.filter((b) => b.status !== 'cancelled');
    const [query, setQuery] = useState('');
    const shown = (
        filter === 'all' ? bookings : active.filter(FILTERS[filter])
    ).filter((b) =>
        matches(query, [
            b.name,
            b.code,
            waNumber(b.phone),
            b.phone,
            tableNames(props.seating, b.table_ids),
        ]),
    );
    const goTo = (d: string) =>
        d &&
        router.get('/admin/bookings', { date: d }, { preserveState: false });
    const saveDay = (closed: boolean, time: string) =>
        router.post(
            '/admin/booking-days',
            { date, cutoff_time: time || null, closed },
            keep,
        );

    const card = (b: Booking) => (
        <BookingCard
            key={b.id}
            booking={b}
            seating={props.seating}
            onTables={() => setSeating(b)}
            onEdit={() => setEditing(b)}
            onPay={() => setPaying(b)}
            onProof={() => setChecking(b)}
            onCancel={() => setCancelling(b)}
        />
    );

    if (editing) {
        return (
            <Editor
                {...props}
                booking={editing === 'new' ? null : editing}
                onClose={() => setEditing(null)}
            />
        );
    }

    return (
        <>
            <Head title="Booking" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Booking"
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => void copyLink(props.link)}
                            >
                                <Copy /> Salin link
                            </Button>
                            <Button variant="outline" className="h-11" asChild>
                                <Link href="/admin/bookings-report">
                                    <FileSpreadsheet /> Laporan
                                </Link>
                            </Button>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setSettings(true)}
                            >
                                <Settings /> Pengaturan
                            </Button>
                            <Button
                                className="h-11"
                                onClick={() => setEditing('new')}
                            >
                                <Plus /> Booking baru
                            </Button>
                        </div>
                    }
                />
                {(flash?.error || Object.keys(errors).length > 0) && (
                    <p
                        role="alert"
                        className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        {flash?.error ?? Object.values(errors).join(' ')}
                    </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center rounded-xl border bg-card">
                        <button
                            type="button"
                            aria-label="Hari sebelumnya"
                            className="grid size-11 place-items-center rounded-l-xl hover:bg-muted"
                            onClick={() => goTo(shift(date, -1))}
                        >
                            <ChevronLeft className="size-4" />
                        </button>
                        <input
                            type="date"
                            aria-label="Tanggal datang"
                            className="h-11 bg-transparent px-1 text-sm font-medium tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            value={date}
                            onChange={(e) => goTo(e.target.value)}
                        />
                        <button
                            type="button"
                            aria-label="Hari berikutnya"
                            className="grid size-11 place-items-center rounded-r-xl hover:bg-muted"
                            onClick={() => goTo(shift(date, 1))}
                        >
                            <ChevronRight className="size-4" />
                        </button>
                    </div>
                    <label className="flex h-11 items-center gap-2 rounded-xl border bg-card pr-1 pl-3 text-sm">
                        <span className="text-muted-foreground">Tutup</span>
                        <input
                            type="time"
                            className="h-9 bg-transparent font-medium tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            value={cutoff || config.cutoff_time}
                            onChange={(e) => setCutoff(e.target.value)}
                        />
                        {cutoff !== (day.cutoff_time ?? '') && (
                            <Button
                                className="h-9"
                                onClick={() => saveDay(day.closed, cutoff)}
                            >
                                Simpan
                            </Button>
                        )}
                    </label>
                    <label className="flex h-11 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
                        <Switch
                            checked={day.closed}
                            label="Tanggal penuh"
                            onChange={(v: boolean) => saveDay(v, cutoff)}
                        />
                        Penuh
                    </label>
                    <Badge
                        className="ml-auto"
                        variant={config.enabled ? 'success' : 'neutral'}
                    >
                        {config.enabled ? 'Link aktif' : 'Link mati'}
                    </Badge>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {(
                        [
                            ['all', 'Booking', active.length],
                            ['pending', 'Perlu konfirmasi', 0],
                            ['unpaid', 'DP kurang', 0],
                            ['noTable', 'Belum ada meja', 0],
                        ] as const
                    ).map(([id, label]) => {
                        const n =
                            id === 'all'
                                ? active.length
                                : active.filter(FILTERS[id]).length;
                        const warn = id !== 'all' && n > 0;

                        return (
                            <button
                                key={id}
                                type="button"
                                aria-pressed={filter === id}
                                onClick={() => {
                                    setFilter(id);
                                    setView('guests');
                                }}
                                className={`rounded-[14px] border bg-card p-4 text-left transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${filter === id ? 'border-primary/40 bg-primary/[.06] ring-1 ring-primary/20' : ''}`}
                            >
                                <span className="block text-[13px] text-muted-foreground">
                                    {label}
                                </span>
                                <span
                                    className={`block font-display text-2xl font-semibold tabular-nums ${warn ? 'text-warning' : ''}`}
                                >
                                    {n}
                                </span>
                                <span className="block text-xs text-muted-foreground tabular-nums">
                                    {id === 'all'
                                        ? `${active.reduce((t, b) => t + b.pax, 0)} orang · DP ${rupiah(active.reduce((t, b) => t + b.paid, 0))}`
                                        : `dari ${active.length}`}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <div className="lg:hidden">
                    <Tabs
                        value={view}
                        onChange={setView}
                        tabs={[
                            { id: 'guests', label: 'Tamu' },
                            { id: 'tables', label: 'Meja' },
                        ]}
                    />
                </div>
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
                    <div
                        className={`min-w-0 content-start gap-3 lg:grid ${view === 'guests' ? 'grid' : 'hidden'}`}
                    >
                        {bookings.length > 5 && (
                            <SearchBox
                                value={query}
                                onChange={setQuery}
                                placeholder="Cari nama, kode, nomor, atau meja"
                                shown={shown.length}
                                total={bookings.length}
                            />
                        )}
                        {shown.length === 0 && (
                            <p className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
                                {bookings.length === 0
                                    ? `Belum ada booking untuk ${dateId(date)}.`
                                    : 'Tidak ada yang perlu ditangani di sini.'}
                            </p>
                        )}
                        {bookings.length > 0 && (
                            <div className="hidden justify-end md:flex">
                                <Tabs
                                    value={layout}
                                    onChange={setLayout}
                                    tabs={[
                                        { id: 'table', label: 'Tabel' },
                                        { id: 'cards', label: 'Kartu' },
                                    ]}
                                />
                            </div>
                        )}
                        {layout === 'table' && shown.length > 0 && (
                            <div className="hidden min-w-0 md:block">
                                <BookingTable
                                    oneDay
                                    rows={shown.map((b) => ({
                                        key: String(b.id),
                                        date,
                                        name: b.name,
                                        detail: `${b.code} · ${waNumber(b.phone)}`,
                                        kind: 'Ramadhan',
                                        pax: b.pax,
                                        value: b.total,
                                        paid: b.paid,
                                        cancelled: b.status === 'cancelled',
                                        card: card(b),
                                        ...ramadanStatus(b, {
                                            proof: () => setChecking(b),
                                            tables: () => setSeating(b),
                                        }),
                                    }))}
                                />
                            </div>
                        )}
                        <div
                            className={`grid items-start gap-3 2xl:grid-cols-2 ${layout === 'table' ? 'md:hidden' : ''}`}
                        >
                            {shown.map((b) => card(b))}
                        </div>
                    </div>
                    <aside
                        className={`lg:sticky lg:top-4 lg:block ${view === 'tables' ? '' : 'hidden'}`}
                    >
                        <AreaSeats
                            seating={props.seating}
                            className="sm:grid-cols-2 lg:grid-cols-1"
                        />
                    </aside>
                </div>

                {seatingFor && (
                    <TablePicker
                        booking={seatingFor}
                        seating={props.seating}
                        onClose={() => setSeating(null)}
                    />
                )}
                {checking?.proofs[0] && (
                    <ProofModal
                        booking={checking}
                        methods={props.methods}
                        onClose={() => setChecking(null)}
                    />
                )}
                {paying && (
                    <PayModal
                        booking={paying}
                        methods={props.methods}
                        onClose={() => setPaying(null)}
                    />
                )}
                {cancelling && (
                    <CancelModal
                        booking={cancelling}
                        onClose={() => setCancelling(null)}
                    />
                )}
                {settings && (
                    <SettingsModal
                        photos={props.photos}
                        config={config}
                        categories={props.categories}
                        onClose={() => setSettings(false)}
                    />
                )}
            </div>
        </>
    );
}

type FilterId = 'all' | 'pending' | 'unpaid' | 'noTable';

const FILTERS: Record<Exclude<FilterId, 'all'>, (b: Booking) => boolean> = {
    pending: (b) => b.status === 'pending',
    unpaid: (b) => b.paid < b.dp_required,
    noTable: (b) => !b.sent && b.table_ids.length === 0,
};

function shift(date: string, days: number) {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);

    return d.toLocaleDateString('en-CA');
}

/** One booking: who, what is still missing, and the next thing to do about it. */
export function BookingCard({
    booking: b,
    seating,
    onTables,
    onEdit,
    onPay,
    onProof,
    onCancel,
}: {
    booking: Booking;
    seating: Seating;
    onTables: () => void;
    onEdit: () => void;
    onPay: () => void;
    onProof: () => void;
    onCancel: () => void;
}) {
    const cancelled = b.status === 'cancelled';
    const open = !cancelled && !b.sent;
    const short = Math.max(0, b.dp_required - b.paid);
    const part = (n: number) =>
        `${b.total > 0 ? Math.min(100, (n / b.total) * 100) : 0}%`;
    const post = (url: string, data: Record<string, string | null> = {}) =>
        router.post(`/admin/bookings/${b.id}/${url}`, data, keep);

    return (
        <article
            className={`flex flex-col gap-3 rounded-2xl border bg-card p-4 ${cancelled ? 'opacity-60' : ''}`}
        >
            <div className="flex items-start gap-3">
                <span
                    aria-hidden
                    className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted font-display text-lg font-semibold tabular-nums"
                >
                    {b.pax}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{b.name}</p>
                    <p className="text-[13px] text-muted-foreground">
                        {b.pax} orang · {b.code} · {waNumber(b.phone)}
                        {b.instagram && ` · @${b.instagram}`}
                        {b.source === 'staff' && ' · input tim'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                        <Button asChild variant="outline" className="h-11">
                            <a
                                href={waUrl(b.phone)}
                                target="_blank"
                                rel="noreferrer"
                            >
                                Chat WhatsApp
                            </a>
                        </Button>
                    </div>
                </div>
                <Badge
                    variant={
                        cancelled
                            ? 'destructive'
                            : b.sent || b.status === 'confirmed'
                              ? 'success'
                              : 'warning'
                    }
                >
                    {cancelled
                        ? 'Batal'
                        : b.sent
                          ? `Diproses ${b.order}`
                          : b.status === 'confirmed'
                            ? 'Terkonfirmasi'
                            : 'Menunggu'}
                </Badge>
                {open && (
                    <RowMenu
                        label={`Aksi ${b.name}`}
                        items={[
                            { label: 'Ubah data dan menu', onSelect: onEdit },
                            {
                                label: 'Batalkan booking',
                                destructive: true,
                                onSelect: onCancel,
                            },
                        ]}
                    />
                )}
            </div>

            <OrderLines lines={b.lines} />
            {b.note && (
                <p className="rounded-xl bg-muted px-3 py-2 text-sm">
                    {b.note}
                </p>
            )}

            {cancelled ? (
                <p className="text-sm text-muted-foreground">
                    {b.dp_outcome === 'returned'
                        ? 'DP dikembalikan. '
                        : b.dp_outcome === 'forfeited'
                          ? 'DP hangus. '
                          : ''}
                    {b.cancel_reason}
                </p>
            ) : (
                <div className="mt-auto grid gap-3 border-t pt-3">
                    <div className="grid gap-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm tabular-nums">
                            <span>
                                <b>{rupiah(b.paid)}</b>
                                <span className="text-muted-foreground">
                                    {' '}
                                    / {rupiah(b.total)}
                                </span>
                            </span>
                            <span
                                className={
                                    short > 0
                                        ? 'font-semibold text-warning'
                                        : 'text-success'
                                }
                            >
                                {short > 0
                                    ? `DP kurang ${rupiah(short)}`
                                    : b.paid >= b.total
                                      ? 'Lunas'
                                      : 'DP cukup'}
                            </span>
                        </div>
                        {/* paid against the total; the notch is the minimum down payment */}
                        <div
                            aria-hidden
                            className="relative h-1.5 rounded-full bg-muted"
                        >
                            <div
                                className="h-full rounded-full bg-success"
                                style={{ width: part(b.paid) }}
                            />
                            <span
                                className="absolute -top-0.5 h-2.5 w-0.5 bg-foreground/50"
                                style={{ left: part(b.dp_required) }}
                            />
                        </div>
                    </div>
                    {open && (
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                variant="outline"
                                className={`h-11 ${b.table_ids.length === 0 ? 'border-warning/50 bg-warning-soft text-warning hover:bg-warning-soft hover:text-warning' : ''}`}
                                onClick={onTables}
                            >
                                {b.table_ids.length
                                    ? `Meja ${tableNames(seating, b.table_ids, 4)}`
                                    : 'Atur meja'}
                            </Button>
                            {b.proofs.length > 0 && (
                                <Button className="h-11" onClick={onProof}>
                                    Cek bukti transfer{' '}
                                    {rupiah(b.proofs[0].amount)}
                                </Button>
                            )}
                            {b.proofs.length === 0 && (
                                <Button
                                    variant="outline"
                                    className="h-11 sm:ml-auto"
                                    onClick={onPay}
                                >
                                    Catat bayar
                                </Button>
                            )}
                            {b.status === 'pending' ? (
                                <Button
                                    className="h-11"
                                    onClick={() => post('confirm')}
                                >
                                    Konfirmasi
                                </Button>
                            ) : (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    disabled={b.table_ids.length === 0}
                                    onClick={() => post('send')}
                                >
                                    Proses pesanan
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </article>
    );
}

export function PayModal({
    booking,
    methods,
    onClose,
}: {
    booking: Booking;
    methods: Props['methods'];
    onClose: () => void;
}) {
    const [amount, setAmount] = useState<number | ''>(
        Math.max(0, booking.dp_required - booking.paid) || '',
    );
    const [method, setMethod] = useState(String(methods[0]?.id ?? ''));

    return (
        <Modal open onClose={onClose} title={`Pembayaran ${booking.name}`}>
            <div className="grid gap-3">
                <p className="text-sm text-muted-foreground">
                    Catat hanya uang yang sudah diterima. Tunai masuk laci kas
                    shift yang sedang buka.
                </p>
                <Field label="Jumlah">
                    <MoneyInput value={amount} onChange={setAmount} />
                </Field>
                <Field label="Metode pembayaran">
                    <Select
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                    >
                        {methods.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Button
                    className="h-12"
                    disabled={!amount || !method}
                    onClick={() =>
                        router.post(
                            `/admin/bookings/${booking.id}/payments`,
                            { amount, payment_method_id: method },
                            { ...keep, onSuccess: onClose },
                        )
                    }
                >
                    Simpan pembayaran
                </Button>
            </div>
        </Modal>
    );
}

export function ProofModal({
    booking,
    methods,
    onClose,
}: {
    booking: Booking;
    methods: Props['methods'];
    onClose: () => void;
}) {
    const proof = booking.proofs[0];
    const url = `/admin/bookings/${booking.id}/proof/${proof.id}`;
    const [amount, setAmount] = useState<number | ''>(proof.amount);
    const [method, setMethod] = useState(
        String(
            (methods.find((m) => m.type !== 'cash') ?? methods[0])?.id ?? '',
        ),
    );
    const review = (accept: boolean) =>
        router.post(
            url,
            accept ? { accept, amount, payment_method_id: method } : { accept },
            { ...keep, onSuccess: onClose },
        );

    return (
        <Modal open onClose={onClose} title={`Bukti transfer ${booking.name}`}>
            <div className="grid gap-3">
                <a href={url} target="_blank" rel="noreferrer">
                    <img
                        src={url}
                        alt={`Bukti transfer ${booking.name}`}
                        className="max-h-80 w-full rounded-lg border object-contain"
                    />
                </a>
                <p className="text-sm text-muted-foreground">
                    Ditulis customer {rupiah(proof.amount)}. DP minimal{' '}
                    {rupiah(booking.dp_required)}. Cek mutasi rekening dulu.
                </p>
                <Field label="Jumlah yang masuk">
                    <MoneyInput value={amount} onChange={setAmount} />
                </Field>
                <Field label="Metode pembayaran">
                    <Select
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                    >
                        {methods.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Button
                    className="h-12"
                    disabled={!amount || !method}
                    onClick={() => review(true)}
                >
                    Terima pembayaran
                </Button>
                <Button
                    variant="outline"
                    className="h-11"
                    onClick={() => review(false)}
                >
                    Tolak bukti
                </Button>
            </div>
        </Modal>
    );
}

export function CancelModal({
    booking,
    onClose,
}: {
    booking: Booking;
    onClose: () => void;
}) {
    const [reason, setReason] = useState('');
    const cancel = (returnDeposit: boolean) =>
        router.post(
            `/admin/bookings/${booking.id}/cancel`,
            { return_deposit: returnDeposit, reason: reason || null },
            { ...keep, onSuccess: onClose },
        );

    return (
        <Modal open onClose={onClose} title={`Batalkan ${booking.name}?`}>
            <div className="grid gap-3">
                <Field label="Alasan (opsional)">
                    <Input
                        value={reason}
                        maxLength={200}
                        onChange={(e) => setReason(e.target.value)}
                    />
                </Field>
                {booking.paid > 0 ? (
                    <>
                        <p className="text-sm">
                            Uang masuk {rupiah(booking.paid)}. Pilih nasib DP.
                        </p>
                        <Button className="h-12" onClick={() => cancel(true)}>
                            Batalkan dan kembalikan DP
                        </Button>
                        <Button
                            className="h-12"
                            variant="destructive"
                            onClick={() => cancel(false)}
                        >
                            Batalkan, DP hangus
                        </Button>
                        <p className="text-xs text-muted-foreground">
                            Tunai diambil dari laci kas shift yang sedang buka.
                            Selain tunai, transfer uangnya secara manual.
                        </p>
                    </>
                ) : (
                    <Button
                        className="h-12"
                        variant="destructive"
                        onClick={() => cancel(false)}
                    >
                        Batalkan booking
                    </Button>
                )}
            </div>
        </Modal>
    );
}

function SettingsModal({
    photos,
    config,
    categories,
    onClose,
}: {
    photos: { path: string; url: string }[];
    config: Config;
    categories: Props['categories'];
    onClose: () => void;
}) {
    const [form, setForm] = useState(config);
    const set = <K extends keyof Config>(key: K, value: Config[K]) =>
        setForm((f) => ({ ...f, [key]: value }));
    const toggle = (
        key: 'package_categories' | 'addon_categories',
        id: number,
    ) =>
        set(
            key,
            form[key].includes(id)
                ? form[key].filter((x) => x !== id)
                : [...form[key], id],
        );

    return (
        <Modal open onClose={onClose} title="Pengaturan booking">
            <div className="grid gap-4">
                <Field
                    label="Judul halaman"
                    hint="Kosongkan untuk memakai Booking bukber di nama toko."
                >
                    <Input
                        value={form.headline}
                        maxLength={80}
                        onChange={(e) => set('headline', e.target.value)}
                    />
                </Field>
                <Field
                    label="Foto suasana"
                    hint="Tampil di awal halaman booking. Paling banyak 8, foto landscape."
                >
                    <Input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => {
                            const files = Array.from(e.target.files ?? []);
                            e.target.value = '';

                            if (files.length) {
                                router.post(
                                    '/admin/bookings/photos',
                                    { photos: files },
                                    {
                                        forceFormData: true,
                                        preserveScroll: true,
                                        preserveState: true,
                                        onError: (errors) =>
                                            toast.error(
                                                Object.values(errors)[0],
                                            ),
                                    },
                                );
                            }
                        }}
                    />
                </Field>
                {photos.length > 0 && (
                    <ul className="grid grid-cols-4 gap-2">
                        {photos.map((p, i) => (
                            <li key={p.path} className="grid gap-1">
                                <img
                                    src={p.url}
                                    alt={`Foto suasana ${i + 1}`}
                                    className="aspect-square w-full rounded-lg object-cover"
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11"
                                    aria-label={`Hapus foto suasana ${i + 1}`}
                                    onClick={() =>
                                        router.delete(
                                            '/admin/bookings/photos',
                                            {
                                                data: { path: p.path },
                                                preserveScroll: true,
                                                preserveState: true,
                                            },
                                        )
                                    }
                                >
                                    Hapus
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
                <label className="flex items-center gap-3 text-sm font-semibold">
                    <Switch
                        label="Buka halaman booking publik"
                        checked={form.enabled}
                        onChange={(v: boolean) => set('enabled', v)}
                    />
                    Buka halaman booking publik
                </label>
                <label className="flex items-center gap-3 text-sm font-semibold">
                    <Switch
                        label="Wajib 1 orang 1 paket"
                        checked={form.strict_package}
                        onChange={(v: boolean) => set('strict_package', v)}
                    />
                    <span>
                        Wajib 1 orang 1 paket
                        <span className="block font-normal text-muted-foreground">
                            Mati: customer hanya diperingatkan. Tim tetap bebas.
                        </span>
                    </span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Mulai tanggal">
                        <Input
                            type="date"
                            value={form.start_date ?? ''}
                            onChange={(e) =>
                                set('start_date', e.target.value || null)
                            }
                        />
                    </Field>
                    <Field label="Sampai tanggal">
                        <Input
                            type="date"
                            value={form.end_date ?? ''}
                            onChange={(e) =>
                                set('end_date', e.target.value || null)
                            }
                        />
                    </Field>
                    <Field label="Jam tutup booking">
                        <Input
                            type="time"
                            value={form.cutoff_time}
                            onChange={(e) => set('cutoff_time', e.target.value)}
                        />
                    </Field>
                    <Field label="Jam proses otomatis">
                        <Input
                            type="time"
                            value={form.print_time}
                            onChange={(e) => set('print_time', e.target.value)}
                        />
                    </Field>
                    <Field label="DP minimal (%)">
                        <Input
                            inputMode="numeric"
                            value={String(form.dp_percent)}
                            onChange={(e) =>
                                set(
                                    'dp_percent',
                                    Math.min(
                                        100,
                                        Number(
                                            e.target.value.replace(/\D/g, ''),
                                        ),
                                    ),
                                )
                            }
                        />
                    </Field>
                </div>
                {(
                    [
                        ['package_categories', 'Kategori paket (wajib ada)'],
                        ['addon_categories', 'Kategori tambahan (snack)'],
                    ] as const
                ).map(([key, label]) => (
                    <fieldset key={key} className="grid gap-2">
                        <legend className="mb-1 text-sm font-semibold">
                            {label}
                        </legend>
                        <div className="flex flex-wrap gap-2">
                            {categories.map((c) => (
                                <button
                                    key={c.id}
                                    type="button"
                                    aria-pressed={form[key].includes(c.id)}
                                    onClick={() => toggle(key, c.id)}
                                    className={`h-10 rounded-xl border px-3 text-sm ${form[key].includes(c.id) ? 'border-primary/40 bg-primary/10 font-semibold text-primary' : ''}`}
                                >
                                    {c.name}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                ))}
                <Field label="Ketentuan (satu per baris)">
                    <TextArea
                        rows={8}
                        value={form.rules}
                        onChange={(e) => set('rules', e.target.value)}
                    />
                </Field>
                <Field label="Info rekening transfer">
                    <TextArea
                        value={form.transfer_info}
                        onChange={(e) => set('transfer_info', e.target.value)}
                    />
                </Field>
                <Button
                    className="h-12"
                    onClick={() =>
                        router.post('/admin/booking-settings', form, {
                            ...keep,
                            onSuccess: onClose,
                        })
                    }
                >
                    Simpan pengaturan
                </Button>
            </div>
        </Modal>
    );
}

/** The team's form: same menu picker as guests, no closing time or package rule. */
export function Editor({
    booking,
    date,
    menu,
    areas,
    onClose,
    switcher,
}: Pick<Props, 'date' | 'menu' | 'areas'> & {
    booking: Booking | null;
    onClose: () => void;
    switcher?: ReactNode;
}) {
    const { flash } = usePage().props as { flash?: { error?: string } };
    const [form, setForm] = useState({
        name: booking?.name ?? '',
        phone: booking?.phone ?? '',
        instagram: booking?.instagram ?? '',
        date,
        pax: String(booking?.pax ?? ''),
        area_choice_1: String(booking?.area_choice_1 ?? ''),
        area_choice_2: String(booking?.area_choice_2 ?? ''),
        note: booking?.note ?? '',
    });
    const [items, setItems] = useState(() =>
        (booking?.lines ?? []).map((l, i) => ({
            key: `saved-${i}`,
            request: l.request,
            name: [l.name, ...l.options].join(' · '),
        })),
    );
    const [picking, setPicking] = useState<Product | null>(null);
    const [busy, setBusy] = useState(false);
    const set = (key: keyof typeof form, value: string) =>
        setForm((f) => ({ ...f, [key]: value }));

    const add = (line: Line) => {
        setItems((all) => [
            ...all,
            {
                key: line.key,
                request: {
                    product_id: line.product.id,
                    variant_id: line.variantId,
                    modifier_ids: line.modifierIds,
                    parts: line.parts,
                    qty: line.qty,
                    note: line.note || null,
                },
                name: line.label,
            },
        ]);
        setPicking(null);
    };

    const save = () => {
        const data = {
            ...form,
            pax: Number(form.pax),
            area_choice_1: form.area_choice_1 || null,
            area_choice_2: form.area_choice_2 || null,
            instagram: form.instagram || null,
            note: form.note || null,
            items: items.map((i) => i.request),
        } as never;
        const options = {
            preserveScroll: true,
            // stay on the form (with the reason shown) when the save is refused
            preserveState: true,
            onStart: () => setBusy(true),
            onFinish: () => setBusy(false),
            onSuccess: (page: { props: unknown }) => {
                if (
                    !(page.props as { flash?: { error?: string } }).flash?.error
                ) {
                    onClose();
                }
            },
        };

        if (booking) {
            router.put(`/admin/bookings/${booking.id}`, data, options);
        } else {
            router.post('/admin/bookings', data, options);
        }
    };

    return (
        <>
            <Head title="Booking" />
            <div className="mx-auto grid w-full max-w-[680px] gap-5 p-4 md:p-6 lg:max-w-[1200px]">
                <PageHeader
                    title={booking ? `Ubah ${booking.code}` : 'Booking baru'}
                    actions={
                        <Button
                            variant="outline"
                            className="h-11"
                            onClick={onClose}
                        >
                            <ArrowLeft /> Kembali
                        </Button>
                    }
                />
                {switcher}
                {flash?.error && (
                    <p
                        role="alert"
                        className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        {flash.error}
                    </p>
                )}
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-wrap content-start items-start gap-3 rounded-2xl border bg-card p-4">
                        <div className="min-w-0 flex-1 basis-52">
                            <Field label="Nama">
                                <Input
                                    value={form.name}
                                    onChange={(e) =>
                                        set('name', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                        <div className="w-44">
                            <Field label="Nomor WhatsApp">
                                <Input
                                    type="tel"
                                    value={form.phone}
                                    onChange={(e) =>
                                        set('phone', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                        <div className="w-44">
                            <Field label="Instagram (opsional)">
                                <Input
                                    value={form.instagram}
                                    maxLength={60}
                                    onChange={(e) =>
                                        set('instagram', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                        <div className="flex w-full flex-wrap items-start gap-3">
                            <div className="w-40">
                                <Field label="Tanggal">
                                    <Input
                                        type="date"
                                        value={form.date}
                                        onChange={(e) =>
                                            set('date', e.target.value)
                                        }
                                    />
                                </Field>
                            </div>
                            <div className="w-20">
                                <Field label="Orang">
                                    <Input
                                        inputMode="numeric"
                                        value={form.pax}
                                        onChange={(e) =>
                                            set(
                                                'pax',
                                                e.target.value.replace(
                                                    /\D/g,
                                                    '',
                                                ),
                                            )
                                        }
                                    />
                                </Field>
                            </div>
                            {(['area_choice_1', 'area_choice_2'] as const).map(
                                (key, i) => (
                                    <div key={key} className="w-36">
                                        <Field label={`Area pilihan ${i + 1}`}>
                                            <Select
                                                value={form[key]}
                                                onChange={(e) =>
                                                    set(key, e.target.value)
                                                }
                                            >
                                                <option value="">Bebas</option>
                                                {areas.map((a) => (
                                                    <option
                                                        key={a.id}
                                                        value={a.id}
                                                    >
                                                        {a.name}
                                                    </option>
                                                ))}
                                            </Select>
                                        </Field>
                                    </div>
                                ),
                            )}
                        </div>
                        <div className="w-full">
                            <Field label="Catatan">
                                <TextArea
                                    value={form.note}
                                    onChange={(e) =>
                                        set('note', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                    </div>
                    <div className="grid content-start gap-3 rounded-2xl border bg-card p-4">
                        <p className="font-semibold">Pesanan</p>
                        {items.map((i) => (
                            <div
                                key={i.key}
                                className="flex items-center justify-between gap-2 text-sm"
                            >
                                <span className="flex min-w-0 items-center gap-2">
                                    <QtyInput
                                        label={`Jumlah ${i.name}`}
                                        value={i.request.qty}
                                        onChange={(qty) =>
                                            setItems((all) =>
                                                all.map((x) =>
                                                    x.key === i.key
                                                        ? {
                                                              ...x,
                                                              request: {
                                                                  ...x.request,
                                                                  qty,
                                                              },
                                                          }
                                                        : x,
                                                ),
                                            )
                                        }
                                    />
                                    {i.name}
                                </span>
                                <Button
                                    variant="outline"
                                    className="h-10"
                                    onClick={() =>
                                        setItems((all) =>
                                            all.filter((x) => x.key !== i.key),
                                        )
                                    }
                                >
                                    Hapus
                                </Button>
                            </div>
                        ))}
                        <Button
                            className="h-12"
                            disabled={
                                busy ||
                                !items.length ||
                                !form.name ||
                                !form.phone ||
                                !Number(form.pax)
                            }
                            onClick={save}
                        >
                            Simpan booking
                        </Button>
                        {menu.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                Pilih dulu kategori paket di Pengaturan.
                            </p>
                        )}
                        {menu.map((c) => (
                            <div
                                key={c.id}
                                className="grid gap-2 border-t pt-3"
                            >
                                <p className="text-sm font-semibold">
                                    {c.name}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    {c.products.map((p) => (
                                        <Button
                                            key={p.id}
                                            variant="outline"
                                            className="h-11"
                                            onClick={() => setPicking(p)}
                                        >
                                            {p.name} · {rupiah(p.price)}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
                {picking && (
                    <Picker
                        product={picking}
                        maxQty={999}
                        onClose={() => setPicking(null)}
                        onAdd={add}
                    />
                )}
            </div>
        </>
    );
}
