<?php

namespace App\Domain\Pricing\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * A discount the owner registered by name (e.g. "Staff 10%", "Owner 20%"). Cashiers pick it from a list instead of
 * typing a value; percent is stored in basis points (1000 = 10%).
 *
 * @property int $id
 * @property int $outlet_id
 * @property string $name
 * @property string $type
 * @property int $value
 * @property bool $needs_pin
 * @property bool $member_only
 * @property bool $is_active
 * @property int $sort
 * @property int|null $created_by
 * @property Carbon|null $created_at
 */
class DiscountPreset extends Model
{
    /** Redis key of the cashier's list for an outlet; dropped whenever a row changes. */
    public static function cacheKey(int $outletId): string
    {
        return 'discount.presets.'.$outletId;
    }

    protected static function booted(): void
    {
        $forget = static fn (self $m) => Cache::forget(self::cacheKey((int) $m->outlet_id));
        static::saved($forget);
        static::deleted($forget);
    }

    protected $guarded = [];

    protected function casts(): array
    {
        return ['needs_pin' => 'boolean', 'member_only' => 'boolean', 'is_active' => 'boolean'];
    }
}
