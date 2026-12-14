<?php

namespace App\Domain\Catalog;

use App\Domain\Settings\SettingsRepository;

/** The margin a menu item is priced for: its own, else its category's, else the shop-wide setting. */
class PricingMargin
{
    public function __construct(private SettingsRepository $settings) {}

    /** Shop-wide margin in percent. An install that still has the old food-cost target keeps the margin it implied. */
    public function global(): int
    {
        $legacy = 100 - (int) $this->settings->get('pricing.target_food_cost', 35);

        return max(10, min(90, (int) $this->settings->get('pricing.target_margin', $legacy)));
    }

    public function for(?int $product, ?int $category): int
    {
        return max(10, min(90, $product ?? $category ?? $this->global()));
    }

    /** Cost plus the waste / human-error cushion (Pengaturan > Stok & HPP). */
    public function buffered(int $cost): int
    {
        return (int) round($cost * (1 + max(0, min(50, (int) $this->settings->get('pricing.cost_buffer_pct', 10))) / 100));
    }

    /** The selling price for a margin: buffered cost / (1 - margin), plus the payment fee, rounded up to Rp500. Null when there is no cost yet. */
    public function suggest(int $cost, int $margin): ?int
    {
        $cost = $this->buffered($cost);
        if ($cost <= 0) {
            return null;
        }
        $fee = max(0, min(10, (int) $this->settings->get('pricing.payment_fee_pct', 1)));

        return (int) (ceil($cost / (1 - $margin / 100) * (1 + $fee / 100) / 500 - 1e-9) * 500);
    }
}
