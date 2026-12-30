import { Head, Link, router, usePage } from '@inertiajs/react';
import { Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    DineInCard,
    DineInForm,
    EndDineInModal,
    PayForm,
} from '@/components/booking/dinein';
import type { DineIn, Method } from '@/components/booking/dinein';
import {
    CancelEventModal,
    Categories,
    EventCard,
    EventForm,
} from '@/components/booking/event';
import type { EventCategory, EventRow } from '@/components/booking/event';
import {
    BookingTable,
    ramadanStatus,
    useLayout,
} from '@/components/booking/table';
import type { BookingLine } from '@/components/booking/table';
import { ArrivalModal } from '@/components/pos/arrival-modal';
import type { FloorTable } from '@/components/pos/arrival-modal';
import { TablePicker } from '@/components/pos/booking-seating';
import type { Seating } from '@/components/pos/booking-seating';
import { PageHeader, Tabs } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, hours, rupiah } from '@/lib/format';
import {
    BookingCard,
    CancelModal,
    Editor,
    PayModal,
    ProofModal,
} from '@/pages/admin/bookings';
import type { Booking as Ramadan } from '@/pages/admin/bookings';
import type { Category } from '@/types/pos';

type Kind = 'dinein' | 'event' | 'ramadan';
type Props = {
    today: string;
    visitDay: string;
    when: string | null;
    dineIn: DineIn[];
    events: EventRow[];
    ramadan: (Ramadan & { date: string })[];
    season: boolean;
    billing: Record<string, string>;
    categories: EventCategory[];
    tables: FloorTable[];
    areas: { id: number; name: string }[];
    methods: Method[];
    seating: Seating;
    menu?: Category[];
    ramadanMenu?: Category[];
};

type Row = {
    key: string;
    kind: Kind;
    date: string;
    time: string;
    pax: number;
    value: number;
    search: string;
    cancelled: boolean;
    /** Somebody still has to do something about it. */
    todo: boolean;
} & (
    | { kind: 'dinein'; data: DineIn }
    | { kind: 'event'; data: EventRow }
    | { kind: 'ramadan'; data: Ramadan }
);

type Editing =
    | { kind: 'new'; as: Kind }
    | { kind: 'dinein'; data: DineIn }
    | { kind: 'event'; data: EventRow }
    | { kind: 'ramadan'; data: Ramadan & { date: string } };

type Action =
    | { type: 'arrive' | 'dp' | 'end'; booking: DineIn }
    | { type: 'cancelEvent'; event: EventRow }
    | {
          type: 'tables' | 'pay' | 'proof' | 'cancel';
          booking: Ramadan & { date: string };
      };

const KINDS: Record<Kind, string> = {
    dinein: 'Dine-in',
    event: 'Acara',
    ramadan: 'Ramadhan',
};

export default function BookingHub(props: Props) {
    const { today, visitDay, when, season, categories, methods } = props;
    // a save that fails comes back without the lazily loaded menus, so the last ones are kept
    const [kept, setKept] = useState<{
        menu?: Category[];
        ramadanMenu?: Category[];
    }>({});

    if (
        (props.menu && props.menu !== kept.menu) ||
        (props.ramadanMenu && props.ramadanMenu !== kept.ramadanMenu)
    ) {
        setKept({
            menu: props.menu ?? kept.menu,
            ramadanMenu: props.ramadanMenu ?? kept.ramadanMenu,
        });
    }

    const menu = props.menu ?? kept.menu;
    const ramadanMenu = props.ramadanMenu ?? kept.ramadanMenu;
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };
    const { flash, errors } = usePage().props as unknown as {
        flash?: { error?: string };
        errors: Record<string, string>;
    };
    const can = (permission: string) =>
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes(permission);
    const maySeat = can('seat-bookings') || can('manage-bookings');
    // what this person may write down
    const writes: Kind[] = [
        ...(can('record-dp') ? (['dinein'] as const) : []),
        ...(can('manage-event-bookings') ? (['event'] as const) : []),
        ...(can('manage-bookings') && season ? (['ramadan'] as const) : []),
    ];
    const [kind, setKind] = useState<'all' | Kind>('all');
    const [onlyTodo, setOnlyTodo] = useState(false);
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState<Editing | null>(null);
    const [action, setAction] = useState<Action | null>(null);
    const [managing, setManaging] = useState(false);
    const close = () => setAction(null);
    const [layout, setLayout] = useLayout();

    const rows: Row[] = [
        ...props.dineIn.map((b): Row => ({
            key: `d${b.id}`,
            kind: 'dinein',
            data: b,
            date: b.date,
            time: b.time ?? '99:99',
            pax: b.pax,
            value: b.bill_total ?? 0,
            search: `${b.name} ${b.code} ${b.phone} ${b.title ?? ''}`,
            cancelled: b.cancelled,
            todo:
                !b.cancelled &&
                !b.outcome &&
                (b.date < visitDay || (b.date === visitDay && !b.open)) &&
                b.bill_total === null,
        })),
        ...props.events.map((e): Row => ({
            key: `e${e.id}`,
            kind: 'event',
            data: e,
            date: e.date,
            time: e.time ?? '99:99',
            pax: e.pax,
            value: e.value ?? 0,
            search: `${e.title} ${e.name} ${e.code} ${e.phone ?? ''}`,
            cancelled: e.cancelled,
            todo: !e.cancelled && e.billing !== 'paid',
        })),
        ...props.ramadan.map((b): Row => ({
            key: `r${b.id}`,
            kind: 'ramadan',
            data: b,
            date: b.date,
            time: '99:99',
            pax: b.pax,
            value: b.total,
            search: `${b.name} ${b.code} ${b.phone}`,
            cancelled: b.status === 'cancelled',
            todo:
                b.status !== 'cancelled' &&
                !b.sent &&
                (b.status === 'pending' ||
                    b.proofs.length > 0 ||
                    b.table_ids.length === 0),
        })),
    ].sort((a, b) =>
        `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`),
    );
    const kinds = (Object.keys(KINDS) as Kind[]).filter(
        (k) => writes.includes(k) || rows.some((r) => r.kind === k),
    );
    const needle = query.trim().toLowerCase();
    const ofKind = rows.filter((r) => kind === 'all' || r.kind === kind);
    const todo = ofKind.filter((r) => r.todo).length;
    const shown = ofKind.filter(
        (r) => (!onlyTodo || r.todo) && r.search.toLowerCase().includes(needle),
    );
    const standing = shown.filter((r) => !r.cancelled);
    const days = [...new Set(shown.map((r) => r.date))];

    // the menu and the free tables are fetched only when they are needed
    const need = (only: string[], date?: string) =>
        router.reload({ only, data: date ? { seat_date: date } : {} });
    const open = (next: Editing) => {
        setEditing(next);
        const target = next.kind === 'new' ? next.as : next.kind;

        if (target === 'ramadan') {
            need(
                ['ramadanMenu'],
                next.kind === 'ramadan' ? next.data.date : visitDay,
            );
        } else if (!menu) {
            need(['menu']);
        }
    };
    const seat = (booking: Ramadan & { date: string }) => {
        setAction({ type: 'tables', booking });
        need(['seating'], booking.date);
    };
    const goTo = (month: string) =>
        router.get('/bookings', month ? { when: month } : {}, {
            preserveState: true,
            preserveScroll: true,
        });

    // a block body: scrollTo returns a promise in new browsers, which React would call as the cleanup
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [editing]);

    const card = (r: Row) =>
        r.kind === 'dinein' ? (
            <DineInCard
                key={r.key}
                booking={r.data}
                visitDay={visitDay}
                mayManage={can('record-dp')}
                maySeat={maySeat}
                onEdit={() =>
                    open({
                        kind: 'dinein',
                        data: r.data,
                    })
                }
                onPay={() =>
                    setAction({
                        type: 'dp',
                        booking: r.data,
                    })
                }
                onEnd={() =>
                    setAction({
                        type: 'end',
                        booking: r.data,
                    })
                }
                onArrive={() =>
                    setAction({
                        type: 'arrive',
                        booking: r.data,
                    })
                }
            />
        ) : r.kind === 'event' ? (
            <EventCard
                key={r.key}
                event={r.data}
                billing={props.billing}
                onEdit={() =>
                    open({
                        kind: 'event',
                        data: r.data,
                    })
                }
                onCancel={() =>
                    setAction({
                        type: 'cancelEvent',
                        event: r.data,
                    })
                }
            />
        ) : (
            <RamadanCard
                key={r.key}
                booking={{ ...r.data, date: r.date }}
                seating={props.seating}
                onAction={(type, booking) =>
                    type === 'tables'
                        ? seat(booking)
                        : setAction({ type, booking })
                }
                onEdit={(booking) =>
                    open({
                        kind: 'ramadan',
                        data: booking,
                    })
                }
            />
        );

    const line = (r: Row): BookingLine => {
        const base = {
            key: r.key,
            date: r.date,
            hours:
                r.kind === 'ramadan' ? '' : hours(r.data.time, r.data.end_time),
            name: r.data.name,
            pax: r.pax,
            cancelled: r.cancelled,
            card: card(r),
        };

        if (r.kind === 'event') {
            const e = r.data;

            return {
                ...base,
                detail: `${e.title} · ${e.code}`,
                kind: e.category ?? 'Acara',
                value: e.value,
                paid: null,
                status: e.cancelled
                    ? 'Batal'
                    : (props.billing[e.billing ?? ''] ?? ''),
                tone: e.cancelled
                    ? 'destructive'
                    : e.billing === 'paid'
                      ? 'success'
                      : 'neutral',
            };
        }

        if (r.kind === 'ramadan') {
            const b = r.data;
            const booking = { ...b, date: r.date };

            return {
                ...base,
                detail: `${b.code} · ${b.phone}`,
                kind: 'Ramadhan',
                value: b.total,
                paid: b.paid,
                ...ramadanStatus(b, {
                    proof: () => setAction({ type: 'proof', booking }),
                    tables: () => seat(booking),
                }),
            };
        }

        const b = r.data;
        const due = b.active && !b.open && b.date === visitDay;

        return {
            ...base,
            detail: `${b.code} · ${b.phone}`,
            kind: b.category ?? 'Dine-in',
            value: b.bill_total ?? (b.total || null),
            paid: b.amount,
            status: b.cancelled
                ? 'Batal'
                : b.open
                  ? 'Di meja'
                  : b.bill_total !== null || b.outcome
                    ? 'Selesai'
                    : b.date < visitDay
                      ? 'Lewat tanggal'
                      : b.amount > 0
                        ? 'Sudah bayar'
                        : 'Belum bayar',
            tone: b.cancelled
                ? 'destructive'
                : b.open || b.bill_total !== null || b.amount > 0
                  ? 'success'
                  : 'warning',
            next:
                due && maySeat
                    ? {
                          label: 'Tamu datang',
                          run: () => setAction({ type: 'arrive', booking: b }),
                      }
                    : undefined,
        };
    };

    if (editing) {
        const target = editing.kind === 'new' ? editing.as : editing.kind;
        const done = () => setEditing(null);
        const switcher = editing.kind === 'new' && writes.length > 1 && (
            <Tabs
                value={editing.as}
                onChange={(as: Kind) => open({ kind: 'new', as })}
                tabs={writes.map((k) => ({
                    id: k,
                    label: {
                        dinein: 'Bayar di kasir',
                        event: 'Invoice',
                        ramadan: 'Ramadhan',
                    }[k],
                }))}
            />
        );

        if (target === 'dinein') {
            return (
                <DineInForm
                    key="dinein"
                    booking={editing.kind === 'dinein' ? editing.data : null}
                    today={today}
                    methods={methods}
                    menu={menu}
                    categories={categories}
                    switcher={switcher}
                    onClose={done}
                />
            );
        }

        if (target === 'event') {
            return (
                <EventForm
                    key="event"
                    event={editing.kind === 'event' ? editing.data : null}
                    today={visitDay}
                    billing={props.billing}
                    categories={categories}
                    menu={menu}
                    switcher={switcher}
                    onClose={done}
                />
            );
        }

        return (
            <Editor
                key="ramadan"
                booking={editing.kind === 'ramadan' ? editing.data : null}
                date={editing.kind === 'ramadan' ? editing.data.date : visitDay}
                menu={ramadanMenu ?? []}
                areas={props.areas}
                switcher={switcher}
                onClose={done}
            />
        );
    }

    return (
        <>
            <Head title="Booking" />
            <div
                className={`mx-auto grid w-full grid-cols-[minmax(0,1fr)] gap-4 p-4 md:p-6 ${layout === 'table' ? 'md:max-w-[1200px]' : ''} max-w-[900px]`}
            >
                <PageHeader
                    title="Booking"
                    actions={
                        <div className="flex gap-2">
                            {can('manage-bookings') && (
                                <Button
                                    asChild
                                    variant="outline"
                                    size="icon"
                                    className="size-11"
                                >
                                    <Link
                                        href="/admin/bookings"
                                        aria-label="Atur Ramadhan"
                                        title="Atur Ramadhan"
                                    >
                                        <Settings className="size-4" />
                                    </Link>
                                </Button>
                            )}
                            {writes.length > 0 && (
                                <Button
                                    className="h-11"
                                    onClick={() =>
                                        open({
                                            kind: 'new',
                                            as:
                                                kind !== 'all' &&
                                                writes.includes(kind)
                                                    ? kind
                                                    : writes[0],
                                        })
                                    }
                                >
                                    Tambah booking
                                </Button>
                            )}
                        </div>
                    }
                />
                {(flash?.error || Object.keys(errors).length > 0) && (
                    <p
                        role="alert"
                        className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        {flash?.error ?? Object.values(errors).join(' ')}
                    </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        variant={when ? 'outline' : 'default'}
                        aria-pressed={!when}
                        className="h-11"
                        onClick={() => goTo('')}
                    >
                        Akan datang
                    </Button>
                    <Input
                        type="month"
                        aria-label="Lihat satu bulan"
                        className={`h-11 w-44 ${when ? 'border-primary' : ''}`}
                        value={when ?? ''}
                        onChange={(e) => goTo(e.target.value)}
                    />
                    <Input
                        aria-label="Cari nama, kode, atau nomor WA"
                        placeholder="Cari nama, kode, atau nomor WA"
                        className="h-11 min-w-0 flex-1 basis-52"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </div>

                <div
                    role="group"
                    aria-label="Saring booking"
                    className="flex flex-wrap gap-2"
                >
                    {(['all', ...kinds] as const).map((k) => (
                        <Chip
                            key={k}
                            on={kind === k}
                            onClick={() => setKind(k)}
                        >
                            {k === 'all' ? 'Semua' : KINDS[k]}
                        </Chip>
                    ))}
                    <Chip on={onlyTodo} onClick={() => setOnlyTodo(!onlyTodo)}>
                        Perlu tindakan {todo}
                    </Chip>
                    <div className="ml-auto hidden md:block">
                        <Tabs
                            value={layout}
                            onChange={setLayout}
                            tabs={[
                                { id: 'table', label: 'Tabel' },
                                { id: 'cards', label: 'Kartu' },
                            ]}
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground tabular-nums">
                    <p>
                        <b className="text-foreground">{standing.length}</b>{' '}
                        booking ·{' '}
                        <b className="text-foreground">
                            {standing.reduce((n, r) => n + r.pax, 0)}
                        </b>{' '}
                        orang ·{' '}
                        <b className="text-foreground">
                            {rupiah(standing.reduce((n, r) => n + r.value, 0))}
                        </b>
                    </p>
                    {can('manage-event-bookings') && (
                        <div className="ml-auto flex gap-1">
                            {when && (
                                <Button
                                    asChild
                                    variant="ghost"
                                    className="h-11"
                                >
                                    <a href={`/acara/export?month=${when}`}>
                                        Unduh Excel
                                    </a>
                                </Button>
                            )}
                            <Button
                                variant="ghost"
                                className="h-11"
                                onClick={() => setManaging(true)}
                            >
                                Jenis acara
                            </Button>
                        </div>
                    )}
                </div>

                {shown.length === 0 && (
                    <p className="rounded-[14px] border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
                        {rows.length === 0
                            ? when
                                ? 'Tidak ada booking di bulan ini.'
                                : 'Belum ada booking yang akan datang.'
                            : 'Tidak ada yang cocok.'}
                    </p>
                )}
                {/* phones always get cards; a table does not fit them */}
                {layout === 'table' && shown.length > 0 && (
                    <div className="hidden md:block">
                        <BookingTable rows={shown.map(line)} />
                    </div>
                )}
                <div
                    className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${layout === 'table' ? 'md:hidden' : ''}`}
                >
                    {days.map((day) => {
                        const same = shown.filter((r) => r.date === day);

                        return (
                            <section
                                key={day}
                                className="grid grid-cols-[minmax(0,1fr)] gap-3"
                            >
                                <h2 className="flex items-baseline justify-between gap-3 pt-2 font-display font-semibold">
                                    <span>
                                        {day === visitDay ? 'Hari ini · ' : ''}
                                        {dateId(day)}
                                    </span>
                                    <span className="text-sm font-normal text-muted-foreground tabular-nums">
                                        {same.reduce(
                                            (n, r) =>
                                                n + (r.cancelled ? 0 : r.pax),
                                            0,
                                        )}{' '}
                                        orang
                                    </span>
                                </h2>
                                {same.map((r) => card(r))}
                            </section>
                        );
                    })}
                </div>
            </div>

            {action?.type === 'arrive' && (
                <ArrivalModal
                    booking={action.booking}
                    tables={props.tables}
                    hasMenu={
                        action.booking.lines.length > 0 &&
                        !action.booking.menu_sent
                    }
                    onClose={close}
                />
            )}
            {action?.type === 'dp' && (
                <PayForm
                    booking={action.booking}
                    today={today}
                    methods={methods}
                    onClose={close}
                />
            )}
            {action?.type === 'end' && (
                <EndDineInModal booking={action.booking} onClose={close} />
            )}
            {action?.type === 'cancelEvent' && (
                <CancelEventModal event={action.event} onClose={close} />
            )}
            {action?.type === 'tables' && (
                <TablePicker
                    booking={action.booking}
                    seating={props.seating}
                    onClose={close}
                />
            )}
            {action?.type === 'pay' && (
                <PayModal
                    booking={action.booking}
                    methods={methods}
                    onClose={close}
                />
            )}
            {action?.type === 'proof' && action.booking.proofs[0] && (
                <ProofModal
                    booking={action.booking}
                    methods={methods}
                    onClose={close}
                />
            )}
            {action?.type === 'cancel' && (
                <CancelModal booking={action.booking} onClose={close} />
            )}
            {managing && (
                <Categories
                    categories={categories}
                    onClose={() => setManaging(false)}
                />
            )}
        </>
    );
}

function Chip({
    on,
    onClick,
    children,
}: {
    on: boolean;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={on}
            onClick={onClick}
            className={`h-11 cursor-pointer rounded-xl border px-3.5 text-sm font-medium tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${on ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
        >
            {children}
        </button>
    );
}

/** The Ramadan card, labelled so it reads apart from the other kinds in one list. */
function RamadanCard({
    booking,
    seating,
    onAction,
    onEdit,
}: {
    booking: Ramadan & { date: string };
    seating: Seating;
    onAction: (
        type: 'tables' | 'pay' | 'proof' | 'cancel',
        booking: Ramadan & { date: string },
    ) => void;
    onEdit: (booking: Ramadan & { date: string }) => void;
}) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
            <p className="text-xs font-medium text-muted-foreground">
                Ramadhan
            </p>
            <BookingCard
                booking={booking}
                seating={seating}
                onTables={() => onAction('tables', booking)}
                onEdit={() => onEdit(booking)}
                onPay={() => onAction('pay', booking)}
                onProof={() => onAction('proof', booking)}
                onCancel={() => onAction('cancel', booking)}
            />
        </div>
    );
}
