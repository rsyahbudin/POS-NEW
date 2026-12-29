import { Head, router, usePage } from '@inertiajs/react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    MoneyInput,
    PageHeader,
    Select,
    Tabs,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';

type Booking = {
    id: number;
    code: string;
    name: string;
    phone: string;
    date: string;
    pax: number;
    note: string | null;
    amount: number;
    left: number;
    method: string;
    paid_on: string | null;
    order: string | null;
    bill_total: number | null;
    open: boolean;
    outcome: string | null;
    cancelled: boolean;
};
type Method = { id: number; name: string; type: string };
type Props = {
    today: string;
    month: string;
    waiting: Booking[];
    done: Booking[];
    methods: Method[];
};
type Money = { amount: number | ''; method: string; paidOn: string };

const keep = { preserveScroll: true, preserveState: true };

/** Posts a form and closes it, unless a broken rule came back as a message. */
function send(
    method: 'post' | 'put',
    url: string,
    data: Record<string, string | number | boolean>,
    onDone: () => void,
    setBusy?: (busy: boolean) => void,
) {
    router[method](url, data, {
        ...keep,
        onStart: () => setBusy?.(true),
        onFinish: () => setBusy?.(false),
        onSuccess: (page) => {
            const flash = page.props.flash as { error?: string | null };

            if (!flash.error) {
                onDone();
            }
        },
    });
}

const firstMethod = (methods: Method[]) =>
    String(
        (methods.find((m) => m.type === 'transfer') ?? methods[0])?.id ?? '',
    );

export default function Deposits({
    today,
    month,
    waiting,
    done,
    methods,
}: Props) {
    const [view, setView] = useState<'waiting' | 'done'>('waiting');
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState<Booking | 'new' | null>(null);
    const [paying, setPaying] = useState<Booking | null>(null);
    const [ending, setEnding] = useState<Booking | null>(null);
    const needle = query.trim().toLowerCase();
    const list = (view === 'waiting' ? waiting : done).filter((b) =>
        `${b.name} ${b.code} ${b.phone}`.toLowerCase().includes(needle),
    );
    const held = waiting.reduce((sum, b) => sum + b.left, 0);
    const billed = done.reduce((sum, b) => sum + (b.bill_total ?? 0), 0);

    return (
        <>
            <Head title="Booking Dine-in" />
            <div className="mx-auto grid w-full max-w-[900px] gap-4 p-4 md:p-6">
                <PageHeader
                    title="Booking Dine-in"
                    subtitle={`DP ${rupiah(held)} masih disimpan`}
                    actions={
                        <Button
                            className="h-11"
                            onClick={() => setEditing('new')}
                        >
                            Tambah booking
                        </Button>
                    }
                />
                <Tabs
                    value={view}
                    onChange={setView}
                    tabs={[
                        {
                            id: 'waiting',
                            label: `Berjalan (${waiting.length})`,
                        },
                        { id: 'done', label: 'Selesai' },
                    ]}
                />
                <div className="flex flex-wrap gap-2">
                    <Input
                        aria-label="Cari nama, kode, atau nomor WA"
                        placeholder="Cari nama, kode, atau nomor WA"
                        className="h-11 min-w-0 flex-1 basis-52"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    {view === 'done' && (
                        <Input
                            type="month"
                            aria-label="Bulan"
                            className="h-11 w-44"
                            value={month}
                            onChange={(e) =>
                                e.target.value &&
                                router.get(
                                    '/dp',
                                    { month: e.target.value },
                                    keep,
                                )
                            }
                        />
                    )}
                </div>
                {view === 'done' && done.length > 0 && (
                    <p className="text-sm text-muted-foreground tabular-nums">
                        {done.filter((b) => !b.cancelled).length} kedatangan ·
                        total tagihan {rupiah(billed)}
                    </p>
                )}
                {list.length === 0 ? (
                    <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                        {view === 'waiting'
                            ? 'Belum ada booking. Tekan Tambah booking.'
                            : 'Tidak ada booking selesai di bulan ini.'}
                    </p>
                ) : (
                    <ul className="divide-y rounded-xl border bg-card">
                        {list.map((b) => (
                            <li key={b.id} className="grid gap-3 p-4">
                                <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                                    <div className="min-w-0 flex-1 basis-52">
                                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                                            {b.name}
                                            {view === 'waiting' &&
                                                b.date === today && (
                                                    <Badge>Hari ini</Badge>
                                                )}
                                            {view === 'waiting' &&
                                                b.date < today && (
                                                    <Badge variant="destructive">
                                                        Lewat tanggal
                                                    </Badge>
                                                )}
                                            {b.cancelled && (
                                                <Badge variant="outline">
                                                    Batal
                                                </Badge>
                                            )}
                                        </p>
                                        <p className="text-sm text-muted-foreground">
                                            {dateId(b.date)} · {b.pax} orang ·{' '}
                                            <a
                                                className="underline underline-offset-2"
                                                href={`https://wa.me/${b.phone}`}
                                                target="_blank"
                                                rel="noreferrer"
                                            >
                                                {b.phone}
                                            </a>
                                        </p>
                                        <p className="text-sm text-muted-foreground">
                                            {b.code}
                                            {b.method
                                                ? ` · ${b.method}${b.paid_on ? `, ${dateId(b.paid_on)}` : ''}`
                                                : ''}
                                            {b.note ? ` · ${b.note}` : ''}
                                        </p>
                                    </div>
                                    <div className="text-right tabular-nums">
                                        <p className="font-semibold">
                                            {b.amount > 0
                                                ? `DP ${rupiah(b.amount)}`
                                                : 'Tanpa DP'}
                                        </p>
                                        {b.left > 0 && b.left < b.amount && (
                                            <p className="text-sm text-muted-foreground">
                                                sisa {rupiah(b.left)}
                                            </p>
                                        )}
                                        {b.outcome && (
                                            <p className="text-sm text-muted-foreground">
                                                {b.outcome === 'returned'
                                                    ? 'dikembalikan'
                                                    : 'hangus'}
                                            </p>
                                        )}
                                        {b.bill_total !== null && (
                                            <p className="text-sm">
                                                Tagihan {rupiah(b.bill_total)}
                                                {b.open ? ' (terbuka)' : ''}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                {view === 'waiting' && !b.cancelled && (
                                    <div className="flex flex-wrap justify-end gap-2">
                                        {!b.outcome && (
                                            <>
                                                <Button
                                                    variant="outline"
                                                    className="h-11"
                                                    onClick={() =>
                                                        setEditing(b)
                                                    }
                                                >
                                                    Ubah
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    className="h-11"
                                                    onClick={() => setPaying(b)}
                                                >
                                                    Tambah DP
                                                </Button>
                                            </>
                                        )}
                                        {!b.open && (
                                            <Button
                                                variant="ghost"
                                                className="h-11 text-destructive"
                                                onClick={() => setEnding(b)}
                                            >
                                                Batalkan
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {editing && (
                <BookingForm
                    booking={editing === 'new' ? null : editing}
                    today={today}
                    methods={methods}
                    onClose={() => setEditing(null)}
                />
            )}
            {paying && (
                <PayForm
                    booking={paying}
                    today={today}
                    methods={methods}
                    onClose={() => setPaying(null)}
                />
            )}
            {ending && (
                <Modal
                    open
                    onClose={() => setEnding(null)}
                    title={`Batalkan booking ${ending.name}?`}
                    description={
                        ending.left > 0
                            ? `DP ${rupiah(ending.left)} belum dipakai. Pilihan ini tidak bisa diulang.`
                            : 'Booking yang dibatalkan tidak bisa dibuka lagi.'
                    }
                >
                    {ending.left > 0 ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                            {[true, false].map((back) => (
                                <Button
                                    key={String(back)}
                                    variant={back ? 'default' : 'outline'}
                                    className="h-12"
                                    onClick={() =>
                                        send(
                                            'post',
                                            `/dp/${ending.id}/settle`,
                                            { return: back },
                                            () => setEnding(null),
                                        )
                                    }
                                >
                                    {back ? 'Uang dikembalikan' : 'DP hangus'}
                                </Button>
                            ))}
                        </div>
                    ) : (
                        <Button
                            variant="destructive"
                            className="h-12"
                            onClick={() =>
                                send(
                                    'post',
                                    `/dp/${ending.id}/cancel`,
                                    {},
                                    () => setEnding(null),
                                )
                            }
                        >
                            Batalkan booking
                        </Button>
                    )}
                </Modal>
            )}
        </>
    );
}

function BookingForm({
    booking,
    today,
    methods,
    onClose,
}: {
    booking: Booking | null;
    today: string;
    methods: Method[];
    onClose: () => void;
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [name, setName] = useState(booking?.name ?? '');
    const [phone, setPhone] = useState(booking?.phone ?? '');
    const [date, setDate] = useState(booking?.date ?? '');
    const [pax, setPax] = useState(booking ? String(booking.pax) : '');
    const [note, setNote] = useState(booking?.note ?? '');
    const [money, setMoney] = useState<Money>({
        amount: '',
        method: firstMethod(methods),
        paidOn: today,
    });
    const [busy, setBusy] = useState(false);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const details = { name, phone, date, pax, note };

        if (booking) {
            send('put', `/dp/${booking.id}`, details, onClose, setBusy);
        } else {
            send(
                'post',
                '/dp',
                money.amount
                    ? { ...details, ...payload(money, methods, today) }
                    : details,
                onClose,
                setBusy,
            );
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={booking ? 'Ubah booking' : 'Tambah booking'}
        >
            <form className="grid gap-3" onSubmit={submit}>
                <Field label="Nama" error={errors.name}>
                    <Input
                        className="h-11"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                </Field>
                <Field label="Nomor WA" error={errors.phone}>
                    <Input
                        className="h-11"
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                    />
                </Field>
                <div className="grid grid-cols-[1fr_6rem] gap-3">
                    <Field label="Tanggal datang" error={errors.date}>
                        <Input
                            type="date"
                            min={
                                booking && booking.date < today
                                    ? booking.date
                                    : today
                            }
                            className="h-11"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                        />
                    </Field>
                    <Field label="Orang" error={errors.pax}>
                        <Input
                            className="h-11"
                            inputMode="numeric"
                            value={pax}
                            onChange={(e) =>
                                setPax(e.target.value.replace(/\D/g, ''))
                            }
                        />
                    </Field>
                </div>
                {!booking && (
                    <MoneyFields
                        label="DP (boleh kosong)"
                        money={money}
                        onChange={setMoney}
                        methods={methods}
                        today={today}
                    />
                )}
                <Field label="Catatan (boleh kosong)" error={errors.note}>
                    <Input
                        className="h-11"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </Field>
                <Button
                    type="submit"
                    className="h-12"
                    disabled={!(name && phone && date && pax) || busy}
                >
                    {busy ? 'Menyimpan…' : 'Simpan booking'}
                </Button>
            </form>
        </Modal>
    );
}

function PayForm({
    booking,
    today,
    methods,
    onClose,
}: {
    booking: Booking;
    today: string;
    methods: Method[];
    onClose: () => void;
}) {
    const [money, setMoney] = useState<Money>({
        amount: '',
        method: firstMethod(methods),
        paidOn: today,
    });
    const [busy, setBusy] = useState(false);

    return (
        <Modal open onClose={onClose} title={`Tambah DP ${booking.name}`}>
            <form
                className="grid gap-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    send(
                        'post',
                        `/dp/${booking.id}/pay`,
                        payload(money, methods, today),
                        onClose,
                        setBusy,
                    );
                }}
            >
                <MoneyFields
                    label="Jumlah DP"
                    money={money}
                    onChange={setMoney}
                    methods={methods}
                    today={today}
                />
                <Button
                    type="submit"
                    className="h-12"
                    disabled={!money.amount || busy}
                >
                    {busy ? 'Menyimpan…' : 'Simpan DP'}
                </Button>
            </form>
        </Modal>
    );
}

const isCash = (money: Money, methods: Method[]) =>
    methods.find((m) => String(m.id) === money.method)?.type === 'cash';

const payload = (money: Money, methods: Method[], today: string) => ({
    amount: money.amount,
    payment_method_id: money.method,
    paid_on: isCash(money, methods) ? today : money.paidOn,
});

function MoneyFields({
    label,
    money,
    onChange,
    methods,
    today,
}: {
    label: string;
    money: Money;
    onChange: (money: Money) => void;
    methods: Method[];
    today: string;
}) {
    const errors = usePage().props.errors as Record<string, string>;

    return (
        <>
            <Field label={label} error={errors.amount}>
                <MoneyInput
                    value={money.amount}
                    onChange={(amount) => onChange({ ...money, amount })}
                />
            </Field>
            <Field label="Cara bayar">
                <Select
                    value={money.method}
                    onChange={(e) =>
                        onChange({ ...money, method: e.target.value })
                    }
                >
                    {methods.map((m) => (
                        <option key={m.id} value={m.id}>
                            {m.name}
                        </option>
                    ))}
                </Select>
            </Field>
            {isCash(money, methods) ? (
                <p className="text-sm text-muted-foreground">
                    Uang tunai masuk laci kas shift yang sedang buka.
                </p>
            ) : (
                <Field label="Tanggal uang masuk" error={errors.paid_on}>
                    <Input
                        type="date"
                        max={today}
                        className="h-11"
                        value={money.paidOn}
                        onChange={(e) =>
                            onChange({ ...money, paidOn: e.target.value })
                        }
                    />
                </Field>
            )}
        </>
    );
}
