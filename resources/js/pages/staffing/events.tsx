import { Head, router } from '@inertiajs/react';
import type { FormEvent } from 'react';
import { useState } from 'react';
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
    billing: string | null;
    invoice_no: string | null;
    note: string | null;
    cancelled: boolean;
};
type Props = {
    month: string;
    today: string;
    ramadan: boolean;
    rows: Row[];
    billing: Record<string, string>;
};

const keep = { preserveScroll: true, preserveState: true };

export default function Events({
    month,
    today,
    ramadan,
    rows,
    billing,
}: Props) {
    const [show, setShow] = useState<'all' | 'event' | 'dinein'>('all');
    const [editing, setEditing] = useState<Row | 'new' | null>(null);
    const [cancelling, setCancelling] = useState<Row | null>(null);
    const list = rows.filter((r) => show === 'all' || r.type === show);
    const coming = list.filter((r) => !r.cancelled);
    const sum = (of: Row[]) => of.reduce((all, r) => all + (r.value ?? 0), 0);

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
                            onClick={() => setEditing('new')}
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
                            <dd className="font-semibold">
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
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
                                                {r.type === 'event'
                                                    ? 'Acara'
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
                                {r.type === 'event' && !r.cancelled && (
                                    <div className="flex justify-end gap-2">
                                        <Button
                                            variant="outline"
                                            className="h-11"
                                            onClick={() => setEditing(r)}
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

            {editing && (
                <EventForm
                    event={editing === 'new' ? null : editing}
                    today={today}
                    billing={billing}
                    onClose={() => setEditing(null)}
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
    onClose,
}: {
    event: Row | null;
    today: string;
    billing: Record<string, string>;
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
    });
    const [value, setValue] = useState<number | ''>(event?.value ?? '');
    const set =
        (key: keyof typeof form) => (e: { target: { value: string } }) =>
            setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = (e: FormEvent) => {
        e.preventDefault();
        router[event ? 'put' : 'post'](
            event ? `/acara/${event.id}` : '/acara',
            { ...form, value: value === '' ? null : value },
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
        <Modal
            open
            onClose={onClose}
            title={event ? 'Ubah acara' : 'Tambah acara'}
            description="Hanya catatan. Pembayaran lewat invoice finance, tidak masuk kasir."
        >
            <form onSubmit={submit} className="grid gap-3">
                <Field label="Nama acara">
                    <Input
                        required
                        maxLength={120}
                        className="h-11"
                        value={form.title}
                        onChange={set('title')}
                    />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Nama pemesan">
                        <Input
                            required
                            maxLength={80}
                            className="h-11"
                            value={form.name}
                            onChange={set('name')}
                        />
                    </Field>
                    <Field label="Nomor WA (opsional)">
                        <Input
                            inputMode="tel"
                            maxLength={20}
                            className="h-11"
                            value={form.phone}
                            onChange={set('phone')}
                        />
                    </Field>
                    <Field label="Tanggal">
                        <Input
                            type="date"
                            required
                            className="h-11"
                            value={form.date}
                            onChange={set('date')}
                        />
                    </Field>
                    <Field label="Jam (opsional)">
                        <Input
                            type="time"
                            className="h-11"
                            value={form.time}
                            onChange={set('time')}
                        />
                    </Field>
                    <Field label="Jumlah orang">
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
                    <Field label="Tempat (opsional)">
                        <Input
                            maxLength={100}
                            className="h-11"
                            value={form.place}
                            onChange={set('place')}
                        />
                    </Field>
                    <Field label="Nilai acara (opsional)">
                        <MoneyInput value={value} onChange={setValue} />
                    </Field>
                    <Field label="Pembayaran">
                        <Select value={form.billing} onChange={set('billing')}>
                            {Object.entries(billing).map(([id, label]) => (
                                <option key={id} value={id}>
                                    {label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                </div>
                <Field label="Nomor invoice (opsional)">
                    <Input
                        maxLength={60}
                        className="h-11"
                        value={form.invoice_no}
                        onChange={set('invoice_no')}
                    />
                </Field>
                <Field label="Catatan (opsional)">
                    <textarea
                        maxLength={1000}
                        className="min-h-24 rounded-xl border border-input bg-card p-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm"
                        value={form.note}
                        onChange={set('note')}
                    />
                </Field>
                <Button type="submit" className="h-12">
                    Simpan
                </Button>
            </form>
        </Modal>
    );
}
