<?php

namespace App\Domain\Booking;

use App\Domain\Booking\Models\Booking;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Models\Order;

/** Which tables are spoken for on a day, area by area: what CS and the floor coordinate on. */
class BookingSeating
{
    /** @return list<array{area: string, tables: list<array{id: int, name: string, capacity: int, booking: array{id: int, name: string, pax: int}|null}>}> */
    public function board(int $outletId, string $date): array
    {
        $taken = [];
        foreach (Booking::query()->where('outlet_id', $outletId)->whereDate('date', $date)->where('status', '!=', 'cancelled')->get() as $b) {
            foreach ($b->table_ids ?? [] as $id) {
                $taken[$id] = ['id' => $b->id, 'name' => $b->name, 'pax' => $b->pax];
            }
        }
        $areas = Area::query()->where('outlet_id', $outletId)->orderBy('id')->pluck('name', 'id');
        $tables = Table::naturalOrder(Table::query()->where('outlet_id', $outletId)->get());

        $board = [];
        foreach ($tables as $t) {
            $area = $areas[$t->area_id] ?? 'Tanpa area';
            $board[$area] ??= ['area' => $area, 'tables' => []];
            $board[$area]['tables'][] = ['id' => $t->id, 'name' => $t->name, 'capacity' => (int) $t->capacity, 'booking' => $taken[$t->id] ?? null];
        }

        return array_values($board);
    }

    /**
     * Every table with whether somebody sits there now, for seating a dine-in booking.
     *
     * @return list<array{id: int, name: string, area: string, busy: bool}>
     */
    public function floor(int $outletId): array
    {
        $busy = Order::query()->where('outlet_id', $outletId)->whereIn('status', [OrderStatus::Open, OrderStatus::PartiallyPaid])
            ->whereNotNull('table_id')->pluck('table_id')->flip();

        return array_values(Table::query()->with('area:id,name')->where('outlet_id', $outletId)->orderBy('area_id')->orderBy('name')->get()
            ->map(fn (Table $t) => ['id' => $t->id, 'name' => $t->name, 'area' => (string) $t->area->name, 'busy' => $busy->has($t->id)])->all());
    }
}
