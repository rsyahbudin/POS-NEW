<?php

namespace App\Domain\Reporting;

use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Settings\OutletContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Money that came in through the payment gateway (pay from the table's QR): what the guests paid, what the gateway
 * kept, and what should reach the bank account. Line it up against the gateway's own payout report.
 */
class GatewayReports
{
    /** The gateway releases money for payout this many working days after the payment. */
    public const PAYOUT_WORKING_DAYS = 3;

    public function __construct(private OutletContext $outlet) {}

    /**
     * One row per payment: when, which order, gross, fee, net, and the first day the net can be withdrawn.
     *
     * @return list<array{paid_at: string, date: string, order: string, table: string|null, reference: string|null, gross: int, fee: int, net: int, refunded: int, payable_from: string}>
     */
    public function payments(string $from, string $to): array
    {
        $rows = DB::table('payments')
            ->join('orders', 'orders.id', '=', 'payments.order_id')
            ->join('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
            ->leftJoin('tables', 'tables.id', '=', 'orders.table_id')
            ->where('orders.outlet_id', $this->outlet->id())
            ->where('payment_methods.type', PaymentMethodType::Online->value)
            ->whereBetween('orders.business_date', [$from, $to])
            ->orderBy('payments.created_at')
            ->get(['payments.created_at', 'orders.business_date', 'orders.number', 'tables.name as table_name', 'payments.reference', 'payments.amount', 'payments.fee', 'payments.refunded_total'])
            ->map(function ($r) {
                $at = CarbonImmutable::parse($r->created_at)->setTimezone('Asia/Jakarta');

                return [
                    'paid_at' => $at->toIso8601String(), 'date' => (string) $r->business_date, 'order' => (string) $r->number, 'table' => $r->table_name !== null ? (string) $r->table_name : null,
                    'reference' => $r->reference !== null ? (string) $r->reference : null, 'gross' => (int) $r->amount, 'fee' => (int) $r->fee, 'net' => (int) $r->amount - (int) $r->fee,
                    'refunded' => (int) $r->refunded_total, 'payable_from' => self::payableFrom($at)->toDateString(),
                ];
            });

        return array_values($rows->all());
    }

    /** The day a payment's money becomes withdrawable: working days only (Mon–Fri; public holidays are not known here). */
    public static function payableFrom(CarbonImmutable $paidAt): CarbonImmutable
    {
        $day = $paidAt->startOfDay();
        $left = self::PAYOUT_WORKING_DAYS;
        while ($left > 0) {
            $day = $day->addDay();
            if (! $day->isWeekend()) {
                $left--;
            }
        }

        return $day;
    }

    /**
     * @param  list<array{gross: int, fee: int, net: int, refunded: int}>  $payments
     * @return array{count: int, gross: int, fee: int, net: int, refunded: int}
     */
    public function totals(array $payments): array
    {
        $col = collect($payments);

        return [
            'count' => count($payments), 'gross' => (int) $col->sum('gross'), 'fee' => (int) $col->sum('fee'),
            'net' => (int) $col->sum('net'), 'refunded' => (int) $col->sum('refunded'),
        ];
    }
}
