<?php

namespace App\Domain\Floor\Actions;

use App\Domain\Floor\Models\Table;
use App\Domain\Floor\TableParty;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;

/** Remove one table from its party (or dissolve if only two left). */
class UngroupTableAction
{
    public function __construct(private SyncTableStatusAction $sync) {}

    public function handle(Table $table, User $actor): string
    {
        return DB::transaction(function () use ($table, $actor) {
            $table = Table::query()->lockForUpdate()->findOrFail($table->id);
            if (! filled($table->group_id)) {
                throw new OrderException('Meja ini tidak sedang digabung.');
            }

            $members = Table::query()
                ->where('outlet_id', $table->outlet_id)
                ->where('group_id', $table->group_id)
                ->lockForUpdate()
                ->get();

            $open = TableParty::openOrder($table);
            if ($open && (int) $open->table_id === (int) $table->id && $members->count() > 1) {
                $other = $members->first(fn (Table $t) => (int) $t->id !== (int) $table->id);
                if ($other) {
                    Order::query()->whereKey($open->id)->update(['table_id' => $other->id]);
                }
            }

            $table->update(['group_id' => null]);
            $rest = $members->filter(fn (Table $t) => (int) $t->id !== (int) $table->id);
            if ($rest->count() === 1) {
                $rest->first()?->update(['group_id' => null]);
            }

            foreach ($members as $m) {
                $this->sync->handle((int) $m->id);
            }

            Audit::log('tables.ungrouped', null, ['table' => $table->name], $actor);

            return "{$table->name} dipisah dari gabungan.";
        });
    }
}
