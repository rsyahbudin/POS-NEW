<?php

namespace App\Http\Controllers\Staffing;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingSeating;
use App\Domain\Booking\Models\Booking;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Models\Order;
use App\Domain\Reporting\BookingReports;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * What the floor, bar and kitchen need to know about bookings: who comes on a day and what has to be prepared. Read only,
 * and without phone numbers or money: those stay with the people who manage bookings.
 */
class BookingBoardController extends Controller
{
    public function __construct(private OutletContext $outlet) {}

    public function __invoke(Request $request, BookingReports $reports, BookingSeating $seating, BookingConfig $config): Response
    {
        $id = $this->outlet->id();
        $date = (string) $request->query('date', now()->toDateString());
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : now()->toDateString();
        $ramadan = $config->inSeason($id);
        // dine-in is the everyday one, Ramadan only shows in its season
        $type = $ramadan && $request->query('type') !== 'dinein' ? 'ramadan' : 'dinein';
        $kind = $type === 'ramadan' ? 'ramadan' : 'dp';
        $areas = Area::query()->where('outlet_id', $id)->pluck('name', 'id');

        return Inertia::render('staffing/bookings', [
            'date' => $date,
            'type' => $type,
            'ramadan' => $ramadan,
            'today' => now()->toDateString(),
            // the next days that have anybody coming, so there is no guessing which date to open
            'days' => Booking::query()->where('outlet_id', $id)->where('kind', $kind)->where('status', '!=', 'cancelled')->whereDate('date', '>=', now()->toDateString())
                ->selectRaw('date, count(*) as bookings, sum(pax) as pax')->groupBy('date')->orderBy('date')->limit(30)->toBase()->get()
                ->map(fn (object $d) => ['date' => substr((string) $d->date, 0, 10), 'bookings' => (int) $d->bookings, 'pax' => (int) $d->pax]),
            'menu' => array_map(fn (array $m) => ['name' => $m['name'], 'options' => $m['options'], 'qty' => $m['qty']], $reports->build($id, $date, $date, $kind)['menu']),
            // dine-in guests are seated on the day by the till, so there is no table plan for them
            'seating' => $kind === 'ramadan' ? $seating->board($id, $date) : [],
            'tables' => $kind === 'dp' ? $this->tables($id) : [],
            'bookings' => Booking::query()->with('order.table')->where('outlet_id', $id)->where('kind', $kind)->whereDate('date', $date)->where('status', '!=', 'cancelled')
                ->orderBy('created_at')->get()->map(fn (Booking $b) => [
                    'id' => $b->id, 'code' => $b->code, 'name' => $b->name, 'pax' => $b->pax, 'status' => $b->status, 'note' => $b->note,
                    'table_ids' => $b->table_ids ?? [], 'sent' => $b->sent_at !== null,
                    // a dine-in guest is seated once their booking sits on a bill
                    'table' => $b->order && $b->order->status !== OrderStatus::Cancelled ? $b->order->table?->name : null,
                    'seated' => $b->order && $b->order->status !== OrderStatus::Cancelled,
                    'areas' => array_values(array_filter([$areas[$b->area_choice_1] ?? null, $areas[$b->area_choice_2] ?? null])),
                    'lines' => array_map(fn (array $l) => [
                        'qty' => $l['row']['qty'], 'name' => $l['row']['name_snapshot'], 'note' => $l['row']['note'],
                        'options' => [
                            ...array_column($l['row']['modifiers_snapshot'] ?? [], 'name'),
                            ...array_map(fn (array $p) => trim($p['name'].($p['modifiers'] ?? [] ? ' ('.implode(', ', $p['modifiers']).')' : '')), $l['row']['bundle_snapshot'] ?? []),
                        ],
                    ], $b->lines),
                ]),
        ]);
    }

    /** @return list<array{id: int, name: string, area: string, busy: bool}> */
    private function tables(int $outletId): array
    {
        $busy = Order::query()->where('outlet_id', $outletId)->whereIn('status', [OrderStatus::Open, OrderStatus::PartiallyPaid])
            ->whereNotNull('table_id')->pluck('table_id')->flip();

        return array_values(Table::query()->with('area:id,name')->where('outlet_id', $outletId)->orderBy('area_id')->orderBy('name')->get()
            ->map(fn (Table $t) => ['id' => $t->id, 'name' => $t->name, 'area' => (string) $t->area->name, 'busy' => $busy->has($t->id)])->all());
    }
}
