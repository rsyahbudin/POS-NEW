<?php

namespace App\Domain\Booking;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingPayment;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Models\User;
use App\Support\Audit;
use App\Support\BusinessDate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Down payments taken at the till for a visit on any date. The money is owed to the guest until a bill uses it, or
 * until it is handed back or kept.
 */
class CounterDeposits
{
    public function __construct(private BookingService $bookings, private DailyCounter $counter, private PostJournalAction $journal) {}

    /** @param  array{name: string, phone: string, date: string, pax: int, amount: int, payment_method_id: int, paid_on: string, note?: string|null}  $data */
    public function record(int $outletId, array $data, User $user): Booking
    {
        $method = PaymentMethod::query()->where('outlet_id', $outletId)->where('is_active', true)
            ->where('type', '!=', PaymentMethodType::Deposit->value)->find($data['payment_method_id'])
            ?? throw new OrderException('Cara bayar tidak valid.');
        if ($method->type === PaymentMethodType::Cash && $data['paid_on'] !== BusinessDate::for()) {
            throw new OrderException('Uang tunai masuk laci hari ini. Untuk tanggal lain pilih transfer.');
        }

        return DB::transaction(function () use ($outletId, $data, $user, $method) {
            $number = $this->counter->next($outletId, now()->format('Y-01-01'), 'dp');
            $booking = Booking::create([
                'outlet_id' => $outletId, 'kind' => 'dp', 'code' => sprintf('DP-%s-%04d', now()->format('y'), $number), 'token' => strtolower(Str::random(32)),
                'status' => 'confirmed', 'confirmed_by' => $user->id, 'source' => 'staff', 'name' => trim($data['name']), 'phone' => BookingService::whatsapp($data['phone']),
                'pax' => $data['pax'], 'date' => $data['date'], 'note' => filled($data['note'] ?? null) ? trim((string) $data['note']) : null,
                'lines' => [], 'total' => 0, 'dp_required' => $data['amount'],
            ]);
            $payment = $booking->payments()->create([
                'public_id' => strtolower((string) Str::ulid()), 'amount' => $data['amount'], 'channel' => 'transfer', 'status' => 'pending', 'payment_method_id' => $method->id,
            ]);
            $this->bookings->receive($payment, $user, $data['paid_on']);

            return $booking;
        });
    }

    /** Puts the down payment on an order, so the till takes it off the bill. */
    public function attach(Booking $booking, Order $order, User $user): void
    {
        DB::transaction(function () use ($booking, $order, $user) {
            $booking = $this->lock($booking);
            if (! in_array($order->status, [OrderStatus::Open, OrderStatus::PartiallyPaid], true)) {
                throw new OrderException('Order ini sudah selesai.');
            }
            if ($this->left($booking) <= 0) {
                throw new OrderException('DP ini sudah habis dipakai.');
            }
            if ($booking->order_id !== null && $booking->order_id !== $order->id && $this->onOpenOrder($booking)) {
                throw new OrderException('DP ini sedang dipakai di order lain. Lepas dulu dari sana.');
            }
            $booking->update(['order_id' => $order->id, 'sent_at' => now()]);
            Audit::log('booking.dp_attached', $booking, ['code' => $booking->code, 'order' => $order->number], $user);
        });
    }

    /** Takes a wrongly picked down payment off an order again, as long as no money of it was used there. */
    public function detach(Booking $booking, Order $order, User $user): void
    {
        DB::transaction(function () use ($booking, $order, $user) {
            $booking = $this->lock($booking);
            if ($booking->order_id !== $order->id) {
                throw new OrderException('DP ini tidak ada di order tersebut.');
            }
            if ($this->left($booking) < $booking->paid()) {
                throw new OrderException('DP sudah dipotong dari tagihan, tidak bisa dilepas.');
            }
            $booking->update(['order_id' => null, 'sent_at' => null]);
            Audit::log('booking.dp_detached', $booking, ['code' => $booking->code, 'order' => $order->number], $user);
        });
    }

    /** Ends what is left of a down payment: handed back the way it came in, or kept as income. */
    public function settle(Booking $booking, bool $return, User $user): void
    {
        DB::transaction(function () use ($booking, $return, $user) {
            $booking = $this->lock($booking);
            $left = $this->left($booking);
            if ($left <= 0) {
                throw new OrderException('Tidak ada sisa DP.');
            }
            if ($this->onOpenOrder($booking)) {
                throw new OrderException('DP ini masih ada di tagihan yang belum lunas. Lepas atau selesaikan dulu.');
            }
            $untouched = $left === $booking->paid();
            $payment = $booking->payments()->where('status', 'paid')->firstOrFail();
            $method = PaymentMethod::query()->findOrFail($payment->payment_method_id);
            if ($return && $method->type === PaymentMethodType::Cash) {
                $this->bookings->drawer($booking, 'out', $left, "Kembalikan DP {$booking->code}", $user);
            }
            $this->journal->handle(BusinessDate::for(), ($return ? 'Kembalikan DP' : 'DP hangus')." {$booking->code}", [
                ['account_id' => SystemAccount::BookingDeposit->resolve($booking->outlet_id)->id, 'debit' => $left, 'credit' => 0],
                ['account_id' => $return ? $method->account_id : SystemAccount::ForfeitedDeposit->resolve($booking->outlet_id)->id, 'debit' => 0, 'credit' => $left],
            ], $booking, $user->id, false, $booking->outlet_id);
            $booking->update([
                'dp_outcome' => $return ? 'returned' : 'forfeited', 'dp_closed_date' => BusinessDate::for(), 'dp_closed_amount' => $left,
            ] + ($untouched ? ['status' => 'cancelled', 'cancelled_at' => now(), 'order_id' => null, 'sent_at' => null] : []));
            Audit::log('booking.dp_settled', $booking, ['code' => $booking->code, 'dp' => $return ? 'returned' : 'forfeited', 'amount' => $left], $user);
        });
    }

    /** What the guest is still owed from this down payment. */
    public function left(Booking $booking): int
    {
        $booking->load('payments');
        if ($booking->order_id === null) {
            return $booking->dp_outcome === null ? $booking->paid() : 0;
        }

        return $this->bookings->depositsOf($booking->order_id)[$booking->id] ?? 0;
    }

    public function onOpenOrder(Booking $booking): bool
    {
        return $booking->order_id !== null
            && Order::query()->whereKey($booking->order_id)->whereIn('status', [OrderStatus::Open, OrderStatus::PartiallyPaid])->exists();
    }

    /** @return array{id: int, code: string, name: string, phone: string, date: string, pax: int, note: string|null, amount: int, left: int, method: string, paid_on: string|null, order: string|null, order_id: int|null, open: bool, outcome: string|null} */
    public function present(Booking $booking): array
    {
        $booking->loadMissing(['payments', 'order:id,number']);
        /** @var BookingPayment|null $payment */
        $payment = $booking->payments->firstWhere('status', 'paid');

        return [
            'id' => $booking->id, 'code' => $booking->code, 'name' => $booking->name, 'phone' => $booking->phone, 'date' => $booking->date->format('Y-m-d'),
            'pax' => $booking->pax, 'note' => $booking->note, 'amount' => $booking->paid(), 'left' => $this->left($booking),
            'method' => (string) PaymentMethod::query()->whereKey($payment?->payment_method_id)->value('name'),
            'paid_on' => $payment?->business_date?->format('Y-m-d'), 'order' => $booking->order?->number, 'order_id' => $booking->order_id,
            'open' => $this->onOpenOrder($booking), 'outcome' => $booking->dp_outcome,
        ];
    }

    private function lock(Booking $booking): Booking
    {
        return Booking::query()->where('kind', 'dp')->lockForUpdate()->findOrFail($booking->id);
    }
}
