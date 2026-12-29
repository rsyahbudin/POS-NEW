<?php

namespace App\Domain\Notification;

use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Payment\Models\Refund;
use App\Domain\Pricing\Models\Discount;
use App\Domain\Settings\OutletContext;
use App\Domain\Shift\Models\CashMovement;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * The line-by-line records behind the totals of the daily report: what was cancelled, voided, given away,
 * discounted or refunded, and cash put into the drawer. The filters match the ones of the Z-report.
 */
class DailyReportDetails
{
    public function __construct(private OutletContext $outlet) {}

    /** @return array{cancelled: list<array<string, mixed>>, voided: list<array<string, mixed>>, comps: list<array<string, mixed>>, discountList: list<array<string, mixed>>, refundList: list<array<string, mixed>>, cashIn: list<array<string, mixed>>, deposits: array{received: list<array<string, mixed>>, closed: list<array<string, mixed>>, used: int, outstanding: int}} */
    public function for(string $date): array
    {
        $outletId = $this->outlet->id();
        $onDate = fn (Builder $q) => $q->where('outlet_id', $outletId)->where('business_date', $date);
        $names = User::query()->pluck('name', 'id');
        $at = fn (?CarbonInterface $t) => $t?->copy()->setTimezone('Asia/Jakarta')->format('H:i');

        // Orders that were merged into another one are closed as cancelled, but nothing was lost.
        $cancelled = Order::query()->tap($onDate)->where('status', OrderStatus::Cancelled)
            ->where(fn (Builder $q) => $q->whereNull('cancel_reason')->orWhere('cancel_reason', 'not like', 'Digabung ke %'))
            ->with(['items', 'table:id,name'])->orderBy('closed_at')->get()
            ->map(function (Order $o) use ($at, $names) {
                // Items voided earlier for another reason are listed under voided items, not twice.
                $lost = $o->items->filter(fn (OrderItem $i) => $i->void_reason === null || $i->void_reason === $o->cancel_reason);

                return [
                    'time' => $at($o->closed_at), 'number' => $o->number, 'table' => $o->table?->name, 'customer' => $o->customer_name,
                    'items' => $lost->map(fn (OrderItem $i) => $i->qty.'× '.$i->name_snapshot)->implode(', '),
                    'value' => (int) $lost->sum('line_total'), 'reason' => $o->cancel_reason, 'by' => $names->get($o->cancelled_by),
                ];
            })->values()->all();

        $items = fn (string $column) => OrderItem::query()->whereHas('order', $onDate)->whereNotNull($column)->with('order:id,number,status,cancel_reason')->orderBy('id')->get();

        // Items that went down with their whole order are already in the cancelled orders above.
        $voided = $items('voided_at')
            ->reject(fn (OrderItem $i) => $i->order->status === OrderStatus::Cancelled && $i->void_reason === $i->order->cancel_reason)
            ->map(fn (OrderItem $i) => [
                'time' => $at($i->voided_at), 'number' => $i->order->number, 'name' => $i->name_snapshot, 'qty' => $i->qty,
                'value' => $i->line_total, 'reason' => $i->void_reason, 'by' => $names->get($i->voided_by),
            ])->values()->all();

        $comps = $items('comp_type')->map(fn (OrderItem $i) => [
            'number' => $i->order->number, 'name' => $i->name_snapshot, 'qty' => $i->qty, 'value' => $i->line_total,
            'type' => $i->comp_type?->value === 'staff_meal' ? 'Staff meal' : 'Komplimen', 'reason' => $i->comp_reason, 'by' => $names->get($i->comp_approved_by),
        ])->values()->all();

        $discounts = Discount::query()->whereNull('removed_at')
            ->whereHas('order', fn (Builder $q) => $q->tap($onDate)->whereIn('status', [OrderStatus::Paid, OrderStatus::Refunded]))
            ->with('order:id,number')->orderBy('id')->get()
            ->map(fn (Discount $d) => ['number' => (string) $d->order?->number, 'reason' => $d->reason, 'amount' => $d->amount, 'by' => $names->get($d->approved_by ?? $d->created_by)])
            ->values()->all();

        $refunds = Refund::query()->whereHas('payment.order', $onDate)->with('payment.order:id,number')->orderBy('id')->get()
            ->map(fn (Refund $r) => ['time' => $at($r->created_at), 'number' => $r->payment->order->number, 'reason' => $r->reason, 'amount' => $r->amount, 'by' => $names->get($r->approved_by)])
            ->values()->all();

        $cashIn = CashMovement::query()->where('direction', 'in')->whereHas('shift', $onDate)->orderBy('id')->get()
            ->map(fn (CashMovement $m) => ['time' => $at($m->created_at), 'label' => $m->reason, 'amount' => $m->amount, 'by' => $names->get($m->created_by)])
            ->values()->all();

        return [
            'cancelled' => array_values($cancelled), 'voided' => array_values($voided), 'comps' => array_values($comps),
            'discountList' => array_values($discounts), 'refundList' => array_values($refunds), 'cashIn' => array_values($cashIn),
            'deposits' => $this->deposits($date),
        ];
    }

    /**
     * Down payments are money held for a guest, not sales: what came in that day, what a bill used, what was handed
     * back or kept, and what is still held at the end of the day.
     *
     * @return array{received: list<array<string, mixed>>, closed: list<array<string, mixed>>, used: int, outstanding: int}
     */
    private function deposits(string $date): array
    {
        $outletId = $this->outlet->id();
        $payments = fn () => DB::table('booking_payments as p')->join('bookings as b', 'b.id', '=', 'p.booking_id')
            ->where('b.outlet_id', $outletId)->where('p.status', 'paid');
        $usedOn = fn (string $operator) => (int) DB::table('payments as p')->join('orders as o', 'o.id', '=', 'p.order_id')
            ->join('payment_methods as m', 'm.id', '=', 'p.payment_method_id')
            ->where('o.outlet_id', $outletId)->where('m.type', 'deposit')->where('o.business_date', $operator, $date)->sum('p.amount');
        $closed = DB::table('bookings')->where('outlet_id', $outletId)->whereNotNull('dp_closed_date');

        return [
            'received' => array_values($payments()->join('payment_methods as m', 'm.id', '=', 'p.payment_method_id')->where('p.business_date', $date)->orderBy('p.id')
                ->get(['b.code', 'b.name', 'b.date', 'm.name as method', 'p.amount'])
                ->map(fn (object $r) => ['code' => $r->code, 'name' => $r->name, 'visit' => substr((string) $r->date, 0, 10), 'method' => $r->method, 'amount' => (int) $r->amount])->all()),
            'closed' => array_values((clone $closed)->where('dp_closed_date', $date)->orderBy('id')->get(['code', 'name', 'dp_outcome', 'dp_closed_amount'])
                ->map(fn (object $r) => ['code' => $r->code, 'name' => $r->name, 'outcome' => $r->dp_outcome === 'returned' ? 'Dikembalikan' : 'Hangus', 'amount' => (int) $r->dp_closed_amount])->all()),
            'used' => $usedOn('='),
            'outstanding' => (int) $payments()->where('p.business_date', '<=', $date)->sum('p.amount') - $usedOn('<=') - (int) $closed->where('dp_closed_date', '<=', $date)->sum('dp_closed_amount'),
        ];
    }
}
