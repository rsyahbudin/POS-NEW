import { Delete, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Field, MoneyInput } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { rupiah, timeId, uuid } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Bill, Order, PaymentMethod } from '@/types/pos';

type PayResult = {
    order: Order;
    payment_id: number;
    change: number;
    bill_public_id: string;
};

/**
 * One payment attempt = one idempotency key. The key is regenerated only after
 * a success, so a double tap or a retry on a slow connection can never create
 * two transactions (PRD 6.3).
 */
export function PaymentDialog({
    order,
    bill,
    methods,
    quickCash,
    shift,
    onClose,
    onPaid,
    onSplit,
    onDiscount,
    onPartial,
    onDeposit,
}: {
    order: Order;
    bill: Bill | null;
    methods: PaymentMethod[];
    quickCash: number[];
    shift?: { opened_at: string; owner: string | null; mine: boolean } | null;
    onClose: () => void;
    onPaid: (
        r: PayResult,
        bill: Bill,
        opts: { print: boolean },
    ) => void | Promise<void>;
    onSplit?: () => void;
    onDiscount?: () => void;
    onPartial?: () => void;
    onDeposit?: () => void;
}) {
    const [methodId, setMethodId] = useState<number>(methods[0]?.id ?? 0);
    const [amount, setAmount] = useState<number | ''>('');
    const [reference, setReference] = useState('');
    const [busy, setBusy] = useState(false);
    const key = useRef(uuid());
    const method = methods.find((m) => m.id === methodId);
    // the server takes the booking's down payment off first, so ask only for what is left after it
    const deposit = Math.min(order.deposit_left ?? 0, bill?.remaining ?? 0);
    const remaining = (bill?.remaining ?? 0) - deposit;
    const isCash = method?.type === 'cash';
    const isCard = method?.type === 'card';

    useEffect(() => {
        setAmount(bill ? remaining : '');
        key.current = uuid();
    }, [bill?.id, remaining]);

    if (!bill) {
        return null;
    }

    const tendered = typeof amount === 'number' ? amount : 0;
    const change = isCash ? Math.max(0, tendered - remaining) : 0;
    const valid = tendered > 0 && (isCash || tendered <= remaining);
    const fee = isCard
        ? Math.round(
              (Math.min(tendered, remaining) * (method?.fee_bp ?? 0)) / 10000,
          )
        : 0;
    const place =
        order.table?.name ??
        order.call_number ??
        (order.type === 'online' ? 'Online' : 'Takeaway');
    const itemCount = order.rounds
        .flatMap((r) => r.items)
        .filter((i) => i.status !== 'rejected' && i.status !== 'voided')
        .reduce((s, i) => s + i.qty, 0);

    const submit = async (print: boolean) => {
        if (busy || !valid) {
            return;
        }

        setBusy(true);

        try {
            const res = await api<PayResult>(
                'POST',
                `/pos/orders/${order.id}/pay`,
                {
                    bill_id: bill.id,
                    payment_method_id: methodId,
                    amount: tendered,
                    reference: reference || null,
                    idempotency_key: key.current,
                },
            );
            key.current = uuid();
            await onPaid(res, bill, { print });
        } catch (e) {
            // keep the same key: if the first request actually succeeded, retrying returns it instead of duplicating
            toast.error(
                e instanceof ApiError
                    ? e.message
                    : t('Gagal menyimpan pembayaran.'),
            );
            setBusy(false);
        }
    };

    const applyDeposit = async () => {
        if (busy) {
            return;
        }

        setBusy(true);

        try {
            const res = await api<PayResult>(
                'POST',
                `/pos/bills/${bill.id}/deposit`,
            );
            await onPaid(res, bill, { print: false });
        } catch (e) {
            toast.error(
                e instanceof ApiError ? e.message : 'DP gagal dipotong.',
            );
            setBusy(false);
        }
    };

    const appendDigit = (digit: string) => {
        const raw =
            typeof amount === 'number' && amount > 0 ? String(amount) : '';
        if (digit === '000') {
            const next = raw === '' ? '0' : `${raw}000`;
            setAmount(Number(next));
            return;
        }
        const next = `${raw}${digit}`.replace(/^0+(?=\d)/, '');
        setAmount(Number(next || '0'));
    };

    const backspace = () => {
        if (typeof amount !== 'number' || amount === 0) {
            setAmount('');
            return;
        }
        const next = String(amount).slice(0, -1);
        setAmount(next === '' ? '' : Number(next));
    };

    const chargeLine = order.charges
        .filter((c) => !c.is_inclusive && c.amount > 0)
        .map((c) => `${c.name} ${rupiah(c.amount)}`)
        .join(' + ');

    return (
        <Modal
            open
            onClose={busy ? () => undefined : onClose}
            title={`${t('Bayar')} · ${place}`}
            description={
                bill.label
                    ? `${bill.label} · ${itemCount} ${t('item')}`
                    : `${itemCount} ${t('item')} · ${t('Subtotal')} ${rupiah(order.subtotal)}${chargeLine ? ` + ${chargeLine}` : ''}`
            }
            className="sm:max-w-3xl md:max-w-[840px]"
        >
            <div className="flex items-end justify-between gap-3 rounded-xl bg-muted px-4 py-3 md:hidden">
                <p className="text-sm text-muted-foreground">
                    {bill.label
                        ? `${t('Tagihan')} ${bill.label}`
                        : t('Total tagihan')}
                </p>
                <p className="font-display text-4xl leading-none font-semibold tracking-tight tabular-nums">
                    {rupiah(remaining)}
                </p>
            </div>

            <div className="hidden items-end justify-between gap-3 border-b pb-4 md:flex">
                <div>
                    <p className="text-sm text-muted-foreground">
                        {t('Total tagihan')}
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                        {itemCount} {t('item')} · {t('Subtotal')}{' '}
                        {rupiah(order.subtotal)}
                        {chargeLine ? ` + ${chargeLine}` : ''}
                    </p>
                </div>
                <p className="font-display text-[34px] leading-none font-semibold tabular-nums">
                    {rupiah(remaining)}
                </p>
            </div>

            {deposit > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3">
                    <p className="text-sm font-semibold">
                        DP {rupiah(deposit)} sudah dipotong dari angka di atas
                    </p>
                    {remaining === 0 && (
                        <Button
                            className="h-11"
                            disabled={busy}
                            onClick={applyDeposit}
                        >
                            Selesaikan pakai DP
                        </Button>
                    )}
                </div>
            )}

            <div className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                <div className="flex flex-col gap-4">
                    <div
                        role="radiogroup"
                        aria-label={t('Metode pembayaran')}
                        className="flex [scrollbar-width:none] gap-1 overflow-x-auto rounded-xl bg-muted p-1 [&::-webkit-scrollbar]:hidden"
                    >
                        {methods.map((m) => (
                            <button
                                key={m.id}
                                type="button"
                                role="radio"
                                aria-checked={methodId === m.id}
                                className={cn(
                                    'h-11 min-w-0 flex-1 rounded-[9px] px-3 text-[15px] font-semibold whitespace-nowrap transition-colors',
                                    methodId === m.id
                                        ? 'bg-card text-foreground shadow-sm'
                                        : 'text-secondary-foreground hover:text-foreground',
                                )}
                                onClick={() => {
                                    setMethodId(m.id);
                                    setAmount(remaining);
                                }}
                            >
                                {m.name}
                            </button>
                        ))}
                    </div>

                    <Field label={isCash ? t('Uang diterima') : t('Nominal')}>
                        <MoneyInput
                            value={amount}
                            onChange={setAmount}
                            aria-label={t('Nominal pembayaran')}
                            autoFocus={!isCash}
                            className="h-16 font-display text-3xl font-semibold"
                        />
                    </Field>

                    {isCash && (
                        <div className="grid grid-cols-2 gap-2">
                            {[
                                { v: remaining, label: t('Uang pas') },
                                ...quickCash.map((q) => ({
                                    v: q,
                                    label: rupiah(q),
                                })),
                            ].map((q) => (
                                <button
                                    key={q.label}
                                    type="button"
                                    className={cn(
                                        'h-[52px] rounded-xl border text-base font-semibold tabular-nums transition-colors',
                                        amount === q.v
                                            ? 'border-primary bg-accent text-accent-foreground'
                                            : 'bg-card hover:bg-muted',
                                    )}
                                    onClick={() => setAmount(q.v)}
                                >
                                    {q.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {!isCash && (
                        <Field
                            label={
                                isCard
                                    ? t('Kode approval EDC (opsional)')
                                    : t('Nomor referensi (opsional)')
                            }
                            hint={
                                isCard
                                    ? `${t('Lihat di struk mesin EDC setelah kartu disetujui.')}${fee > 0 ? ` ${t('Potongan bank (MDR)')} ${rupiah(fee)}.` : ''}`
                                    : t(
                                          'Tidak ada verifikasi otomatis ke bank. Pastikan dana sudah masuk.',
                                      )
                            }
                        >
                            <Input
                                className="h-11"
                                value={reference}
                                onChange={(e) => setReference(e.target.value)}
                                maxLength={80}
                            />
                        </Field>
                    )}

                    {isCash && (
                        <p
                            className="flex h-14 items-center justify-between rounded-xl bg-success-soft px-4 text-[15px] font-semibold text-success"
                            aria-live="polite"
                        >
                            <span>{t('Kembalian')}</span>
                            <strong className="font-display text-2xl font-semibold tabular-nums">
                                {rupiah(change)}
                            </strong>
                        </p>
                    )}

                    {onDeposit && (
                        <Button
                            type="button"
                            variant="secondary"
                            className="h-11"
                            onClick={onDeposit}
                        >
                            {t('Pilih booking / DP')}
                        </Button>
                    )}

                    {(onSplit || onPartial || onDiscount) && (
                        <div className="hidden gap-2 md:flex">
                            {onSplit && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    className="h-11 flex-1"
                                    onClick={onSplit}
                                >
                                    {t('Split bill')}
                                </Button>
                            )}
                            {onPartial && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    className="h-11 flex-1"
                                    onClick={onPartial}
                                >
                                    {t('Bayar sebagian')}
                                </Button>
                            )}
                            {onDiscount && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    className="h-11 flex-1"
                                    onClick={onDiscount}
                                >
                                    {t('Diskon')}
                                </Button>
                            )}
                        </div>
                    )}
                </div>

                {isCash && (
                    <div className="hidden grid-cols-3 gap-2.5 md:grid">
                        {[
                            '1',
                            '2',
                            '3',
                            '4',
                            '5',
                            '6',
                            '7',
                            '8',
                            '9',
                            '000',
                            '0',
                        ].map((d) => (
                            <button
                                key={d}
                                type="button"
                                className="flex h-[72px] items-center justify-center rounded-xl border bg-card font-display text-2xl font-semibold tabular-nums hover:bg-muted"
                                onClick={() => appendDigit(d)}
                            >
                                {d}
                            </button>
                        ))}
                        <button
                            type="button"
                            aria-label={t('Hapus')}
                            className="flex h-[72px] items-center justify-center rounded-xl border bg-card hover:bg-muted"
                            onClick={backspace}
                        >
                            <Delete className="size-6" />
                        </button>
                    </div>
                )}
            </div>

            <div className="flex flex-col gap-3 border-t pt-4 md:flex-row md:items-center">
                {shift && (
                    <span className="hidden text-[13px] text-muted-foreground md:inline">
                        {t('Shift')}
                        {shift.owner && !shift.mine
                            ? ` ${shift.owner}`
                            : ''} ·{' '}
                        {t('dibuka')} {timeId(shift.opened_at)}
                    </span>
                )}
                <div className="flex flex-1 flex-col gap-2 md:ml-auto md:flex-row">
                    <Button
                        type="button"
                        variant="outline"
                        className="hidden h-14 rounded-xl text-[15px] font-semibold md:inline-flex md:min-w-36"
                        disabled={!valid || busy}
                        onClick={() => void submit(false)}
                    >
                        {busy ? t('Memproses…') : t('Tanpa cetak')}
                    </Button>
                    <Button
                        type="button"
                        className="h-14 rounded-xl text-base font-bold md:min-w-52"
                        disabled={!valid || busy}
                        onClick={() => void submit(true)}
                    >
                        <Printer className="size-5 max-md:hidden" />
                        {busy
                            ? t('Memproses…')
                            : `${t('Bayar')} ${rupiah(Math.min(tendered, remaining))}`}
                        <span className="ml-1 hidden md:inline">
                            · {t('cetak struk')}
                        </span>
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
