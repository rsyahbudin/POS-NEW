<?php

namespace App\Domain\Booking;

use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingPayment;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Payment\Online\OnlinePaymentService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Throwable;

/** Down payments by QRIS through the payment gateway, used when online payment is switched on. */
class DepositGateway
{
    public function __construct(private OnlinePaymentService $online, private BookingService $bookings) {}

    /** A QRIS code for this amount; an unexpired one for the same amount is reused. */
    public function start(Booking $booking, int $amount): BookingPayment
    {
        if (! $this->online->enabled()) {
            throw new OrderException('Pembayaran online belum aktif. Silakan transfer.');
        }
        $reuse = $booking->payments()->where('channel', 'midtrans')->where('status', 'pending')->where('amount', $amount)
            ->where('expires_at', '>', now()->addMinute())->whereNotNull('qr_string')->latest('id')->first();
        if ($reuse) {
            return $reuse;
        }
        $gateway = $this->online->gateway();
        $method = PaymentMethod::query()->where('outlet_id', $booking->outlet_id)->where('is_active', true)->where('type', PaymentMethodType::Online->value)->first()
            ?? throw new OrderException('Metode pembayaran online belum aktif.');
        $payment = $booking->payments()->create([
            'public_id' => strtolower((string) Str::ulid()), 'amount' => $amount, 'channel' => 'midtrans', 'status' => 'pending',
            'provider' => $gateway->name(), 'payment_method_id' => $method->id,
        ]);
        try {
            $made = $gateway->charge($payment->gatewayOrderId(), $amount, 30);
        } catch (Throwable $e) {
            report($e);
            $payment->update(['status' => 'failed']);
            throw new OrderException('QRIS belum bisa dibuat saat ini. Coba lagi atau transfer.');
        }
        $payment->update(['qr_string' => $made['qr_string'], 'expires_at' => $made['expires_at']]);

        return $payment;
    }

    /** Applies what the gateway reported for one charge. */
    public function settle(BookingPayment $payment, string $status, int $amount): void
    {
        if ($payment->status === 'paid') {
            return;
        }
        if ($status === 'paid' && $amount === $payment->amount) {
            $this->bookings->receive($payment, null);
        } elseif (in_array($status, ['expired', 'failed'], true)) {
            $payment->update(['status' => $status]);
        }
    }

    /** Asks the gateway, at most every few seconds; the safety net for a missed webhook. */
    public function refresh(BookingPayment $payment): BookingPayment
    {
        if ($payment->status === 'pending' && $payment->provider !== 'fake' && $payment->provider !== null && Cache::add("booking-poll:{$payment->id}", 1, 5)) {
            try {
                $this->settle($payment, $this->online->gateway($payment->provider)->fetchStatus($payment->gatewayOrderId()), $payment->amount);
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $payment->refresh();
    }

    public function sweep(): void
    {
        BookingPayment::query()->where('channel', 'midtrans')->where('status', 'pending')->whereNotNull('qr_string')->limit(100)->get()->each(function (BookingPayment $payment) {
            $payment = $this->refresh($payment);
            if ($payment->status === 'pending' && $payment->expires_at?->isPast()) {
                $payment->update(['status' => 'expired']);
            }
        });
    }
}
