<?php

namespace App\Domain\Booking\Models;

use App\Domain\Ordering\Models\Order;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property string|null $time
 * @property string|null $end_time
 * @property int $id
 * @property int $outlet_id
 * @property string $code
 * @property string $token
 * @property Carbon $date
 * @property string $name
 * @property string $phone
 * @property string|null $instagram
 * @property int $pax
 * @property int|null $area_choice_1
 * @property int|null $area_choice_2
 * @property list<int>|null $table_ids
 * @property string|null $note
 * @property string $status
 * @property string $source
 * @property list<array{request: array<string, mixed>, row: array<string, mixed>}> $lines
 * @property int $total
 * @property int $dp_required
 * @property int|null $order_id
 * @property Carbon|null $sent_at
 * @property string|null $cancel_reason
 * @property string|null $dp_outcome
 * @property string $kind
 * @property Carbon|null $created_at
 * @property-read Order|null $order
 * @property-read Collection<int, BookingPayment> $payments
 * @property string|null $title
 * @property int|null $event_category_id
 * @property-read EventCategory|null $eventCategory
 */
class Booking extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['table_ids' => 'array', 'date' => 'date:Y-m-d', 'lines' => 'array', 'sent_at' => 'datetime', 'cancelled_at' => 'datetime'];
    }

    /** Money received from the guest for this booking. */
    public function paid(): int
    {
        return (int) $this->payments->where('status', 'paid')->sum('amount');
    }

    /** @return BelongsTo<Order, $this> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return HasMany<BookingPayment, $this> */
    public function payments(): HasMany
    {
        return $this->hasMany(BookingPayment::class);
    }

    /** @return BelongsTo<EventCategory, $this> */
    public function eventCategory(): BelongsTo
    {
        return $this->belongsTo(EventCategory::class, 'event_category_id');
    }
}
