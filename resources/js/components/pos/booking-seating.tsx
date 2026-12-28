import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';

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

/** The names of a party's tables, in board order. */
export function tableNames(seating: Seating, ids: number[]): string {
    return seating
        .flatMap((a) => a.tables)
        .filter((t) => ids.includes(t.id))
        .map((t) => t.name)
        .join(' + ');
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
        </Modal>
    );
}
