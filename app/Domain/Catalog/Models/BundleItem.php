<?php

namespace App\Domain\Catalog\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One line of a bundle product: a fixed menu item, one menu item of a category that the
 * guest picks, or one of a hand-picked list of menu items.
 * `qty` is how many of the item are included.
 *
 * @property int $id
 * @property int $bundle_id
 * @property int|null $product_id
 * @property int|null $category_id
 * @property int|null $variant_id
 * @property list<int>|null $choice_ids menu items the guest picks one of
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
        return ['qty' => 'integer', 'sort' => 'integer', 'ask_modifiers' => 'boolean', 'choice_ids' => 'array'];
    }

    /** Whether the guest picks the menu item of this line. */
    public function isOpen(): bool
    {
        return $this->category_id !== null || $this->choice_ids !== null;
    }

    /** What the pick is from: the category name, or the listed menu items. */
    public function choiceLabel(): string
    {
        if ($this->category_id !== null) {
            return $this->category->name ?? '-';
        }

        return Product::query()->whereIn('id', $this->choice_ids ?? [])->orderBy('name')->pluck('name')->implode(' / ');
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
