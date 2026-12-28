import { QtyInput } from '@/components/pos/qty-input';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Picker } from '@/pages/qr/menu';
import type { Line } from '@/pages/qr/menu';
import type { Category, Product } from '@/types/pos';

type Request = {
    product_id: number;
    variant_id?: number | null;
    modifier_ids?: number[];
    parts?: Line['parts'];
    qty: number;
    note?: string | null;
};
type Item = {
    key: string;
    request: Request;
    name: string;
    detail: string;
    total: number;
};
type Saved = {
    token: string;
    code: string;
    status: 'pending' | 'confirmed' | 'cancelled';
    date: string;
    name: string;
    phone: string;
    instagram: string | null;
    pax: number;
    area_choice_1: number | null;
    area_choice_2: number | null;
    note: string | null;
    total: number;
    dp_required: number;
    paid: number;
    proofs: { amount: number; rejected: boolean }[];
    editable: boolean;
    lines: {
        request: Request;
        name: string;
        qty: number;
        total: number;
        options: string[];
        note: string | null;
    }[];
    qris: { id: string; qr: string; amount: number } | null;
};
type Props = {
    outlet: { name: string; logo: string | null; whatsapp: string | null };
    enabled: boolean;
    date: string;
    min: string;
    max: string | null;
    closed: string | null;
    cutoff: string;
    rules: string[];
    menu: Category[];
    packages: number[];
    strict: boolean;
    areas: {
        id: number;
        name: string;
        note: string | null;
        photo: string | null;
    }[];
    dp: { percent: number; cheapest: number };
    transfer: string;
    needsProof: boolean;
    online: boolean;
    booking: Saved | null;
    photos: string[];
    headline: string;
};

type Quote = {
    subtotal: number;
    charges: { name: string; amount: number; inclusive: boolean }[];
    rounding: number;
    total: number;
    dp: number;
    cheapest: number;
    floor: number;
};

const rp = (n: number) => `Rp${Math.trunc(n).toLocaleString('id-ID')}`;
const day = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
    });
const xsrf = () =>
    decodeURIComponent(
        document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
    );
const STATUS = {
    pending: ['Menunggu konfirmasi tim', 'bg-[#FFF4DB] text-[#8A5A00]'],
    confirmed: ['Terkonfirmasi', 'bg-[#E4F5E9] text-[#1B6B36]'],
    cancelled: ['Dibatalkan', 'bg-[#FDECEA] text-[#B42318]'],
} as const;

const field =
    'h-12 w-full rounded-xl border border-[#CDD0CB] bg-white px-3.5 text-base outline-none focus:border-[#1F3D2F]';
const stepper =
    'grid size-12 shrink-0 place-items-center rounded-full border border-[#CDD0CB] bg-white text-xl text-[#1F3D2F] hover:bg-[#F3F4F2] disabled:opacity-40';
const primary =
    'flex h-13 min-h-13 w-full items-center justify-center rounded-2xl bg-[#1F3D2F] px-4 text-[15px] font-bold text-white transition-colors hover:bg-[#17301F] disabled:opacity-50';

function waUrl(number: string, text: string) {
    const digits = number.replace(/\D/g, '').replace(/^0/, '62');

    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
    return (
        <section className="grid gap-3 rounded-2xl border border-[#ECEDEA] bg-white p-4">
            {title && (
                <h2 className="font-sans text-[15px] font-bold">{title}</h2>
            )}
            {children}
        </section>
    );
}

function Label({ text, children }: { text: string; children: ReactNode }) {
    return (
        <label className="grid gap-1.5 text-[13px] font-semibold text-[#2E312F]">
            {text}
            {children}
        </label>
    );
}

export default function BookingForm(props: Props) {
    const { booking, outlet } = props;
    const [editing, setEditing] = useState(!booking);

    return (
        <div className="qr-cust min-h-dvh bg-white font-sans text-[#181A19] antialiased">
            <Head title={`Booking · ${outlet.name}`} />
            <main className="mx-auto grid max-w-xl gap-3 px-4 py-4">
                <Flash />
                {(booking && !editing) || (!props.enabled && !booking) ? (
                    <Masthead outlet={outlet} />
                ) : null}
                {!props.enabled && !booking ? (
                    <Card>
                        <p className="text-sm">Booking belum dibuka.</p>
                    </Card>
                ) : booking && !editing ? (
                    <Status {...props} onEdit={() => setEditing(true)} />
                ) : (
                    <Form {...props} onDone={() => setEditing(false)} />
                )}
            </main>
        </div>
    );
}

function Masthead({ outlet }: { outlet: Props['outlet'] }) {
    return (
        <header className="flex items-center gap-3">
            {outlet.logo && (
                <img
                    src={outlet.logo}
                    alt=""
                    width={40}
                    height={40}
                    className="size-10 rounded-xl object-cover"
                />
            )}
            <div>
                <p className="text-base font-bold">{outlet.name}</p>
                <p className="text-[13px] text-[#5C605D]">
                    Booking tempat dan menu
                </p>
            </div>
        </header>
    );
}

function Flash() {
    const { flash } = usePage().props as {
        flash?: { success?: string; error?: string };
    };

    if (flash?.error) {
        return (
            <p
                role="alert"
                className="rounded-xl bg-[#FDECEA] px-4 py-3 text-sm font-semibold text-[#B42318]"
            >
                {flash.error}
            </p>
        );
    }

    return flash?.success ? (
        <p
            role="status"
            className="rounded-xl bg-[#E4F5E9] px-4 py-3 text-sm font-semibold text-[#1B6B36]"
        >
            {flash.success}
        </p>
    ) : null;
}

function Status({
    booking,
    outlet,
    areas,
    transfer,
    online,
    rules,
    onEdit,
}: Props & { onEdit: () => void }) {
    const b = booking as Saved;
    const [busy, setBusy] = useState(false);
    const [label, tone] = STATUS[b.status];
    const due = Math.max(0, b.dp_required - b.paid);
    const rest = Math.max(0, b.total - b.paid);
    // one dark button per screen: while something is still to be paid, that is it
    const toPay =
        b.status !== 'cancelled' &&
        rest > 0 &&
        (online || !b.proofs.some((p) => !p.rejected));
    const url = `${window.location.origin}/booking/${b.token}`;
    const message = [
        `Halo ${outlet.name}, saya sudah booking.`,
        `Kode: ${b.code}`,
        `Nama: ${b.name}`,
        `Tanggal: ${day(b.date)}`,
        `Jumlah: ${b.pax} orang`,
        `Total: ${rp(b.total)} (DP minimal ${rp(b.dp_required)})`,
        url,
    ].join('\n');

    // a QRIS waiting for payment: look every few seconds, reload once it is paid or gone
    useEffect(() => {
        if (!b.qris) {
            return;
        }

        const timer = setInterval(async () => {
            const res = await fetch(`/booking/${b.token}/pay/${b.qris!.id}`, {
                headers: { Accept: 'application/json' },
            }).then((r) => (r.ok ? r.json() : null));

            if (res && res.status !== 'pending') {
                router.reload();
            }
        }, 4000);

        return () => clearInterval(timer);
    }, [b.token, b.qris]);

    const pay = (full: boolean) =>
        router.post(
            `/booking/${b.token}/pay`,
            { full },
            {
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
            },
        );

    return (
        <>
            <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p className="text-[13px] text-[#5C605D]">
                            Kode booking
                        </p>
                        <p className="text-xl font-bold tracking-wide whitespace-nowrap">
                            {b.code}
                        </p>
                    </div>
                    <span
                        className={`rounded-full px-3 py-1 text-[13px] font-bold ${tone}`}
                    >
                        {label}
                    </span>
                </div>
                <p className="text-sm">
                    {b.name} · {b.pax} orang · {day(b.date)}
                </p>
                <p className="text-[13px] text-[#5C605D]">
                    Pilihan area:{' '}
                    {[b.area_choice_1, b.area_choice_2]
                        .map((id) => areas.find((a) => a.id === id)?.name)
                        .filter(Boolean)
                        .join(', ') || 'bebas'}
                    . Simpan halaman ini sebagai bukti booking.
                </p>
                {outlet.whatsapp && (
                    <a
                        href={waUrl(outlet.whatsapp, message)}
                        target="_blank"
                        rel="noreferrer"
                        className={
                            toPay
                                ? 'flex h-12 items-center justify-center rounded-[14px] border border-[#CDD0CB] px-4 text-[15px] font-bold'
                                : primary
                        }
                    >
                        Kirim konfirmasi ke WhatsApp
                    </a>
                )}
            </Card>

            {b.status !== 'cancelled' && rest > 0 && (
                <Card title={due > 0 ? 'Bayar DP' : 'Lunasi (opsional)'}>
                    {b.qris ? (
                        <div className="grid justify-items-center gap-2 text-center">
                            <img
                                src={b.qris.qr}
                                alt={`Kode QRIS untuk ${rp(b.qris.amount)}`}
                                width={256}
                                height={256}
                                className="size-64"
                            />
                            <p className="text-lg font-bold">
                                {rp(b.qris.amount)}
                            </p>
                            <p className="text-[13px] text-[#5C605D]">
                                Scan dengan e-wallet atau mobile banking. Status
                                terisi otomatis.
                            </p>
                        </div>
                    ) : online ? (
                        <>
                            {due > 0 && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => pay(false)}
                                    className={primary}
                                >
                                    Bayar DP {rp(due)} (QRIS)
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => pay(true)}
                                className="h-12 rounded-[14px] border border-[#CDD0CB] bg-white text-[15px] font-bold disabled:opacity-50"
                            >
                                Bayar lunas {rp(rest)}
                            </button>
                        </>
                    ) : (
                        <ProofUpload
                            token={b.token}
                            due={due}
                            rest={rest}
                            transfer={transfer}
                            proofs={b.proofs}
                        />
                    )}
                </Card>
            )}
            <Card title="Pesanan">
                <ul className="grid gap-2 text-sm">
                    {b.lines.map((l, i) => (
                        <li key={i} className="flex justify-between gap-3">
                            <span>
                                <b>{l.qty}×</b> {l.name}
                                {(l.options.length > 0 || l.note) && (
                                    <span className="block text-[13px] text-[#5C605D]">
                                        {[...l.options, l.note]
                                            .filter(Boolean)
                                            .join(', ')}
                                    </span>
                                )}
                            </span>
                            <span className="tabular-nums">{rp(l.total)}</span>
                        </li>
                    ))}
                </ul>
                <dl className="grid gap-1 border-t border-[#ECEDEA] pt-3 text-sm">
                    <Row k="Total (termasuk pajak)" v={rp(b.total)} />
                    <Row k="DP minimal" v={rp(b.dp_required)} />
                    <Row k="Sudah dibayar" v={rp(b.paid)} />
                    <Row k="Sisa di kasir" v={rp(rest)} />
                </dl>
                {b.editable && (
                    <button
                        type="button"
                        onClick={onEdit}
                        className="h-12 rounded-[14px] border border-[#CDD0CB] bg-white text-[15px] font-bold"
                    >
                        Ubah menu atau jumlah orang
                    </button>
                )}
            </Card>

            <Rules rules={rules} />
        </>
    );
}

/** How much was sent, and a photo of the slip. */
function ProofFields({
    dp,
    total,
    amount,
    onAmount,
    onFile,
}: {
    dp: number;
    total: number;
    amount: string;
    onAmount: (v: string) => void;
    onFile: (f: File | null) => void;
}) {
    const sent = Number(amount) || 0;

    return (
        <>
            <div className="grid grid-cols-2 gap-2">
                {[['DP minimal', dp] as const, ['Lunas', total] as const].map(
                    ([text, value]) => (
                        <button
                            key={text}
                            type="button"
                            disabled={value <= 0}
                            aria-pressed={sent === value && value > 0}
                            onClick={() => onAmount(String(value))}
                            className={`min-h-14 rounded-xl border px-3 py-2 text-left disabled:opacity-40 ${sent === value && value > 0 ? 'border-[#1F3D2F] bg-[#E8EFEA]' : 'border-[#CDD0CB]'}`}
                        >
                            <span className="block text-[13px] text-[#5C605D]">
                                {text}
                            </span>
                            <span className="block font-bold tabular-nums">
                                {rp(value)}
                            </span>
                        </button>
                    ),
                )}
            </div>
            <Label text="Nominal yang ditransfer">
                <input
                    className={`${field} font-bold tabular-nums`}
                    inputMode="numeric"
                    value={amount ? rp(sent) : ''}
                    placeholder="Rp0"
                    onChange={(e) =>
                        onAmount(e.target.value.replace(/\D/g, ''))
                    }
                />
            </Label>
            {sent > 0 && sent < dp && (
                <p role="status" className="text-[13px] text-[#8A5A00]">
                    Kurang {rp(dp - sent)} dari DP minimal. Tim kami akan
                    menghubungi Anda.
                </p>
            )}
            <Label text="Foto bukti transfer">
                <input
                    type="file"
                    accept="image/*"
                    className={`${field} py-2.5`}
                    onChange={(e) => onFile(e.target.files?.[0] ?? null)}
                />
            </Label>
        </>
    );
}

function TransferAccount({ transfer }: { transfer: string }) {
    return (
        <p className="rounded-xl bg-[#F3F4F2] px-3.5 py-3 text-sm whitespace-pre-line">
            {transfer ||
                'Rekening belum tersedia. Hubungi tim kami lewat WhatsApp.'}
        </p>
    );
}

function ProofNotes({ proofs }: { proofs: Saved['proofs'] }) {
    return (
        <>
            {proofs.map((p, i) => (
                <p
                    key={i}
                    className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold ${p.rejected ? 'bg-[#FDECEA] text-[#B42318]' : 'bg-[#FFF4DB] text-[#8A5A00]'}`}
                >
                    Bukti {rp(p.amount)}{' '}
                    {p.rejected
                        ? 'ditolak. Kirim ulang atau hubungi kami.'
                        : 'menunggu dicek tim kami.'}
                </p>
            ))}
        </>
    );
}

function ProofUpload({
    token,
    due,
    rest,
    transfer,
    proofs,
}: {
    token: string;
    due: number;
    rest: number;
    transfer: string;
    proofs: Saved['proofs'];
}) {
    const [amount, setAmount] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    // a slip already waiting: the form stays out of the way unless asked for
    const [again, setAgain] = useState(false);

    if (proofs.some((p) => !p.rejected) && !again) {
        return (
            <>
                <ProofNotes proofs={proofs} />
                <button
                    type="button"
                    onClick={() => setAgain(true)}
                    className="min-h-11 text-sm font-semibold text-[#1F3D2F] underline underline-offset-2"
                >
                    Kirim bukti transfer lain
                </button>
            </>
        );
    }

    return (
        <>
            <ProofNotes proofs={proofs} />
            <TransferAccount transfer={transfer} />
            <ProofFields
                dp={due}
                total={rest}
                amount={amount}
                onAmount={setAmount}
                onFile={setFile}
            />
            {error && (
                <p role="alert" className="text-sm text-[#B42318]">
                    {error}
                </p>
            )}
            <button
                type="button"
                className={primary}
                disabled={busy || !file || !Number(amount)}
                onClick={() =>
                    router.post(
                        `/booking/${token}/proof`,
                        { proof: file, transfer_amount: Number(amount) },
                        {
                            forceFormData: true,
                            preserveScroll: true,
                            onStart: () => setBusy(true),
                            onFinish: () => setBusy(false),
                            onError: (e) => setError(Object.values(e)[0]),
                            onSuccess: () => {
                                setAgain(false);
                                setFile(null);
                                setAmount('');
                                setError('');
                            },
                        },
                    )
                }
            >
                {busy ? 'Mengirim…' : 'Kirim bukti transfer'}
            </button>
        </>
    );
}

function Row({ k, v }: { k: string; v: string }) {
    return (
        <div className="flex justify-between gap-3">
            <dt className="text-[#5C605D]">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
        </div>
    );
}

function Rules({ rules }: { rules: string[] }) {
    return (
        <Card title="Ketentuan booking">
            <ul className="grid list-disc gap-1.5 pl-5 text-sm text-[#2E312F]">
                {rules.map((r) => (
                    <li key={r}>{r}</li>
                ))}
            </ul>
        </Card>
    );
}

/** Tap one area for the first choice, another for the backup. Tapping a chosen one takes it off. */
function AreaPicker({
    areas,
    first,
    second,
    onChange,
}: {
    areas: Props['areas'];
    first: string;
    second: string;
    onChange: (first: string, second: string) => void;
}) {
    const [zoom, setZoom] = useState<Props['areas'][number] | null>(null);
    const tap = (id: string) => {
        if (id === first) {
            onChange(second, '');
        } else if (id === second) {
            onChange(first, '');
        } else if (!first) {
            onChange(id, second);
        } else {
            onChange(first, id);
        }
    };

    useEffect(() => {
        if (!zoom) {
            return;
        }

        const close = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null);
        window.addEventListener('keydown', close);

        return () => window.removeEventListener('keydown', close);
    }, [zoom]);

    return (
        <fieldset className="grid gap-2 border-0 p-0">
            <legend className="mb-1 text-[13px] font-semibold text-[#2E312F]">
                {areas.length > 1
                    ? 'Area duduk: pilih 2 (utama dan cadangan)'
                    : 'Area duduk'}
            </legend>
            <div className="grid grid-cols-2 gap-2">
                {areas.map((a) => {
                    const id = String(a.id);
                    const rank = id === first ? 1 : id === second ? 2 : 0;

                    return (
                        <div
                            key={a.id}
                            className={`grid content-start overflow-hidden rounded-xl border-2 bg-white ${rank ? 'border-[#1F3D2F]' : 'border-[#ECEDEA]'}`}
                        >
                            {a.photo && (
                                <button
                                    type="button"
                                    aria-label={`Perbesar foto ${a.name}`}
                                    onClick={() => setZoom(a)}
                                >
                                    <img
                                        src={a.photo}
                                        alt={`Area ${a.name}`}
                                        width={320}
                                        height={240}
                                        loading="lazy"
                                        className="aspect-[4/3] w-full object-cover"
                                    />
                                </button>
                            )}
                            <button
                                type="button"
                                aria-pressed={rank > 0}
                                onClick={() => tap(id)}
                                className={`min-h-14 px-3 py-2 text-left ${rank ? 'bg-[#E8EFEA]' : 'hover:bg-[#F3F4F2]'}`}
                            >
                                <span className="block text-sm font-bold">
                                    {a.name}
                                </span>
                                {a.note && (
                                    <span className="block text-[13px] text-[#5C605D]">
                                        {a.note}
                                    </span>
                                )}
                                {rank > 0 && (
                                    <span className="block text-[13px] font-bold text-[#1F3D2F]">
                                        Pilihan {rank}
                                    </span>
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>
            {zoom?.photo && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Foto area ${zoom.name}`}
                    className="fixed inset-0 z-50 grid place-content-center gap-3 bg-[#181A19]/90 p-4"
                    onClick={() => setZoom(null)}
                >
                    <img
                        src={zoom.photo}
                        alt={`Area ${zoom.name}`}
                        width={1280}
                        height={960}
                        className="h-auto max-h-[75dvh] w-auto max-w-full rounded-xl object-contain"
                    />
                    <button
                        type="button"
                        autoFocus
                        className="h-12 rounded-xl bg-white text-[15px] font-bold"
                    >
                        Tutup
                    </button>
                </div>
            )}
        </fieldset>
    );
}

/** In words, which figure the minimum down payment was taken from. */
function dpReason(quote: Quote, people: number, percent: number) {
    return quote.floor > quote.total
        ? `Dihitung ${percent}% dari ${rp(quote.floor)}, yaitu ${people} orang × paket termurah ${rp(quote.cheapest)} (sudah pajak), karena lebih besar dari total pesanan.`
        : `Dihitung ${percent}% dari total pesanan ${rp(quote.total)}.`;
}

function Sheet({
    title,
    onClose,
    children,
}: {
    title: string;
    onClose: () => void;
    children: ReactNode;
}) {
    const close = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        close.current?.focus();
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
        // once per opening
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div
            className="fixed inset-0 z-40 flex items-end justify-center bg-[#181A19]/50"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onClick={(e) => e.stopPropagation()}
                className="booking-sheet grid max-h-[85dvh] w-full max-w-xl gap-3 overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
                <div className="flex items-center justify-between gap-3">
                    <h2 className="font-sans text-lg font-bold">{title}</h2>
                    <button
                        ref={close}
                        type="button"
                        onClick={onClose}
                        className="h-11 rounded-xl px-3 text-sm font-bold hover:bg-[#F3F4F2]"
                    >
                        Tutup
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}

/** The cart: what was picked, the tax on top of it, and what the down payment is taken from. */
function Summary({
    items,
    quote,
    people,
    percent,
    onAmount,
    onNote,
}: {
    items: Item[];
    quote: Quote | null;
    people: number;
    percent: number;
    onAmount: (key: string, d: number) => void;
    onNote: (key: string, text: string) => void;
}) {
    return (
        <>
            <ul className="grid divide-y divide-[#EEF0F3]">
                {items.map((i) => (
                    <li key={i.key} className="grid gap-2 py-2.5 text-sm">
                        <div className="flex justify-between gap-3">
                            <span className="min-w-0">
                                <b>{i.name}</b>
                                {i.detail && (
                                    <span className="block text-[13px] text-[#5C605D]">
                                        {i.detail}
                                    </span>
                                )}
                            </span>
                            <span className="shrink-0 tabular-nums">
                                {rp(i.total)}
                            </span>
                        </div>
                        <input
                            className={`${field} h-11 text-sm`}
                            aria-label={`Catatan untuk ${i.name}`}
                            placeholder="Catatan, mis. tidak pedas"
                            maxLength={120}
                            value={i.request.note ?? ''}
                            onChange={(e) => onNote(i.key, e.target.value)}
                        />
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                aria-label={
                                    i.request.qty === 1
                                        ? `Hapus ${i.name}`
                                        : `Kurangi ${i.name}`
                                }
                                onClick={() => onAmount(i.key, -1)}
                                className="grid size-11 place-items-center rounded-xl border border-[#CDD0CB] text-lg hover:bg-[#F3F4F2]"
                            >
                                −
                            </button>
                            <QtyInput
                                label={`Jumlah ${i.name}`}
                                value={i.request.qty}
                                onChange={(n) =>
                                    onAmount(i.key, n - i.request.qty)
                                }
                                className="border-[#CDD0CB]"
                            />
                            <button
                                type="button"
                                aria-label={`Tambah ${i.name}`}
                                onClick={() => onAmount(i.key, 1)}
                                className="grid size-11 place-items-center rounded-xl border border-[#CDD0CB] text-lg hover:bg-[#F3F4F2]"
                            >
                                +
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
            {quote && (
                <>
                    <dl className="grid gap-1 border-t border-[#ECEDEA] pt-3 text-sm">
                        <Row k="Subtotal" v={rp(quote.subtotal)} />
                        {quote.charges.map((c) => (
                            <Row
                                key={c.name}
                                k={
                                    c.inclusive
                                        ? `${c.name} (termasuk)`
                                        : c.name
                                }
                                v={rp(c.amount)}
                            />
                        ))}
                        {quote.rounding !== 0 && (
                            <Row k="Pembulatan" v={rp(quote.rounding)} />
                        )}
                        <Row k="Total" v={rp(quote.total)} />
                    </dl>
                    <div className="grid gap-1 rounded-xl bg-[#F3F4F2] px-3.5 py-3">
                        <p className="flex justify-between gap-3 text-sm font-bold">
                            <span>DP minimal</span>
                            <span className="tabular-nums">{rp(quote.dp)}</span>
                        </p>
                        <p className="text-[13px] text-[#5C605D]">
                            {dpReason(quote, people, percent)}
                        </p>
                    </div>
                </>
            )}
        </>
    );
}

const DRAFT = 'booking-draft';

type Draft = {
    step: number;
    name: string;
    phone: string;
    instagram: string;
    pax: string;
    area1: string;
    area2: string;
    note: string;
    items: Item[];
};

// storage can be blocked or full (private window): the form still works without it
function readDraft(): Draft | null {
    try {
        return JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null');
    } catch {
        return null;
    }
}

function writeDraft(draft: Draft) {
    try {
        sessionStorage.setItem(DRAFT, JSON.stringify(draft));
    } catch {
        // no draft then
    }
}

function dropDraft() {
    try {
        sessionStorage.removeItem(DRAFT);
    } catch {
        // nothing to drop
    }
}

/** Swipe on a phone, or use the buttons. Nothing moves by itself. */
function Gallery({ photos, name }: { photos: string[]; name: string }) {
    const track = useRef<HTMLDivElement>(null);
    const [index, setIndex] = useState(0);
    const show = (i: number) => {
        const el = track.current;
        el?.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
    };

    if (!photos.length) {
        return null;
    }

    return (
        <section aria-label={`Suasana ${name}`} className="relative">
            <div
                ref={track}
                onScroll={(e) =>
                    setIndex(
                        Math.round(
                            e.currentTarget.scrollLeft /
                                e.currentTarget.clientWidth,
                        ),
                    )
                }
                className="flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto"
            >
                {photos.map((src, i) => (
                    <img
                        key={src}
                        src={src}
                        alt={`Suasana ${name}, foto ${i + 1}`}
                        width={1280}
                        height={960}
                        fetchPriority={i === 0 ? 'high' : undefined}
                        loading={i === 0 ? undefined : 'lazy'}
                        className="h-[52svh] max-h-[460px] min-h-[300px] w-full shrink-0 snap-center object-cover"
                    />
                ))}
            </div>
            {photos.length > 1 && (
                <div className="absolute top-3 right-3 flex items-center rounded-full bg-[#181A19]/70 text-white">
                    <button
                        type="button"
                        aria-label="Foto sebelumnya"
                        disabled={index === 0}
                        onClick={() => show(index - 1)}
                        className="grid size-11 place-items-center rounded-full text-xl disabled:opacity-40"
                    >
                        ‹
                    </button>
                    <p className="text-[13px] tabular-nums">
                        {index + 1} / {photos.length}
                    </p>
                    <button
                        type="button"
                        aria-label="Foto berikutnya"
                        disabled={index === photos.length - 1}
                        onClick={() => show(index + 1)}
                        className="grid size-11 place-items-center rounded-full text-xl disabled:opacity-40"
                    >
                        ›
                    </button>
                </div>
            )}
        </section>
    );
}

function Form({ onDone, ...props }: Props & { onDone: () => void }) {
    const { booking, areas, date, dp, packages } = props;
    const [draft] = useState(() => (booking ? null : readDraft()));
    const [step, setStep] = useState<number>(booking ? 1 : (draft?.step ?? 0));
    const [back, setBack] = useState(false);
    const heading = useRef<HTMLHeadingElement>(null);
    // packages first: they are what a booking is for
    const menu = [...props.menu].sort(
        (a, b) =>
            Number(packages.includes(b.id)) - Number(packages.includes(a.id)),
    );
    const [name, setName] = useState(booking?.name ?? draft?.name ?? '');
    const [phone, setPhone] = useState(booking?.phone ?? draft?.phone ?? '');
    const [instagram, setInstagram] = useState(
        booking?.instagram ?? draft?.instagram ?? '',
    );
    const [pax, setPax] = useState(String(booking?.pax ?? draft?.pax ?? ''));
    const [area1, setArea1] = useState(
        String(booking?.area_choice_1 ?? draft?.area1 ?? ''),
    );
    const [area2, setArea2] = useState(
        String(booking?.area_choice_2 ?? draft?.area2 ?? ''),
    );
    const [note, setNote] = useState(booking?.note ?? draft?.note ?? '');
    const [items, setItems] = useState<Item[]>(
        () =>
            draft?.items ??
            (booking?.lines ?? []).map((l, i) => ({
                key: `saved-${i}`,
                request: l.request,
                name: l.name,
                detail: l.options.join(', '),
                total: l.total,
            })),
    );
    const [picking, setPicking] = useState<Product | null>(null);
    const [cart, setCart] = useState(false);
    const [short, setShort] = useState(false);
    const [sentAmount, setSentAmount] = useState('');
    const [proof, setProof] = useState<File | null>(null);
    // only a new booking carries its slip; later payments go through the status page
    const askProof = props.needsProof && !booking;
    const [quote, setQuote] = useState<Quote | null>(null);
    const [quoteState, setQuoteState] = useState<'idle' | 'loading' | 'error'>(
        'idle',
    );
    const [retry, setRetry] = useState(0);
    const [tab, setTab] = useState(0);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const people = Number(pax) || 0;
    const payload = JSON.stringify(items.map((i) => i.request));

    useEffect(() => {
        if (!items.length || people < 1) {
            setQuote(null);
            setQuoteState('idle');

            return;
        }

        setQuoteState('loading');
        const timer = setTimeout(async () => {
            try {
                const res = await fetch('/booking/quote', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-XSRF-TOKEN': xsrf(),
                    },
                    body: JSON.stringify({
                        date,
                        pax: people,
                        items: JSON.parse(payload),
                    }),
                });

                if (!res.ok) {
                    throw new Error('quote failed');
                }

                setQuote(await res.json());
                setQuoteState('idle');
            } catch {
                setQuote(null);
                setQuoteState('error');
            }
        }, 300);

        return () => clearTimeout(timer);
    }, [payload, people, date, items.length, retry]);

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
                detail: '',
                total: line.unit * line.qty,
            },
        ]);
        setPicking(null);
    };

    const submit = () => {
        const data = {
            name,
            phone,
            instagram: instagram || null,
            date,
            pax: people,
            area_choice_1: area1 || null,
            area_choice_2: area2 || null,
            note: note || null,
            items: items.map((i) => i.request),
        };
        const options = {
            preserveScroll: true,
            onStart: () => setBusy(true),
            onFinish: () => setBusy(false),
            onError: setErrors,
            onSuccess: (page: { props: unknown }) => {
                if (
                    !(page.props as { flash?: { error?: string } }).flash?.error
                ) {
                    dropDraft();
                    onDone();
                }
            },
        };

        if (booking) {
            router.put(`/booking/${booking.token}`, data as never, options);
        } else {
            router.post(
                '/booking',
                (askProof
                    ? { ...data, proof, transfer_amount: Number(sentAmount) }
                    : data) as never,
                { ...options, forceFormData: askProof },
            );
        }
    };

    // what each step still needs before the next one opens
    const steps = [
        {
            id: 1,
            title: 'Tanggal',
            missing: props.closed ?? (people < 1 ? 'Isi jumlah orang' : null),
        },
        {
            id: 2,
            title: 'Paket',
            missing: !items.length ? 'Pilih menu dulu' : null,
        },
        ...(areas.length
            ? [
                  {
                      id: 3,
                      title: 'Tempat',
                      missing:
                          areas.length > 1 &&
                          (!area1 || !area2 || area1 === area2)
                              ? 'Pilih dua area'
                              : null,
                  },
              ]
            : []),
        {
            id: 4,
            title: 'Data',
            missing: !name.trim()
                ? 'Isi nama'
                : phone.trim().length < 8
                  ? 'Isi nomor WhatsApp'
                  : askProof && !Number(sentAmount)
                    ? 'Isi nominal transfer'
                    : askProof && !proof
                      ? 'Unggah bukti transfer'
                      : null,
        },
    ];
    const at = Math.max(
        0,
        steps.findIndex((s) => s.id === step),
    );
    const last = at === steps.length - 1;
    // only packages count towards one per person; add-ons do not
    const packageIds = new Set(
        menu
            .filter((c) => packages.includes(c.id))
            .flatMap((c) => c.products.map((p) => p.id)),
    );
    const packageCount = items
        .filter((i) => packageIds.has(i.request.product_id))
        .reduce((n, i) => n + i.request.qty, 0);
    const shortBy = packages.length ? Math.max(0, people - packageCount) : 0;
    // on the menu step the button stays live so the warning can explain; past it, strict mode closes the way
    const blocked =
        steps.slice(0, at + 1).find((s) => s.missing)?.missing ??
        (props.strict && step > 2 && shortBy > 0
            ? `Kurang ${shortBy} paket`
            : null);
    const amount = (key: string, d: number) =>
        setItems((all) =>
            all.flatMap((i) => {
                if (i.key !== key) {
                    return [i];
                }

                const qty = i.request.qty + d;

                return qty < 1
                    ? []
                    : [
                          {
                              ...i,
                              request: { ...i.request, qty },
                              total: (i.total / i.request.qty) * qty,
                          },
                      ];
            }),
        );
    const setItemNote = (key: string, text: string) =>
        setItems((all) =>
            all.map((i) =>
                i.key === key
                    ? { ...i, request: { ...i.request, note: text || null } }
                    : i,
            ),
        );
    const go = (id: number) => {
        setBack(id < step);
        setStep(id);
    };

    useEffect(() => {
        if (!booking) {
            writeDraft({
                step,
                name,
                phone,
                instagram,
                pax,
                area1,
                area2,
                note,
                items,
            });
        }
    }, [booking, step, name, phone, instagram, pax, area1, area2, note, items]);

    const shown = useRef(step);
    useEffect(() => {
        // not on first load: only when the guest moves between steps
        if (shown.current !== step) {
            shown.current = step;
            window.scrollTo({ top: 0 });
            heading.current?.focus({ preventScroll: true });
        }
    }, [step]);

    const category = menu[Math.min(tab, menu.length - 1)];
    const countOf = (id: number) =>
        items
            .filter((i) => i.request.product_id === id)
            .reduce((n, i) => n + i.request.qty, 0);
    const more = (d: number) => setPax(String(Math.max(1, people + d)));

    if (step === 0) {
        return (
            <div className="booking-step -mx-4 -mt-4">
                <Gallery photos={props.photos} name={props.outlet.name} />
                <div
                    className={`relative grid gap-4 bg-white px-5 pt-6 ${props.photos.length ? '-mt-7 rounded-t-[28px]' : ''}`}
                >
                    <Masthead outlet={props.outlet} />
                    <h1 className="font-sans text-[28px] leading-tight font-bold tracking-tight text-balance">
                        {props.headline}
                    </h1>
                    <dl className="divide-y divide-[#ECEDEA] border-y border-[#ECEDEA]">
                        {[
                            ['Booking tutup', props.cutoff],
                            ['DP minimal', `${dp.percent}%`],
                            ['Per orang', '1 paket'],
                        ].map(([k, v]) => (
                            <div
                                key={k}
                                className="flex items-baseline justify-between gap-4 py-3"
                            >
                                <dt className="text-sm text-[#5C605D]">{k}</dt>
                                <dd className="text-base font-bold tabular-nums">
                                    {v}
                                </dd>
                            </div>
                        ))}
                    </dl>
                    <button
                        type="button"
                        onClick={() => go(1)}
                        className={primary}
                    >
                        Pilih tanggal dan paket
                    </button>
                    <Rules rules={props.rules} />
                </div>
            </div>
        );
    }

    return (
        <>
            <Masthead outlet={props.outlet} />
            <nav aria-label="Langkah booking">
                <ol className="flex gap-1.5">
                    {steps.map((s, i) => (
                        <li key={s.id} className="flex-1">
                            <button
                                type="button"
                                disabled={i > at}
                                aria-current={i === at ? 'step' : undefined}
                                onClick={() => go(s.id)}
                                className="grid h-11 w-full content-center gap-1.5 text-left"
                            >
                                <span
                                    className={`h-1 rounded-full ${i <= at ? 'bg-[#1F3D2F]' : 'bg-[#CDD0CB]'}`}
                                />
                                <span
                                    className={`text-[13px] ${i === at ? 'font-bold' : 'text-[#5C605D]'}`}
                                >
                                    {s.title}
                                </span>
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>

            <div
                key={step}
                className="booking-step grid min-h-[calc(100dvh-17rem)] content-start gap-3"
                style={
                    {
                        '--booking-from': back ? '-24px' : '24px',
                    } as CSSProperties
                }
            >
                <h2
                    ref={heading}
                    tabIndex={-1}
                    className="font-sans text-2xl font-bold outline-none"
                >
                    {step === 1
                        ? 'Kapan datang?'
                        : step === 2
                          ? 'Pilih paket'
                          : step === 3
                            ? 'Duduk di mana?'
                            : 'Data Anda'}
                </h2>

                {step === 1 && (
                    <>
                        <Card>
                            <Label text="Tanggal datang">
                                <input
                                    type="date"
                                    className={field}
                                    value={date}
                                    min={props.min}
                                    max={props.max ?? undefined}
                                    onChange={(e) =>
                                        e.target.value &&
                                        router.get(
                                            window.location.pathname,
                                            { date: e.target.value },
                                            {
                                                preserveState: true,
                                                preserveScroll: true,
                                            },
                                        )
                                    }
                                />
                            </Label>
                            {props.closed && (
                                <p
                                    role="alert"
                                    className="rounded-xl bg-[#FDECEA] px-3.5 py-3 text-sm font-semibold text-[#B42318]"
                                >
                                    {props.closed} Pilih tanggal lain.
                                </p>
                            )}
                            <div className="grid gap-1.5">
                                <label
                                    htmlFor="pax"
                                    className="text-[13px] font-semibold text-[#2E312F]"
                                >
                                    Jumlah orang
                                </label>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        aria-label="Kurangi orang"
                                        disabled={people <= 1}
                                        onClick={() => more(-1)}
                                        className={stepper}
                                    >
                                        −
                                    </button>
                                    <input
                                        id="pax"
                                        className={`${field} text-center text-lg font-bold tabular-nums`}
                                        value={pax}
                                        inputMode="numeric"
                                        placeholder="0"
                                        onChange={(e) =>
                                            setPax(
                                                e.target.value.replace(
                                                    /\D/g,
                                                    '',
                                                ),
                                            )
                                        }
                                    />
                                    <button
                                        type="button"
                                        aria-label="Tambah orang"
                                        onClick={() => more(1)}
                                        className={stepper}
                                    >
                                        +
                                    </button>
                                </div>
                            </div>
                        </Card>
                    </>
                )}

                {step === 2 && (
                    <>
                        <div className="grid gap-3">
                            {!category && (
                                <p className="rounded-2xl border border-[#ECEDEA] bg-white p-4 text-sm text-[#5C605D]">
                                    Menu booking belum tersedia. Hubungi kami
                                    lewat WhatsApp.
                                </p>
                            )}
                            {menu.length > 1 && (
                                <div className="flex [scrollbar-width:none] gap-2 overflow-x-auto">
                                    {menu.map((c, i) => (
                                        <button
                                            key={c.id}
                                            type="button"
                                            aria-pressed={c.id === category?.id}
                                            onClick={() => setTab(i)}
                                            className={`h-11 shrink-0 rounded-full border px-4 text-sm font-bold ${c.id === category?.id ? 'border-[#1F3D2F] bg-[#1F3D2F] text-white' : 'border-[#CDD0CB] bg-white hover:bg-[#F3F4F2]'}`}
                                        >
                                            {c.name}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <p className="text-[13px] text-[#5C605D]">
                                Harga belum termasuk pajak.
                            </p>
                            {packages.length > 0 && people > 0 && (
                                <p
                                    role="status"
                                    className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold ${packageCount < people ? 'bg-[#FFF4DB] text-[#8A5A00]' : 'bg-[#E4F5E9] text-[#1B6B36]'}`}
                                >
                                    Paket dipilih {packageCount} untuk {people}{' '}
                                    orang
                                </p>
                            )}
                            {category && !packages.includes(category.id) && (
                                <p className="text-[13px] text-[#5C605D]">
                                    Menu tambahan, tidak menggantikan paket.
                                </p>
                            )}
                            <ul className="grid gap-3">
                                {category?.products.map((p) => (
                                    <li
                                        key={p.id}
                                        className={`overflow-hidden rounded-2xl border-2 bg-white ${countOf(p.id) ? 'border-[#1F3D2F]' : 'border-[#ECEDEA]'}`}
                                    >
                                        {p.image && (
                                            <img
                                                src={p.image}
                                                alt={p.name}
                                                width={640}
                                                height={400}
                                                loading="lazy"
                                                className="aspect-[16/10] w-full object-cover"
                                            />
                                        )}
                                        <div className="grid gap-2 p-4">
                                            <p className="text-lg leading-snug font-bold">
                                                {p.name}
                                            </p>
                                            {p.description && (
                                                <p className="text-sm text-[#5C605D]">
                                                    {p.description}
                                                </p>
                                            )}
                                            <div className="flex items-center justify-between gap-3">
                                                <p className="text-base font-bold tabular-nums">
                                                    {rp(p.price)}
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setPicking(p)
                                                    }
                                                    aria-label={`Tambah ${p.name}`}
                                                    className={`h-11 min-w-24 shrink-0 rounded-full border px-5 text-sm font-bold ${countOf(p.id) ? 'border-[#1F3D2F] bg-[#E8EFEA] text-[#1F3D2F]' : 'border-[#1F3D2F] bg-[#1F3D2F] text-white'}`}
                                                >
                                                    {countOf(p.id)
                                                        ? `${countOf(p.id)} dipilih, tambah lagi`
                                                        : 'Tambah'}
                                                </button>
                                            </div>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </>
                )}

                {step === 3 && (
                    <Card>
                        <AreaPicker
                            areas={areas}
                            first={area1}
                            second={area2}
                            onChange={(a, b) => {
                                setArea1(a);
                                setArea2(b);
                            }}
                        />
                    </Card>
                )}

                {step === 4 && (
                    <>
                        <Card title="Data pemesan">
                            <Label text="Nama">
                                <input
                                    className={field}
                                    value={name}
                                    maxLength={60}
                                    autoComplete="name"
                                    onChange={(e) => setName(e.target.value)}
                                />
                            </Label>
                            <Label text="Nomor WhatsApp">
                                <input
                                    className={field}
                                    value={phone}
                                    type="tel"
                                    inputMode="tel"
                                    maxLength={30}
                                    autoComplete="tel"
                                    onChange={(e) => setPhone(e.target.value)}
                                />
                            </Label>
                            <Label text="Instagram (opsional)">
                                <input
                                    className={field}
                                    value={instagram}
                                    maxLength={60}
                                    autoCapitalize="none"
                                    autoCorrect="off"
                                    placeholder="nama akun"
                                    onChange={(e) =>
                                        setInstagram(e.target.value)
                                    }
                                />
                            </Label>
                            <Label text="Catatan (opsional)">
                                <textarea
                                    className={`${field} h-24 py-3`}
                                    value={note}
                                    maxLength={300}
                                    onChange={(e) => setNote(e.target.value)}
                                />
                            </Label>
                        </Card>

                        <Card title="Pesanan Anda">
                            <Summary
                                items={items}
                                quote={quote}
                                people={people}
                                percent={dp.percent}
                                onAmount={amount}
                                onNote={setItemNote}
                            />
                        </Card>

                        {askProof && (
                            <Card title="Bayar lewat transfer">
                                <TransferAccount transfer={props.transfer} />
                                <ProofFields
                                    dp={quote?.dp ?? 0}
                                    total={quote?.total ?? 0}
                                    amount={sentAmount}
                                    onAmount={setSentAmount}
                                    onFile={setProof}
                                />
                            </Card>
                        )}
                        <Rules rules={props.rules} />
                    </>
                )}
            </div>

            <div className="sticky bottom-0 z-10 -mx-4 grid gap-2 border-t border-[#ECEDEA] bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {Object.values(errors).map((e) => (
                    <p key={e} role="alert" className="text-sm text-[#B42318]">
                        {e}
                    </p>
                ))}
                {items.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setCart(true)}
                        className="flex h-12 items-center justify-between gap-3 rounded-[14px] border border-[#CDD0CB] px-4 text-sm font-bold hover:bg-[#F3F4F2]"
                    >
                        <span>
                            Keranjang (
                            {items.reduce((n, i) => n + i.request.qty, 0)})
                        </span>
                        <span className="tabular-nums">
                            {quote ? rp(quote.total) : '…'}
                        </span>
                    </button>
                )}
                {quoteState === 'loading' && (
                    <p role="status" className="text-[13px] text-[#5C605D]">
                        Menghitung total…
                    </p>
                )}
                {quoteState === 'error' && (
                    <button
                        type="button"
                        onClick={() => setRetry((n) => n + 1)}
                        className="h-11 rounded-xl bg-[#FDECEA] text-sm font-bold text-[#B42318]"
                    >
                        Total gagal dihitung. Coba lagi
                    </button>
                )}
                <div className="flex gap-2">
                    {!(booking && at === 0) && (
                        <button
                            type="button"
                            onClick={() => go(at === 0 ? 0 : steps[at - 1].id)}
                            className="h-13 shrink-0 rounded-[14px] border border-[#CDD0CB] px-5 text-[15px] font-bold hover:bg-[#F3F4F2]"
                        >
                            Kembali
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={busy || !!blocked}
                        onClick={() => {
                            if (last) {
                                submit();
                            } else if (step === 2 && shortBy > 0) {
                                setShort(true);
                            } else {
                                go(steps[at + 1].id);
                            }
                        }}
                        className={primary}
                    >
                        {busy
                            ? 'Mengirim…'
                            : (blocked ??
                              (!last
                                  ? `Lanjut: ${steps[at + 1].title}`
                                  : booking
                                    ? 'Simpan perubahan'
                                    : 'Kirim booking'))}
                    </button>
                </div>
            </div>

            {cart && (
                <Sheet title="Keranjang" onClose={() => setCart(false)}>
                    {items.length ? (
                        <Summary
                            items={items}
                            quote={quote}
                            people={people}
                            percent={dp.percent}
                            onAmount={amount}
                            onNote={setItemNote}
                        />
                    ) : (
                        <p className="text-sm text-[#5C605D]">
                            Keranjang kosong.
                        </p>
                    )}
                </Sheet>
            )}

            {short && (
                <Sheet
                    title="Paket belum cukup"
                    onClose={() => setShort(false)}
                >
                    <p className="text-sm">
                        Ketentuannya 1 orang 1 paket. Anda baru memilih{' '}
                        <b>{packageCount} paket</b> untuk <b>{people} orang</b>.
                    </p>
                    {!props.strict && quote && (
                        <p className="text-sm text-[#5C605D]">
                            Kalau tetap lanjut, DP minimal {rp(quote.dp)}.{' '}
                            {dpReason(quote, people, dp.percent)}
                        </p>
                    )}
                    <button
                        type="button"
                        onClick={() => setShort(false)}
                        className={primary}
                    >
                        Tambah paket
                    </button>
                    {!props.strict && (
                        <button
                            type="button"
                            onClick={() => {
                                setShort(false);
                                go(steps[at + 1].id);
                            }}
                            className="h-12 rounded-[14px] border border-[#CDD0CB] text-[15px] font-bold"
                        >
                            Tetap lanjut
                        </button>
                    )}
                </Sheet>
            )}

            {picking && (
                <Picker
                    product={picking}
                    maxQty={999}
                    onClose={() => setPicking(null)}
                    onAdd={add}
                />
            )}
        </>
    );
}
