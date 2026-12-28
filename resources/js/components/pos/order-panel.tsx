import {
    ChevronDown,
    MoreVertical,
    Minus,
    Plus,
    Printer,
    Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { MemberBar } from '@/components/pos/member-bar';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCartQuote } from '@/hooks/use-cart-quote';
import { t } from '@/lang';
import { rupiah, timeId } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Bill, CartLine, Order, OrderItem, Payment } from '@/types/pos';

const ITEM_STATUS: Record<string, { label: string; cls: string }> = {
    pending: {
        label: 'Menunggu konfirmasi',
        cls: 'bg-muted text-muted-foreground',
    },
    new: {
        label: 'Baru',
        cls: 'bg-info-soft text-info',
    },
    preparing: {
        label: 'Dibuat',
        cls: 'bg-warning-soft text-warning',
    },
    ready: {
        label: 'Siap',
        cls: 'bg-success-soft text-success',
    },
    voided: {
        label: 'DIBATALKAN',
        cls: 'bg-danger-soft text-danger',
    },
    rejected: { label: 'Dihapus', cls: 'bg-muted text-muted-foreground' },
};

export type PanelActions = {
    send: () => void;
    sendAndPay: () => void;
    sending: boolean;
    setQty: (key: string, delta: number) => void;
    remove: (key: string) => void;
    setNote: (key: string, note: string) => void;
    voidItem: (i: OrderItem) => void;
    comp: (i: OrderItem) => void;
    discount: (i: OrderItem | null) => void;
    removeDiscount: (id: number) => void;
    pay: (b: Bill) => void;
    closeZero: () => void;
    split: () => void;
    allocate: (b: Bill) => void;
    billRequest: () => void;
    voidOrder: () => void;
    move: () => void;
    reprint: (b: Bill) => void;
    /** Send the ticket of one round to its printers again, or print it on this device. */
    reprintTicket: (roundId: number) => void;
    /** Print the guest's bill of one split bill. */
    billOf: (b: Bill) => void;
    refund: (p: Payment) => void;
    clear: () => void;
};

/** "Bayar per item": cashier ticks items/qty, sees the server-priced total, then pays just those. */
export type PickState = {
    active: boolean;
    qty: Record<number, number>;
    available: (item: OrderItem) => number;
    set: (id: number, qty: number) => void;
    toggle: () => void;
    busy: boolean;
    preview: {
        subtotal: number;
        discount_total: number;
        rounding: number;
        grand_total: number;
        charges: { name: string; amount: number; is_inclusive: boolean }[];
    } | null;
    supported: boolean;
    submit: () => void;
};

export function OrderPanel({
    title,
    subtitle,
    order,
    cart,
    can,
    actions,
    pick,
    showKitchenStatus = true,
    guest,
    onGuestChange,
    onOrder,
}: {
    title: string;
    subtitle?: string;
    order: Order | null;
    cart: CartLine[];
    can: {
        pay: boolean;
        void: boolean;
        refund: boolean;
        discount: boolean;
        reprint_receipt: boolean;
        reprint_ticket: boolean;
    };
    actions: PanelActions;
    pick?: PickState;
    showKitchenStatus?: boolean;
    /** Takeaway / online: nama + telepon opsional sebelum / saat kirim. */
    guest?: { name: string; phone: string; show: boolean };
    onGuestChange?: (next: { name: string; phone: string }) => void;
    /** Lets the member bar hand back the order after linking a member or spending points. */
    onOrder?: (order: Order) => void;
}) {
    const cartTotal = cart.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    const quote = useCartQuote(cart, order?.id ?? null);
    const showQuote = cart.length > 0 && quote !== null;
    const [open, setOpen] = useState(false);
    const editable = !order || order.is_editable;
    const liveItems =
        order?.rounds
            .flatMap((r) => r.items)
            .filter((i) => i.status !== 'rejected') ?? [];
    const unallocated = order?.bills.find((b) => b.is_unallocated);
    const unpaidBills =
        order?.bills.filter(
            (b) => b.status === 'unpaid' && !b.is_unallocated,
        ) ?? [];

    return (
        <section
            aria-label={t('Pesanan')}
            className="flex h-full min-h-0 flex-col rounded-[14px] border bg-card"
        >
            <header className="flex items-start justify-between gap-2 border-b px-4 py-3 md:px-3 md:py-2 xl:px-4 xl:py-3">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-[22px] leading-tight font-semibold md:text-lg xl:text-[22px]">
                            {title}
                        </h2>
                        {order && (
                            <span className="shrink-0 rounded-md bg-info-soft px-2 py-1 text-xs font-semibold text-info">
                                {order.type === 'dine_in'
                                    ? t('Dine-in')
                                    : order.type === 'online'
                                      ? 'Online'
                                      : 'Takeaway'}
                            </span>
                        )}
                    </div>
                    {order && (
                        <p className="text-[13px] text-muted-foreground">
                            {[
                                order.customer_name,
                                order.customer_phone,
                                order.rounds[0]
                                    ? `${t('dibuka')} ${timeId(order.rounds[0].created_at)}`
                                    : null,
                                `${liveItems.reduce((s, i) => s + i.qty, 0) + cart.reduce((s, l) => s + l.qty, 0)} ${t('item')}`,
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                    )}
                    {subtitle && !order && (
                        <p className="text-xs text-muted-foreground">
                            {subtitle}
                        </p>
                    )}
                    {order && (order.cashier || order.bill_requested_by) && (
                        <p className="text-xs text-muted-foreground">
                            {order.cashier &&
                                `${t('Dibuka oleh')} ${order.cashier}`}
                            {order.bill_requested_by &&
                                ` · ${t('bill diminta')} ${order.bill_requested_by}`}
                        </p>
                    )}
                </div>
                {order && (
                    <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-semibold text-secondary-foreground">
                        {order.status_label}
                    </span>
                )}
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 md:space-y-3 md:p-3 xl:space-y-4 xl:p-4">
                {guest?.show && onGuestChange && editable && (
                    <div className="grid min-w-0 gap-2 sm:grid-cols-2 md:grid-cols-1 2xl:grid-cols-2">
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            {t('Nama tamu')}
                            <input
                                value={guest.name}
                                onChange={(e) =>
                                    onGuestChange({
                                        name: e.target.value,
                                        phone: guest.phone,
                                    })
                                }
                                maxLength={60}
                                placeholder={t('Opsional')}
                                className="h-11 w-full min-w-0 rounded-lg border bg-background px-3 text-sm font-normal text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            />
                        </label>
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            {t('No. telepon')}
                            <input
                                type="tel"
                                inputMode="tel"
                                value={guest.phone}
                                onChange={(e) =>
                                    onGuestChange({
                                        name: guest.name,
                                        phone: e.target.value,
                                    })
                                }
                                maxLength={30}
                                placeholder={t('Opsional')}
                                className="h-11 w-full min-w-0 rounded-lg border bg-background px-3 text-sm font-normal text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            />
                        </label>
                    </div>
                )}
                {order && onOrder && (
                    <MemberBar order={order} onOrder={onOrder} />
                )}
                {order?.customer_phone && !guest?.show && (
                    <p className="text-xs text-muted-foreground">
                        {t('Telepon')}: {order.customer_phone}
                    </p>
                )}
                {order?.rounds.map((round, idx) => (
                    <div key={round.id}>
                        <p className="mb-1.5 flex flex-wrap items-center gap-x-2 text-xs font-medium text-muted-foreground">
                            {t('Ronde')} {idx + 1} · {timeId(round.created_at)}
                            {round.source === 'pos' && round.by && (
                                <span>
                                    · {t('oleh')} {round.by}
                                </span>
                            )}
                            {round.source === 'qr' && round.confirmed_by && (
                                <span>
                                    · {t('dikonfirmasi')} {round.confirmed_by}
                                </span>
                            )}
                            {round.source === 'qr' && (
                                <span className="rounded bg-info-soft px-1.5 text-[10px] font-semibold text-info">
                                    QR{' '}
                                    {round.customer_name
                                        ? `· ${round.customer_name}`
                                        : ''}
                                </span>
                            )}
                            {round.status === 'rejected' && (
                                <span className="text-destructive">
                                    {t('Ditolak')}: {round.reject_reason}
                                </span>
                            )}
                            {can.reprint_ticket &&
                                round.status === 'confirmed' && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            actions.reprintTicket(round.id)
                                        }
                                        className="ml-auto flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                    >
                                        <Printer className="size-3.5" />
                                        {t('Cetak ulang tiket')}
                                    </button>
                                )}
                        </p>
                        <ul className="divide-y rounded-lg border">
                            {round.items
                                .filter((i) => i.status !== 'rejected')
                                .map((i) => (
                                    <li
                                        key={i.id}
                                        className={cn(
                                            'px-3 py-2 text-sm',
                                            i.status === 'voided' &&
                                                'opacity-60',
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p
                                                    className={cn(
                                                        'font-medium',
                                                        i.status === 'voided' &&
                                                            'line-through',
                                                    )}
                                                >
                                                    {i.qty}× {i.name}
                                                </p>
                                                {i.modifiers.length > 0 && (
                                                    <p className="text-xs text-muted-foreground">
                                                        {i.modifiers.join(', ')}
                                                    </p>
                                                )}
                                                {i.note && (
                                                    <p className="text-xs italic">
                                                        “{i.note}”
                                                    </p>
                                                )}
                                                {i.comp_type && (
                                                    <p className="text-xs font-medium text-fuchsia-700 dark:text-fuchsia-400">
                                                        {i.comp_type ===
                                                        'staff_meal'
                                                            ? t('Staff meal')
                                                            : t('Komplimen')}
                                                    </p>
                                                )}
                                                {i.void_reason && (
                                                    <p className="text-xs text-danger">
                                                        {i.void_reason}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="text-right">
                                                <p className="tabular-nums">
                                                    {i.comp_type ? (
                                                        <s>
                                                            {rupiah(
                                                                i.line_total,
                                                            )}
                                                        </s>
                                                    ) : (
                                                        rupiah(i.line_total)
                                                    )}
                                                </p>
                                                {(showKitchenStatus ||
                                                    i.status === 'voided') && (
                                                    <span
                                                        className={cn(
                                                            'rounded-md px-1.5 py-0.5 text-[10px] font-medium',
                                                            ITEM_STATUS[
                                                                i.status
                                                            ]?.cls,
                                                        )}
                                                    >
                                                        {t(
                                                            ITEM_STATUS[
                                                                i.status
                                                            ]?.label ??
                                                                i.status,
                                                        )}
                                                    </span>
                                                )}
                                            </div>
                                            {editable &&
                                                !pick?.active &&
                                                [
                                                    'new',
                                                    'preparing',
                                                    'ready',
                                                ].includes(i.status) && (
                                                    <ItemMenu
                                                        item={i}
                                                        actions={actions}
                                                    />
                                                )}
                                        </div>
                                        {pick?.active &&
                                            [
                                                'new',
                                                'preparing',
                                                'ready',
                                            ].includes(i.status) &&
                                            !i.comp_type && (
                                                <PickRow item={i} pick={pick} />
                                            )}
                                    </li>
                                ))}
                        </ul>
                    </div>
                ))}

                {cart.length > 0 && (
                    <div>
                        <p className="mb-1 text-xs font-semibold text-success">
                            {t('Item baru (belum dikirim)')}
                        </p>
                        <ul className="grid gap-1">
                            {cart.map((l) => (
                                <CartRow
                                    key={l.key}
                                    line={l}
                                    actions={actions}
                                />
                            ))}
                        </ul>
                    </div>
                )}

                {!order && cart.length === 0 && (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                        {t('Pilih produk untuk mulai memesan.')}
                    </p>
                )}

                {order && order.bills.some((b) => b.mode) && (
                    <div className="rounded-lg border p-3 text-sm">
                        <p className="mb-1 font-medium">
                            {t('Tagihan terpisah')}
                        </p>
                        <ul className="grid gap-1">
                            {order.bills.map((b) => (
                                <li
                                    key={b.id}
                                    className="flex items-center justify-between gap-2"
                                >
                                    <span>
                                        {b.label ?? '-'}{' '}
                                        <span className="text-xs text-muted-foreground">
                                            (
                                            {b.status === 'paid'
                                                ? t('Lunas')
                                                : b.is_unallocated
                                                  ? t('Belum dialokasikan')
                                                  : t('Belum bayar')}
                                            )
                                        </span>
                                    </span>
                                    <span className="flex items-center gap-1 tabular-nums">
                                        {rupiah(b.grand_total)}
                                        {b.status === 'paid' &&
                                            can.reprint_receipt && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-9"
                                                    onClick={() =>
                                                        actions.reprint(b)
                                                    }
                                                >
                                                    {t('Struk')}
                                                </Button>
                                            )}
                                        {b.status === 'unpaid' &&
                                            !b.is_unallocated && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-9"
                                                    onClick={() =>
                                                        actions.billOf(b)
                                                    }
                                                >
                                                    {t('Bill')}
                                                </Button>
                                            )}
                                        {b.status === 'unpaid' &&
                                            b.is_unallocated && (
                                                <span className="text-xs text-warning">
                                                    {t('Alokasikan dulu')}
                                                </span>
                                            )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        {unallocated && (
                            <p className="mt-1 text-xs text-warning">
                                {t(
                                    'Ada item baru setelah split. Pecah ulang atau alokasikan sebelum membayar.',
                                )}
                            </p>
                        )}
                    </div>
                )}

                {order && order.payments.length > 0 && (
                    <div className="rounded-lg border p-3 text-sm">
                        <p className="mb-1 font-medium">{t('Pembayaran')}</p>
                        {order.payments.map((p) => (
                            <div
                                key={p.id}
                                className="flex items-center justify-between gap-2"
                            >
                                <span>
                                    {p.method}
                                    {p.reference ? ` · ${p.reference}` : ''}
                                    {p.by && (
                                        <span className="ml-1 text-xs text-muted-foreground">
                                            · {t('diterima')} {p.by}{' '}
                                            {timeId(p.created_at)}
                                        </span>
                                    )}
                                    {p.refunded_total > 0 && (
                                        <em className="ml-1 text-xs text-destructive">
                                            (refund {rupiah(p.refunded_total)})
                                        </em>
                                    )}
                                </span>
                                <span className="flex items-center gap-1 tabular-nums">
                                    {rupiah(p.amount)}
                                    {can.refund &&
                                        p.amount - p.refunded_total > 0 &&
                                        order.status !== 'cancelled' && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="h-9"
                                                onClick={() =>
                                                    actions.refund(p)
                                                }
                                            >
                                                Refund
                                            </Button>
                                        )}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <footer className="grid gap-2 border-t p-3 md:gap-1.5 md:p-2.5 xl:gap-2 xl:p-4">
                {(showQuote || (order && liveItems.length > 0)) && (
                    <div className="grid gap-1 text-sm">
                        <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => setOpen(!open)}
                            className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-1 text-left md:min-h-9 xl:min-h-11"
                        >
                            <span className="flex items-center gap-1 font-display text-base font-semibold">
                                <ChevronDown
                                    className={cn(
                                        'size-4 text-muted-foreground transition-transform',
                                        open && 'rotate-180',
                                    )}
                                />
                                {showQuote
                                    ? t('Total setelah kirim')
                                    : t('Total')}
                            </span>
                            <span className="font-display text-xl font-semibold tracking-tight tabular-nums">
                                {rupiah(
                                    showQuote && quote
                                        ? quote.grand_total
                                        : (order?.grand_total ?? 0),
                                )}
                            </span>
                        </button>
                        {!showQuote && order && order.paid_total > 0 && (
                            <p className="px-1 text-xs text-muted-foreground">
                                {t('Sudah dibayar')} {rupiah(order.paid_total)}
                            </p>
                        )}
                        {!showQuote && !!order?.deposit_left && (
                            <dl className="grid gap-0.5 px-1 text-sm tabular-nums">
                                <div className="flex justify-between">
                                    <dt className="text-muted-foreground">
                                        {t('DP booking')}
                                    </dt>
                                    <dd>−{rupiah(order.deposit_left)}</dd>
                                </div>
                                <div className="flex justify-between text-base font-semibold">
                                    <dt>{t('Sisa bayar')}</dt>
                                    <dd>
                                        {rupiah(
                                            Math.max(
                                                0,
                                                order.grand_total -
                                                    order.paid_total -
                                                    order.deposit_left,
                                            ),
                                        )}
                                    </dd>
                                </div>
                            </dl>
                        )}
                        {open && (
                            <dl className="grid gap-0.5 rounded-lg bg-muted/40 p-2">
                                {showQuote && quote ? (
                                    <>
                                        <Row
                                            label={t('Subtotal')}
                                            value={rupiah(quote.subtotal)}
                                        />
                                        {quote.discount_total > 0 && (
                                            <Row
                                                label={t('Diskon')}
                                                value={`-${rupiah(quote.discount_total)}`}
                                            />
                                        )}
                                        {quote.charges
                                            .filter((c) => c.amount > 0)
                                            .map((c) => (
                                                <Row
                                                    key={c.name}
                                                    label={
                                                        c.is_inclusive
                                                            ? `${c.name} (${t('termasuk')})`
                                                            : c.name
                                                    }
                                                    value={rupiah(c.amount)}
                                                />
                                            ))}
                                        {quote.rounding !== 0 && (
                                            <Row
                                                label={t('Pembulatan')}
                                                value={rupiah(quote.rounding)}
                                            />
                                        )}
                                    </>
                                ) : (
                                    order && (
                                        <>
                                            <Row
                                                label={t('Subtotal')}
                                                value={rupiah(order.subtotal)}
                                            />
                                            {order.discounts.map((d) => (
                                                <div
                                                    key={d.id}
                                                    className="flex items-center justify-between text-success"
                                                >
                                                    <dt>
                                                        {t('Diskon')}:{' '}
                                                        {d.reason}
                                                        {editable && (
                                                            <button
                                                                type="button"
                                                                className="ml-1 underline"
                                                                onClick={() =>
                                                                    actions.removeDiscount(
                                                                        d.id,
                                                                    )
                                                                }
                                                            >
                                                                {t('hapus')}
                                                            </button>
                                                        )}
                                                    </dt>
                                                    <dd className="tabular-nums">
                                                        -{rupiah(d.amount)}
                                                    </dd>
                                                </div>
                                            ))}
                                            {order.charges
                                                .filter((c) => c.amount > 0)
                                                .map((c) => (
                                                    <Row
                                                        key={c.name}
                                                        label={
                                                            c.is_inclusive
                                                                ? `${c.name} (${t('termasuk')})`
                                                                : c.name
                                                        }
                                                        value={rupiah(c.amount)}
                                                    />
                                                ))}
                                            {order.rounding !== 0 && (
                                                <Row
                                                    label={t('Pembulatan')}
                                                    value={rupiah(
                                                        order.rounding,
                                                    )}
                                                />
                                            )}
                                            {order.paid_total > 0 && (
                                                <Row
                                                    label={t('Sudah dibayar')}
                                                    value={rupiah(
                                                        order.paid_total,
                                                    )}
                                                />
                                            )}
                                        </>
                                    )
                                )}
                            </dl>
                        )}
                    </div>
                )}

                {cart.length > 0 && (
                    <>
                        {!quote && (
                            <p className="text-xs text-muted-foreground">
                                {t('Estimasi item baru')}: {rupiah(cartTotal)} ·{' '}
                                {t('total final dihitung server')}
                            </p>
                        )}
                        <Button
                            type="button"
                            className="h-14 rounded-xl text-base font-bold md:h-10 md:rounded-lg md:text-sm xl:h-14 xl:rounded-xl xl:text-base"
                            disabled={actions.sending}
                            onClick={actions.send}
                        >
                            {actions.sending
                                ? t('Mengirim…')
                                : order
                                  ? t('Tambah pesanan')
                                  : t('Kirim pesanan')}
                        </Button>
                        <div className="flex gap-2">
                            {can.pay && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11 flex-1 rounded-xl border-primary text-primary md:h-9 md:rounded-lg md:text-sm xl:h-11 xl:rounded-xl xl:text-base"
                                    disabled={actions.sending}
                                    onClick={actions.sendAndPay}
                                >
                                    {t('Kirim & bayar langsung')}
                                </Button>
                            )}
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-11 shrink-0 text-muted-foreground md:size-9 xl:size-11"
                                aria-label={t('Kosongkan keranjang')}
                                onClick={actions.clear}
                            >
                                <Trash2 />
                            </Button>
                        </div>
                    </>
                )}

                {pick?.active && order && <PickSummary pick={pick} />}

                {order &&
                    order.is_editable &&
                    cart.length === 0 &&
                    !pick?.active &&
                    liveItems.some((i) =>
                        ['new', 'preparing', 'ready'].includes(i.status),
                    ) && (
                        <div className="grid gap-2">
                            {can.pay && order.grand_total > 0 && (
                                <div className="grid gap-2">
                                    {unpaidBills.map((b) => (
                                        <Button
                                            key={b.id}
                                            type="button"
                                            className="h-14 rounded-xl text-base font-bold md:h-10 md:rounded-lg md:text-sm xl:h-14 xl:rounded-xl xl:text-base"
                                            disabled={!!unallocated}
                                            onClick={() => actions.pay(b)}
                                        >
                                            {t('Bayar')} {b.label ?? ''} ·{' '}
                                            {rupiah(
                                                Math.max(
                                                    0,
                                                    b.remaining -
                                                        (order.deposit_left ??
                                                            0),
                                                ),
                                            )}
                                        </Button>
                                    ))}
                                </div>
                            )}
                            {can.pay && order.grand_total === 0 && (
                                <Button
                                    type="button"
                                    className="h-12 md:h-10 xl:h-12"
                                    onClick={actions.closeZero}
                                >
                                    {t('Tutup order (Rp0)')}
                                </Button>
                            )}
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-10 flex-1 px-3 md:h-9 md:text-xs xl:h-11 xl:text-sm"
                                    onClick={actions.billRequest}
                                >
                                    {t('Pre-bill')}
                                </Button>
                                {can.pay && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-10 flex-1 px-3 md:h-9 md:text-xs xl:h-11 xl:text-sm"
                                        onClick={actions.split}
                                    >
                                        {t('Split bill')}
                                    </Button>
                                )}
                                {unallocated &&
                                    order.bills
                                        .filter(
                                            (b) =>
                                                b.status === 'unpaid' &&
                                                !b.is_unallocated,
                                        )
                                        .map((b) => (
                                            <Button
                                                key={b.id}
                                                type="button"
                                                variant="outline"
                                                className="h-10 flex-1 px-3 md:h-9 md:text-xs xl:h-11 xl:text-sm"
                                                onClick={() =>
                                                    actions.allocate(b)
                                                }
                                            >
                                                {t('Alokasi ke')} {b.label}
                                            </Button>
                                        ))}
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            className="size-10 shrink-0 md:size-9 xl:size-11"
                                            aria-label={t('Aksi lain')}
                                        >
                                            <MoreVertical />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align="end"
                                        className="min-w-48"
                                    >
                                        {can.discount && (
                                            <DropdownMenuItem
                                                className="h-11 text-base md:h-9 md:text-sm xl:h-11 xl:text-base"
                                                onSelect={() =>
                                                    actions.discount(null)
                                                }
                                            >
                                                {t('Diskon')}
                                            </DropdownMenuItem>
                                        )}
                                        {order.table && (
                                            <DropdownMenuItem
                                                className="h-11 text-base md:h-9 md:text-sm xl:h-11 xl:text-base"
                                                onSelect={actions.move}
                                            >
                                                {t('Pindah / gabung')}
                                            </DropdownMenuItem>
                                        )}
                                        <DropdownMenuItem
                                            className="h-11 text-base text-destructive focus:text-destructive md:h-9 md:text-sm xl:h-11 xl:text-base"
                                            onSelect={actions.voidOrder}
                                        >
                                            {t('Batalkan order')}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    )}

                {order && order.status === 'paid' && can.reprint_receipt && (
                    <div className="grid gap-2">
                        {order.bills.map((b) => (
                            <Button
                                key={b.id}
                                type="button"
                                variant="outline"
                                className="h-11 md:h-9 xl:h-11"
                                onClick={() => actions.reprint(b)}
                            >
                                {t('Cetak ulang struk')} {b.label ?? ''}
                            </Button>
                        ))}
                    </div>
                )}
            </footer>
        </section>
    );
}

/** Void / Diskon / Komplimen behind one button so each order line stays compact. */
function ItemMenu({
    item: i,
    actions,
}: {
    item: OrderItem;
    actions: PanelActions;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="-mt-1 -mr-1 size-10 shrink-0 text-muted-foreground md:size-9 xl:size-10"
                    aria-label={`${t('Aksi')} ${i.name}`}
                >
                    <MoreVertical />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
                <DropdownMenuItem
                    className="h-11 text-base md:h-9 md:text-sm xl:h-11 xl:text-base"
                    onSelect={() => actions.discount(i)}
                >
                    {t('Diskon')}
                </DropdownMenuItem>
                {!i.comp_type && (
                    <DropdownMenuItem
                        className="h-11 text-base md:h-9 md:text-sm xl:h-11 xl:text-base"
                        onSelect={() => actions.comp(i)}
                    >
                        {t('Komplimen')}
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem
                    className="h-11 text-base text-destructive focus:text-destructive md:h-9 md:text-sm xl:h-11 xl:text-base"
                    onSelect={() => actions.voidItem(i)}
                >
                    {t('Batalkan')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function CartRow({
    line: l,
    actions,
}: {
    line: CartLine;
    actions: PanelActions;
}) {
    const [note, setNote] = useState(l.note !== '');

    return (
        <li className="px-3 py-2 text-sm">
            <div className="flex justify-between gap-3">
                <p className="min-w-0 font-medium">{l.label}</p>
                <p className="shrink-0 font-semibold tabular-nums">
                    {rupiah(l.unitPrice * l.qty)}
                </p>
            </div>
            {note && (
                <input
                    type="text"
                    value={l.note}
                    maxLength={200}
                    autoFocus={l.note === ''}
                    placeholder={t('Catatan (mis. less ice, tanpa gula)')}
                    aria-label={`${t('Catatan')} ${l.label}`}
                    onChange={(e) => actions.setNote(l.key, e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-sm"
                />
            )}
            <div className="mt-1 flex items-center gap-1">
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-9 xl:size-10"
                    aria-label={t('Kurangi')}
                    onClick={() => actions.setQty(l.key, -1)}
                >
                    <Minus />
                </Button>
                <span
                    className="w-8 text-center font-semibold tabular-nums"
                    aria-live="polite"
                >
                    {l.qty}
                </span>
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-9 xl:size-10"
                    aria-label={t('Tambah')}
                    onClick={() => actions.setQty(l.key, 1)}
                >
                    <Plus />
                </Button>
                {!note && (
                    <button
                        type="button"
                        className="ml-2 h-9 px-1 text-sm text-primary underline-offset-2 hover:underline"
                        onClick={() => setNote(true)}
                    >
                        {t('Catatan')}
                    </button>
                )}
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-auto size-10 text-muted-foreground md:size-9 xl:size-10"
                    aria-label={t('Hapus')}
                    onClick={() => actions.remove(l.key)}
                >
                    <Trash2 />
                </Button>
            </div>
        </li>
    );
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
        </div>
    );
}

function PickRow({ item, pick }: { item: OrderItem; pick: PickState }) {
    const avail = pick.available(item);
    const n = pick.qty[item.id] ?? 0;

    if (avail <= 0) {
        return (
            <p className="mt-1 text-xs font-medium text-success">
                {t('Sudah dibayar')}
            </p>
        );
    }

    return (
        <div
            className="mt-2 flex items-center gap-1.5"
            role="group"
            aria-label={`${t('Bayar')} ${item.name}`}
        >
            <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={t('Kurangi')}
                onClick={() => pick.set(item.id, Math.max(0, n - 1))}
            >
                <Minus />
            </Button>
            <span
                className="min-w-14 text-center text-sm font-bold tabular-nums"
                aria-live="polite"
            >
                {n} / {avail}
            </span>
            <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={t('Tambah')}
                onClick={() => pick.set(item.id, Math.min(avail, n + 1))}
            >
                <Plus />
            </Button>
            <Button
                type="button"
                variant={n === avail ? 'default' : 'outline'}
                size="sm"
                className="ml-auto h-11"
                onClick={() => pick.set(item.id, n === avail ? 0 : avail)}
            >
                {n === avail ? t('Batal pilih') : t('Semua')}
            </Button>
        </div>
    );
}

function PickSummary({ pick }: { pick: PickState }) {
    const count = Object.values(pick.qty).reduce((a, b) => a + b, 0);
    const p = pick.preview;

    return (
        <div
            className="grid gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3"
            aria-live="polite"
        >
            <p className="text-sm font-semibold">{t('Bayar sebagian dulu')}</p>
            {count === 0 ? (
                <p className="text-sm text-muted-foreground">
                    {t('Pilih item dan jumlahnya di daftar pesanan.')}
                </p>
            ) : (
                <dl className="grid gap-0.5 text-sm">
                    <div className="flex justify-between">
                        <dt className="text-muted-foreground">
                            {count} {t('item dipilih')}
                        </dt>
                        <dd className="tabular-nums">
                            {p ? rupiah(p.subtotal) : '…'}
                        </dd>
                    </div>
                    {p && p.discount_total > 0 && (
                        <div className="flex justify-between text-success">
                            <dt>{t('Diskon')}</dt>
                            <dd className="tabular-nums">
                                -{rupiah(p.discount_total)}
                            </dd>
                        </div>
                    )}
                    {p?.charges
                        .filter((c) => c.amount > 0)
                        .map((c) => (
                            <div key={c.name} className="flex justify-between">
                                <dt className="text-muted-foreground">
                                    {c.is_inclusive
                                        ? `${c.name} (${t('termasuk')})`
                                        : c.name}
                                </dt>
                                <dd className="tabular-nums">
                                    {rupiah(c.amount)}
                                </dd>
                            </div>
                        ))}
                    {p && p.rounding !== 0 && (
                        <div className="flex justify-between">
                            <dt className="text-muted-foreground">
                                {t('Pembulatan')}
                            </dt>
                            <dd className="tabular-nums">
                                {rupiah(p.rounding)}
                            </dd>
                        </div>
                    )}
                    <div className="mt-1 flex justify-between border-t pt-1 text-lg font-bold">
                        <dt>{t('Total dibayar')}</dt>
                        <dd className="tabular-nums">
                            {p ? rupiah(p.grand_total) : '…'}
                        </dd>
                    </div>
                </dl>
            )}
            <Button
                type="button"
                className="h-14 rounded-xl text-base font-bold md:h-10 md:rounded-lg md:text-sm xl:h-14 xl:rounded-xl xl:text-base"
                disabled={count === 0 || pick.busy || !p}
                onClick={pick.submit}
            >
                {p && count > 0
                    ? `${t('Bayar')} ${rupiah(p.grand_total)}`
                    : t('Bayar yang dipilih')}
            </Button>
            <Button
                type="button"
                variant="ghost"
                className="h-11 md:h-9 xl:h-11"
                onClick={pick.toggle}
            >
                {t('Batal')}
            </Button>
        </div>
    );
}
