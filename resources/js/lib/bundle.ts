import type { ModifierGroup, Product, Variant } from '@/types/pos';

/** A menu item the guest may pick for a bundle line that is open to a whole category. */
export type BundleChoiceItem = {
    product_id: number;
    name: string;
    is_available: boolean;
    variants: Variant[];
    modifier_groups: ModifierGroup[];
};

/**
 * What the guest can still choose for one line of a bundle. A line is one fixed menu item, or "one menu item of a
 * category" (`category` set): then the guest picks the item first, and its variants and options come after.
 */
export type BundlePart = {
    /** Product id for a fixed menu item, minus the line id for a category line: the key of the guest's pick. */
    key: number;
    line_id: number;
    product_id: number | null;
    name: string;
    qty: number;
    fixed_variant: string | null;
    variants: Variant[];
    modifier_groups: ModifierGroup[];
    category: { name: string; items: BundleChoiceItem[] } | null;
};

export type BundlePick = {
    variantId: number | null;
    picked: Record<number, number[]>;
    /** The menu item picked on a category line. */
    productId?: number | null;
};
export type BundlePicks = Record<number, BundlePick>;
export type BundlePayload = {
    line_id?: number;
    product_id: number;
    variant_id: number | null;
    modifier_ids: number[];
}[];

export const bundleParts = (p: Product): BundlePart[] => p.bundle ?? [];

/** The menu item the guest picked on a category line, if any. */
export const chosenItem = (
    part: BundlePart,
    picks: BundlePicks,
): BundleChoiceItem | null =>
    part.category?.items.find(
        (i) => i.product_id === picks[part.key]?.productId,
    ) ?? null;

/** The variants and options to show for a line: its own, or those of the menu item picked on a category line. */
export const partView = (
    part: BundlePart,
    picks: BundlePicks,
): { name: string; variants: Variant[]; modifier_groups: ModifierGroup[] } => {
    if (part.category === null) {
        return part;
    }
    const item = chosenItem(part, picks);

    return {
        name: item?.name ?? part.name,
        variants: item?.variants ?? [],
        modifier_groups: item?.modifier_groups ?? [],
    };
};

/** Whether the guest has anything to choose in this bundle. */
export const bundleNeedsChoice = (p: Product): boolean =>
    bundleParts(p).some(
        (part) =>
            part.category !== null ||
            part.variants.length > 0 ||
            part.modifier_groups.length > 0,
    );

const firstVariantId = (variants: Variant[]): number | null =>
    (variants.find((v) => v.is_available) ?? variants[0])?.id ?? null;

export const initialPicks = (p: Product): BundlePicks =>
    Object.fromEntries(
        bundleParts(p).map((part) => {
            const first =
                part.category?.items.find((i) => i.is_available) ?? null;

            return [
                part.key,
                {
                    variantId: firstVariantId(first?.variants ?? part.variants),
                    picked: {},
                    productId: first?.product_id ?? null,
                },
            ];
        }),
    );

export const bundleExtra = (p: Product, picks: BundlePicks): number =>
    bundleParts(p).reduce(
        (sum, part) =>
            sum +
            partView(part, picks)
                .modifier_groups.flatMap((g) =>
                    g.modifiers.filter((m) =>
                        picks[part.key]?.picked[g.id]?.includes(m.id),
                    ),
                )
                .reduce((s, m) => s + m.price_delta, 0),
        0,
    );

/** The first line still missing a pick, as a sentence, or null when the bundle is complete. */
export const bundleProblem = (
    p: Product,
    picks: BundlePicks,
): string | null => {
    for (const part of bundleParts(p)) {
        if (part.category !== null && chosenItem(part, picks) === null) {
            return `Pilih menu dari ${part.category.name}`;
        }
        const view = partView(part, picks);
        for (const g of view.modifier_groups) {
            if ((picks[part.key]?.picked[g.id]?.length ?? 0) < g.min) {
                return `Pilih minimal ${g.min} untuk ${g.name} (${view.name})`;
            }
        }
    }

    return null;
};

export const bundlePayload = (p: Product, picks: BundlePicks): BundlePayload =>
    bundleParts(p).map((part) => {
        const view = partView(part, picks);

        return {
            ...(part.category ? { line_id: part.line_id } : {}),
            product_id:
                part.category !== null
                    ? (picks[part.key]?.productId ?? 0)
                    : (part.product_id ?? 0),
            variant_id: view.variants.length
                ? (picks[part.key]?.variantId ?? null)
                : null,
            modifier_ids: Object.values(picks[part.key]?.picked ?? {}).flat(),
        };
    });

/** Short text of the choices, e.g. "Es Teh Manis (Ice, Manis) · Ayam Goreng (Paha)". */
export const bundleLabel = (p: Product, picks: BundlePicks): string =>
    bundleParts(p)
        .map((part) => {
            const view = partView(part, picks);
            const v = view.variants.find(
                (x) => x.id === picks[part.key]?.variantId,
            );
            const mods = view.modifier_groups.flatMap((g) =>
                g.modifiers
                    .filter((m) =>
                        picks[part.key]?.picked[g.id]?.includes(m.id),
                    )
                    .map((m) => m.name),
            );
            const detail = [v?.name, ...mods].filter(Boolean).join(', ');

            return detail
                ? `${view.name} (${detail})`
                : part.category
                  ? view.name
                  : '';
        })
        .filter(Boolean)
        .join(' · ');
