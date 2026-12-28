import { router } from '@inertiajs/react';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Party = { id: number; name: string; pax: number };
export type Seating = {
    area: string;
    tables: {
        id: number;
        name: string;
        capacity: number;
        booking: Party | null;
    }[];
}[];

/** The names of a party's tables, in board order; past `max` the rest is only counted. */
export function tableNames(
    seating: Seating,
    ids: number[],
    max = Infinity,
): string {
    const names = seating
        .flatMap((a) => a.tables)
        .filter((t) => ids.includes(t.id))
        .map((t) => t.name);

    return names.length > max
        ? `${names.slice(0, max).join(' + ')} +${names.length - max} lagi`
        : names.join(' + ');
}

export function matches(query: string, fields: string[]): boolean {
    const q = query.trim().toLowerCase();

    return !q || fields.some((f) => f.toLowerCase().includes(q));
}

export function SearchBox({
    value,
    onChange,
    placeholder,
    shown,
    total,
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    shown: number;
    total: number;
}) {
    return (
        <div className="flex items-center gap-3">
            <Input
                type="search"
                aria-label={placeholder}
                placeholder={placeholder}
                className="h-11 bg-card"
                value={value}
                onChange={(e) => onChange(e.target.value)}
            />
            <p
                role="status"
                className="shrink-0 text-[13px] text-muted-foreground tabular-nums"
            >
                {shown === total
                    ? `${total} booking`
                    : `${shown} dari ${total}`}
            </p>
        </div>
    );
}

/** A party's order. A long one folds into a count, so a list of fifty bookings stays a list. */
export function OrderLines({
    lines,
}: {
    lines: {
        qty: number;
        name: string;
        options: string[];
        note: string | null;
    }[];
}) {
    const list = (
        <ul className="grid gap-1 text-sm">
            {lines.map((l, i) => (
                <li key={i} className="flex gap-2">
                    <span className="w-9 shrink-0 text-right font-semibold tabular-nums">
                        {l.qty}×
                    </span>
                    <span className="min-w-0">
                        {l.name}
                        {l.options.length > 0 && (
                            <span className="block text-[13px] text-muted-foreground">
                                {l.options.join(', ')}
                            </span>
                        )}
                        {l.note && (
                            <span className="block text-[13px] font-semibold">
                                {l.note}
                            </span>
                        )}
                    </span>
                </li>
            ))}
        </ul>
    );

    if (lines.length <= 3) {
        return list;
    }

    return (
        <details className="group">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
                {lines.reduce((n, l) => n + l.qty, 0)} porsi, {lines.length}{' '}
                baris
                {lines.some((l) => l.note) && ' · ada catatan'}
            </summary>
            {list}
        </details>
    );
}

/** Per area: how many tables are still free, and who sits where. Free tables are quiet, taken ones tinted. */
export function AreaSeats({
    seating,
    className = 'sm:grid-cols-2',
}: {
    seating: Seating;
    className?: string;
}) {
    return (
        <section aria-label="Sisa meja" className={`grid gap-3 ${className}`}>
            {seating.map((a) => {
                const free = a.tables.filter((t) => !t.booking);

                return (
                    <div
                        key={a.area}
                        className="grid content-start gap-3 rounded-2xl border bg-card p-4"
                    >
                        <div className="flex items-baseline justify-between gap-3">
                            <h2 className="font-display text-base font-semibold">
                                {a.area}
                            </h2>
                            <p className="text-[13px] text-muted-foreground tabular-nums">
                                <b
                                    className={`text-xl ${free.length === 0 ? 'text-warning' : 'text-foreground'}`}
                                >
                                    {free.length}
                                </b>{' '}
                                / {a.tables.length} sisa ·{' '}
                                {free.reduce((n, t) => n + t.capacity, 0)} kursi
                            </p>
                        </div>
                        {/* one tick per table */}
                        <div aria-hidden className="flex gap-0.5">
                            {a.tables.map((t) => (
                                <span
                                    key={t.id}
                                    className={`h-1.5 flex-1 rounded-full ${t.booking ? 'bg-primary' : 'bg-muted'}`}
                                />
                            ))}
                        </div>
                        <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5">
                            {a.tables.map((t) => (
                                <li
                                    key={t.id}
                                    title={
                                        t.booking
                                            ? `${t.booking.name}, ${t.booking.pax} orang`
                                            : 'Kosong'
                                    }
                                    className={`min-w-0 rounded-xl border px-1.5 py-1.5 text-center ${t.booking ? 'border-primary/40 bg-primary/10' : 'border-dashed'}`}
                                >
                                    <span className="block text-sm font-semibold">
                                        {t.name}
                                    </span>
                                    <span
                                        className={`block truncate text-xs ${t.booking ? 'font-medium text-primary' : 'text-muted-foreground'}`}
                                    >
                                        {t.booking
                                            ? t.booking.name
                                            : `${t.capacity} kursi`}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
        </section>
    );
}

export function TablePicker({
    booking,
    seating,
    onClose,
}: {
    booking: Party & { table_ids: number[]; areas: string[] };
    seating: Seating;
    onClose: () => void;
}) {
    const [picked, setPicked] = useState<number[]>(booking.table_ids);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const seats = seating
        .flatMap((a) => a.tables)
        .filter((t) => picked.includes(t.id))
        .reduce((n, t) => n + t.capacity, 0);

    return (
        <Modal open onClose={onClose} title={`Meja untuk ${booking.name}`}>
            <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">
                    {booking.pax} orang
                    {booking.areas.length > 0 &&
                        ` · pilihan ${booking.areas.join(' / ')}`}
                    . Pilih beberapa meja untuk digabung.
                </p>
                {seating.map((a) => (
                    <fieldset key={a.area} className="grid gap-2">
                        <legend className="mb-2 text-sm font-semibold">
                            {a.area}
                        </legend>
                        <AreaToggle
                            ids={a.tables
                                .filter(
                                    (t) =>
                                        !t.booking ||
                                        t.booking.id === booking.id,
                                )
                                .map((t) => t.id)}
                            picked={picked}
                            onChange={setPicked}
                        />
                        <div className="grid grid-cols-3 gap-2">
                            {a.tables.map((t) => {
                                const other =
                                    t.booking && t.booking.id !== booking.id;
                                const on = picked.includes(t.id);

                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        disabled={!!other}
                                        aria-pressed={on}
                                        onClick={() =>
                                            setPicked(
                                                on
                                                    ? picked.filter(
                                                          (i) => i !== t.id,
                                                      )
                                                    : [...picked, t.id],
                                            )
                                        }
                                        className={`min-h-14 cursor-pointer rounded-xl border px-2 py-1.5 text-center disabled:cursor-not-allowed disabled:opacity-45 ${on ? 'border-primary bg-accent' : 'hover:bg-muted'}`}
                                    >
                                        <span className="block font-semibold">
                                            {t.name}
                                        </span>
                                        <span className="block truncate text-xs text-muted-foreground">
                                            {other
                                                ? t.booking?.name
                                                : `${t.capacity} kursi`}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
                ))}
                <div className="sticky -bottom-6 -mx-6 grid gap-2 border-t bg-background px-6 pt-3 pb-6">
                    <p
                        role="status"
                        className={`text-sm font-semibold tabular-nums ${seats < booking.pax ? 'text-destructive' : ''}`}
                    >
                        {seats} kursi untuk {booking.pax} orang
                    </p>
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}
                    <Button
                        className="h-12"
                        disabled={busy}
                        onClick={() =>
                            router.post(
                                `/booking-list/${booking.id}/tables`,
                                { table_ids: picked },
                                {
                                    preserveScroll: true,
                                    preserveState: true,
                                    onStart: () => setBusy(true),
                                    onFinish: () => setBusy(false),
                                    // a refused choice comes back as a flash message, not a validation error
                                    onSuccess: (page) => {
                                        const flash = page.props.flash as
                                            | { error?: string }
                                            | undefined;

                                        if (flash?.error) {
                                            setError(flash.error);
                                        } else {
                                            onClose();
                                        }
                                    },
                                },
                            )
                        }
                    >
                        Simpan meja
                    </Button>
                </div>
            </div>
        </Modal>
    );
}

/** A party of two hundred takes whole areas, not one table at a time. */
function AreaToggle({
    ids,
    picked,
    onChange,
}: {
    ids: number[];
    picked: number[];
    onChange: (picked: number[]) => void;
}) {
    const all = ids.length > 0 && ids.every((id) => picked.includes(id));

    return (
        <Button
            type="button"
            variant="outline"
            className="h-11 justify-self-start"
            disabled={ids.length === 0}
            onClick={() =>
                onChange(
                    all
                        ? picked.filter((id) => !ids.includes(id))
                        : [...new Set([...picked, ...ids])],
                )
            }
        >
            {all ? 'Lepas semua' : `Pilih semua yang kosong (${ids.length})`}
        </Button>
    );
}
