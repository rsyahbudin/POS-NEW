<?php

namespace App\Domain\Booking\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A date that differs from the default: its own closing time, or closed altogether.
 *
 * @property int $id
 * @property string|null $cutoff_time
 * @property bool $closed
 */
class BookingDay extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d', 'closed' => 'boolean'];
    }
}
