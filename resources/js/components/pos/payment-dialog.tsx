import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Field, MoneyInput } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { rupiah, uuid } from '@/lib/format';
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
    onClose,
    onPaid,
}: {
    order: Order;
    bill: Bill | null;
    methods: PaymentMethod[];
    quickCash: number[];
    onClose: () => void;
    onPaid: (r: PayResult, bill: Bill) => void;
}) {
    const [methodId, setMethodId] = useState<number>(methods[0]?.id ?? 0);
    const [amount, setAmount] = useState<number | ''>('');
    const [reference, setReference] = useState('');
    const [busy, setBusy] = useState(false);
    const key = useRef(uuid());
    const method = methods.find((m) => m.id === methodId);
    const remaining = bill?.remaining ?? 0;
    const isCash = method?.type === 'cash';

    useEffect(() => {
        setAmount(bill?.remaining ?? '');
        key.current = uuid();
    }, [bill?.id, bill?.remaining]);

    if (!bill) {
        return null;
    }

    const tendered = typeof amount === 'number' ? amount : 0;
    const change = isCash ? Math.max(0, tendered - remaining) : 0;
    const valid = tendered > 0 && (isCash || tendered <= remaining);

    const submit = async () => {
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
            onPaid(res, bill);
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

    return (
        <Modal
            open
            onClose={busy ? () => undefined : onClose}
            title={t('Pembayaran')}
            description={bill.label ?? order.number}
        >
            <div className="flex items-end justify-between gap-3 rounded-xl bg-muted px-4 py-3">
                <p className="text-sm text-muted-foreground">
                    {bill.label
                        ? `${t('Tagihan')} ${bill.label}`
                        : t('Total tagihan')}
                </p>
                <p className="font-display text-4xl leading-none font-semibold tracking-tight tabular-nums">
                    {rupiah(remaining)}
                </p>
            </div>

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
                    autoFocus
                />
            </Field>

            {isCash && (
                <div className="grid grid-cols-2 gap-2">
                    {[
                        { v: remaining, label: t('Uang pas') },
                        ...quickCash.map((q) => ({ v: q, label: rupiah(q) })),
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
                    label={t('Nomor referensi (opsional)')}
                    hint={t(
                        'Tidak ada verifikasi otomatis ke bank. Pastikan dana sudah masuk.',
                    )}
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

            <Button
                type="button"
                className="h-14 rounded-xl text-base font-bold"
                disabled={!valid || busy}
                onClick={submit}
            >
                {busy
                    ? t('Memproses…')
                    : `${t('Bayar')} ${rupiah(Math.min(tendered, remaining))}`}
            </Button>
        </Modal>
    );
}
