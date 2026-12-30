import { Head, router, usePage } from '@inertiajs/react';
import type { FormEvent, ReactNode } from 'react';
import { useState } from 'react';
import { CategorySelect } from '@/components/booking/event';
import { OrderLines } from '@/components/pos/booking-seating';
import { FormBar, FormCard } from '@/components/pos/form-layout';
import { MenuLines, portions, savedItems } from '@/components/pos/menu-lines';
import type { SavedLine } from '@/components/pos/menu-lines';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    MoneyInput,
    PageHeader,
    Select,
    TextArea,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, hours, rupiah } from '@/lib/format';
import type { Category } from '@/types/pos';

export type DineIn = {
    id: number;
    code: string;
    name: string;
    phone: string;
    date: string;
    time: string | null;
    end_time: string | null;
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
    active: boolean;
    total: number;
    menu_sent: boolean;
    lines: SavedLine[];
    title: string | null;
    category_id: number | null;
    category: string | null;
};
export type Method = { id: number; name: string; type: string };
type Money = { amount: number | ''; method: string; paidOn: string };

const keep = { preserveScroll: true, preserveState: true };

/** Posts a form and closes it, unless a broken rule came back as a message. */
export function send(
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

/** One dine-in booking with its down payment and what can still be done with it. */
export function DineInCard({
    booking: b,
    visitDay,
    mayManage,
    maySeat,
    onEdit,
    onPay,
    onEnd,
    onArrive,
}: {
    booking: DineIn;
    visitDay: string;
    mayManage: boolean;
    maySeat: boolean;
    onEdit: () => void;
    onPay: () => void;
    onEnd: () => void;
    onArrive: () => void;
}) {
    return (
        <article className="grid gap-3 rounded-[14px] border bg-card p-4">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-52">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {b.name}
                        <Badge variant="outline">Dine-in</Badge>
                        {b.active && b.date === visitDay && (
                            <Badge>Hari ini</Badge>
                        )}
                        {b.active && b.date < visitDay && (
                            <Badge variant="destructive">Lewat tanggal</Badge>
                        )}
                        {(b.category || b.title) && (
                            <Badge variant="outline">
                                {[b.category, b.title]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </Badge>
                        )}
                        {b.cancelled && <Badge variant="outline">Batal</Badge>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                        {dateId(b.date)}
                        {b.time ? ` ${hours(b.time, b.end_time)}` : ''} ·{' '}
                        {b.pax} orang ·{' '}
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
                            ? `Dibayar ${rupiah(b.amount)}`
                            : 'Belum bayar'}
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
                        {b.menu_sent ? ' · sudah masuk tagihan' : ''}
                    </p>
                </div>
            )}
            {maySeat && b.active && b.date === visitDay && !b.open && (
                <Button className="h-12 w-full" onClick={onArrive}>
                    Tamu datang, pilih meja
                </Button>
            )}
            {mayManage && b.active && !b.cancelled && (
                <div className="flex flex-wrap justify-end gap-2">
                    {!b.outcome && (
                        <>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={onEdit}
                            >
                                Ubah
                            </Button>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={onPay}
                            >
                                Catat pembayaran
                            </Button>
                        </>
                    )}
                    {!b.open && (
                        <Button
                            variant="ghost"
                            className="h-11 text-destructive"
                            onClick={onEnd}
                        >
                            Batalkan
                        </Button>
                    )}
                </div>
            )}
        </article>
    );
}

export function EndDineInModal({
    booking: ending,
    onClose,
}: {
    booking: DineIn;
    onClose: () => void;
}) {
    return (
        <Modal
            open
            onClose={() => onClose()}
            title={`Batalkan booking ${ending.name}?`}
            description={
                ending.left > 0
                    ? `Pembayaran ${rupiah(ending.left)} belum dipakai. Pilihan ini tidak bisa diulang.`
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
                                    () => onClose(),
                                )
                            }
                        >
                            {back ? 'Uang dikembalikan' : 'Uang hangus'}
                        </Button>
                    ))}
                </div>
            ) : (
                <Button
                    variant="destructive"
                    className="h-12"
                    onClick={() =>
                        send('post', `/dp/${ending.id}/cancel`, {}, () =>
                            onClose(),
                        )
                    }
                >
                    Batalkan booking
                </Button>
            )}
        </Modal>
    );
}

export function DineInForm({
    booking,
    today,
    methods,
    menu,
    categories,
    onClose,
    switcher,
}: {
    switcher?: ReactNode;
    booking: DineIn | null;
    categories: { id: number; name: string }[];
    today: string;
    methods: Method[];
    menu?: Category[];
    onClose: () => void;
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [name, setName] = useState(booking?.name ?? '');
    const [phone, setPhone] = useState(booking?.phone ?? '');
    const [date, setDate] = useState(booking?.date ?? '');
    const [time, setTime] = useState(booking?.time ?? '');
    const [endTime, setEndTime] = useState(booking?.end_time ?? '');
    const [pax, setPax] = useState(booking ? String(booking.pax) : '');
    const [note, setNote] = useState(booking?.note ?? '');
    const [items, setItems] = useState(() => savedItems(booking?.lines ?? []));
    const [title, setTitle] = useState(booking?.title ?? '');
    const [category, setCategory] = useState(
        String(booking?.category_id ?? ''),
    );
    const [money, setMoney] = useState<Money>({
        amount: '',
        method: firstMethod(methods),
        paidOn: today,
    });
    const [busy, setBusy] = useState(false);
    const locked = !!booking?.menu_sent;
    const submit = (e: FormEvent) => {
        e.preventDefault();
        const details = {
            name,
            phone,
            date,
            pax,
            note,
            time,
            end_time: endTime,
            title,
            event_category_id: category,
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
                className="mx-auto grid w-full max-w-[680px] gap-4 p-4 md:p-6 lg:max-w-[1040px]"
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
                {switcher}
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                    <div className="grid min-w-0 content-start gap-4">
                        <FormCard title="Tamu">
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="min-w-0 flex-1 basis-52">
                                    <Field label="Nama" error={errors.name}>
                                        <Input
                                            className="h-11"
                                            value={name}
                                            onChange={(e) =>
                                                setName(e.target.value)
                                            }
                                        />
                                    </Field>
                                </div>
                                <div className="w-44">
                                    <Field
                                        label="Nomor WA"
                                        error={errors.phone}
                                    >
                                        <Input
                                            className="h-11"
                                            inputMode="tel"
                                            value={phone}
                                            onChange={(e) =>
                                                setPhone(e.target.value)
                                            }
                                        />
                                    </Field>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="w-40">
                                    <Field
                                        label="Tanggal datang"
                                        error={errors.date}
                                    >
                                        <Input
                                            type="date"
                                            min={
                                                booking && booking.date < today
                                                    ? booking.date
                                                    : today
                                            }
                                            className="h-11"
                                            value={date}
                                            onChange={(e) =>
                                                setDate(e.target.value)
                                            }
                                        />
                                    </Field>
                                </div>
                                <div className="w-20">
                                    <Field label="Orang" error={errors.pax}>
                                        <Input
                                            className="h-11"
                                            inputMode="numeric"
                                            value={pax}
                                            onChange={(e) =>
                                                setPax(
                                                    e.target.value.replace(
                                                        /\D/g,
                                                        '',
                                                    ),
                                                )
                                            }
                                        />
                                    </Field>
                                </div>
                                <div className="flex gap-3">
                                    <div className="w-28">
                                        <Field
                                            label="Jam mulai"
                                            error={errors.time}
                                        >
                                            <Input
                                                type="time"
                                                className="h-11"
                                                value={time}
                                                onChange={(e) =>
                                                    setTime(e.target.value)
                                                }
                                            />
                                        </Field>
                                    </div>
                                    <div className="w-28">
                                        <Field
                                            label="Jam selesai"
                                            error={errors.end_time}
                                        >
                                            <Input
                                                type="time"
                                                className="h-11"
                                                value={endTime}
                                                onChange={(e) =>
                                                    setEndTime(e.target.value)
                                                }
                                            />
                                        </Field>
                                    </div>
                                </div>
                            </div>
                        </FormCard>
                        <FormCard title="Jenis booking">
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="w-52">
                                    <CategorySelect
                                        empty="Dine-in"
                                        categories={categories}
                                        value={category}
                                        onChange={setCategory}
                                        error={errors.event_category_id}
                                    />
                                </div>
                                <div className="min-w-0 flex-1 basis-52">
                                    <Field
                                        label="Nama acara"
                                        error={errors.title}
                                    >
                                        <Input
                                            className="h-11"
                                            maxLength={120}
                                            value={title}
                                            onChange={(e) =>
                                                setTitle(e.target.value)
                                            }
                                        />
                                    </Field>
                                </div>
                            </div>
                        </FormCard>
                        {!booking && (
                            <FormCard title="Pembayaran (DP atau lunas, boleh kosong)">
                                <div className="flex flex-wrap items-start gap-3 [&>div]:w-44">
                                    <MoneyFields
                                        label="Jumlah"
                                        money={money}
                                        onChange={setMoney}
                                        methods={methods}
                                        today={today}
                                    />
                                </div>
                            </FormCard>
                        )}
                    </div>
                    <div className="grid min-w-0 content-start gap-4">
                        <MenuLines
                            menu={menu}
                            items={items}
                            setItems={setItems}
                            locked={locked}
                            error={itemError}
                        />
                        <FormCard title="Catatan">
                            <TextArea
                                aria-label="Catatan"
                                maxLength={200}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                        </FormCard>
                    </div>
                </div>
                <FormBar
                    summary={
                        name && phone && date && pax
                            ? portions(items)
                            : 'Isi nama, WA, tanggal, orang'
                    }
                    label={busy ? 'Menyimpan…' : 'Simpan booking'}
                    disabled={
                        !(name && phone && date && pax) ||
                        items.some((i) => !i.request.qty) ||
                        busy
                    }
                />
            </form>
        </>
    );
}

export function PayForm({
    booking,
    today,
    methods,
    onClose,
}: {
    booking: DineIn;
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
        <Modal
            open
            onClose={onClose}
            title={`Catat pembayaran ${booking.name}`}
        >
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
                    label="Jumlah"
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
                    {busy ? 'Menyimpan…' : 'Simpan pembayaran'}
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
            {!!money.amount && (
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
            )}
            {/* without an amount nothing was paid, so there is no method or date to show */}
            {!money.amount ? null : isCash(money, methods) ? (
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
