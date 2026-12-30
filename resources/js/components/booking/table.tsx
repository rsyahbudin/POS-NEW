import { router } from '@inertiajs/react';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Fragment, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { dateId, rupiah } from '@/lib/format';
import type { Booking as Ramadan } from '@/pages/admin/bookings';

export type BookingLine = {
    key: string;
    date: string;
    hours?: string;
    name: string;
    detail: string;
    kind: string;
    pax: number;
    value: number | null;
    paid: number | null;
    status: string;
    tone: 'success' | 'warning' | 'destructive' | 'neutral';
    cancelled: boolean;
    /** The one thing to do next, straight from the row. */
    next?: { label: string; run: () => void };
    /** The full card, shown under the row, with every other action. */
    card: ReactNode;
};

export type Layout = 'table' | 'cards';

/** Table or cards, remembered on this device. */
export function useLayout() {
    const [layout, setLayout] = useState<Layout>(() =>
        typeof window !== 'undefined' &&
        window.localStorage.getItem('booking-layout') === 'cards'
            ? 'cards'
            : 'table',
    );

    return [
        layout,
        (next: Layout) => {
            window.localStorage.setItem('booking-layout', next);
            setLayout(next);
        },
    ] as const;
}

/** A Ramadan booking as a row: where it stands and what it needs next. */
export function ramadanStatus(
    b: Ramadan,
    on: { proof: () => void; tables: () => void },
): Pick<BookingLine, 'status' | 'tone' | 'next'> {
    if (b.status === 'cancelled') {
        return { status: 'Batal', tone: 'destructive' };
    }

    if (b.sent) {
        return { status: 'Diproses', tone: 'success' };
    }

    if (b.proofs.length > 0) {
        return {
            status: 'Ada bukti transfer',
            tone: 'warning',
            next: { label: 'Cek bukti', run: on.proof },
        };
    }

    if (b.table_ids.length === 0) {
        return {
            status: 'Belum ada meja',
            tone: 'warning',
            next: { label: 'Atur meja', run: on.tables },
        };
    }

    if (b.status === 'pending') {
        return {
            status: 'Menunggu',
            tone: 'warning',
            next: {
                label: 'Konfirmasi',
                run: () =>
                    router.post(
                        `/admin/bookings/${b.id}/confirm`,
                        {},
                        { preserveScroll: true, preserveState: true },
                    ),
            },
        };
    }

    return b.paid < b.dp_required
        ? { status: 'DP kurang', tone: 'warning' }
        : { status: 'Terkonfirmasi', tone: 'success' };
}

export function BookingTable({
    rows,
    oneDay = false,
}: {
    rows: BookingLine[];
    /** A list of one date and one kind leaves those two columns out. */
    oneDay?: boolean;
}) {
    const [open, setOpen] = useState<string | null>(null);
    const head = 'px-3 py-2.5 font-medium';

    return (
        <div className="overflow-x-auto rounded-[14px] border bg-card">
            <table className="w-full text-sm">
                <thead className="border-b text-left text-[13px] text-muted-foreground">
                    <tr>
                        {!oneDay && <th className={head}>Tanggal</th>}
                        <th className={head}>Nama</th>
                        {!oneDay && <th className={head}>Jenis</th>}
                        <th className={`${head} text-right`}>Orang</th>
                        <th className={`${head} text-right`}>Nilai</th>
                        <th className={`${head} text-right`}>Dibayar</th>
                        <th className={head}>Status</th>
                        <th className={head}>
                            <span className="sr-only">Aksi</span>
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y">
                    {rows.map((r) => {
                        const shown = open === r.key;
                        const toggle = () => setOpen(shown ? null : r.key);

                        return (
                            <Fragment key={r.key}>
                                <tr
                                    onClick={toggle}
                                    className={`cursor-pointer hover:bg-muted/50 ${shown ? 'bg-primary/[.06]' : ''} ${r.cancelled ? 'text-muted-foreground' : ''}`}
                                >
                                    {!oneDay && (
                                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                                            {dateId(r.date)}
                                            {r.hours && (
                                                <p className="text-[13px] text-muted-foreground">
                                                    {r.hours}
                                                </p>
                                            )}
                                        </td>
                                    )}
                                    <td className="max-w-60 px-3 py-2">
                                        <p className="truncate font-medium">
                                            {r.name}
                                        </p>
                                        <p className="truncate text-[13px] text-muted-foreground">
                                            {r.detail}
                                        </p>
                                    </td>
                                    {!oneDay && (
                                        <td className="px-3 py-2 whitespace-nowrap">
                                            {r.kind}
                                        </td>
                                    )}
                                    <td className="px-3 py-2 text-right tabular-nums">
                                        {r.pax}
                                    </td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                                        {r.value === null
                                            ? '—'
                                            : rupiah(r.value)}
                                    </td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                                        {r.paid === null ? '—' : rupiah(r.paid)}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                        <Badge variant={r.tone}>
                                            {r.status}
                                        </Badge>
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <div className="flex items-center justify-end gap-1">
                                            {r.next && (
                                                <Button
                                                    className="h-11"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        r.next?.run();
                                                    }}
                                                >
                                                    {r.next.label}
                                                </Button>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-11"
                                                aria-expanded={shown}
                                                aria-label={`Rincian ${r.name}`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    toggle();
                                                }}
                                            >
                                                <ChevronDown
                                                    className={`size-4 ${shown ? 'rotate-180' : ''}`}
                                                />
                                            </Button>
                                        </div>
                                    </td>
                                </tr>
                                {shown && (
                                    <tr>
                                        <td
                                            colSpan={oneDay ? 6 : 8}
                                            className="bg-muted/40 p-3"
                                        >
                                            {r.card}
                                        </td>
                                    </tr>
                                )}
                            </Fragment>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
