<?php

namespace App\Domain\Catalog\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One line of a bundle product: a fixed menu item, or one menu item of a category that the guest picks.
 * `qty` is how many of the item are included.
 *
 * @property int $id
 * @property int $bundle_id
 * @property int|null $product_id
 * @property int|null $category_id
 * @property int|null $variant_id
 * @property int $qty
 * @property bool $ask_modifiers
 * @property int $sort
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read Product|null $product
 * @property-read Category|null $category
 * @property-read ProductVariant|null $variant
 */
class BundleItem extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['qty' => 'integer', 'sort' => 'integer', 'ask_modifiers' => 'boolean'];
    }

    /** @return BelongsTo<Product, $this> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class)->withTrashed();
    }

    /** @return BelongsTo<Category, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return BelongsTo<ProductVariant, $this> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }
}
