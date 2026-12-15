/** Selling prices are rounded up to this step: nobody prices a plate at Rp46.429. */
export const PRICE_STEP = 500;

/**
 * HPP real after waste cushion — same as Excel: HPP / (1 − waste%).
 * e.g. 5000 with 10% → 5556.
 */
export function bufferedCost(cost: number, bufferPct = 0): number {
    const pct = Math.max(0, Math.min(50, bufferPct)) / 100;

    if (cost <= 0) {
        return 0;
    }

    if (pct <= 0) {
        return Math.round(cost);
    }

    if (pct >= 1) {
        return Math.round(cost);
    }

    return Math.round(cost / (1 - pct));
}

/**
 * Suggested selling price — same as Excel: HPP_real / (1 − QRIS% − margin%), ceiling Rp500.
 * Pass the cost already run through bufferedCost. marginPct and feePct are percents (70, 1).
 */
export function suggestedPrice(
    cost: number,
    marginPct: number,
    feePct = 0,
    step = PRICE_STEP,
): number | null {
    const share = (marginPct + feePct) / 100;

    if (cost <= 0 || share <= 0 || share >= 1) {
        return null;
    }

    return Math.ceil(cost / (1 - share) / step - 1e-9) * step;
}

/** Ingredient cost as a percentage of the selling price. */
export function foodCostPct(price: number, cost: number): number | null {
    return price > 0 ? (cost / price) * 100 : null;
}

/** QRIS share reserved from the selling price (same % the suggest formula uses). */
export function feeAmount(price: number, feePct: number): number {
    if (price <= 0 || feePct <= 0) {
        return 0;
    }

    return Math.round((price * feePct) / 100);
}

/**
 * Margin left after HPP real and the QRIS slice of price.
 * Compare this to the target margin — not (price − HPP) / price, which still includes QRIS.
 */
export function realizedMarginPct(
    price: number,
    cost: number,
    feePct = 0,
): number | null {
    if (price <= 0 || cost <= 0) {
        return null;
    }

    return ((price - cost - feeAmount(price, feePct)) / price) * 100;
}

/** Rupiah left after HPP real and QRIS. */
export function realizedMarginAmount(
    price: number,
    cost: number,
    feePct = 0,
): number | null {
    if (price <= 0 || cost <= 0) {
        return null;
    }

    return price - cost - feeAmount(price, feePct);
}

export type PriceVerdict = 'good' | 'low' | 'none';

/** Is the current price at or above the suggested one? */
export function verdict(
    price: number,
    cost: number,
    marginPct: number,
    feePct = 0,
): PriceVerdict {
    if (cost <= 0 || price <= 0) {
        return 'none';
    }

    const rec = suggestedPrice(cost, marginPct, feePct);

    if (rec === null) {
        return 'none';
    }

    return price >= rec ? 'good' : 'low';
}
