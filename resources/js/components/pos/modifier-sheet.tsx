import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BundleChoices } from '@/components/pos/bundle-choices';
import { Modal } from '@/components/pos/modal';
import { TextArea } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';
import { cn } from '@/lib/utils';
import {
    bundleExtra,
    bundleLabel,
    bundleNeedsChoice,
    bundleParts,
    bundlePayload,
    bundleProblem,
    initialPicks,
} from '@/lib/bundle';
import type { BundlePicks } from '@/lib/bundle';
import { rupiah, uuid } from '@/lib/format';
import { initialModifierPicks } from '@/lib/modifiers';
import type { CartLine, Product } from '@/types/pos';

/** Variant + modifier picker. Rules are mirrored here for UX; the server enforces them again. */
export function ModifierSheet({
    product,
    onClose,
    onAdd,
}: {
    product: Product | null;
    onClose: () => void;
    onAdd: (line: CartLine) => void;
}) {
    return (
        <Modal
            open={product !== null}
            onClose={onClose}
            title={product?.name ?? ''}
            description={product?.description ?? undefined}
        >
            {product && (
                <Body
                    key={product.id}
                    product={product}
                    onAdd={(l) => {
                        onAdd(l);
                        onClose();
                    }}
                />
            )}
        </Modal>
    );
}

function Body({
    product,
    onAdd,
}: {
    product: Product;
    onAdd: (line: CartLine) => void;
}) {
    const [variantId, setVariantId] = useState<number | null>(
        (product.variants.find((v) => v.is_available) ?? product.variants[0])
            ?.id ?? null,
    );
    const [picked, setPicked] = useState<Record<number, number[]>>(() =>
        initialModifierPicks(product.modifier_groups),
    );
    const [picks, setPicks] = useState<BundlePicks>(() =>
        initialPicks(product),
    );
    const isBundle = bundleParts(product).length > 0;
    const [qty, setQty] = useState(1);
    const [note, setNote] = useState('');

    const unit = useMemo(() => {
        const base =
            product.variants.find((v) => v.id === variantId)?.price ??
            product.price;
        const extra = product.modifier_groups
            .flatMap((g) =>
                g.modifiers.filter((m) => picked[g.id]?.includes(m.id)),
            )
            .reduce((s, m) => s + m.price_delta, 0);

        return base + extra + bundleExtra(product, picks);
    }, [product, variantId, picked, picks]);

    const problems = [
        ...product.modifier_groups
            .filter((g) => (picked[g.id]?.length ?? 0) < g.min)
            .map((g) =>
                t('Pilih minimal {n} untuk {g}', { n: g.min, g: g.name }),
            ),
        ...(bundleProblem(product, picks)
            ? [bundleProblem(product, picks)!]
            : []),
    ];

    const toggle = (groupId: number, id: number, max: number) =>
        setPicked((p) => {
            const cur = p[groupId] ?? [];

            if (cur.includes(id)) {
                return { ...p, [groupId]: cur.filter((x) => x !== id) };
            }

            return {
                ...p,
                [groupId]:
                    max === 1 ? [id] : cur.length < max ? [...cur, id] : cur,
            };
        });

    const submit = () => {
        const modifierIds = Object.values(picked).flat();
        const names = product.modifier_groups.flatMap((g) =>
            g.modifiers
                .filter((m) => modifierIds.includes(m.id))
                .map((m) => m.name),
        );
        const v = product.variants.find((x) => x.id === variantId);

        onAdd({
            key: uuid(),
            product,
            variantId,
            modifierIds,
            qty,
            note: note.trim(),
            unitPrice: unit,
            parts: isBundle ? bundlePayload(product, picks) : undefined,
            label: [
                product.name,
                v ? `(${v.name})` : '',
                names.length ? `· ${names.join(', ')}` : '',
                isBundle && bundleNeedsChoice(product)
                    ? `· ${bundleLabel(product, picks)}`
                    : '',
            ]
                .filter(Boolean)
                .join(' '),
        });
    };

    return (
        <div className="grid gap-5">
            {product.variants.length > 0 && (
                <fieldset className="grid gap-2">
                    <legend className="mb-1 text-[15px] font-bold">
                        {t('Varian')}
                    </legend>
                    <div className="grid grid-cols-2 gap-2">
                        {product.variants.map((v) => (
                            <OptionRow
                                key={v.id}
                                kind="radio"
                                on={variantId === v.id}
                                disabled={!v.is_available}
                                onClick={() => setVariantId(v.id)}
                                label={v.name}
                                price={
                                    v.is_available
                                        ? rupiah(v.price)
                                        : t('Habis')
                                }
                            />
                        ))}
                    </div>
                </fieldset>
            )}

            {isBundle && (
                <BundleChoices
                    product={product}
                    picks={picks}
                    onChange={setPicks}
                />
            )}

            {product.modifier_groups.map((g) => (
                <fieldset key={g.id} className="grid gap-2">
                    <legend className="mb-1 flex items-center gap-2 text-[15px] font-bold">
                        {g.name}
                        {g.required && (
                            <span className="rounded-md bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                                {t('WAJIB')}
                            </span>
                        )}
                        <span className="text-[13px] font-normal text-muted-foreground">
                            {g.required ? '' : `${t('opsional')} · `}
                            {g.min === g.max
                                ? `pilih ${g.max}`
                                : `maks ${g.max}`}
                        </span>
                    </legend>
                    <div className="grid grid-cols-2 gap-2">
                        {g.modifiers.map((m) => {
                            const on = picked[g.id]?.includes(m.id) ?? false;

                            return (
                                <OptionRow
                                    key={m.id}
                                    kind={g.max === 1 ? 'radio' : 'check'}
                                    on={on}
                                    disabled={!m.is_available}
                                    onClick={() => toggle(g.id, m.id, g.max)}
                                    label={m.name}
                                    price={
                                        !m.is_available
                                            ? t('Habis')
                                            : m.price_delta !== 0
                                              ? `+${rupiah(m.price_delta)}`
                                              : undefined
                                    }
                                />
                            );
                        })}
                    </div>
                </fieldset>
            ))}

            <TextArea
                placeholder={t('Catatan (opsional)')}
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
                aria-label={t('Catatan')}
            />

            <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 grid gap-2 border-t bg-background px-6 pt-3 pb-4 max-sm:-bottom-6">
                {problems.length > 0 && (
                    <p className="text-xs text-destructive">{problems[0]}</p>
                )}
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1">
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-12 rounded-xl"
                            aria-label={t('Kurangi')}
                            onClick={() => setQty((q) => Math.max(1, q - 1))}
                        >
                            −
                        </Button>
                        <span
                            className="w-9 text-center text-xl font-bold tabular-nums"
                            aria-live="polite"
                        >
                            {qty}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-12 rounded-xl"
                            aria-label={t('Tambah')}
                            onClick={() => setQty((q) => Math.min(99, q + 1))}
                        >
                            +
                        </Button>
                    </div>
                    <Button
                        type="button"
                        className="h-14 flex-1 rounded-xl text-base font-bold"
                        disabled={problems.length > 0}
                        onClick={submit}
                    >
                        {t('Tambah')} · {rupiah(unit * qty)}
                    </Button>
                </div>
            </div>
        </div>
    );
}

/** One choice in the pick-list: a round marker for "pick one", a square one for "pick several", price on the right. */
function OptionRow({
    kind,
    on,
    disabled,
    onClick,
    label,
    price,
}: {
    kind: 'radio' | 'check';
    on: boolean;
    disabled?: boolean;
    onClick: () => void;
    label: string;
    price?: string;
}) {
    return (
        <button
            type="button"
            role={kind === 'radio' ? 'radio' : 'checkbox'}
            aria-checked={on}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                'flex min-h-[52px] items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left text-[15px] leading-snug transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                on
                    ? 'border-primary bg-accent font-semibold text-accent-foreground'
                    : 'bg-card font-medium hover:bg-muted',
            )}
        >
            <span
                aria-hidden
                className={cn(
                    'grid size-[18px] shrink-0 place-items-center border-2',
                    kind === 'radio' ? 'rounded-full' : 'rounded-[5px]',
                    on
                        ? kind === 'radio'
                            ? 'border-[6px] border-primary'
                            : 'border-primary bg-primary text-primary-foreground'
                        : 'border-muted-foreground/60',
                )}
            >
                {on && kind === 'check' && <Check className="size-3" />}
            </span>
            <span className="min-w-0 flex-1 break-words">{label}</span>
            {price && (
                <span className="shrink-0 text-sm tabular-nums">{price}</span>
            )}
        </button>
    );
}
