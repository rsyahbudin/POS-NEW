<?php

namespace App\Domain\Pricing;

use App\Domain\Ordering\ItemBuilder;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Pricing\Models\Discount;
use App\Domain\Pricing\Models\TaxRule;
use App\Domain\Settings\SettingsRepository;

/**
 * Read-only price preview for the POS cart: what the order total will be once the cart is sent. Same calculator and
 * same item builder as the real order, so the preview matches the final bill (tax, service, tax-exempt menus, rounding).
 * When the cart is added to an open order, that order's live items and order-level discounts are included.
 */
class QuoteCart
{
    public function __construct(
        private ItemBuilder $items,
        private PriceCalculator $calculator,
        private SettingsRepository $settings,
    ) {}

    /**
     * @param  array<int, array<string, mixed>>  $cart
     */
    public function handle(array $cart, int $outletId, ?Order $order = null): PriceResult
    {
        $subtotal = 0;
        $exempt = 0;
        foreach ($this->items->build($cart, $outletId) as $line) {
            $subtotal += (int) $line['line_total'];
            if ($line['tax_exempt'] ?? false) {
                $exempt += (int) $line['line_total'];
            }
        }

        $itemDiscount = 0;
        $exemptDiscount = 0;
        $orderDiscounts = [];

        if ($order !== null) {
            $existing = OrderItem::query()->where('order_id', $order->id)
                ->whereIn('status', ['new', 'preparing', 'ready'])->whereNull('comp_type')->get();
            $subtotal += (int) $existing->sum('line_total');
            $exempt += (int) $existing->where('tax_exempt', true)->sum('line_total');

            $discounts = Discount::query()->where('order_id', $order->id)->whereNull('removed_at')->get();
            foreach ($discounts->whereNotNull('order_item_id') as $d) {
                $itemDiscount += (int) $d->amount;
                if ($existing->firstWhere('id', $d->order_item_id)?->tax_exempt) {
                    $exemptDiscount += (int) $d->amount;
                }
            }
            $orderDiscounts = $discounts->whereNull('order_item_id')
                ->map(fn ($d) => ['type' => $d->type === 'promo' ? ($d->promotion?->type === 'percent' ? 'promo_percent' : 'promo_fixed') : $d->type, 'value' => (int) $d->value])
                ->values()->all();
        }

        $rules = TaxRule::query()->where('outlet_id', $outletId)->where('is_active', true)->get()
            ->map(fn ($r) => [
                'key' => $r->id, 'name' => $r->name, 'kind' => $r->kind->value, 'rate_bp' => $r->rate_bp,
                'sequence' => $r->sequence, 'base' => $r->base, 'is_inclusive' => $r->is_inclusive,
            ])->all();

        return $this->calculator->calculate(
            $subtotal,
            $itemDiscount,
            $orderDiscounts,
            $rules,
            (int) $this->settings->get('pricing.rounding', 0),
            $exempt,
            $exemptDiscount,
        );
    }
}
