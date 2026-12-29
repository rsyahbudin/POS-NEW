<?php

namespace App\Console\Commands;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingService;
use App\Domain\Booking\DepositGateway;
use App\Domain\Booking\Models\Booking;
use App\Domain\Notification\Notifier;
use App\Domain\Ordering\Exceptions\OrderException;
use Illuminate\Console\Command;

/** At the kitchen time, sends today's confirmed bookings to their tables; also checks pending down payments. */
class SendBookings extends Command
{
    protected $signature = 'bookings:send';

    protected $description = 'Send confirmed bookings of today to the kitchen and check pending down payments';

    public function handle(BookingConfig $config, BookingService $bookings, DepositGateway $gateway, Notifier $notifier): int
    {
        $c = $config->all();
        if (! $c['enabled']) {
            return self::SUCCESS;
        }
        $gateway->sweep();
        if (now()->format('H:i') < $c['print_time']) {
            return self::SUCCESS;
        }
        Booking::query()->where('kind', 'ramadan')->whereDate('date', now()->toDateString())->where('status', 'confirmed')->whereNull('sent_at')->get()
            ->each(function (Booking $booking) use ($bookings, $notifier) {
                try {
                    $bookings->send($booking, null);
                } catch (OrderException $e) {
                    $notifier->notify($booking->outlet_id, 'booking.unsent', "Booking {$booking->code} belum diproses", $booking->name.' · '.$e->getMessage(), '/admin/bookings?date='.$booking->date->format('Y-m-d'), 'danger', ['manage-bookings'], null, "booking-send:{$booking->id}");
                }
            });

        return self::SUCCESS;
    }
}
