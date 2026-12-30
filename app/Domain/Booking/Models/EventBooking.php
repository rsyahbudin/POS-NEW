<?php

namespace App\Domain\Booking\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * An event the cafe hosts, kept for the record only.
 *
 * @property int $id
 * @property int $outlet_id
 * @property string $code
 * @property string $title
 * @property string $name
 * @property string|null $phone
 * @property Carbon $date
 * @property string|null $time
 * @property string|null $end_time
 * @property int $pax
 * @property string|null $place
 * @property int|null $value
 * @property string $billing
 * @property string|null $invoice_no
 * @property string|null $note
 * @property list<array{request: array<string, mixed>, row: array<string, mixed>}>|null $lines
 * @property int $total
 * @property Carbon|null $printed_at
 * @property int|null $event_category_id
 * @property-read EventCategory|null $category
 * @property Carbon|null $cancelled_at
 */
class EventBooking extends Model
{
    public const BILLING = ['unpaid' => 'Belum bayar', 'dp' => 'DP', 'paid' => 'Lunas'];

    protected $guarded = [];

    /** @return BelongsTo<EventCategory, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(EventCategory::class, 'event_category_id');
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['date' => 'date', 'cancelled_at' => 'datetime', 'value' => 'integer', 'lines' => 'array', 'total' => 'integer', 'printed_at' => 'datetime'];
    }
}
