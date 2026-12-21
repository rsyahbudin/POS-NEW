import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { CartLine } from '@/types/pos';

export type CartQuote = {
    subtotal: number;
    discount_total: number;
    charges: { name: string; amount: number; is_inclusive: boolean }[];
    rounding: number;
    grand_total: number;
};

/**
 * What the order total will be once the cart is sent (tax, service, tax-exempt menus, rounding), worked out by the
 * server with the same code as the real order. Debounced; a slow answer for an older cart is dropped. Null while
 * loading or when the preview is unavailable, so callers fall back to the plain item sum.
 */
export function useCartQuote(cart: CartLine[], orderId: number | null) {
    const [quote, setQuote] = useState<CartQuote | null>(null);
    const seq = useRef(0);
    const body = JSON.stringify({
        order_id: orderId,
        items: cart.map((l) => ({
            product_id: l.product.id,
            variant_id: l.variantId,
            modifier_ids: l.modifierIds,
            parts: l.parts,
            qty: l.qty,
        })),
    });

    useEffect(() => {
        const mine = ++seq.current;

        if (cart.length === 0) {
            setQuote(null);

            return;
        }

        const timer = window.setTimeout(async () => {
            try {
                const res = await api<{ quote: CartQuote }>(
                    'POST',
                    '/pos/orders/quote',
                    { type: 'takeaway', ...JSON.parse(body) },
                );

                if (mine === seq.current) {
                    setQuote(res.quote);
                }
            } catch {
                if (mine === seq.current) {
                    setQuote(null);
                }
            }
        }, 300);

        return () => window.clearTimeout(timer);
        // body already holds everything the request depends on
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [body]);

    return quote;
}
