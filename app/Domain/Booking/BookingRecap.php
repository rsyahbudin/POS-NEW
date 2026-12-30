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

        $events = EventBooking::query()->with('category:id,name')->where('outlet_id', $outletId)->whereBetween('date', [$from, $to])->get()
            ->map(fn (EventBooking $e) => [
                'type' => 'event', 'id' => $e->id, 'code' => $e->code, 'title' => $e->title, 'name' => $e->name, 'phone' => $e->phone,
                'date' => $e->date->format('Y-m-d'), 'time' => $e->time, 'pax' => $e->pax, 'place' => $e->place, 'value' => $e->value,
                'category_id' => $e->event_category_id, 'category' => $e->category?->name, 'billing' => $e->billing, 'invoice_no' => $e->invoice_no, 'note' => $e->note, 'cancelled' => $e->cancelled_at !== null,
            ]);
        $dineIn = Booking::query()->with('order:id,status,grand_total')->where('outlet_id', $outletId)->where('kind', 'dp')->whereBetween('date', [$from, $to])->get()
            ->map(fn (Booking $b) => [
                'type' => 'dinein', 'id' => $b->id, 'code' => $b->code, 'title' => null, 'name' => $b->name, 'phone' => $b->phone,
                'date' => $b->date->format('Y-m-d'), 'time' => null, 'pax' => $b->pax, 'place' => null,
                // what the guests were billed, once they have a bill
                'value' => $b->order && $b->order->status !== OrderStatus::Cancelled ? $b->order->grand_total : null,
                'category_id' => null, 'category' => null, 'billing' => null, 'invoice_no' => null, 'note' => $b->note, 'cancelled' => $b->status === 'cancelled',
            ]);

        return array_values($events->concat($dineIn)->sortBy(fn (array $r) => $r['date'].' '.($r['time'] ?? '99:99'))->values()->all());
    }
}
