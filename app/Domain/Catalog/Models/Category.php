<?php

namespace App\Domain\Catalog\Models;

use App\Domain\Printing\Models\Printer;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property int $outlet_id
 * @property string $name
 * @property int|null $station_id
 * @property bool $show_in_qr
 * @property bool $booking_only
 * @property bool $is_active
 * @property bool $tax_exempt
 * @property Carbon|null $sell_from
 * @property Carbon|null $sell_until
 * @property int|null $target_margin
 * @property int $sort
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class Category extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['show_in_qr' => 'boolean', 'booking_only' => 'boolean', 'is_active' => 'boolean', 'tax_exempt' => 'boolean', 'sell_from' => 'date', 'sell_until' => 'date'];
    }

    /**
     * Inside the sell window on the given business date (Y-m-d); an empty bound is no limit.
     *
     * @param  Builder<static>  $query
     * @return Builder<static>
     */
    public function scopeOnSale($query, string $date)
    {
        return $query->where(fn ($q) => $q->whereNull('sell_from')->orWhere('sell_from', '<=', $date))
            ->where(fn ($q) => $q->whereNull('sell_until')->orWhere('sell_until', '>=', $date));
    }

    public function isOnSale(string $date): bool
    {
        return ($this->sell_from === null || $this->sell_from->toDateString() <= $date)
            && ($this->sell_until === null || $this->sell_until->toDateString() >= $date);
    }

    /** @return BelongsToMany<Printer, $this> */
    public function printers(): BelongsToMany
    {
        return $this->belongsToMany(Printer::class, 'category_printer');
    }

    /** @return HasMany<Product, $this> */
    public function products(): HasMany
    {
        return $this->hasMany(Product::class);
    }
}
