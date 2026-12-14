import { InfoTip } from '@/components/pos/info-tip';
import { Button } from '@/components/ui/button';
import { rupiah } from '@/lib/format';
import {
    bufferedCost,
    foodCostPct,
    suggestedPrice,
    verdict,
} from '@/lib/pricing';
import { cn } from '@/lib/utils';

const money = (n: number) => rupiah(Math.round(n));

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
    const target = 100 - margin;
    const cost = bufferedCost(rawCost, buffer);
    const rec = suggestedPrice(cost, target, fee);
    const v = verdict(price, cost, target, fee);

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

/** Cost, margin, food cost, and the suggested selling price for one portion or variant. */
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
    const target = 100 - margin;
    const cost = bufferedCost(rawCost, buffer);
    const rec = suggestedPrice(cost, target, fee);
    const food = foodCostPct(price, cost);
    const v = verdict(price, cost, target, fee);
    const profit = price - cost;

    return (
        <section className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">
                    {title ? `Varian ${title}` : 'Harga dan margin'}
                </h3>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    Target margin {margin}%
                    <InfoTip label="Info rumus harga">
                        HPP = harga bahan + {buffer}% cadangan bahan terbuang.
                        Harga disarankan = HPP ÷ (100% − target margin) +{fee}%
                        biaya QRIS, dibulatkan ke atas per Rp500. Angka-angka
                        ini diubah di Pengaturan &gt; Stok &amp; HPP; margin
                        bisa berbeda per kategori atau per menu.
                    </InfoTip>
                </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                <dt className="text-muted-foreground">
                    HPP bahan{buffer > 0 ? ` (+${buffer}%)` : ''}
                </dt>
                <dd className="text-right font-medium">{money(cost)}</dd>
                <dt className="text-muted-foreground">Harga jual sekarang</dt>
                <dd className="text-right font-medium">{money(price)}</dd>
                <dt className="text-muted-foreground">Laba per porsi</dt>
                <dd className="text-right font-medium">
                    {cost > 0 && price > 0 ? money(profit) : '-'}
                </dd>
                <dt className="text-muted-foreground">Margin</dt>
                <dd className="text-right font-medium">
                    {cost > 0 && price > 0
                        ? `${Math.round((profit / price) * 100)}%`
                        : '-'}
                </dd>
                <dt className="text-muted-foreground">Food cost</dt>
                <dd
                    className={cn(
                        'text-right font-medium',
                        v === 'low' && 'text-warning',
                    )}
                >
                    {food === null || cost <= 0 ? '-' : `${Math.round(food)}%`}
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
                          ? ` · harga sekarang sudah cukup (food cost ${Math.round(food ?? 0)}%)`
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
