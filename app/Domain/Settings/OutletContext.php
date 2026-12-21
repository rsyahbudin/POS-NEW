<?php

namespace App\Domain\Settings;

use App\Domain\Settings\Models\Outlet;
use Illuminate\Support\Facades\Cache;

/**
 * Single-outlet MVP: resolve the active outlet. Tables still carry outlet_id.
 */
class OutletContext
{
    private ?Outlet $outlet = null;

    public function get(): Outlet
    {
        if ($this->outlet !== null) {
            return $this->outlet;
        }
        // the row is cached as plain attributes and rebuilt, so every request skips the same lookup
        $attributes = Cache::remember(Outlet::CACHE_PRIMARY, 3600, fn () => Outlet::query()->orderBy('id')->firstOrFail()->getAttributes());

        return $this->outlet = (new Outlet)->newFromBuilder($attributes);
    }

    public function id(): int
    {
        return $this->get()->id;
    }

    public function forget(): void
    {
        $this->outlet = null;
    }
}
