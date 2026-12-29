import { Head, router, usePage } from '@inertiajs/react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { ArrivalModal } from '@/components/pos/arrival-modal';
import type { FloorTable } from '@/components/pos/arrival-modal';
import { OrderLines } from '@/components/pos/booking-seating';
import { BookingTabs } from '@/components/pos/booking-tabs';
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
import { Picker } from '@/pages/qr/menu';
import type { Line } from '@/pages/qr/menu';
import type { Category, Product } from '@/types/pos';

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
    total: number;
    menu_sent: boolean;
    lines: SavedLine[];
};
type Request = Record<string, unknown> & { qty: number };
type SavedLine = {
    request: Request;
    name: string;
    qty: number;
    options: string[];
    note: string | null;
};
type Method = { id: number; name: string; type: string };
type Props = {
    today: string;
    visitDay: string;
    month: string;
    waiting: Booking[];
    done: Booking[];
    methods: Method[];
    ramadan: boolean;
    tables: FloorTable[];
    menu?: Category[];
};
type Money = { amount: number | ''; method: string; paidOn: string };

const keep = { preserveScroll: true, preserveState: true };

/** Posts a form and closes it, unless a broken rule came back as a message. */
function send(
    method: 'post' | 'put',
    url: string,
    data: Parameters<typeof router.post>[1],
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
    visitDay,
    month,
    waiting,
    done,
    methods,
    ramadan,
    tables,
    menu,
}: Props) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };
    const maySeat =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.some((p) =>
            ['seat-bookings', 'manage-bookings'].includes(p),
        );
    const [arriving, setArriving] = useState<Booking | null>(null);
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

    const edit = (booking: Booking | 'new') => {
        setEditing(booking);

        if (!menu) {
            router.reload({ only: ['menu'] });
        }
    };

    if (editing) {
        return (
            <BookingForm
                booking={editing === 'new' ? null : editing}
                today={today}
                methods={methods}
                menu={menu}
                onClose={() => setEditing(null)}
            />
        );
    }

    return (
        <>
            <Head title="Booking" />
            <div className="mx-auto grid w-full max-w-[900px] gap-4 p-4 md:p-6">
                <PageHeader
                    title="Booking"
                    subtitle={`DP ${rupiah(held)} masih disimpan`}
                    actions={
                        <Button className="h-11" onClick={() => edit('new')}>
                            Tambah booking
                        </Button>
                    }
                />
                <BookingTabs current="dinein" ramadan={ramadan} />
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
                                                b.date === visitDay && (
                                                    <Badge>Hari ini</Badge>
                                                )}
                                            {view === 'waiting' &&
                                                b.date < visitDay && (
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
                                {b.lines.length > 0 && (
                                    <div className="grid gap-1">
                                        <OrderLines lines={b.lines} />
                                        <p className="text-sm text-muted-foreground tabular-nums">
                                            Perkiraan {rupiah(b.total)}
                                            {b.menu_sent
                                                ? ' · sudah masuk tagihan'
                                                : ''}
                                        </p>
                                    </div>
                                )}
                                {maySeat &&
                                    view === 'waiting' &&
                                    b.date === visitDay &&
                                    !b.open && (
                                        <Button
                                            className="h-12 w-full"
                                            onClick={() => setArriving(b)}
                                        >
                                            Tamu datang, pilih meja
                                        </Button>
                                    )}
                                {view === 'waiting' && !b.cancelled && (
                                    <div className="flex flex-wrap justify-end gap-2">
                                        {!b.outcome && (
                                            <>
                                                <Button
                                                    variant="outline"
                                                    className="h-11"
                                                    onClick={() => edit(b)}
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

            {arriving && (
                <ArrivalModal
                    booking={arriving}
                    tables={tables}
                    hasMenu={arriving.lines.length > 0 && !arriving.menu_sent}
                    onClose={() => setArriving(null)}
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
    menu,
    onClose,
}: {
    booking: Booking | null;
    today: string;
    methods: Method[];
    menu?: Category[];
    onClose: () => void;
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [name, setName] = useState(booking?.name ?? '');
    const [phone, setPhone] = useState(booking?.phone ?? '');
    const [date, setDate] = useState(booking?.date ?? '');
    const [pax, setPax] = useState(booking ? String(booking.pax) : '');
    const [note, setNote] = useState(booking?.note ?? '');
    const [items, setItems] = useState(() =>
        (booking?.lines ?? []).map((l, i) => ({
            key: `saved-${i}`,
            request: l.request,
            name: [l.name, ...l.options].join(' · '),
        })),
    );
    const [money, setMoney] = useState<Money>({
        amount: '',
        method: firstMethod(methods),
        paidOn: today,
    });
    const [query, setQuery] = useState('');
    const [picking, setPicking] = useState<Product | null>(null);
    const [busy, setBusy] = useState(false);
    const locked = !!booking?.menu_sent;
    const needle = query.trim().toLowerCase();
    const found = needle
        ? (menu ?? [])
              .flatMap((c) => c.products)
              .filter((p) => p.name.toLowerCase().includes(needle))
              .slice(0, 12)
        : [];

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
        setQuery('');
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const details = {
            name,
            phone,
            date,
            pax,
            note,
            items: items.map((i) => i.request),
        } as never as Record<string, string>;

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
    const itemError = Object.entries(errors).find(([key]) =>
        key.startsWith('items'),
    )?.[1];

    return (
        <>
            <Head title="Booking" />
            <form
                className="mx-auto grid w-full max-w-[1000px] gap-4 p-4 md:p-6"
                onSubmit={submit}
            >
                <PageHeader
                    title={booking ? `Ubah ${booking.code}` : 'Booking baru'}
                    actions={
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={onClose}
                        >
                            Kembali
                        </Button>
                    }
                />
                <div className="grid items-start gap-4 lg:grid-cols-2">
                    <div className="grid content-start gap-3 rounded-2xl border bg-card p-4">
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
                                        setPax(
                                            e.target.value.replace(/\D/g, ''),
                                        )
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
                        <Field label="Catatan (boleh kosong)">
                            <Input
                                className="h-11"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                        </Field>
                    </div>
                    <div className="grid content-start gap-3 rounded-2xl border bg-card p-4">
                        <p className="font-semibold">Pesanan (boleh kosong)</p>
                        {locked && (
                            <p className="text-sm text-muted-foreground">
                                Sudah masuk tagihan. Ubah lewat kasir.
                            </p>
                        )}
                        {items.map((i) => (
                            <div
                                key={i.key}
                                className="flex items-center justify-between gap-2 text-sm"
                            >
                                <span className="flex min-w-0 items-center gap-2">
                                    <Input
                                        aria-label={`Jumlah ${i.name}`}
                                        inputMode="numeric"
                                        className="h-11 w-16 text-center"
                                        disabled={locked}
                                        value={i.request.qty || ''}
                                        onChange={(e) => {
                                            const qty = Math.min(
                                                999,
                                                Number(
                                                    e.target.value.replace(
                                                        /\D/g,
                                                        '',
                                                    ),
                                                ),
                                            );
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
                                            );
                                        }}
                                    />
                                    {i.name}
                                </span>
                                {!locked && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-11"
                                        onClick={() =>
                                            setItems((all) =>
                                                all.filter(
                                                    (x) => x.key !== i.key,
                                                ),
                                            )
                                        }
                                    >
                                        Hapus
                                    </Button>
                                )}
                            </div>
                        ))}
                        {!locked && (
                            <>
                                <Input
                                    aria-label="Cari menu"
                                    placeholder={
                                        menu ? 'Cari menu' : 'Memuat menu…'
                                    }
                                    className="h-11"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                />
                                {needle && menu && found.length === 0 && (
                                    <p className="text-sm text-muted-foreground">
                                        Menu tidak ditemukan.
                                    </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    {found.map((p) => (
                                        <Button
                                            key={p.id}
                                            type="button"
                                            variant="outline"
                                            className="h-11"
                                            onClick={() => setPicking(p)}
                                        >
                                            {p.name} · {rupiah(p.price)}
                                        </Button>
                                    ))}
                                </div>
                            </>
                        )}
                        {itemError && (
                            <p className="text-sm text-destructive">
                                {itemError}
                            </p>
                        )}
                    </div>
                </div>
                <Button
                    type="submit"
                    className="h-12"
                    disabled={
                        !(name && phone && date && pax) ||
                        items.some((i) => !i.request.qty) ||
                        busy
                    }
                >
                    {busy ? 'Menyimpan…' : 'Simpan booking'}
                </Button>
            </form>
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
