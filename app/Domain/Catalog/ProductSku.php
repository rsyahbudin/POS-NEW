<?php

namespace App\Domain\Catalog;

use App\Domain\Catalog\Models\Product;

/** Menu codes are assigned by the system: MN-0001, MN-0002, ... Existing codes stay as they are. */
final class ProductSku
{
    public static function next(int $outletId): string
    {
        $n = (int) Product::withTrashed()->where('outlet_id', $outletId)->count() + 1;
        do {
            $sku = sprintf('MN-%04d', $n++);
        } while (Product::withTrashed()->where('outlet_id', $outletId)->where('sku', $sku)->exists());

        return $sku;
    }
}
