import { BellRing, Clock, Users } from 'lucide-react';
import { useState } from 'react';
import { t } from '@/lang';
import { rupiah } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Floor, FloorTable } from '@/types/pos';

type Status = FloorTable['status'];

const STATUS: Record<
    Status,
    { label: string; badge: string; dot: string; card: string }
> = {
    empty: {
        label: 'Kosong',
        badge: 'bg-muted text-secondary-foreground',
        dot: 'bg-muted-foreground/60',
        card: 'bg-background/60',
    },
    occupied: {
        label: 'Terisi',
        badge: 'bg-info-soft text-info',
        dot: 'bg-info',
        card: 'bg-card',
    },
    awaiting_payment: {
        label: 'Menunggu bayar',
        badge: 'bg-warning-soft text-warning',
        dot: 'bg-warning',
        card: 'bg-card',
    },
};

const BADGE =
    'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-semibold';

export function since(iso: string | null | undefined): string | null {
    if (!iso) {
        return null;
    }

    const m = Math.max(
        0,
        Math.round((Date.now() - new Date(iso).getTime()) / 60000),
    );

    if (m < 1) {
        return 'baru';
    }

    if (m < 60) {
        return `${m} mnt`;
    }

    if (m < 1440) {
        return `${Math.floor(m / 60)} j ${m % 60} mnt`;
    }

    return `${Math.floor(m / 1440)} hari`;
}

function matchesQuery(
    q: string,
    ...parts: Array<string | null | undefined>
): boolean {
    const needle = q.trim().toLowerCase();
    if (!needle) {
        return true;
    }

    return parts.some((p) => (p ?? '').toLowerCase().includes(needle));
}

export function TableMap({
    floor,
    selectedId,
    onSelect,
    query = '',
}: {
    floor: Floor;
    selectedId: number | null;
    onSelect: (t: FloorTable) => void;
    /** Filter by table name or guest (customer) name. */
    query?: string;
}) {
    const [only, setOnly] = useState<Status | 'all'>('all');
    const [areaId, setAreaId] = useState<number | 'all'>('all');
    const all = floor.flatMap((a) => a.tables);
    const count = (s: Status) => all.filter((x) => x.status === s).length;
    const searching = query.trim().length > 0;
    const pills: {
        id: Status | 'all';
        label: string;
        n: number;
        dot?: string;
    }[] = [
        { id: 'all', label: t('Semua'), n: all.length },
        {
            id: 'empty',
            label: t('Kosong'),
            n: count('empty'),
            dot: STATUS.empty.dot,
        },
        {
            id: 'occupied',
            label: t('Terisi'),
            n: count('occupied'),
            dot: STATUS.occupied.dot,
        },
        {
            id: 'awaiting_payment',
            label: t('Menunggu Bayar'),
            n: count('awaiting_payment'),
            dot: STATUS.awaiting_payment.dot,
        },
    ];

    const busy = all.length - count('empty');

    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto pb-24 min-[600px]:gap-4 md:pb-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                {floor.length > 1 && (
                    <div
                        role="group"
                        aria-label={t('Filter area')}
                        className="flex [scrollbar-width:none] gap-1 overflow-x-auto rounded-xl bg-muted p-1"
                    >
                        {[
                            { id: 'all' as const, name: t('Semua') },
                            ...floor,
                        ].map((a) => (
                            <button
                                key={a.id}
                                type="button"
                                aria-pressed={areaId === a.id}
                                onClick={() => setAreaId(a.id)}
                                className={cn(
                                    'h-10 shrink-0 rounded-[9px] px-4 text-sm font-semibold transition-colors',
                                    areaId === a.id
                                        ? 'bg-card text-foreground shadow-sm'
                                        : 'text-secondary-foreground hover:text-foreground',
                                )}
                            >
                                {a.name}
                            </button>
                        ))}
                    </div>
                )}
                <span className="text-sm text-muted-foreground">
                    <span className="tabular-nums">{busy}</span> {t('terisi')} ·{' '}
                    <span className="tabular-nums">{count('empty')}</span>{' '}
                    {t('kosong')}
                </span>
            </div>

            <div
                role="group"
                aria-label={t('Filter status meja')}
                className="flex [scrollbar-width:none] gap-2 overflow-x-auto *:shrink-0 min-[600px]:flex-wrap"
            >
                {pills.map((p) => (
                    <button
                        key={p.id}
                        type="button"
                        aria-pressed={only === p.id}
                        onClick={() => setOnly(p.id)}
                        className={cn(
                            'flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors',
                            only === p.id
                                ? 'border-foreground bg-foreground text-background'
                                : 'bg-card hover:bg-muted',
                        )}
                    >
                        {p.dot && (
                            <span
                                aria-hidden
                                className={cn('size-2 rounded-full', p.dot)}
                            />
                        )}
                        {p.label}
                        <span
                            className={cn(
                                'tabular-nums',
                                only === p.id
                                    ? 'opacity-80'
                                    : 'text-muted-foreground',
                            )}
                        >
                            {p.n}
                        </span>
                    </button>
                ))}
            </div>

            {floor
                .filter((a) => areaId === 'all' || a.id === areaId)
                .map((area) => {
                    const tables = area.tables.filter(
                        (x) =>
                            (only === 'all' || x.status === only) &&
                            matchesQuery(
                                query,
                                x.name,
                                x.order?.customer_name,
                                ...(x.order?.guest_names ?? []),
                            ),
                    );

                    if (tables.length === 0) {
                        return null;
                    }

                    return (
                        <section
                            key={area.id}
                            aria-label={area.name}
                            className="grid gap-2.5"
                        >
                            <h2 className="flex items-baseline gap-2 font-sans text-[13px] font-semibold tracking-wide text-muted-foreground uppercase">
                                {area.name}
                                <span className="text-xs font-normal normal-case">
                                    {
                                        area.tables.filter(
                                            (x) => x.status !== 'empty',
                                        ).length
                                    }
                                    /{area.tables.length} {t('terisi')}
                                </span>
                            </h2>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(min(100%,8.75rem),1fr))]">
                                {tables.map((tb) => (
                                    <TableCard
                                        key={tb.id}
                                        tb={tb}
                                        selected={selectedId === tb.id}
                                        onSelect={onSelect}
                                    />
                                ))}
                            </div>
                        </section>
                    );
                })}
            {all.length > 0 &&
                !floor.some((a) =>
                    a.tables.some(
                        (x) =>
                            (only === 'all' || x.status === only) &&
                            matchesQuery(
                                query,
                                x.name,
                                x.order?.customer_name,
                                ...(x.order?.guest_names ?? []),
                            ),
                    ),
                ) && (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                        {searching
                            ? t('Tidak ada meja atau nama yang cocok.')
                            : t('Tidak ada meja dengan status ini.')}
                    </p>
                )}
        </div>
    );
}

export { matchesQuery as matchesTableQuery };

/**
 * One table: the number first, one status badge (the most urgent thing), then who and how long, then the money.
 * Empty tables stay quiet.
 */
function TableCard({
    tb,
    selected,
    onSelect,
}: {
    tb: FloorTable;
    selected: boolean;
    onSelect: (t: FloorTable) => void;
}) {
    const st = STATUS[tb.status];
    const o = tb.order;
    const age = since(o?.opened_at);
    const guests = o?.guest_names?.length
        ? o.guest_names
        : o?.customer_name
          ? [o.customer_name]
          : [];

    // One badge for the most urgent state; anything else that needs action stays as a small extra badge below.
    const urgent: { text: string; tone: string; pulse?: boolean }[] = [];

    if (tb.calling) {
        urgent.push({
            text: t('Memanggil'),
            tone: 'bg-danger-soft text-danger',
            pulse: true,
        });
    }

    if (o && o.pending_qr > 0) {
        urgent.push({
            text: t('Pesanan QR'),
            tone: 'bg-success-soft text-success',
            pulse: true,
        });
    }

    if (o && o.ready > 0) {
        urgent.push({
            text: `${o.ready} ${t('siap diantar')}`,
            tone: 'bg-success-soft text-success',
            pulse: true,
        });
    }

    if (o?.bill_requested && tb.status !== 'awaiting_payment') {
        urgent.push({
            text: t('Minta bill'),
            tone: 'bg-warning-soft text-warning',
        });
    }

    if (tb.booking) {
        urgent.push({
            text: t('Dibooking'),
            tone: 'bg-warning-soft text-warning',
        });
    }

    const main = urgent[0] ?? { text: t(st.label), tone: st.badge };
    const extra = urgent.slice(1);

    return (
        <button
            onClick={() => onSelect(tb)}
            aria-pressed={selected}
            className={cn(
                'relative flex min-h-[6.5rem] flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-colors outline-none hover:border-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring',
                st.card,
                tb.calling && 'border-danger',
                selected &&
                    'border-primary shadow-[inset_0_0_0_1px_var(--primary)]',
            )}
        >
            <span className="flex flex-wrap items-start justify-between gap-2">
                <span
                    className={cn(
                        'min-w-0 font-display text-xl leading-tight font-semibold tracking-tight break-words tabular-nums md:text-lg xl:text-xl',
                        !o && 'text-muted-foreground',
                    )}
                >
                    {tb.name}
                </span>
                <span className={cn(BADGE, 'max-w-full', main.tone)}>
                    {'pulse' in main && main.pulse && (
                        <BellRing
                            className="size-3 animate-pulse"
                            aria-hidden
                        />
                    )}
                    {main.text}
                </span>
            </span>
            <span className="grid gap-0.5">
                {o ? (
                    <>
                        <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
                            {guests.length > 0 && (
                                <span
                                    className="max-w-full truncate font-medium text-foreground/80"
                                    title={guests.join(', ')}
                                >
                                    {guests.join(' · ')}
                                </span>
                            )}
                            {o.items > 0 && (
                                <span>
                                    {o.items} {t('item')}
                                </span>
                            )}
                            {age && (
                                <span className="flex items-center gap-1">
                                    <Clock className="size-3" aria-hidden />
                                    {age}
                                </span>
                            )}
                        </span>
                        <span className="text-[15px] font-semibold tabular-nums">
                            {rupiah(o.grand_total)}
                        </span>
                    </>
                ) : tb.booking ? (
                    <span className="truncate text-[13px] font-medium">
                        {tb.booking.name} · {tb.booking.pax} {t('orang')}
                    </span>
                ) : (
                    <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
                        <Users className="size-3.5" aria-hidden />
                        {tb.capacity} {t('kursi')}
                        {!tb.qr_enabled && ' · QR off'}
                    </span>
                )}
                {(tb.grouped_with?.length ?? 0) > 0 && (
                    <span className="text-[12px] font-medium text-foreground/70">
                        {t('Gabung')} · {(tb.grouped_with ?? []).join(', ')}
                    </span>
                )}
                {extra.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                        {extra.map((f) => (
                            <span key={f.text} className={cn(BADGE, f.tone)}>
                                {f.text}
                            </span>
                        ))}
                    </span>
                )}
            </span>
        </button>
    );
}
