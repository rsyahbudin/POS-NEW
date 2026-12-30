import { Head, Link, router, usePage } from '@inertiajs/react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { OrderLines } from '@/components/pos/booking-seating';
import { BookingTabs } from '@/components/pos/booking-tabs';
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
    Tabs,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';
import type { Category as Menu } from '@/types/pos';

type Row = {
    type: 'event' | 'dinein';
    id: number;
    code: string;
    title: string | null;
    name: string;
    phone: string | null;
    date: string;
    time: string | null;
    pax: number;
    place: string | null;
    value: number | null;
    category_id: number | null;
    category: string | null;
    billing: string | null;
    invoice_no: string | null;
    note: string | null;
    cancelled: boolean;
    event: boolean;
    via: 'kasir' | 'invoice';
    entered_value?: number | null;
    total?: number;
    lines?: SavedLine[];
    printed?: boolean;
};
type Category = { id: number; name: string };
type Props = {
    month: string;
    today: string;
    ramadan: boolean;
    rows: Row[];
    billing: Record<string, string>;
    categories: Category[];
    menu?: Menu[];
};

const keep = { preserveScroll: true, preserveState: true };

export default function Events({
    month,
    today,
    ramadan,
    rows,
    billing,
    categories,
    menu,
}: Props) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };
    // a booking paid at the till is written on the dine-in page
    const tillToo =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes('record-dp');
    const [choosing, setChoosing] = useState(false);
    const [managing, setManaging] = useState(false);
    const [show, setShow] = useState<'all' | 'event' | 'dinein'>('all');
    const [editing, setEditing] = useState<Row | 'new' | null>(null);
    const [cancelling, setCancelling] = useState<Row | null>(null);
    const list = rows.filter(
        (r) => show === 'all' || r.event === (show === 'event'),
    );
    const coming = list.filter((r) => !r.cancelled);
    const sum = (of: Row[]) => of.reduce((all, r) => all + (r.value ?? 0), 0);
    const kindOf = (r: Row) =>
        r.event ? (r.category ?? 'Tanpa kategori') : 'Dine-in';

    const edit = (row: Row | 'new') => {
        setEditing(row);

        if (!menu) {
            router.reload({ only: ['menu'] });
        }
    };

    if (editing) {
        return (
            <EventForm
                event={editing === 'new' ? null : editing}
                today={today}
                billing={billing}
                categories={categories}
                menu={menu}
                onClose={() => setEditing(null)}
            />
        );
    }
    const byCategory = [...new Set(coming.map(kindOf))].map((name) => {
        const same = coming.filter((r) => kindOf(r) === name);

        return { name, count: same.length, value: sum(same) };
    });

    return (
        <>
            <Head title="Booking" />
            <div className="mx-auto grid w-full max-w-[900px] gap-4 p-4 md:p-6">
                <PageHeader
                    title="Booking"
                    subtitle="Catatan acara dan rekap per bulan"
                    actions={
                        <Button
                            className="h-11"
                            onClick={() =>
                                tillToo ? setChoosing(true) : edit('new')
                            }
                        >
                            Tambah acara
                        </Button>
                    }
                />
                <BookingTabs current="event" ramadan={ramadan} />
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        type="month"
                        aria-label="Bulan"
                        className="h-11 w-44"
                        value={month}
                        onChange={(e) =>
                            e.target.value &&
                            router.get(
                                '/acara',
                                { month: e.target.value },
                                keep,
                            )
                        }
                    />
                    <Button asChild variant="outline" className="h-11">
                        <a href={`/acara/export?month=${month}`}>Unduh Excel</a>
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11"
                        onClick={() => setManaging(true)}
                    >
                        Kelola kategori
                    </Button>
                </div>
                <Tabs
                    value={show}
                    onChange={setShow}
                    tabs={[
                        { id: 'all', label: 'Semua' },
                        { id: 'event', label: 'Acara' },
                        { id: 'dinein', label: 'Dine-in' },
                    ]}
                />
                <dl className="grid grid-cols-[auto_auto_1fr] gap-6 rounded-xl border bg-card p-4 tabular-nums">
                    {[
                        ['Booking', String(coming.length)],
                        [
                            'Orang',
                            String(coming.reduce((n, r) => n + r.pax, 0)),
                        ],
                        ['Nilai', rupiah(sum(coming))],
                    ].map(([label, value]) => (
                        <div key={label} className="min-w-0">
                            <dt className="text-sm text-muted-foreground">
                                {label}
                            </dt>
                            <dd className="font-semibold">{value}</dd>
                        </div>
                    ))}
                </dl>
                {byCategory.length > 1 && (
                    <ul
                        aria-label="Per kategori"
                        className="divide-y rounded-xl border bg-card text-sm tabular-nums"
                    >
                        {byCategory.map((c) => (
                            <li
                                key={c.name}
                                className="flex justify-between gap-3 px-4 py-2.5"
                            >
                                <span>
                                    {c.name} · {c.count} booking
                                </span>
                                <span className="font-medium">
                                    {rupiah(c.value)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                {list.length === 0 ? (
                    <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                        Belum ada booking di bulan ini.
                    </p>
                ) : (
                    <ul className="divide-y rounded-xl border bg-card">
                        {list.map((r) => (
                            <li
                                key={`${r.type}-${r.id}`}
                                className="grid gap-2 p-4"
                            >
                                <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                                    <div className="min-w-0 flex-1 basis-52">
                                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                                            {r.title ?? r.name}
                                            <Badge variant="outline">
                                                {r.event
                                                    ? (r.category ?? 'Acara')
                                                    : 'Dine-in'}
                                            </Badge>
                                            {r.cancelled && (
                                                <Badge variant="destructive">
                                                    Batal
                                                </Badge>
                                            )}
                                        </p>
                                        <p className="text-sm text-muted-foreground">
                                            {dateId(r.date)}
                                            {r.time ? ` ${r.time}` : ''} ·{' '}
                                            {r.pax} orang
                                            {r.place ? ` · ${r.place}` : ''}
                                        </p>
                                        <p className="text-sm text-muted-foreground">
                                            {r.title ? `${r.name} · ` : ''}
                                            {r.phone && (
                                                <>
                                                    <a
                                                        className="underline underline-offset-2"
                                                        href={`https://wa.me/${r.phone}`}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                    >
                                                        {r.phone}
                                                    </a>{' '}
                                                    ·{' '}
                                                </>
                                            )}
                                            {r.code}
                                        </p>
                                        {r.note && (
                                            <p className="text-sm whitespace-pre-line text-muted-foreground">
                                                {r.note}
                                            </p>
                                        )}
                                    </div>
                                    <div className="tabular-nums sm:text-right">
                                        <p className="font-semibold">
                                            {r.value === null
                                                ? '—'
                                                : rupiah(r.value)}
                                        </p>
                                        {r.event && r.via === 'kasir' && (
                                            <p className="text-sm text-muted-foreground">
                                                Bayar di kasir
                                            </p>
                                        )}
                                        {r.billing && (
                                            <p className="text-sm text-muted-foreground">
                                                {billing[r.billing]}
                                                {r.invoice_no
                                                    ? ` · ${r.invoice_no}`
                                                    : ''}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                {!!r.lines?.length && (
                                    <OrderLines lines={r.lines} />
                                )}
                                {r.type === 'event' && !r.cancelled && (
                                    <div className="flex flex-wrap justify-end gap-2">
                                        {!!r.lines?.length && (
                                            <Button
                                                className="h-11"
                                                onClick={() =>
                                                    router.post(
                                                        `/acara/${r.id}/print`,
                                                        {},
                                                        keep,
                                                    )
                                                }
                                            >
                                                {r.printed
                                                    ? 'Cetak ulang pesanan'
                                                    : 'Cetak pesanan'}
                                            </Button>
                                        )}
                                        <Button
                                            variant="outline"
                                            className="h-11"
                                            onClick={() => edit(r)}
                                        >
                                            Ubah
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            className="h-11 text-destructive"
                                            onClick={() => setCancelling(r)}
                                        >
                                            Batalkan
                                        </Button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {choosing && (
                <Modal
                    open
                    onClose={() => setChoosing(false)}
                    title="Acara dibayar lewat apa?"
                >
                    <div className="grid gap-2">
                        <Button asChild className="h-auto py-3">
                            <Link href="/dp?new=acara">
                                <span className="grid">
                                    <span>Kasir (pakai paket)</span>
                                    <span className="text-xs opacity-80">
                                        DP dulu, tambahan masuk tagihan yang
                                        sama
                                    </span>
                                </span>
                            </Link>
                        </Button>
                        <Button
                            variant="outline"
                            className="h-auto py-3"
                            onClick={() => {
                                setChoosing(false);
                                edit('new');
                            }}
                        >
                            <span className="grid">
                                <span>Invoice finance</span>
                                <span className="text-xs opacity-80">
                                    Hanya dicatat, tidak masuk kasir
                                </span>
                            </span>
                        </Button>
                    </div>
                </Modal>
            )}
            {managing && (
                <Categories
                    categories={categories}
                    onClose={() => setManaging(false)}
                />
            )}
            {cancelling && (
                <Modal
                    open
                    onClose={() => setCancelling(null)}
                    title={`Batalkan ${cancelling.title}?`}
                    description="Acara yang dibatalkan tetap ada di rekap dan tidak bisa dibuka lagi."
                >
                    <Button
                        variant="destructive"
                        className="h-12"
                        onClick={() =>
                            router.post(
                                `/acara/${cancelling.id}/cancel`,
                                {},
                                {
                                    ...keep,
                                    onSuccess: () => setCancelling(null),
                                },
                            )
                        }
                    >
                        Batalkan acara
                    </Button>
                </Modal>
            )}
        </>
    );
}

function EventForm({
    event,
    today,
    billing,
    categories,
    menu,
    onClose,
}: {
    event: Row | null;
    today: string;
    billing: Record<string, string>;
    categories: Category[];
    menu?: Menu[];
    onClose: () => void;
}) {
    const [form, setForm] = useState({
        title: event?.title ?? '',
        name: event?.name ?? '',
        phone: event?.phone ?? '',
        date: event?.date ?? today,
        time: event?.time ?? '',
        pax: event ? String(event.pax) : '',
        place: event?.place ?? '',
        billing: event?.billing ?? 'unpaid',
        invoice_no: event?.invoice_no ?? '',
        note: event?.note ?? '',
        event_category_id: String(event?.category_id ?? ''),
    });
    const [value, setValue] = useState<number | ''>(event?.entered_value ?? '');
    const [items, setItems] = useState(() => savedItems(event?.lines ?? []));
    const errors = usePage().props.errors as Record<string, string>;
    const itemError = Object.entries(errors).find(([key]) =>
        key.startsWith('items'),
    )?.[1];
    const set =
        (key: keyof typeof form) => (e: { target: { value: string } }) =>
            setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = (e: FormEvent) => {
        e.preventDefault();
        router[event ? 'put' : 'post'](
            event ? `/acara/${event.id}` : '/acara',
            {
                ...form,
                value: value === '' ? null : value,
                items: items.map((i) => i.request),
            } as never as Record<string, string>,
            {
                ...keep,
                onSuccess: (page) => {
                    const flash = (page.props as { flash?: { error?: string } })
                        .flash;

                    if (!flash?.error) {
                        onClose();
                    }
                },
            },
        );
    };

    return (
        <>
            <Head title="Booking" />
            <form
                onSubmit={submit}
                className="mx-auto grid w-full max-w-[1000px] gap-4 p-4 md:p-6"
            >
                <PageHeader
                    title={event ? `Ubah ${event.code}` : 'Acara baru'}
                    subtitle="Dibayar lewat invoice finance, tidak masuk kasir"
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
                    <div className="grid min-w-0 content-start gap-4">
                        <FormCard title="Acara">
                            <Field label="Nama acara" error={errors.title}>
                                <Input
                                    required
                                    maxLength={120}
                                    className="h-11"
                                    value={form.title}
                                    onChange={set('title')}
                                />
                            </Field>
                            <Field
                                label="Kategori"
                                error={errors.event_category_id}
                            >
                                <Select
                                    value={form.event_category_id}
                                    onChange={set('event_category_id')}
                                >
                                    <option value="">Tanpa kategori</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Tanggal" error={errors.date}>
                                    <Input
                                        type="date"
                                        required
                                        className="h-11"
                                        value={form.date}
                                        onChange={set('date')}
                                    />
                                </Field>
                                <Field label="Jam" error={errors.time}>
                                    <Input
                                        type="time"
                                        className="h-11"
                                        value={form.time}
                                        onChange={set('time')}
                                    />
                                </Field>
                                <Field label="Orang" error={errors.pax}>
                                    <Input
                                        type="number"
                                        required
                                        min={1}
                                        inputMode="numeric"
                                        className="h-11"
                                        value={form.pax}
                                        onChange={set('pax')}
                                    />
                                </Field>
                                <Field label="Tempat" error={errors.place}>
                                    <Input
                                        maxLength={100}
                                        className="h-11"
                                        value={form.place}
                                        onChange={set('place')}
                                    />
                                </Field>
                            </div>
                        </FormCard>
                        <FormCard title="Pemesan">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field label="Nama" error={errors.name}>
                                    <Input
                                        required
                                        maxLength={80}
                                        className="h-11"
                                        value={form.name}
                                        onChange={set('name')}
                                    />
                                </Field>
                                <Field label="Nomor WA" error={errors.phone}>
                                    <Input
                                        inputMode="tel"
                                        maxLength={20}
                                        className="h-11"
                                        value={form.phone}
                                        onChange={set('phone')}
                                    />
                                </Field>
                            </div>
                        </FormCard>
                        <FormCard title="Invoice">
                            <Field
                                label="Nilai acara"
                                hint="Kosong: pakai harga menu"
                                error={errors.value}
                            >
                                <MoneyInput value={value} onChange={setValue} />
                            </Field>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field label="Status" error={errors.billing}>
                                    <Select
                                        value={form.billing}
                                        onChange={set('billing')}
                                    >
                                        {Object.entries(billing).map(
                                            ([id, label]) => (
                                                <option key={id} value={id}>
                                                    {label}
                                                </option>
                                            ),
                                        )}
                                    </Select>
                                </Field>
                                <Field
                                    label="Nomor invoice"
                                    error={errors.invoice_no}
                                >
                                    <Input
                                        maxLength={60}
                                        className="h-11"
                                        value={form.invoice_no}
                                        onChange={set('invoice_no')}
                                    />
                                </Field>
                            </div>
                        </FormCard>
                    </div>
                    <div className="grid min-w-0 content-start gap-4">
                        <MenuLines
                            menu={menu}
                            items={items}
                            setItems={setItems}
                            error={itemError}
                        />
                        <FormCard title="Catatan">
                            <TextArea
                                aria-label="Catatan"
                                maxLength={1000}
                                value={form.note}
                                onChange={set('note')}
                            />
                        </FormCard>
                    </div>
                </div>
                <FormBar
                    summary={portions(items)}
                    label="Simpan acara"
                    disabled={items.some((i) => !i.request.qty)}
                />
            </form>
        </>
    );
}

function Categories({
    categories,
    onClose,
}: {
    categories: Category[];
    onClose: () => void;
}) {
    const [name, setName] = useState('');

    return (
        <Modal
            open
            onClose={onClose}
            title="Kategori acara"
            description="Menghapus kategori tidak menghapus acaranya."
        >
            <div className="grid gap-2">
                {categories.map((c) => (
                    <form
                        key={c.id}
                        className="flex gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            const next = new FormData(e.currentTarget).get(
                                'name',
                            );
                            router.put(
                                `/acara-kategori/${c.id}`,
                                { name: next as string },
                                keep,
                            );
                        }}
                    >
                        <Input
                            name="name"
                            aria-label={`Nama kategori ${c.name}`}
                            required
                            maxLength={60}
                            defaultValue={c.name}
                            className="h-11 min-w-0"
                        />
                        <Button
                            type="submit"
                            variant="outline"
                            className="h-11"
                        >
                            Simpan
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-11 text-destructive"
                            onClick={() =>
                                router.delete(`/acara-kategori/${c.id}`, keep)
                            }
                        >
                            Hapus
                        </Button>
                    </form>
                ))}
                <form
                    className="flex gap-2 border-t pt-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        router.post(
                            '/acara-kategori',
                            { name },
                            { ...keep, onSuccess: () => setName('') },
                        );
                    }}
                >
                    <Input
                        aria-label="Kategori baru"
                        placeholder="Kategori baru"
                        required
                        maxLength={60}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="h-11 min-w-0"
                    />
                    <Button type="submit" className="h-11">
                        Tambah
                    </Button>
                </form>
            </div>
        </Modal>
    );
}
