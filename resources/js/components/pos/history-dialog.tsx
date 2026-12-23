import { useEffect, useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';
import { api } from '@/lib/api';
import { rupiah, timeId } from '@/lib/format';
import { cn } from '@/lib/utils';

type Row = {
    id: number;
    number: string;
    where: string;
    at: string | null;
    status: string;
    status_label: string;
    total: number;
    refunded: number;
    by: string | null;
    paid_by: string[];
    bills: {
        id: number;
        label: string | null;
        status: string;
        total: number;
    }[];
};
type Detail = {
    number: string;
    items: {
        id: number;
        name: string;
        qty: number;
        unit_price: number;
        line_total: number;
        modifiers: string[];
        note: string | null;
        voided: boolean;
        void_reason: string | null;
        comp: string | null;
    }[];
    subtotal: number;
    discount: number;
    rounding: number;
    total: number;
    refunded: number;
    charges: { name: string; amount: number; inclusive: boolean }[];
    payments: { method: string; amount: number; by: string | null }[];
};
type History = {
    shift: { opened_by: string | null; opened_at: string } | null;
    summary: { paid: number; total: number; open: number; cancelled: number };
    orders: Row[];
};

const FILTERS = [
    ['all', 'Semua'],
    ['paid', 'Lunas'],
    ['open', 'Terbuka'],
    ['cancelled', 'Batal'],
] as const;

const TONE: Record<string, string> = {
    paid: 'bg-success-soft text-success',
    refunded: 'bg-warning-soft text-warning',
    cancelled: 'bg-muted text-muted-foreground',
    open: 'bg-info-soft text-info',
    partially_paid: 'bg-info-soft text-info',
};

/** Today's bills for the cashier: what was sold, what is still open, and a way to print a receipt again. */
export function HistoryDialog({
    onClose,
    onReceipt,
    onOpen,
}: {
    onClose: () => void;
    onReceipt: (billId: number) => void;
    onOpen: (orderId: number) => void;
}) {
    const [data, setData] = useState<History | null>(null);
    const [failed, setFailed] = useState(false);
    const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
    const [openId, setOpenId] = useState<number | null>(null);
    const [details, setDetails] = useState<Record<number, Detail | 'failed'>>(
        {},
    );

    const toggle = (id: number) => {
        setOpenId((cur) => (cur === id ? null : id));
        if (!details[id]) {
            api<Detail>('GET', `/pos/history/${id}`)
                .then((d) => setDetails((m) => ({ ...m, [id]: d })))
                .catch(() => setDetails((m) => ({ ...m, [id]: 'failed' })));
        }
    };

    useEffect(() => {
        api<History>('GET', '/pos/history')
            .then(setData)
            .catch(() => setFailed(true));
    }, []);

    const rows = (data?.orders ?? []).filter((o) =>
        filter === 'all'
            ? true
            : filter === 'paid'
              ? o.status === 'paid' || o.status === 'refunded'
              : filter === 'open'
                ? o.status === 'open' || o.status === 'partially_paid'
                : o.status === 'cancelled',
    );

    return (
        <Modal
            open
            onClose={onClose}
            title={t('Transaksi shift ini')}
            description={
                data
                    ? data.shift
                        ? `${t('Shift dibuka oleh')} ${data.shift.opened_by ?? '-'} · ${t('semua staf bisa melihat.')}`
                        : t(
                              'Belum ada shift terbuka; menampilkan transaksi hari ini.',
                          )
                    : undefined
            }
            className="sm:max-w-xl"
        >
            {failed && (
                <p role="alert" className="text-sm text-destructive">
                    {t('Gagal memuat riwayat.')}
                </p>
            )}
            {!data && !failed && (
                <p className="text-sm text-muted-foreground">{t('Memuat…')}</p>
            )}
            {data && (
                <>
                    <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-[14px] border bg-card p-3">
                            <p className="text-[13px] text-muted-foreground">
                                {t('Penjualan lunas')}
                            </p>
                            <p className="text-xl font-semibold tabular-nums">
                                {rupiah(data.summary.total)}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {data.summary.paid} {t('transaksi')}
                            </p>
                        </div>
                        <div className="rounded-[14px] border bg-card p-3">
                            <p className="text-[13px] text-muted-foreground">
                                {t('Belum selesai')}
                            </p>
                            <p className="text-xl font-semibold tabular-nums">
                                {data.summary.open}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {data.summary.cancelled} {t('dibatalkan')}
                            </p>
                        </div>
                    </div>
                    <div
                        className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto"
                        role="group"
                        aria-label={t('Filter status')}
                    >
                        {FILTERS.map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                aria-pressed={filter === id}
                                onClick={() => setFilter(id)}
                                className={cn(
                                    'h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium',
                                    filter === id
                                        ? 'border-primary bg-primary text-primary-foreground'
                                        : 'bg-card',
                                )}
                            >
                                {t(label)}
                            </button>
                        ))}
                    </div>
                    {rows.length === 0 ? (
                        <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                            {t('Belum ada transaksi.')}
                        </p>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {rows.map((o) => (
                                <li
                                    key={o.id}
                                    className="grid gap-1.5 p-3 text-sm"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="font-semibold">
                                                {o.where}{' '}
                                                <span className="font-normal text-muted-foreground">
                                                    · {o.number}
                                                </span>
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {o.at ? timeId(o.at) : '-'}
                                                {o.by
                                                    ? ` · ${t('dibuka')} ${o.by}`
                                                    : ''}
                                                {o.paid_by.length > 0
                                                    ? ` · ${t('dibayar')} ${o.paid_by.join(', ')}`
                                                    : ''}
                                            </p>
                                        </div>
                                        <div className="text-right">
                                            <p className="font-semibold tabular-nums">
                                                {rupiah(o.total)}
                                            </p>
                                            <span
                                                className={cn(
                                                    'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                                                    TONE[o.status] ??
                                                        'bg-muted',
                                                )}
                                            >
                                                {o.status_label}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-9"
                                            aria-expanded={openId === o.id}
                                            onClick={() => toggle(o.id)}
                                        >
                                            {openId === o.id
                                                ? t('Tutup rincian')
                                                : t('Lihat pesanan')}
                                        </Button>
                                        {(o.status === 'open' ||
                                            o.status === 'partially_paid') && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="h-9"
                                                onClick={() => {
                                                    onClose();
                                                    onOpen(o.id);
                                                }}
                                            >
                                                {t('Buka pesanan')}
                                            </Button>
                                        )}
                                        {o.bills
                                            .filter((b) => b.status === 'paid')
                                            .map((b) => (
                                                <Button
                                                    key={b.id}
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-9"
                                                    onClick={() =>
                                                        onReceipt(b.id)
                                                    }
                                                >
                                                    {o.bills.length > 1
                                                        ? `${t('Struk')} ${b.label ?? ''}`
                                                        : t(
                                                              'Cetak ulang struk',
                                                          )}
                                                </Button>
                                            ))}
                                    </div>
                                    {openId === o.id && (
                                        <OrderDetail d={details[o.id]} />
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
        </Modal>
    );
}

function OrderDetail({ d }: { d: Detail | 'failed' | undefined }) {
    if (!d) {
        return (
            <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                {t('Memuat…')}
            </p>
        );
    }
    if (d === 'failed') {
        return (
            <p role="alert" className="text-sm text-destructive">
                {t('Gagal memuat rincian.')}
            </p>
        );
    }

    return (
        <div className="grid gap-2 rounded-lg bg-muted/60 p-3 text-sm">
            <ul className="grid gap-2">
                {d.items.map((i) => (
                    <li
                        key={i.id}
                        className={cn(
                            'flex items-start justify-between gap-3',
                            i.voided && 'text-muted-foreground line-through',
                        )}
                    >
                        <div className="min-w-0">
                            <p className="font-medium break-words">
                                {i.qty}× {i.name}
                                {i.comp && (
                                    <span className="ml-1.5 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning no-underline">
                                        {i.comp === 'staff_meal'
                                            ? t('Staff meal')
                                            : t('Komplimen')}
                                    </span>
                                )}
                            </p>
                            {i.modifiers.length > 0 && (
                                <p className="text-xs break-words text-muted-foreground">
                                    {i.modifiers.join(' · ')}
                                </p>
                            )}
                            {i.note && (
                                <p className="text-xs break-words text-muted-foreground">
                                    {t('Catatan')}: {i.note}
                                </p>
                            )}
                            {i.voided && i.void_reason && (
                                <p className="text-xs no-underline">
                                    {t('Dibatalkan')}: {i.void_reason}
                                </p>
                            )}
                        </div>
                        <span className="shrink-0 tabular-nums">
                            {rupiah(i.line_total)}
                        </span>
                    </li>
                ))}
            </ul>
            <dl className="grid gap-1 border-t pt-2 text-[13px]">
                <Line label={t('Subtotal')} value={rupiah(d.subtotal)} />
                {d.discount > 0 && (
                    <Line
                        label={t('Diskon')}
                        value={`-${rupiah(d.discount)}`}
                    />
                )}
                {d.charges.map((c) => (
                    <Line
                        key={c.name}
                        label={
                            c.inclusive
                                ? `${c.name} (${t('sudah termasuk')})`
                                : c.name
                        }
                        value={rupiah(c.amount)}
                    />
                ))}
                {d.rounding !== 0 && (
                    <Line label={t('Pembulatan')} value={rupiah(d.rounding)} />
                )}
                <Line label={t('Total')} value={rupiah(d.total)} strong />
                {d.refunded > 0 && (
                    <Line
                        label={t('Refund')}
                        value={`-${rupiah(d.refunded)}`}
                    />
                )}
            </dl>
            {d.payments.length > 0 && (
                <dl className="grid gap-1 border-t pt-2 text-[13px]">
                    {d.payments.map((p, idx) => (
                        <Line
                            key={idx}
                            label={`${p.method}${p.by ? ` · ${p.by}` : ''}`}
                            value={rupiah(p.amount)}
                        />
                    ))}
                </dl>
            )}
        </div>
    );
}

function Line({
    label,
    value,
    strong,
}: {
    label: string;
    value: string;
    strong?: boolean;
}) {
    return (
        <div
            className={cn(
                'flex justify-between gap-3',
                strong && 'font-semibold',
            )}
        >
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
        </div>
    );
}
