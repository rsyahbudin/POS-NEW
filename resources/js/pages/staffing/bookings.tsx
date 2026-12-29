import { Head, router, usePage } from '@inertiajs/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import {
    AreaSeats,
    matches,
    OrderLines,
    SearchBox,
    TablePicker,
    tableNames,
} from '@/components/pos/booking-seating';
import type { Seating } from '@/components/pos/booking-seating';
import { BookingTabs } from '@/components/pos/booking-tabs';
import { Modal } from '@/components/pos/modal';
import { PageHeader, Tabs } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { dateId } from '@/lib/format';

type Line = {
    qty: number;
    name: string;
    note: string | null;
    options: string[];
};
type Booking = {
    id: number;
    code: string;
    name: string;
    pax: number;
    status: string;
    note: string | null;
    table_ids: number[];
    sent: boolean;
    table: string | null;
    seated: boolean;
    areas: string[];
    lines: Line[];
};
type Menu = { name: string; options: string; qty: number };
type FloorTable = { id: number; name: string; area: string; busy: boolean };
type Props = {
    date: string;
    type: 'ramadan' | 'dinein';
    ramadan: boolean;
    today: string;
    days: { date: string; bookings: number; pax: number }[];
    tables: FloorTable[];
    seating: Seating;
    menu: Menu[];
    bookings: Booking[];
};
type View = 'guests' | 'tables' | 'prep';

const FILTERS = [
    { id: 'all', label: 'Semua', test: () => true },
    {
        id: 'noTable',
        label: 'Belum ada meja',
        test: (b: Booking) => !b.sent && b.table_ids.length === 0,
    },
    {
        id: 'pending',
        label: 'Belum dikonfirmasi',
        test: (b: Booking) => !b.sent && b.status === 'pending',
    },
    { id: 'sent', label: 'Diproses', test: (b: Booking) => b.sent },
];

/** Noon keeps the day the same in every time zone. */
const shift = (date: string, by: number) => {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + by);

    return d.toISOString().slice(0, 10);
};

export default function BookingBoard({
    date,
    type,
    ramadan,
    today,
    days,
    seating,
    tables: floor,
    menu,
    bookings,
}: Props) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };
    const [arriving, setArriving] = useState<Booking | null>(null);
    const maySeat =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.some((p) =>
            ['seat-bookings', 'manage-bookings'].includes(p),
        );
    // dine-in guests get their table when they arrive
    const dineIn = type === 'dinein';
    const filters = dineIn ? FILTERS.slice(0, 1) : FILTERS;
    const open = (day: string) =>
        router.get(
            '/booking-list',
            { date: day, ...(dineIn ? { type } : {}) },
            { preserveScroll: true },
        );
    const canSeat =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.some((p) =>
            ['seat-bookings', 'manage-bookings'].includes(p),
        );
    const [view, setView] = useState<View>('guests');
    const [seatingFor, setSeating] = useState<Booking | null>(null);
    const unseated = bookings.filter((b) => !b.sent && !b.table_ids.length);
    const tables = seating.flatMap((a) => a.tables);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    const active = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
    const found = bookings
        .filter(active.test)
        .filter((b) =>
            matches(query, [b.name, b.code, tableNames(seating, b.table_ids)]),
        );
    // whoever still needs a table comes first
    const ordered = [...found].sort(
        (a, b) => Number(!unseated.includes(a)) - Number(!unseated.includes(b)),
    );

    return (
        <>
            <Head title="Booking" />
            <div className="mx-auto grid w-full max-w-[1200px] gap-4 p-4 md:p-6">
                <PageHeader
                    title="Booking"
                    subtitle={`${date === today ? 'Hari ini · ' : ''}${dateId(date)}`}
                    actions={
                        <div className="flex items-center rounded-xl border bg-card">
                            <button
                                type="button"
                                aria-label="Hari sebelumnya"
                                className="grid size-11 cursor-pointer place-items-center rounded-l-xl hover:bg-muted"
                                onClick={() => open(shift(date, -1))}
                            >
                                <ChevronLeft className="size-5" />
                            </button>
                            <input
                                type="date"
                                aria-label="Tanggal datang"
                                className="h-11 bg-transparent px-1 text-base font-medium tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                value={date}
                                onChange={(e) =>
                                    e.target.value && open(e.target.value)
                                }
                            />
                            <button
                                type="button"
                                aria-label="Hari berikutnya"
                                className="grid size-11 cursor-pointer place-items-center rounded-r-xl hover:bg-muted"
                                onClick={() => open(shift(date, 1))}
                            >
                                <ChevronRight className="size-5" />
                            </button>
                        </div>
                    }
                />
                <BookingTabs current={type} ramadan={ramadan} />

                {days.length > 0 && (
                    <nav
                        aria-label="Tanggal yang ada booking"
                        className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"
                    >
                        {days.map((d) => (
                            <button
                                key={d.date}
                                type="button"
                                aria-current={d.date === date}
                                onClick={() => open(d.date)}
                                className={`shrink-0 cursor-pointer rounded-xl border px-3.5 py-2 text-left ${d.date === date ? 'border-primary/40 bg-primary/10 ring-1 ring-primary/20' : 'bg-card hover:bg-muted'}`}
                            >
                                <span className="block text-sm font-semibold">
                                    {d.date === today
                                        ? 'Hari ini'
                                        : dateId(d.date)}
                                </span>
                                <span className="block text-[13px] text-muted-foreground tabular-nums">
                                    {d.pax} orang · {d.bookings} booking
                                </span>
                            </button>
                        ))}
                    </nav>
                )}

                <dl
                    className={`grid gap-2 sm:gap-3 ${dineIn ? 'hidden' : 'grid-cols-3'}`}
                >
                    {[
                        {
                            label: 'Orang',
                            value: bookings.reduce((n, b) => n + b.pax, 0),
                            hint: `${bookings.length} booking`,
                            warn: false,
                        },
                        {
                            label: 'Belum ada meja',
                            value: unseated.length,
                            hint: `${unseated.reduce((n, b) => n + b.pax, 0)} orang`,
                            warn: unseated.length > 0,
                        },
                        {
                            label: 'Meja sisa',
                            value: tables.filter((t) => !t.booking).length,
                            hint: `dari ${tables.length}`,
                            warn: false,
                        },
                    ].map((k) => (
                        <div
                            key={k.label}
                            className="rounded-[14px] border bg-card p-3 sm:p-4"
                        >
                            <dt className="text-[13px] leading-tight text-muted-foreground">
                                {k.label}
                            </dt>
                            <dd
                                className={`mt-1 font-display text-2xl font-semibold tabular-nums ${k.warn ? 'text-warning' : ''}`}
                            >
                                {k.value}
                            </dd>
                            <dd className="text-xs text-muted-foreground tabular-nums">
                                {k.hint}
                            </dd>
                        </div>
                    ))}
                </dl>

                <div className="lg:hidden">
                    <Tabs<View>
                        value={view}
                        onChange={setView}
                        tabs={[
                            { id: 'guests', label: 'Tamu' },
                            ...(dineIn
                                ? []
                                : [{ id: 'tables' as View, label: 'Meja' }]),
                            { id: 'prep', label: 'Disiapkan' },
                        ]}
                    />
                </div>

                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
                    <section
                        aria-label="Tamu"
                        className={`min-w-0 content-start gap-3 lg:grid 2xl:grid-cols-2 2xl:items-start ${view === 'guests' ? 'grid' : 'hidden'}`}
                    >
                        {bookings.length > 5 && (
                            <div className="2xl:col-span-2">
                                <SearchBox
                                    value={query}
                                    onChange={setQuery}
                                    placeholder="Cari nama, kode, atau meja"
                                    shown={found.length}
                                    total={bookings.length}
                                />
                            </div>
                        )}
                        {bookings.length > 0 && !dineIn && (
                            <div
                                role="group"
                                aria-label="Saring tamu"
                                className="flex flex-wrap gap-2 2xl:col-span-2"
                            >
                                {filters.map((f) => (
                                    <button
                                        key={f.id}
                                        type="button"
                                        aria-pressed={filter === f.id}
                                        onClick={() => setFilter(f.id)}
                                        className={`h-11 cursor-pointer rounded-xl border px-3.5 text-sm font-medium tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${filter === f.id ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
                                    >
                                        {f.label}{' '}
                                        {bookings.filter(f.test).length}
                                    </button>
                                ))}
                            </div>
                        )}
                        {ordered.length === 0 && (
                            <p className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground 2xl:col-span-2">
                                {bookings.length === 0
                                    ? 'Belum ada booking di tanggal ini.'
                                    : 'Tidak ada yang cocok.'}
                            </p>
                        )}
                        {ordered.map((b) => (
                            <Guest
                                key={b.id}
                                booking={b}
                                seating={seating}
                                dineIn={dineIn}
                                onArrive={
                                    dineIn &&
                                    maySeat &&
                                    date === today &&
                                    !b.seated
                                        ? () => setArriving(b)
                                        : undefined
                                }
                                onSeat={
                                    canSeat && !b.sent
                                        ? () => setSeating(b)
                                        : undefined
                                }
                            />
                        ))}
                    </section>

                    <div
                        className={`content-start gap-4 lg:grid ${view === 'guests' ? 'hidden' : 'grid'}`}
                    >
                        <div
                            className={
                                view === 'prep' ? 'hidden lg:block' : undefined
                            }
                        >
                            {!dineIn && (
                                <AreaSeats
                                    seating={seating}
                                    className="sm:grid-cols-2 lg:grid-cols-1"
                                />
                            )}
                        </div>
                        <div
                            className={
                                view === 'tables'
                                    ? 'hidden lg:block'
                                    : undefined
                            }
                        >
                            <Prep menu={menu} />
                        </div>
                    </div>
                </div>
            </div>
            {arriving && (
                <ArrivalModal
                    booking={arriving}
                    tables={floor}
                    onClose={() => setArriving(null)}
                />
            )}
            {seatingFor && (
                <TablePicker
                    booking={seatingFor}
                    seating={seating}
                    onClose={() => setSeating(null)}
                />
            )}
        </>
    );
}

/** Picking the table seats the guests and, in the same tap, sends their menu to the bar and kitchen. */
function ArrivalModal({
    booking,
    tables,
    onClose,
}: {
    booking: Booking;
    tables: FloorTable[];
    onClose: () => void;
}) {
    const [chosen, setChosen] = useState<number[]>([]);
    const [busy, setBusy] = useState(false);
    const areas = [...new Set(tables.map((t) => t.area))];
    const occupied = tables.some((t) => t.busy && chosen.includes(t.id));

    return (
        <Modal
            open
            onClose={onClose}
            title={`Meja untuk ${booking.name}`}
            description={`${booking.pax} orang. Boleh pilih lebih dari satu meja.`}
        >
            {areas.map((area) => (
                <fieldset key={area} className="grid gap-2">
                    <legend className="mb-2 text-sm font-semibold">
                        {area}
                    </legend>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {tables
                            .filter((t) => t.area === area)
                            .map((t) => {
                                const on = chosen.includes(t.id);

                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() =>
                                            setChosen((ids) =>
                                                on
                                                    ? ids.filter(
                                                          (id) => id !== t.id,
                                                      )
                                                    : [...ids, t.id],
                                            )
                                        }
                                        className={`min-h-12 cursor-pointer rounded-xl border px-2 py-1.5 text-sm font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${on ? 'border-primary bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
                                    >
                                        {t.name}
                                        {t.busy && (
                                            <span className="block text-xs font-normal text-warning">
                                                Terisi
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                    </div>
                </fieldset>
            ))}
            {occupied && (
                <p className="text-sm text-warning">
                    Meja terisi: booking ini digabung ke tagihan meja itu.
                </p>
            )}
            <Button
                className="h-12"
                disabled={!chosen.length || busy}
                onClick={() =>
                    router.post(
                        `/booking-list/dinein/${booking.id}/seat`,
                        { table_ids: chosen },
                        {
                            preserveScroll: true,
                            preserveState: true,
                            onStart: () => setBusy(true),
                            onFinish: () => {
                                setBusy(false);
                                onClose();
                            },
                        },
                    )
                }
            >
                {booking.lines.length > 0 && !booking.sent
                    ? 'Simpan meja & cetak pesanan'
                    : 'Simpan meja'}
            </Button>
        </Modal>
    );
}

/** What the bar and kitchen make for the whole day, biggest first. */
function Prep({ menu }: { menu: Menu[] }) {
    const most = Math.max(1, ...menu.map((m) => m.qty));

    return (
        <section className="rounded-2xl border bg-card p-4">
            <h2 className="font-display text-base font-semibold">Disiapkan</h2>
            {menu.length === 0 && (
                <p className="mt-2 text-sm text-muted-foreground">
                    Belum ada pesanan.
                </p>
            )}
            <ul className="mt-1">
                {[...menu]
                    .sort((a, b) => b.qty - a.qty)
                    .map((m) => (
                        <li key={`${m.name}|${m.options}`} className="py-2">
                            <div className="flex items-start gap-3">
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-medium">
                                        {m.name}
                                    </span>
                                    {m.options && (
                                        <span className="block text-[13px] text-muted-foreground">
                                            {m.options}
                                        </span>
                                    )}
                                </span>
                                <span className="font-display text-xl font-semibold tabular-nums">
                                    {m.qty}
                                </span>
                            </div>
                            <div
                                aria-hidden
                                className="mt-1.5 h-[3px] rounded-full bg-muted"
                            >
                                <div
                                    className="h-full rounded-full bg-primary/50"
                                    style={{
                                        width: `${(m.qty / most) * 100}%`,
                                    }}
                                />
                            </div>
                        </li>
                    ))}
            </ul>
        </section>
    );
}

function Guest({
    booking: b,
    seating,
    dineIn,
    onSeat,
    onArrive,
}: {
    booking: Booking;
    seating: Seating;
    dineIn: boolean;
    onSeat?: () => void;
    onArrive?: () => void;
}) {
    const table = tableNames(seating, b.table_ids);

    return (
        <article className="grid content-start gap-3 rounded-2xl border bg-card p-4">
            <div className="flex items-start gap-3">
                <span
                    aria-label={`${b.pax} orang`}
                    className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted font-display text-lg font-semibold tabular-nums"
                >
                    {b.pax}
                </span>
                <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold">{b.name}</h3>
                    <p className="text-[13px] text-muted-foreground">
                        {b.code}
                        {b.areas.length > 0 && ` · ${b.areas.join(' / ')}`}
                    </p>
                </div>
                {!dineIn && (
                    <Badge
                        variant={
                            b.status === 'confirmed' || b.sent
                                ? 'success'
                                : 'warning'
                        }
                    >
                        {b.sent
                            ? 'Diproses'
                            : b.status === 'confirmed'
                              ? 'Terkonfirmasi'
                              : 'Menunggu'}
                    </Badge>
                )}
            </div>

            <OrderLines lines={b.lines} />
            {b.note && (
                <p className="rounded-xl bg-muted px-3 py-2 text-sm">
                    {b.note}
                </p>
            )}

            {dineIn && (b.seated || onArrive) && (
                <div className="flex items-center justify-between gap-3 border-t pt-3">
                    <p className="text-sm font-semibold">
                        {b.seated ? `Meja ${b.table ?? '-'}` : 'Belum ada meja'}
                    </p>
                    {onArrive && (
                        <Button className="h-11" onClick={onArrive}>
                            Tamu datang
                        </Button>
                    )}
                </div>
            )}
            <div
                className={`items-center justify-between gap-3 border-t pt-3 ${dineIn ? 'hidden' : 'flex'}`}
            >
                <p
                    className={`text-sm font-semibold ${table ? '' : 'text-warning'}`}
                >
                    {table ? `Meja ${table}` : 'Belum ada meja'}
                </p>
                {onSeat && (
                    <Button
                        variant={table ? 'outline' : 'default'}
                        className="h-11"
                        onClick={onSeat}
                    >
                        {table ? 'Ganti meja' : 'Atur meja'}
                    </Button>
                )}
            </div>
        </article>
    );
}
