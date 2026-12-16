<?php

namespace App\Domain\Floor\Actions;

use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Declare tables as one party (gabung) even when still empty.
 * Later POS/QR orders on any member share one open bill.
 */
class GroupTablesAction
{
    public function __construct(private SyncTableStatusAction $sync) {}

    /** @param  list<int>  $tableIds */
    public function handle(array $tableIds, User $actor, int $outletId): string
    {
        $ids = array_values(array_unique(array_map('intval', $tableIds)));
        if (count($ids) < 2) {
            throw new OrderException('Pilih minimal dua meja untuk digabung.');
        }

        return DB::transaction(function () use ($ids, $actor, $outletId) {
            $tables = Table::query()
                ->where('outlet_id', $outletId)
                ->whereIn('id', $ids)
                ->lockForUpdate()
                ->get();
            if ($tables->count() !== count($ids)) {
                throw new OrderException('Ada meja yang tidak ditemukan.');
            }

            // Prefer an existing group_id among the selection.
            $groupId = $tables->first(fn (Table $t) => filled($t->group_id))?->group_id
                ?? (string) Str::ulid();

            // Pull in every current member of those groups so we don't orphan half a party.
            $relatedGroups = $tables->pluck('group_id')->filter()->unique()->all();
            if ($relatedGroups !== []) {
                $extra = Table::query()
                    ->where('outlet_id', $outletId)
                    ->whereIn('group_id', $relatedGroups)
                    ->lockForUpdate()
                    ->get();
                $tables = $tables->concat($extra)->unique('id');
            }

            $openBills = Order::query()
                ->whereIn('table_id', $tables->pluck('id'))
                ->whereIn('status', ['open', 'partially_paid'])
                ->count();
            if ($openBills > 1) {
                throw new OrderException('Beberapa meja sudah punya bill terpisah. Gabung bill dulu dari order yang terbuka.');
            }

            Table::query()->whereIn('id', $tables->pluck('id'))->update(['group_id' => $groupId]);

            foreach ($tables as $t) {
                $this->sync->handle((int) $t->id);
            }

            $names = $tables->sortBy('name')->pluck('name')->values()->all();
            Audit::log('tables.grouped', null, ['tables' => $names, 'group_id' => $groupId], $actor);

            return 'Meja digabung: '.implode(', ', $names);
        });
    }
}
