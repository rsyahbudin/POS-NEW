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

    /**
     * HPP real after waste cushion — Excel: HPP / (1 − waste%).
     * Pengaturan › Stok & HPP › cadangan bahan terbuang.
     */
    public function buffered(int $cost): int
    {
        $pct = max(0, min(50, (int) $this->settings->get('pricing.cost_buffer_pct', 10)));
        if ($cost <= 0 || $pct <= 0) {
            return max(0, $cost);
        }

        return (int) round($cost / (1 - $pct / 100));
    }

    /**
     * Selling price — Excel: HPP_real / (1 − QRIS% − margin%), rounded up to Rp500.
     * Null when there is no cost yet or margin+fee would be 100%+.
     */
    public function suggest(int $cost, int $margin): ?int
    {
        $cost = $this->buffered($cost);
        if ($cost <= 0) {
            return null;
        }
        $fee = max(0, min(10, (int) $this->settings->get('pricing.payment_fee_pct', 1)));
        $share = $margin + $fee;
        if ($share <= 0 || $share >= 100) {
            return null;
        }

        return (int) (ceil($cost / (1 - $share / 100) / 500 - 1e-9) * 500);
    }
}
