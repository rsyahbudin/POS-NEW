<?php

namespace App\Domain\Catalog;

use App\Domain\Catalog\Models\Product;
use App\Domain\Inventory\InventoryService;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Reporting\SalesReports;
use App\Models\User;
use App\Support\BusinessDate;
use App\Support\MediaUrl;
use Carbon\CarbonImmutable;

/**
 * Everything the back office knows about one menu item, for the detail sheet: how it is set up, where it is sold,
 * what it costs and how it sells. Cost and sales are only included for users who may see them.
 */
class ProductDetail
{
    public const SALES_DAYS = 30;

    public function __construct(private InventoryService $inventory, private PricingMargin $margin, private SalesReports $sales) {}

    /** @return array<string, mixed> */
    public function for(Product $product, ?User $user): array
    {
        $product->loadMissing(['category', 'station', 'printers', 'variants', 'modifierGroups.modifiers', 'bundleItems.product', 'bundleItems.variant', 'bundleItems.category']);
        $today = BusinessDate::for();
        $onSale = $product->isOnSale($today) && $product->category->isOnSale($today);

        return [
            'id' => $product->id, 'name' => $product->name, 'sku' => $product->sku, 'description' => $product->description,
            'image' => MediaUrl::public($product->image_path),
            'category' => $product->category->name, 'station' => $product->station?->name,
            'printers' => $product->printers->pluck('name')->values()->all(),
            'base_price' => $product->base_price, 'stock_qty' => $product->stock_qty,
            'is_bundle' => $product->is_bundle, 'is_favorite' => $product->is_favorite,
            'is_active' => $product->is_active && $product->category->is_active,
            'is_available' => $product->is_available,
            'show_in_qr' => $product->show_in_qr && $product->category->show_in_qr,
            'tax_exempt' => $product->tax_exempt || $product->category->tax_exempt,
            'sell_from' => $product->sell_from?->toDateString(), 'sell_until' => $product->sell_until?->toDateString(),
            'category_sell_from' => $product->category->sell_from?->toDateString(), 'category_sell_until' => $product->category->sell_until?->toDateString(),
            'on_sale_today' => $onSale,
            'variants' => $product->variants->map(fn ($v) => ['name' => $v->name, 'price' => $v->price])->values()->all(),
            'option_groups' => $product->modifierGroups->map(fn ($g) => [
                'name' => $g->name, 'min' => $g->min_select, 'max' => $g->max_select, 'required' => $g->is_required,
                'options' => $g->modifiers->map(fn ($m) => ['name' => $m->name, 'price_delta' => $m->price_delta, 'is_default' => $m->is_default])->values()->all(),
            ])->values()->all(),
            'components' => $product->bundleItems->map(fn ($b) => [
                'name' => $b->category_id !== null ? 'Pilih 1 dari '.($b->category->name ?? '-') : ($b->product->name ?? '-'), 'variant' => $b->variant?->name, 'qty' => $b->qty, 'ask_modifiers' => $b->ask_modifiers,
            ])->values()->all(),
            'cost' => $user?->can('manage-inventory') && $this->inventory->enabled() ? $this->cost($product) : null,
            'sales' => $user?->can('view-sales-reports') ? $this->salesOf($product) : null,
        ];
    }

    /** @return array<string, mixed> */
    private function cost(Product $product): array
    {
        $lines = $product->recipeLines()->get();
        $ingredients = Ingredient::query()->whereIn('id', $lines->pluck('ingredient_id'))->get()->keyBy('id');
        $variants = $product->variants->keyBy('id');
        $margin = $this->margin->for($product->target_margin, $product->category->target_margin);

        $costOf = function (?int $variantId, int $price) use ($product, $margin): array {
            $cost = (int) round($this->inventory->portionCost($product->id, $variantId));
            $real = $this->margin->buffered($cost);

            return [
                'cost' => $cost, 'real_cost' => $real,
                'margin_pct' => $cost > 0 && $price > 0 ? round(($price - $real) / $price * 100, 1) : null,
                'suggested_price' => $this->margin->suggest($cost, $margin),
            ];
        };

        return [
            'target_margin' => $margin,
            'lines' => $lines->map(fn ($l) => [
                'ingredient' => $ingredients[$l->ingredient_id]->name ?? '-', 'unit' => $ingredients[$l->ingredient_id]->unit ?? '',
                'qty' => $l->qty, 'variant' => $l->variant_id ? ($variants[$l->variant_id]->name ?? null) : null,
                'cost' => (int) round($l->qty * (float) ($ingredients[$l->ingredient_id]->avg_cost ?? 0)),
            ])->values()->all(),
            'base' => $costOf(null, $product->base_price) + ['price' => $product->base_price],
            'variants' => $product->variants->map(fn ($v) => ['name' => $v->name] + $costOf($v->id, $v->price) + ['price' => $v->price])->values()->all(),
        ];
    }

    /** @return array<string, mixed> */
    private function salesOf(Product $product): array
    {
        $to = BusinessDate::for();
        $from = CarbonImmutable::parse($to)->subDays(self::SALES_DAYS - 1)->toDateString();
        $rows = $this->sales->by('menu_all', $from, $to);
        $at = $rows->search(fn ($r) => $r->label === $product->name);
        $row = $at === false ? null : $rows->get($at);

        $last = $this->sales->lastSoldOn($product->id);

        return [
            'days' => self::SALES_DAYS, 'qty' => (int) ($row->orders ?? 0), 'direct' => (int) ($row->direct ?? 0), 'bundle' => (int) ($row->bundle ?? 0),
            'revenue' => (int) ($row->total ?? 0), 'rank' => $at === false ? null : $at + 1, 'of' => $rows->count(), 'last_sold' => $last,
        ];
    }
}
