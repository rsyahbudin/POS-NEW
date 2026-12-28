<?php

namespace App\Domain\Floor\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A guest's rating and comment from the table's QR page.
 *
 * @property int $id
 * @property int $outlet_id
 * @property int|null $table_id
 * @property Carbon $business_date
 * @property int $rating
 * @property string|null $message
 * @property string|null $name
 * @property Carbon|null $created_at
 * @property-read Table|null $table
 */
class GuestFeedback extends Model
{
    /** Lowest to highest. */
    public const RATINGS = [1 => 'Kurang', 2 => 'Cukup', 3 => 'Enak', 4 => 'Enak sekali'];

    protected $table = 'guest_feedback';

    protected $guarded = [];

    protected function casts(): array
    {
        return ['business_date' => 'date', 'rating' => 'integer'];
    }

    /** @return BelongsTo<Table, $this> */
    public function table(): BelongsTo
    {
        return $this->belongsTo(Table::class);
    }

    /** @return array{id: int, at: string, table: string, rating: int, label: string, message: string|null, name: string|null} */
    public function present(): array
    {
        return [
            'id' => $this->id,
            'at' => $this->created_at?->format('d M H:i') ?? '',
            // `$this->table` inside a model is Eloquent's table name, not the relation.
            'table' => $this->getRelationValue('table')->name ?? '-',
            'rating' => $this->rating,
            'label' => self::RATINGS[$this->rating] ?? '-',
            'message' => $this->message,
            'name' => $this->name,
        ];
    }
}
