<?php

namespace App\Domain\Floor;

use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Models\Order;
use Illuminate\Support\Collection;

/** Helpers for tables that share one bill via `group_id`. */
final class TableParty
{
    /** @return list<int> */
    public static function memberIds(Table $table): array
    {
        if ($table->group_id === null || $table->group_id === '') {
            return [(int) $table->id];
        }

        return Table::query()
            ->where('outlet_id', $table->outlet_id)
            ->where('group_id', $table->group_id)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /** Open / partially paid order attached to any member of the party. */
    public static function openOrder(Table $table): ?Order
    {
        $ids = self::memberIds($table);
        if ($ids === []) {
            return null;
        }

        return Order::query()
            ->whereIn('table_id', $ids)
            ->whereIn('status', ['open', 'partially_paid'])
            ->latest('id')
            ->first();
    }

    /** @return Collection<int, Table> */
    public static function members(Table $table): Collection
    {
        if ($table->group_id === null || $table->group_id === '') {
            return collect([$table]);
        }

        return Table::query()
            ->where('outlet_id', $table->outlet_id)
            ->where('group_id', $table->group_id)
            ->orderBy('name')
            ->get();
    }
}
