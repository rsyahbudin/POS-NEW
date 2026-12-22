<?php

namespace App\Domain\Payment\Actions;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\Actions\ReverseJournalAction;
use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\BillJournal;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\Bill;
use App\Domain\Payment\Models\Payment;
use App\Domain\Pricing\Actions\RecalculateOrderAction;
use App\Domain\Shift\Models\Shift;
use App\Domain\Shift\ShiftCash;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Fixes a sale that was keyed in wrong at the till (a wrong price, a doubled option) after it was paid, even when its shift is closed.
 * What the guest really paid is the corrected amount, so the correction runs through everything that follows from the sale:
 * the lines, the bill, its charges and rounding, the payment, the journal (reversed and posted again on the original date)
 * and the cash count of a closed shift. It never touches stock, cost of goods or member points.
 * Only a plain sale is supported: one bill, one payment, no split and no refund.
 */
class CorrectSaleAction
{
    public function __construct(
        private RecalculateOrderAction $recalculate,
        private BillJournal $billJournal,
        private PostJournalAction $journal,
        private ReverseJournalAction $reverse,
        private ShiftCash $cash,
    ) {}

    /**
     * @param  array<int, array{unit_price: int, keep?: list<int>|null, rename?: array<string, string>}>  $lines  order_item_id => the new price of one unit, the option rows (by position) to keep, and options to give another name (old name => new name)
     * @return array<string, mixed> before / after figures of the sale
     */
    public function handle(Order $order, array $lines, ?User $actor, string $reason, bool $dryRun = false): array
    {
        if (! $dryRun && trim($reason) === '') {
            throw new OrderException('Alasan koreksi wajib diisi.');
        }

        DB::beginTransaction();

        try {
            $result = $this->apply($order, $lines, $actor, trim($reason));
            $dryRun ? DB::rollBack() : DB::commit();

            return $result + ['dry_run' => $dryRun];
        } catch (Throwable $e) {
            DB::rollBack();

            throw $e;
        }
    }

    /**
     * @param  array<int, array{unit_price: int, keep?: list<int>|null, rename?: array<string, string>}>  $lines
     * @return array<string, mixed>
     */
    private function apply(Order $order, array $lines, ?User $actor, string $reason): array
    {
        $order = Order::query()->lockForUpdate()->findOrFail($order->id);
        $bill = $order->bills()->where('status', '!=', 'void')->firstOrFail();
        /** @var Payment $payment */
        $payment = $order->payments()->with('method')->firstOrFail();
        $before = $this->figures($order, $bill, $payment);

        $changes = [];
        $money = false;
        foreach ($order->items()->whereIn('id', array_keys($lines))->get() as $item) {
            $in = $lines[$item->id];
            $price = max(0, (int) $in['unit_price']);
            $snapshot = is_array($item->modifiers_snapshot) ? array_values($item->modifiers_snapshot) : [];
            $ids = is_array($item->modifier_ids) ? array_values($item->modifier_ids) : [];
            $keep = $in['keep'] ?? null;
            if ($keep !== null) {
                $keep = array_values(array_unique(array_map('intval', $keep)));
                $newSnapshot = array_values(array_filter($snapshot, fn ($_, $i) => in_array($i, $keep, true), ARRAY_FILTER_USE_BOTH));
                $newIds = count($ids) === count($snapshot) ? array_values(array_filter($ids, fn ($_, $i) => in_array($i, $keep, true), ARRAY_FILTER_USE_BOTH)) : $ids;
            } else {
                $newSnapshot = $snapshot;
                $newIds = $ids;
            }

            // a new name for an option is only a label: the amounts stay as they are
            $rename = $in['rename'] ?? [];
            if ($rename !== []) {
                $newSnapshot = array_map(fn (array $row) => isset($rename[$row['name'] ?? '']) ? ['name' => $rename[$row['name']]] + $row : $row, $newSnapshot);
            }

            if ($price === $item->unit_price && $newSnapshot === $snapshot) {
                continue;
            }
            $money = $money || $price !== $item->unit_price || count($newSnapshot) !== count($snapshot);
            $changes[] = [
                'item' => $item->name_snapshot, 'qty' => $item->qty,
                'price_from' => $item->unit_price, 'price_to' => $price,
                'options_from' => count($snapshot), 'options_to' => count($newSnapshot),
            ];
            $item->update(['unit_price' => $price, 'line_total' => $price * $item->qty, 'modifiers_snapshot' => $newSnapshot, 'modifier_ids' => $newIds]);
        }
        if ($changes === []) {
            throw new OrderException('Tidak ada yang berubah.');
        }

        if (! $money) {
            // names only: nothing about the money, payment, journal or shift needs to move
            Audit::log('sale.corrected', $order, ['order' => $order->number, 'reason' => $reason, 'lines' => $changes, 'before' => $before, 'after' => $before, 'shift' => null], $actor);

            return ['order' => $order->number, 'lines' => $changes, 'before' => $before, 'after' => $before, 'shift' => null];
        }
        $this->guard($order);

        // the same action that priced the order when it was placed works the totals, charges and rounding out again
        $result = $this->recalculate->handle($order) ?? throw new OrderException('Penjualan dengan tagihan terpisah (split) belum bisa dikoreksi.');
        $bill->update(['paid_total' => $result->grandTotal]);
        $order->update(['paid_total' => $result->grandTotal]);

        $this->correctPayment($payment, $result->grandTotal);
        $shift = $this->correctShift($payment, $actor);
        $this->correctJournal($bill->refresh(), $actor);

        $after = $this->figures($order->refresh(), $bill->refresh(), $payment->refresh());
        Audit::log('sale.corrected', $order, [
            'order' => $order->number, 'reason' => $reason, 'lines' => $changes, 'before' => $before, 'after' => $after, 'shift' => $shift,
        ], $actor);

        return ['order' => $order->number, 'lines' => $changes, 'before' => $before, 'after' => $after, 'shift' => $shift];
    }

    private function guard(Order $order): void
    {
        if ($order->status !== OrderStatus::Paid) {
            throw new OrderException('Hanya penjualan yang sudah lunas yang bisa dikoreksi.');
        }
        if ($order->refunded_total > 0) {
            throw new OrderException('Penjualan ini sudah pernah di-refund, jadi belum bisa dikoreksi.');
        }
        if ($order->bills()->where('status', '!=', 'void')->count() !== 1) {
            throw new OrderException('Penjualan dengan tagihan terpisah (split) belum bisa dikoreksi.');
        }
        if ($order->bills()->where('status', '!=', 'void')->whereNotNull('split_mode')->exists()) {
            throw new OrderException('Penjualan dengan tagihan terpisah (split) belum bisa dikoreksi.');
        }
        if ($order->payments()->count() !== 1) {
            throw new OrderException('Penjualan dengan lebih dari satu pembayaran belum bisa dikoreksi.');
        }
    }

    private function correctPayment(Payment $payment, int $grandTotal): void
    {
        $isCash = $payment->method->type === PaymentMethodType::Cash;
        $isCard = $payment->method->type === PaymentMethodType::Card;
        // cash: the guest handed over at least the bill, so the change follows the new total
        $tendered = $isCash ? max($payment->tendered, $grandTotal) : $grandTotal;
        $payment->update([
            'amount' => $grandTotal,
            'tendered' => $tendered,
            'change' => $isCash ? $tendered - $grandTotal : 0,
            'fee' => $isCard ? (int) round($grandTotal * $payment->method->fee_bp / 10000) : 0,
        ]);
    }

    /**
     * A closed shift's expected cash follows the corrected cash sales. The counted cash is what was really in the drawer,
     * so the difference changes and the cash-variance journal is adjusted by that change.
     *
     * @return array{id: int, closed: bool, expected_from: int, expected_to: int, difference_from: int, difference_to: int}|null
     */
    private function correctShift(Payment $payment, ?User $actor): ?array
    {
        $shift = $payment->shift_id ? Shift::query()->lockForUpdate()->find($payment->shift_id) : null;
        if ($shift === null || $payment->method->type !== PaymentMethodType::Cash) {
            return null;
        }
        $expected = $this->cash->summarize($shift)['expected'];
        if ($shift->isOpen()) {
            return ['id' => $shift->id, 'closed' => false, 'expected_from' => $expected, 'expected_to' => $expected, 'difference_from' => 0, 'difference_to' => 0];
        }

        $oldExpected = (int) $shift->expected_cash;
        $oldDifference = (int) $shift->difference;
        $newDifference = (int) $shift->counted_cash - $expected;
        $shift->update(['expected_cash' => $expected, 'difference' => $newDifference]);

        $delta = $newDifference - $oldDifference;
        if ($delta !== 0) {
            $date = $shift->business_date->toDateString();
            $cash = SystemAccount::CashDrawer->resolve($shift->outlet_id)->id;
            $variance = SystemAccount::CashVariance->resolve($shift->outlet_id)->id;
            $this->journal->handle($date, "Koreksi selisih kas shift #{$shift->id} (koreksi penjualan)", $delta < 0
                ? [['account_id' => $variance, 'debit' => -$delta], ['account_id' => $cash, 'credit' => -$delta]]
                : [['account_id' => $cash, 'debit' => $delta], ['account_id' => $variance, 'credit' => $delta]],
                $shift, $actor?->id, false, $shift->outlet_id);
        }

        return ['id' => $shift->id, 'closed' => true, 'expected_from' => $oldExpected, 'expected_to' => $expected, 'difference_from' => $oldDifference, 'difference_to' => $newDifference];
    }

    private function correctJournal(Bill $bill, ?User $actor): void
    {
        $original = JournalEntry::query()
            ->where('source_type', $bill->getMorphClass())->where('source_id', $bill->id)
            ->whereNull('reverses')->whereNull('reversed_by')->latest('id')->first();
        $date = $original ? $original->date->toDateString() : now()->toDateString();

        if ($original) {
            $this->reverse->handle($original, "Koreksi penjualan {$bill->order->number}", $actor?->id, $date);
        }
        $bill->load('payments', 'order');
        $this->journal->handle($date, "Penjualan {$bill->order->number} (dikoreksi)".($bill->label ? " ({$bill->label})" : ''), $this->billJournal->lines($bill), $bill, $actor?->id, false, $bill->order->outlet_id);
    }

    /** @return array<string, int> */
    private function figures(Order $order, Bill $bill, Payment $payment): array
    {
        return [
            'subtotal' => $bill->subtotal, 'charge_total' => $bill->charge_total, 'rounding' => $bill->rounding,
            'grand_total' => $bill->grand_total, 'paid' => $payment->amount, 'tendered' => $payment->tendered, 'change' => $payment->change,
        ];
    }
}
