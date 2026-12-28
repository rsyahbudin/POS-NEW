<?php

namespace App\Domain\Shift\Models;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * What a station wants the owner and the next day to know.
 *
 * @property int $id
 * @property int $outlet_id
 * @property Carbon $business_date
 * @property string $station
 * @property string $body
 * @property int|null $user_id
 */
class ShiftNote extends Model
{
    public const STATIONS = ['bar' => 'Bar', 'kitchen' => 'Kitchen', 'waiters' => 'Waiters'];

    protected $guarded = [];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['business_date' => 'date'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * The notes of one day, in station order; stations without a note are left out.
     *
     * @return list<array{station: string, body: string, by: string|null}>
     */
    public static function forDay(int $outletId, string $date): array
    {
        $rows = self::query()->where('outlet_id', $outletId)->whereDate('business_date', $date)->with('user:id,name')->get()->keyBy('station');
        $out = [];
        foreach (self::STATIONS as $key => $label) {
            if ($note = $rows->get($key)) {
                $out[] = ['station' => $label, 'body' => $note->body, 'by' => $note->user?->name];
            }
        }

        return $out;
    }
}
