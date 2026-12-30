<?php

namespace App\Domain\Shift\Models;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Today's evaluation in free text. Each person has their own entry, so two devices never overwrite each other.
 * The `station` column holds the writer's key; rows written before this were per station (bar, kitchen, waiters).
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
    private const OLD_STATIONS = ['bar' => 'Bar', 'kitchen' => 'Kitchen', 'waiters' => 'Waiters'];

    protected $guarded = [];

    public static function keyFor(int $userId): string
    {
        return "u:{$userId}";
    }

    /** Who to show beside the text. */
    public function writer(): ?string
    {
        return self::OLD_STATIONS[$this->station] ?? $this->user?->name;
    }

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
     * What was written on one day, oldest first.
     *
     * @return list<array{by: string|null, body: string}>
     */
    public static function forDay(int $outletId, string $date): array
    {
        return array_values(self::query()->where('outlet_id', $outletId)->whereDate('business_date', $date)->with('user:id,name')->orderBy('id')->get()
            ->map(fn (self $note) => ['by' => $note->writer(), 'body' => $note->body])->all());
    }
}
