import { Check, CircleDollarSign, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';

export type Incoming = {
    id: string;
    kind: 'order' | 'payment';
    text: string;
    orderId?: number;
};

/** New table orders and QRIS payments that need no action but must be noticed. Rings until each is acknowledged. */
export function IncomingBar({
    items,
    onAck,
    onView,
}: {
    items: Incoming[];
    onAck: (id: string) => void;
    onView?: (orderId: number) => void;
}) {
    if (items.length === 0) {
        return null;
    }

    const first = items[0];

    return (
        <section
            role="alert"
            aria-label={t('Masuk dari meja')}
            className="mx-3 mt-3 flex min-h-14 flex-wrap items-center gap-3 rounded-xl bg-success px-4 py-2 text-white md:mx-5"
        >
            <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full bg-white shadow-[0_0_0_4px_rgba(255,255,255,0.25)]"
            />
            <span className="min-w-0 flex-1 text-[15px]">
                <strong>{t('Masuk dari meja')}</strong>
                <span className="opacity-90"> · {first.text}</span>
                {items.length > 1 && (
                    <span className="ml-1 opacity-80">
                        (+{items.length - 1})
                    </span>
                )}
            </span>
            <div className="ml-auto flex gap-2">
                {first.orderId && onView && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 border-white/50 bg-transparent text-white hover:bg-white/10 hover:text-white"
                        onClick={() => onView(first.orderId!)}
                    >
                        {t('Lihat pesanan')}
                    </Button>
                )}
                <Button
                    type="button"
                    size="sm"
                    className="h-10 bg-white font-bold text-success hover:bg-white/90"
                    onClick={() => onAck(first.id)}
                >
                    <Check className="size-4" /> {t('Oke')}
                </Button>
            </div>
            {items.length > 1 && (
                <div className="flex w-full flex-wrap gap-2 border-t border-white/20 pt-2">
                    {items.slice(1).map((i) => (
                        <span
                            key={i.id}
                            className="flex items-center gap-2 rounded-full border border-white/40 bg-white/10 py-1 pr-1 pl-3 text-sm"
                        >
                            {i.kind === 'payment' ? (
                                <CircleDollarSign
                                    className="size-4"
                                    aria-hidden
                                />
                            ) : (
                                <UtensilsCrossed
                                    className="size-4"
                                    aria-hidden
                                />
                            )}
                            <span className="max-w-56 truncate">{i.text}</span>
                            <Button
                                type="button"
                                size="sm"
                                className="h-8 rounded-full bg-white px-3 text-success hover:bg-white/90"
                                onClick={() => onAck(i.id)}
                            >
                                {t('Oke')}
                            </Button>
                        </span>
                    ))}
                </div>
            )}
        </section>
    );
}
