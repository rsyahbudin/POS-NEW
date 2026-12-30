<?php

namespace App\Domain\Booking;

use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\EventBooking;
use App\Domain\Ordering\Enums\OrderStatus;

/** Everything booked in one month, events and dine-in together, in the order the guests come. */
class BookingRecap
{
    /** @return list<array<string, mixed>> */
    public function month(int $outletId, string $month): array
    {
        $from = "{$month}-01";
        $to = now()->parse($from)->endOfMonth()->toDateString();

        $events = collect($this->events($outletId, $from, $to));
        $dineIn = Booking::query()->with(['order:id,status,grand_total', 'eventCategory:id,name'])->where('outlet_id', $outletId)->where('kind', 'dp')->whereBetween('date', [$from, $to])->get()
            ->map(fn (Booking $b) => [
                'type' => 'dinein', 'event' => $b->title !== null || $b->event_category_id !== null, 'via' => 'kasir', 'id' => $b->id, 'code' => $b->code, 'title' => $b->title, 'name' => $b->name, 'phone' => $b->phone,
                'date' => $b->date->format('Y-m-d'), 'time' => $b->time, 'end_time' => $b->end_time, 'pax' => $b->pax, 'place' => null,
                // what the guests were billed, once they have a bill
                'value' => $b->order && $b->order->status !== OrderStatus::Cancelled ? $b->order->grand_total : null,
                'category_id' => $b->event_category_id, 'category' => $b->eventCategory?->name, 'billing' => null, 'invoice_no' => null, 'note' => $b->note, 'cancelled' => $b->status === 'cancelled',
            ]);

        return array_values($events->concat($dineIn)->sortBy(fn (array $r) => $r['date'].' '.($r['time'] ?? '99:99'))->values()->all());
    }

    /**
     * What has to be made, without prices.
     *
     * @param  list<array{request: array<string, mixed>, row: array<string, mixed>}>  $lines
     * @return list<array{request: array<string, mixed>, name: string, qty: int, note: string|null, options: list<string>}>
     */
    public static function lines(array $lines): array
    {
        return array_map(fn (array $l) => [
            'request' => $l['request'], 'name' => $l['row']['name_snapshot'], 'qty' => $l['row']['qty'], 'note' => $l['row']['note'],
            'options' => array_values([
                ...array_column($l['row']['modifiers_snapshot'] ?? [], 'name'),
                ...array_map(fn (array $p) => trim($p['name'].($p['modifiers'] ?? [] ? ' ('.implode(', ', $p['modifiers']).')' : '')), $l['row']['bundle_snapshot'] ?? []),
            ]),
        ], $lines);
    }

    /**
     * Events from a day on; without an end day only those still standing.
     *
     * @return list<array<string, mixed>>
     */
    public function events(int $outletId, string $from, ?string $to): array
    {
        return array_values(EventBooking::query()->with('category:id,name')->where('outlet_id', $outletId)
            ->whereDate('date', '>=', $from)->when($to, fn ($q) => $q->whereDate('date', '<=', $to))
            ->when(! $to, fn ($q) => $q->whereNull('cancelled_at'))->orderBy('date')->orderBy('time')->get()
            ->map(fn (EventBooking $e) => [
                'type' => 'event', 'event' => true, 'via' => 'invoice', 'id' => $e->id, 'code' => $e->code, 'title' => $e->title, 'name' => $e->name, 'phone' => $e->phone,
                'date' => $e->date->format('Y-m-d'), 'time' => $e->time, 'end_time' => $e->end_time, 'pax' => $e->pax, 'place' => $e->place, 'value' => $e->value ?? ($e->total ?: null), 'entered_value' => $e->value, 'total' => $e->total,
                'lines' => BookingRecap::lines($e->lines ?? []), 'printed' => $e->printed_at !== null,
                'category_id' => $e->event_category_id, 'category' => $e->category?->name, 'billing' => $e->billing, 'invoice_no' => $e->invoice_no, 'note' => $e->note, 'cancelled' => $e->cancelled_at !== null,
            ])->all());
    }
}
