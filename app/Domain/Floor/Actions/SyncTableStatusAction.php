<?php

namespace App\Domain\Floor\Actions;

use App\Domain\Floor\Enums\TableStatus;
use App\Domain\Floor\Models\Table;
use App\Domain\Floor\TableParty;
use App\Domain\Ordering\Models\Order;

/** Table status follows the open order of the table's party (gabung). */
class SyncTableStatusAction
{
    public function handle(?int $tableId): void
    {
        if ($tableId === null) {
            return;
        }

        $table = Table::query()->find($tableId);
        if (! $table) {
            return;
        }

        $ids = TableParty::memberIds($table);
        $order = Order::query()
            ->whereIn('table_id', $ids)
            ->whereIn('status', ['open', 'partially_paid'])
            ->whereHas('items', fn ($q) => $q->whereIn('status', ['new', 'preparing', 'ready']))
            ->latest('id')
            ->first();

        $status = match (true) {
            $order === null => TableStatus::Empty,
            $order->bill_requested_at !== null || $order->status->value === 'partially_paid' => TableStatus::AwaitingPayment,
            default => TableStatus::Occupied,
        };

        Table::query()->whereIn('id', $ids)->update(['status' => $status->value]);
    }

    /** Clear party after the shared bill is fully closed. */
    public function dissolve(?int $tableId): void
    {
        if ($tableId === null) {
            return;
        }
        $table = Table::query()->find($tableId);
        if (! $table || ! filled($table->group_id)) {
            $this->handle($tableId);

            return;
        }

        $ids = TableParty::memberIds($table);
        Table::query()->whereIn('id', $ids)->update(['group_id' => null]);
        foreach ($ids as $id) {
            $this->handle($id);
        }
    }
}
