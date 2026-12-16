import { InfoTip } from '@/components/pos/info-tip';
import { Button } from '@/components/ui/button';
import { rupiah } from '@/lib/format';
import {
    bufferedCost,
    feeAmount,
    foodCostPct,
    realizedMarginAmount,
    realizedMarginPct,
    suggestedPrice,
    verdict,
} from '@/lib/pricing';
import { cn } from '@/lib/utils';

const money = (n: number) => rupiah(Math.round(n));
const pct = (n: number) => `${Math.round(n)}%`;

/** Compact advice for a list cell: suggested price and whether the current price is enough. */
export function Advice({
    price,
    cost: rawCost,
    margin,
    buffer = 0,
    fee = 0,
}: {
    price: number;
    cost: number;
    margin: number;
    buffer?: number;
    fee?: number;
}) {
    const cost = bufferedCost(rawCost, buffer);
    const rec = suggestedPrice(cost, margin, fee);
    const v = verdict(price, cost, margin, fee);

    if (rec === null) {
        return <span className="text-muted-foreground">-</span>;
    }

    return (
        <span className="grid justify-items-end leading-tight">
            <b className="tabular-nums">{rupiah(rec)}</b>
            <span
                className={cn(
                    'text-xs font-medium',
                    v === 'good' ? 'text-success' : 'text-warning',
                )}
            >
                {price <= 0
                    ? 'Belum ada harga'
                    : v === 'good'
                      ? 'Harga sudah cukup'
                      : 'Harga terlalu rendah'}
            </span>
        </span>
    );
}

/** Cost, QRIS, margin, food cost, and the suggested selling price for one portion or variant. */
export function PriceCard({
    title,
    price,
    cost: rawCost,
    margin,
    buffer = 0,
    fee = 0,
    onApply,
}: {
    title?: string | null;
    price: number;
    cost: number;
    margin: number;
    buffer?: number;
    fee?: number;
    /** Takes the suggested price as the selling price. */
    onApply?: (price: number) => void;
}) {
    const cost = bufferedCost(rawCost, buffer);
    const rec = suggestedPrice(cost, margin, fee);
    const food = foodCostPct(price, cost);
    const v = verdict(price, cost, margin, fee);
    const qris = feeAmount(price, fee);
    const marginRp = realizedMarginAmount(price, cost, fee);
    const marginNow = realizedMarginPct(price, cost, fee);
    const hasPrice = cost > 0 && price > 0;

    return (
        <section className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">
                    {title ? `Varian ${title}` : 'Harga dan margin'}
                </h3>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    Target margin {margin}%
                    <InfoTip label="Info rumus harga">
                        Dari harga jual: sebagian untuk HPP real, {fee}% untuk
                        QRIS, sisanya margin. HPP real = HPP bahan ÷ (1 −{' '}
                        {buffer}% waste). Harga disarankan = HPP real ÷ (1 −{' '}
                        {fee}% QRIS − {margin}% margin), dibulatkan ke atas per
                        Rp500. Margin di bawah = setelah QRIS, dibandingkan ke
                        target {margin}%.
                    </InfoTip>
                </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                <dt className="text-muted-foreground">
                    HPP real{buffer > 0 ? ` (÷1−${buffer}%)` : ''}
                </dt>
                <dd className="text-right font-medium">{money(cost)}</dd>
                <dt className="text-muted-foreground">Harga jual sekarang</dt>
                <dd className="text-right font-medium">{money(price)}</dd>
                <dt className="text-muted-foreground">
                    Estimasi QRIS{fee > 0 ? ` (${fee}%)` : ''}
                </dt>
                <dd className="text-right font-medium">
                    {hasPrice && fee > 0 ? money(qris) : fee > 0 ? '-' : '0%'}
                </dd>
                <dt className="text-muted-foreground">Margin setelah QRIS</dt>
                <dd className="text-right font-medium">
                    {hasPrice && marginRp !== null && marginNow !== null
                        ? `${money(marginRp)} · ${pct(marginNow)}`
                        : '-'}
                </dd>
                <dt className="text-muted-foreground">Food cost</dt>
                <dd
                    className={cn(
                        'text-right font-medium',
                        v === 'low' && 'text-warning',
                    )}
                >
                    {food === null || cost <= 0 ? '-' : pct(food)}
                </dd>
            </dl>
            {rec === null ? (
                <p className="text-muted-foreground">
                    Isi bahan dan harganya dulu untuk melihat harga yang
                    disarankan.
                </p>
            ) : (
                <p
                    className={cn(
                        'rounded-lg p-2.5 font-medium',
                        v === 'good'
                            ? 'bg-success-soft text-success'
                            : 'bg-warning-soft text-warning',
                    )}
                >
                    Harga disarankan {rupiah(rec)}
                    {price <= 0
                        ? ' · menu ini belum punya harga jual'
                        : v === 'good'
                          ? ` · harga sekarang sudah cukup (margin ${pct(marginNow ?? 0)}, target ${margin}%)`
                          : ` · harga sekarang ${rupiah(price)} terlalu rendah, naikkan ${rupiah(rec - price)}`}
                </p>
            )}
            {rec !== null && onApply && rec !== price && (
                <Button
                    type="button"
                    variant={price <= 0 || v === 'low' ? 'default' : 'outline'}
                    className="h-11"
                    onClick={() => onApply(rec)}
                >
                    Pakai {rupiah(rec)} sebagai harga jual
                </Button>
            )}
        </section>
    );
}
