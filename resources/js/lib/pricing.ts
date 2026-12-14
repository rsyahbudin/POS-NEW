/** Selling prices are rounded up to this step: nobody prices a plate at Rp46.429. */
export const PRICE_STEP = 500;

/** Ingredient cost plus the cushion for waste and human error (e.g. 10% turns Rp10.000 into Rp11.000). */
export function bufferedCost(cost: number, bufferPct = 0): number {
    return Math.round(cost * (1 + bufferPct / 100));
}

/**
 * The price that brings the (buffered) ingredient cost down to the target share of it: cost / target, plus the payment
 * fee on top, rounded up to the step. Pass the cost already run through bufferedCost.
 */
export function suggestedPrice(
    cost: number,
    targetPct: number,
    feePct = 0,
    step = PRICE_STEP,
): number | null {
    if (cost <= 0 || targetPct <= 0) {
        return null;
    }

    return (
        Math.ceil(
            ((cost / (targetPct / 100)) * (1 + feePct / 100)) / step - 1e-9,
        ) * step
    );
}

/** Ingredient cost as a percentage of the selling price. */
export function foodCostPct(price: number, cost: number): number | null {
    return price > 0 ? (cost / price) * 100 : null;
}

export type PriceVerdict = 'good' | 'low' | 'none';

/** Is the current price at or above the suggested one? */
export function verdict(
    price: number,
    cost: number,
    targetPct: number,
    feePct = 0,
): PriceVerdict {
    const food = foodCostPct(price, cost);

    if (cost <= 0 || food === null) {
        return 'none';
    }

    return food <= targetPct * (1 + feePct / 100) ? 'good' : 'low';
}
