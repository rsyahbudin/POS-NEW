<?php

namespace App\Domain\Shift;

use App\Domain\Payment\Models\Payment;
use App\Domain\Payment\Models\Refund;
use App\Domain\Shift\Models\Shift;
use Illuminate\Support\Facades\DB;

/** Expected drawer cash: opening + cash sales + cash in - cash out - cash refunds. */
class ShiftCash
{
    /** @return array{opening: int, cash_sales: int, cash_in: int, cash_out: int, cash_refunds: int, expected: int} */
    public function summarize(Shift $shift): array
    {
        $cashSales = (int) Payment::query()->where('shift_id', $shift->id)
            ->whereHas('method', fn ($q) => $q->where('type', 'cash'))->sum('amount');
        $cashIn = (int) $shift->movements()->where('direction', 'in')->sum('amount');
        $cashOut = (int) $shift->movements()->where('direction', 'out')->sum('amount');
        $refunds = (int) Refund::query()->where('shift_id', $shift->id)->sum('amount');

        return [
            'opening' => $shift->opening_cash,
            'cash_sales' => $cashSales,
            'cash_in' => $cashIn,
            'cash_out' => $cashOut,
            'cash_refunds' => $refunds,
            'expected' => $shift->opening_cash + $cashSales + $cashIn - $cashOut - $refunds,
        ];
    }

    /**
     * Booking money taken by EDC, QRIS or transfer while this shift was open. It is not a sale and never touches the
     * drawer (cash is already there as a movement); it is listed so the card machine can be matched.
     *
     * @return list<array{name: string, total: int, count: int}>
     */
    public function bookingMoney(Shift $shift): array
    {
        // with two shifts open at once a payment belongs to the one opened last, so it is never listed twice
        $others = Shift::query()->where('outlet_id', $shift->outlet_id)->whereKeyNot($shift->id)->where('opened_at', '>', $shift->opened_at)
            ->when($shift->closed_at, fn ($q) => $q->where('opened_at', '<=', $shift->closed_at))->get(['opened_at', 'closed_at']);

        $rows = DB::table('booking_payments as p')->join('bookings as b', 'b.id', '=', 'p.booking_id')
            ->join('payment_methods as m', 'm.id', '=', 'p.payment_method_id')
            ->where('b.outlet_id', $shift->outlet_id)->where('p.status', 'paid')->whereNotIn('m.type', ['cash', 'online'])
            // money that reached the account on an earlier day is not part of this one
            ->where('p.business_date', $shift->business_date)->where('p.paid_at', '>=', $shift->opened_at)
            ->when($shift->closed_at, fn ($q) => $q->where('p.paid_at', '<=', $shift->closed_at))
            ->get(['m.name', 'p.amount', 'p.paid_at'])
            ->reject(fn (object $r) => $others->contains(fn (Shift $o) => $o->opened_at->lte($r->paid_at) && ($o->closed_at === null || $o->closed_at->gte($r->paid_at))));

        return array_values($rows->groupBy('name')->sortKeys()
            ->map(fn ($group, $name) => ['name' => (string) $name, 'total' => (int) $group->sum('amount'), 'count' => $group->count()])->all());
    }
}
