import { bundleNeedsChoice } from '@/lib/bundle';
import type { ModifierGroup, Product } from '@/types/pos';

/**
 * Pre-select marked defaults (up to max). If none are marked and the group
 * requires picks, take the first available options so the guest/cashier taps less.
 */
export function initialModifierPicks(
    groups: ModifierGroup[],
): Record<number, number[]> {
    const out: Record<number, number[]> = {};

    for (const g of groups) {
        const available = g.modifiers.filter((m) => m.is_available);
        const marked = available
            .filter((m) => m.is_default)
            .slice(0, g.max)
            .map((m) => m.id);

        if (marked.length > 0) {
            out[g.id] = marked;
        } else if (g.min > 0) {
            out[g.id] = available.slice(0, g.min).map((m) => m.id);
        }
    }

    return out;
}

export function flatModifierIds(groups: ModifierGroup[]): number[] {
    return Object.values(initialModifierPicks(groups)).flat();
}

/**
 * Kasir can add with one tap: no variants/bundle choices, and every required
 * group has enough available options (defaults or first picks). Optional
 * modifiers are skipped on the fast path — long-press opens the sheet.
 */
export function canQuickAdd(product: Product): boolean {
    if ((product.variants?.length ?? 0) > 0 || bundleNeedsChoice(product)) {
        return false;
    }

    for (const g of product.modifier_groups ?? []) {
        if (g.min <= 0) {
            continue;
        }

        const available = (g.modifiers ?? []).filter(
            (m) => m.is_available,
        ).length;

        if (available < g.min) {
            return false;
        }
    }

    return true;
}

/** Human-readable labels for the auto-picked modifiers (for the cart line). */
export function modifierLabels(
    groups: ModifierGroup[],
    ids: number[],
): string[] {
    const set = new Set(ids);

    return groups.flatMap((g) =>
        g.modifiers.filter((m) => set.has(m.id)).map((m) => m.name),
    );
}
