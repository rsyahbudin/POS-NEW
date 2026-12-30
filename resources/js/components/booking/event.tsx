import { Head, router, usePage } from '@inertiajs/react';
import type { FormEvent, ReactNode } from 'react';
import { useState } from 'react';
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
import type { Category as Menu } from '@/types/pos';

export type EventRow = {
    type: 'event' | 'dinein';
    id: number;
    code: string;
    title: string | null;
    name: string;
    phone: string | null;
    date: string;
    time: string | null;
    end_time: string | null;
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
export type EventCategory = { id: number; name: string };
const keep = { preserveScroll: true, preserveState: true };

/** One event billed by invoice. */
export function EventCard({
    event: r,
    billing,
    onEdit,
    onCancel,
}: {
    event: EventRow;
    billing: Record<string, string>;
    onEdit: () => void;
    onCancel: () => void;
}) {
    return (
        <article className="grid gap-2 rounded-[14px] border bg-card p-4">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1 basis-52">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {r.title ?? r.name}
                        <Badge variant="outline">
                            {r.event ? (r.category ?? 'Acara') : 'Dine-in'}
                        </Badge>
                        {r.cancelled && (
                            <Badge variant="destructive">Batal</Badge>
                        )}
                    </p>
                    <p className="text-sm text-muted-foreground">
                        {dateId(r.date)}
                        {r.time ? ` ${hours(r.time, r.end_time)}` : ''} ·{' '}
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
                        {r.value === null ? '—' : rupiah(r.value)}
                    </p>
                    {r.event && r.via === 'kasir' && (
                        <p className="text-sm text-muted-foreground">
                            Bayar di kasir
                        </p>
                    )}
                    {r.billing && (
                        <p className="text-sm text-muted-foreground">
                            {billing[r.billing]}
                            {r.invoice_no ? ` · ${r.invoice_no}` : ''}
                        </p>
                    )}
                </div>
            </div>
            {!!r.lines?.length && <OrderLines lines={r.lines} />}
            {r.type === 'event' && !r.cancelled && (
                <div className="flex flex-wrap justify-end gap-2">
                    {!!r.lines?.length && (
                        <Button
                            className="h-11"
                            onClick={() =>
                                router.post(`/acara/${r.id}/print`, {}, keep)
                            }
                        >
                            {r.printed
                                ? 'Cetak ulang pesanan'
                                : 'Cetak pesanan'}
                        </Button>
                    )}
                    <Button variant="outline" className="h-11" onClick={onEdit}>
                        Ubah
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11 text-destructive"
                        onClick={onCancel}
                    >
                        Batalkan
                    </Button>
                </div>
            )}
        </article>
    );
}

export function CancelEventModal({
    event: cancelling,
    onClose,
}: {
    event: EventRow;
    onClose: () => void;
}) {
    return (
        <Modal
            open
            onClose={() => onClose()}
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
                            onSuccess: () => onClose(),
                        },
                    )
                }
            >
                Batalkan acara
            </Button>
        </Modal>
    );
}

export function EventForm({
    event,
    today,
    billing,
    categories,
    menu,
    onClose,
    switcher,
}: {
    switcher?: ReactNode;
    event: EventRow | null;
    today: string;
    billing: Record<string, string>;
    categories: EventCategory[];
    menu?: Menu[];
    onClose: () => void;
}) {
    const [form, setForm] = useState({
        title: event?.title ?? '',
        name: event?.name ?? '',
        phone: event?.phone ?? '',
        date: event?.date ?? today,
        time: event?.time ?? '',
        end_time: event?.end_time ?? '',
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
                className="mx-auto grid w-full max-w-[680px] gap-4 p-4 md:p-6 lg:max-w-[1040px]"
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
                {switcher}
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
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
                            <div className="w-52">
                                <CategorySelect
                                    empty="Tanpa jenis"
                                    categories={categories}
                                    value={form.event_category_id}
                                    onChange={(id) =>
                                        setForm((f) => ({
                                            ...f,
                                            event_category_id: id,
                                        }))
                                    }
                                    error={errors.event_category_id}
                                />
                            </div>
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="w-40">
                                    <Field label="Tanggal" error={errors.date}>
                                        <Input
                                            type="date"
                                            required
                                            className="h-11"
                                            value={form.date}
                                            onChange={set('date')}
                                        />
                                    </Field>
                                </div>
                                <div className="w-28">
                                    <Field
                                        label="Jam mulai"
                                        error={errors.time}
                                    >
                                        <Input
                                            type="time"
                                            required
                                            className="h-11"
                                            value={form.time}
                                            onChange={set('time')}
                                        />
                                    </Field>
                                </div>
                                <div className="w-32">
                                    <Field
                                        label="Selesai (opsional)"
                                        error={errors.end_time}
                                    >
                                        <Input
                                            type="time"
                                            className="h-11"
                                            value={form.end_time}
                                            onChange={set('end_time')}
                                        />
                                    </Field>
                                </div>
                                <div className="w-20">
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
                                </div>
                                <div className="w-full max-w-72">
                                    <Field label="Tempat" error={errors.place}>
                                        <Input
                                            maxLength={100}
                                            className="h-11"
                                            value={form.place}
                                            onChange={set('place')}
                                        />
                                    </Field>
                                </div>
                            </div>
                        </FormCard>
                        <FormCard title="Pemesan">
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="min-w-0 flex-1 basis-52">
                                    <Field label="Nama" error={errors.name}>
                                        <Input
                                            required
                                            maxLength={80}
                                            className="h-11"
                                            value={form.name}
                                            onChange={set('name')}
                                        />
                                    </Field>
                                </div>
                                <div className="w-44">
                                    <Field
                                        label="Nomor WA"
                                        error={errors.phone}
                                    >
                                        <Input
                                            inputMode="tel"
                                            maxLength={20}
                                            className="h-11"
                                            value={form.phone}
                                            onChange={set('phone')}
                                        />
                                    </Field>
                                </div>
                            </div>
                        </FormCard>
                        <FormCard title="Invoice">
                            <div className="w-52">
                                <Field
                                    label="Nilai acara"
                                    hint="Kosong: pakai harga menu"
                                    error={errors.value}
                                >
                                    <MoneyInput
                                        value={value}
                                        onChange={setValue}
                                    />
                                </Field>
                            </div>
                            <div className="flex flex-wrap items-start gap-3">
                                <div className="w-40">
                                    <Field
                                        label="Status"
                                        error={errors.billing}
                                    >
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
                                </div>
                                <div className="min-w-0 flex-1 basis-52">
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

/** The event type field, with adding and editing the list from the dropdown itself. */
export function CategorySelect({
    empty,
    categories,
    value,
    onChange,
    error,
}: {
    empty: string;
    categories: EventCategory[];
    value: string;
    onChange: (id: string) => void;
    error?: string;
}) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };
    const mayManage =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes('manage-event-bookings');
    const [managing, setManaging] = useState(false);

    return (
        <>
            <Field label="Jenis" error={error}>
                <Select
                    value={value}
                    onChange={(e) =>
                        e.target.value === 'manage'
                            ? setManaging(true)
                            : onChange(e.target.value)
                    }
                >
                    <option value="">{empty}</option>
                    {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                            {c.name}
                        </option>
                    ))}
                    {mayManage && (
                        <option value="manage">
                            + Tambah atau ubah jenis…
                        </option>
                    )}
                </Select>
            </Field>
            {managing && (
                <Categories
                    categories={categories}
                    onClose={() => {
                        setManaging(false);

                        // the chosen one may just have been removed
                        if (!categories.some((c) => String(c.id) === value)) {
                            onChange('');
                        }
                    }}
                />
            )}
        </>
    );
}

export function Categories({
    categories,
    onClose,
}: {
    categories: EventCategory[];
    onClose: () => void;
}) {
    const [name, setName] = useState('');
    // only the list is asked for again, so a form behind this window keeps its menu
    const only = { ...keep, only: ['categories', 'flash', 'errors'] };

    return (
        <Modal
            open
            onClose={onClose}
            title="Jenis acara"
            description="Menghapus jenis tidak menghapus acaranya."
        >
            <div className="grid gap-2">
                {categories.map((c) => (
                    <form
                        key={c.id}
                        className="flex gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            // the window sits inside the booking form in React's tree
                            e.stopPropagation();
                            const next = new FormData(e.currentTarget).get(
                                'name',
                            );
                            router.put(
                                `/acara-kategori/${c.id}`,
                                { name: next as string },
                                only,
                            );
                        }}
                    >
                        <Input
                            name="name"
                            aria-label={`Nama jenis ${c.name}`}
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
                                router.delete(`/acara-kategori/${c.id}`, only)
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
                        e.stopPropagation();
                        router.post(
                            '/acara-kategori',
                            { name },
                            { ...only, onSuccess: () => setName('') },
                        );
                    }}
                >
                    <Input
                        aria-label="Jenis baru"
                        placeholder="Jenis baru"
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
