<?php

namespace App\Domain\Catalog\Models;

use App\Domain\Inventory\Models\RecipeLine;
use App\Domain\Printing\Models\Printer;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;

/**
 * @property int|null $target_margin
 * @property int $id
 * @property int $outlet_id
 * @property int $category_id
 * @property int|null $station_id
 * @property string $name
 * @property string|null $sku
 * @property string|null $description
 * @property int $base_price
 * @property string|null $image_path
 * @property bool $is_available
 * @property bool $is_active
 * @property bool $is_bundle
 * @property bool $is_favorite
 * @property int|null $stock_qty
 * @property int $sort
 * @property Carbon|null $deleted_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read Category $category
 */
class Product extends Model
{
    use SoftDeletes;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['is_available' => 'boolean', 'is_active' => 'boolean', 'is_bundle' => 'boolean', 'is_favorite' => 'boolean', 'base_price' => 'integer', 'stock_qty' => 'integer'];
    }

    /** @return BelongsTo<Category, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return BelongsTo<Station, $this> */
    public function station(): BelongsTo
    {
        return $this->belongsTo(Station::class);
    }

    /** The kitchen or bar screen of this item: its own station, else the one of its category. */
    public function effectiveStationId(): ?int
    {
        return $this->station_id ?? $this->category->station_id;
    }

    /** @return HasMany<ProductVariant, $this> */
    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class)->orderBy('sort');
    }

    /** @return HasMany<BundleItem, $this> */
    public function bundleItems(): HasMany
    {
        return $this->hasMany(BundleItem::class, 'bundle_id')->orderBy('sort');
    }

    /** @return BelongsToMany<Printer, $this> */
    public function printers(): BelongsToMany
    {
        return $this->belongsToMany(Printer::class, 'product_printer');
    }

    /** @return BelongsToMany<ModifierGroup, $this> */
    public function modifierGroups(): BelongsToMany
    {
        return $this->belongsToMany(ModifierGroup::class, 'modifier_group_product');
    }

    /** @return HasMany<RecipeLine, $this> */
    public function recipeLines(): HasMany
    {
        return $this->hasMany(RecipeLine::class);
    }
}
