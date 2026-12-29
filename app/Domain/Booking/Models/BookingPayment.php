<?php

namespace App\Domain\Booking\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property int $booking_id
 * @property string $public_id
 * @property int $amount
 * @property string $channel
 * @property string $status
 * @property int|null $payment_method_id
 * @property string|null $provider
 * @property string|null $qr_string
 * @property string|null $proof_path
 * @property Carbon|null $expires_at
 * @property Carbon|null $paid_at
 * @property Carbon|null $business_date
 * @property-read Booking $booking
 */
class BookingPayment extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['expires_at' => 'datetime', 'paid_at' => 'datetime', 'business_date' => 'date:Y-m-d'];
    }

    public function gatewayOrderId(): string
    {
        return 'bkg-'.$this->public_id;
    }

    /** @return BelongsTo<Booking, $this> */
    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }
}
