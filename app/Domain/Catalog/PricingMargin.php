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
}
