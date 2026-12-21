import { Head, Link, usePage } from '@inertiajs/react';
import {
    CheckCheck,
    ChevronLeft,
    Printer,
    Volume2,
    VolumeX,
    WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AccountMenu } from '@/components/pos/account-menu';
import { FloorPagesMenu } from '@/components/pos/floor-pages-menu';
import { Button } from '@/components/ui/button';
import { CallsBar } from '@/components/pos/calls-bar';
import { useRealtime } from '@/hooks/use-realtime';
import { useServiceCalls } from '@/hooks/use-service-calls';
import { useKeepAwake } from '@/hooks/use-keep-awake';
import { useSound } from '@/hooks/use-sound';
import { staffAlert } from '@/lib/staff-alert';
import type { ServiceCall } from '@/types/pos';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { ageMinutes, timeId } from '@/lib/format';
import { printKitchenTicket } from '@/lib/print';
import { cn } from '@/lib/utils';

type Item = {
    id: number;
    name: string;
    qty: number;
    note: string | null;
    modifiers: string[];
    status: 'new' | 'preparing' | 'ready' | 'voided';
};
type Ticket = {
    round_id: number;
    order_number: string;
    label: string;
    customer: string | null;
    source: 'pos' | 'qr';
    since: string;
    done: boolean;
    items: Item[];
};

type Props = {
    station: { id: number; name: string };
    stations: { id: number; name: string }[];
    tickets: Ticket[];
    outletId: number;
    calls: ServiceCall[];
    canHandleCalls: boolean;
    keepRinging: boolean;
    repeatSeconds: number;
    thresholds: { warn: number; danger: number };
};

/** Minutes as people read them on a wall screen: 8′, 2 j 5 m, 3 hari. */
function ageText(min: number): string {
    if (min < 60) {
        return `${min}′`;
    }

    if (min < 1440) {
        return `${Math.floor(min / 60)} j ${min % 60} m`;
    }

    return `${Math.floor(min / 1440)} hari`;
}

const NEXT: Record<string, string> = {
    new: 'Mulai dibuat',
    preparing: 'Tandai siap',
    ready: 'Siap',
};
const AUTOPRINT = 'pos.kds.autoprint';

export default function KdsPage({
    station,
    stations,
    tickets: initial,
    outletId,
    calls: initialCalls,
    canHandleCalls,
    keepRinging,
    repeatSeconds,
    thresholds,
}: Props) {
    const [tickets, setTickets] = useState(initial);
    const [now, setNow] = useState(Date.now());
    const routed = (usePage().props.print_routing as { ticket: boolean })
        .ticket;
    const [auto, setAuto] = useState(() => {
        try {
            return localStorage.getItem(AUTOPRINT) === '1';
        } catch {
            return false;
        }
    });
    const sound = useSound();
    useKeepAwake();
    const serviceCalls = useServiceCalls(
        outletId,
        'kitchen',
        initialCalls,
        sound,
        canHandleCalls,
        keepRinging,
        repeatSeconds,
    );
    const seen = useRef(new Set(initial.map((x) => x.round_id)));
    const [clock, setClock] = useState(() =>
        new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
        }),
    );

    // Kitchen screens are dark by default so they stay readable (PRD 6.1).
    useEffect(() => {
        const root = document.documentElement;
        const had = root.classList.contains('dark');
        root.classList.add('dark');

        return () => {
            if (!had) {
                root.classList.remove('dark');
            }
        };
    }, []);

    useEffect(() => {
        const id = window.setInterval(() => {
            setClock(
                new Date().toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                }),
            );
        }, 15_000);

        return () => window.clearInterval(id);
    }, []);

    const counts = useMemo(() => {
        let neu = 0;
        let prep = 0;
        let ready = 0;
        for (const tk of tickets) {
            for (const i of tk.items) {
                if (i.status === 'new') {
                    neu += 1;
                } else if (i.status === 'preparing') {
                    prep += 1;
                } else if (i.status === 'ready') {
                    ready += 1;
                }
            }
        }
        return { neu, prep, ready };
    }, [tickets]);

    // A ticket nobody has started keeps ringing, so a new order is not missed.
    const waiting = tickets.some((tk) =>
        tk.items.some((i) => i.status === 'new'),
    );
    useEffect(() => {
        if (!keepRinging || !waiting) {
            return;
        }

        const id = window.setInterval(() => {
            sound.beep('order');
            staffAlert(
                t('Pesanan dapur belum dimulai'),
                t('Buka layar dapur untuk melihat tiket baru.'),
                'kds-waiting',
            );
        }, repeatSeconds * 1000);

        return () => window.clearInterval(id);
    }, [keepRinging, waiting, repeatSeconds, sound]);

    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 15000);

        return () => window.clearInterval(id);
    }, []);

    const refresh = useCallback(async () => {
        try {
            const res = await api<{ tickets: Ticket[] }>(
                'GET',
                `/kds/${station.id}/tickets`,
            );
            const fresh = res.tickets.filter(
                (x) => !seen.current.has(x.round_id),
            );

            if (fresh.length > 0) {
                sound.beep('order');
                staffAlert(
                    t('Pesanan dapur baru'),
                    fresh.map((f) => f.label).join(', '),
                    `kds-${fresh.map((f) => f.round_id).join('-')}`,
                );

                for (const f of fresh) {
                    seen.current.add(f.round_id);

                    if (auto && !routed) {
                        void printKitchenTicket({
                            label: f.label,
                            number: f.order_number,
                            time: timeId(f.since),
                            items: f.items.filter((i) => i.status !== 'voided'),
                        });
                    }
                }
            }

            setTickets(res.tickets);
        } catch {
            // keep last good data
        }
    }, [station.id, sound, auto, routed]);

    const { online } = useRealtime(
        [
            {
                channel: `outlet.${outletId}.kitchen.${station.id}`,
                events: ['OrderRoundConfirmed', 'OrderItemStatusChanged'],
            },
        ],
        () => void refresh(),
        refresh,
    );

    const advance = async (item: Item) => {
        if (item.status === 'ready' || item.status === 'voided') {
            return;
        }

        // optimistic: show the tap immediately, server confirms
        setTickets((ts) =>
            ts.map((tk) => ({
                ...tk,
                items: tk.items.map((i) =>
                    i.id === item.id
                        ? {
                              ...i,
                              status:
                                  item.status === 'new' ? 'preparing' : 'ready',
                          }
                        : i,
                ),
            })),
        );

        try {
            await api('POST', `/kds/items/${item.id}/advance`);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
        }

        void refresh();
    };

    const readyAll = async (tk: Ticket) => {
        setTickets((ts) =>
            ts.map((x) =>
                x.round_id === tk.round_id
                    ? {
                          ...x,
                          items: x.items.map((i) =>
                              i.status === 'voided'
                                  ? i
                                  : { ...i, status: 'ready' as const },
                          ),
                      }
                    : x,
            ),
        );

        try {
            await api('POST', `/kds/${station.id}/rounds/${tk.round_id}/ready`);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
        }

        void refresh();
    };

    return (
        <>
            <Head title={`KDS · ${station.name}`} />
            <div
                className="dark flex min-h-dvh flex-col bg-background text-foreground"
                onPointerDown={sound.unlock}
            >
                <header className="flex min-h-16 flex-wrap items-center gap-3 border-b px-3 py-2 md:px-5">
                    <Link
                        href="/"
                        className="flex h-11 shrink-0 items-center gap-0.5 rounded-[10px] border border-border bg-transparent px-2.5 pr-3.5 text-sm font-semibold"
                    >
                        <ChevronLeft className="size-5" aria-hidden />
                        {t('Layar kerja')}
                    </Link>
                    <span className="min-w-0 truncate font-display text-xl font-semibold">
                        {station.name}
                    </span>
                    {/* stations, counts and the offline note: under the title on a narrow screen, beside it when wide */}
                    <div className="order-last flex min-w-0 basis-full flex-wrap items-center gap-x-4 gap-y-2 lg:order-none lg:basis-auto">
                        <nav
                            className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-card p-1"
                            aria-label={t('Stasiun')}
                        >
                            {stations.map((s) => (
                                <Link
                                    key={s.id}
                                    href={`/kds/${s.id}`}
                                    aria-current={s.id === station.id}
                                    className={cn(
                                        'flex h-10 items-center rounded-[9px] px-[18px] text-sm font-semibold',
                                        s.id === station.id
                                            ? 'bg-secondary text-foreground'
                                            : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {s.name}
                                </Link>
                            ))}
                        </nav>
                        <div className="flex gap-4 text-sm text-muted-foreground">
                            <span>
                                <strong className="font-semibold text-foreground tabular-nums">
                                    {counts.neu}
                                </strong>{' '}
                                {t('baru')}
                            </span>
                            <span>
                                <strong className="font-semibold text-warning tabular-nums">
                                    {counts.prep}
                                </strong>{' '}
                                {t('dibuat')}
                            </span>
                            <span>
                                <strong className="font-semibold text-success tabular-nums">
                                    {counts.ready}
                                </strong>{' '}
                                {t('siap')}
                            </span>
                        </div>
                        {!online && (
                            <span
                                role="status"
                                className="flex h-7 items-center gap-1 rounded-full bg-danger-soft px-2.5 text-xs font-semibold text-danger"
                            >
                                <WifiOff className="size-3" /> Offline
                            </span>
                        )}
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-2">
                        <span className="hidden font-display text-[22px] font-semibold tabular-nums sm:inline">
                            {clock}
                        </span>
                        <label
                            className="flex items-center gap-1 text-xs"
                            title={t('Cetak otomatis')}
                        >
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={auto}
                                onChange={(e) => {
                                    setAuto(e.target.checked);
                                    try {
                                        localStorage.setItem(
                                            AUTOPRINT,
                                            e.target.checked ? '1' : '0',
                                        );
                                    } catch {
                                        /* ignore */
                                    }
                                }}
                            />
                            <Printer className="size-4" />{' '}
                            <span className="hidden md:inline">
                                {t('Cetak otomatis')}
                            </span>
                        </label>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-11"
                            aria-label={
                                sound.prefs.muted
                                    ? t('Nyalakan bunyi')
                                    : t('Matikan bunyi')
                            }
                            onClick={() => {
                                sound.unlock();
                                sound.setPrefs((p) => ({
                                    ...p,
                                    muted: !p.muted,
                                }));
                            }}
                        >
                            {sound.prefs.muted ? <VolumeX /> : <Volume2 />}
                        </Button>
                        <FloorPagesMenu />
                        <AccountMenu />
                    </div>
                </header>
                {canHandleCalls && (
                    <CallsBar
                        calls={serviceCalls.calls}
                        onDone={(id) => void serviceCalls.done(id)}
                    />
                )}

                {sound.hintVisible && (
                    <div
                        role="status"
                        className="fixed inset-x-3 bottom-3 z-50 flex items-center justify-between gap-2 rounded-xl bg-info-soft px-3 py-2 text-sm text-info shadow-lg"
                    >
                        <span>
                            {t(
                                'Bunyi belum aktif. Ketuk tombol ini supaya bunyi nyala, layar tidak mati sendiri, dan notifikasi tetap muncul jika perangkat terkunci.',
                            )}
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            className="h-10"
                            onClick={() => {
                                sound.unlock();
                                sound.beep('order');
                            }}
                        >
                            {t('Aktifkan bunyi')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-10 shrink-0"
                            onClick={sound.dismissHint}
                        >
                            {t('Nanti')}
                        </Button>
                    </div>
                )}

                <main className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 md:p-5">
                    {tickets.length === 0 && (
                        <p className="w-full py-16 text-center text-lg text-muted-foreground">
                            {t('Tidak ada pesanan.')}
                        </p>
                    )}
                    {tickets.map((tk) => {
                        const age = ageMinutes(tk.since, now);
                        const level = tk.done
                            ? 'ok'
                            : age >= thresholds.danger
                              ? 'late'
                              : age >= thresholds.warn
                                ? 'warn'
                                : 'ok';

                        return (
                            <article
                                key={tk.round_id}
                                className={cn(
                                    'flex w-[237px] shrink-0 flex-col overflow-hidden rounded-[14px] border bg-card sm:w-[260px]',
                                    tk.done && 'opacity-70',
                                )}
                                aria-label={`${tk.label} ${tk.order_number}`}
                            >
                                <header
                                    className={cn(
                                        'flex items-start justify-between gap-2 border-b px-4 py-3.5',
                                        level === 'late' && 'bg-danger-soft',
                                        level === 'warn' && 'bg-warning-soft',
                                        level === 'ok' && 'bg-secondary',
                                    )}
                                >
                                    <div className="grid gap-0.5">
                                        <h2 className="font-display text-[22px] leading-tight font-semibold">
                                            {tk.label}
                                        </h2>
                                        {tk.customer && (
                                            <p className="text-base font-semibold text-info">
                                                {tk.customer}
                                            </p>
                                        )}
                                        <p className="text-[13px] text-muted-foreground">
                                            {tk.order_number} ·{' '}
                                            {timeId(tk.since)}{' '}
                                            {tk.source === 'qr' && (
                                                <span className="rounded bg-info-soft px-1 font-semibold text-info">
                                                    QR
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                    <span
                                        className={cn(
                                            'text-[15px] font-bold tabular-nums',
                                            level === 'late' && 'text-danger',
                                            level === 'warn' && 'text-warning',
                                        )}
                                        aria-label={`${age} ${t('menit')}`}
                                    >
                                        {ageText(age)}
                                    </span>
                                </header>
                                <ul className="grid flex-1 content-start">
                                    {tk.items.map((it) => (
                                        <li key={it.id}>
                                            <button
                                                type="button"
                                                disabled={
                                                    it.status === 'ready' ||
                                                    it.status === 'voided'
                                                }
                                                onClick={() => advance(it)}
                                                aria-label={`${it.qty} ${it.name}: ${t(NEXT[it.status] ?? '')}`}
                                                className={cn(
                                                    'min-h-14 w-full border-b px-4 py-3 text-left',
                                                    it.status === 'ready' &&
                                                        'text-muted-foreground',
                                                    it.status === 'voided' &&
                                                        'bg-danger-soft',
                                                )}
                                            >
                                                <span
                                                    className={cn(
                                                        'font-display text-lg leading-snug font-semibold',
                                                        (it.status ===
                                                            'voided' ||
                                                            it.status ===
                                                                'ready') &&
                                                            'line-through',
                                                    )}
                                                >
                                                    {it.qty}× {it.name}
                                                </span>
                                                {it.status === 'voided' && (
                                                    <span className="ml-2 rounded bg-danger-soft px-1.5 text-xs font-bold text-danger">
                                                        DIBATALKAN
                                                    </span>
                                                )}
                                                {it.modifiers.length > 0 && (
                                                    <span className="block text-[13px] text-muted-foreground">
                                                        +{' '}
                                                        {it.modifiers.join(
                                                            ', ',
                                                        )}
                                                    </span>
                                                )}
                                                {it.note && (
                                                    <span className="block text-[13px] font-semibold text-warning">
                                                        “{it.note}”
                                                    </span>
                                                )}
                                                {it.status !== 'voided' && (
                                                    <span className="mt-1.5 flex items-center gap-2 text-xs">
                                                        <span
                                                            className={cn(
                                                                'rounded-md px-2 py-1 font-bold',
                                                                it.status ===
                                                                    'new' &&
                                                                    'bg-secondary text-secondary-foreground',
                                                                it.status ===
                                                                    'preparing' &&
                                                                    'bg-warning-soft text-warning',
                                                                it.status ===
                                                                    'ready' &&
                                                                    'bg-success-soft text-success',
                                                            )}
                                                        >
                                                            {it.status === 'new'
                                                                ? t('Baru')
                                                                : it.status ===
                                                                    'preparing'
                                                                  ? t('Dibuat')
                                                                  : t('Siap')}
                                                        </span>
                                                        {it.status !==
                                                            'ready' && (
                                                            <span className="opacity-70">
                                                                {t('Ketuk')}:{' '}
                                                                {t(
                                                                    NEXT[
                                                                        it
                                                                            .status
                                                                    ],
                                                                )}
                                                            </span>
                                                        )}
                                                    </span>
                                                )}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                {!tk.done && (
                                    <Button
                                        type="button"
                                        className="m-3 h-14 rounded-xl bg-foreground text-base font-bold text-background hover:bg-foreground/90"
                                        onClick={() => void readyAll(tk)}
                                    >
                                        <CheckCheck /> {t('Semua siap')}
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="mx-3 mb-3 h-10"
                                    onClick={async () => {
                                        const ok = await printKitchenTicket({
                                            label: tk.label,
                                            number: tk.order_number,
                                            time: timeId(tk.since),
                                            items: tk.items.filter(
                                                (i) => i.status !== 'voided',
                                            ),
                                        });
                                        toast[ok ? 'success' : 'error'](
                                            ok
                                                ? t('Tiket dicetak.')
                                                : t('Printer belum diatur.'),
                                        );
                                    }}
                                >
                                    <Printer /> {t('Cetak tiket')}
                                </Button>
                            </article>
                        );
                    })}
                </main>
            </div>
        </>
    );
}
