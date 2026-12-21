<?php

namespace App\Domain\Ordering;

use App\Domain\Catalog\Models\Station;

/** Names of the stations (Dapur, Bar, ...) a set of order items goes to, for notices like "Terkirim ke Bar". */
final class StationLabels
{
    /**
     * @param  iterable<int|null>  $stationIds  one per item; items without a station are skipped
     * @return list<string> empty when no item has a station (the notice then says just "dapur")
     */
    public static function names(iterable $stationIds): array
    {
        $ids = collect($stationIds)->filter()->map(fn ($id) => (int) $id)->unique()->values()->all();

        return $ids === [] ? [] : array_values(array_map('strval', Station::query()->whereIn('id', $ids)->orderBy('id')->pluck('name')->all()));
    }
}
