<?php

namespace App\Domain\Asset\Models;

use App\Domain\Accounting\Models\JournalEntry;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One monthly posting of asset depreciation for an outlet.
 *
 * @property int $id
 * @property int $outlet_id
 * @property int $year
 * @property int $month
 * @property Carbon $period_date
 * @property int $expense_amount
 * @property int $opening_amount
 * @property int $asset_count
 * @property int|null $journal_entry_id
 * @property int|null $opening_journal_entry_id
 * @property Carbon|null $posted_at
 * @property int|null $created_by
 */
class AssetDepreciationRun extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'period_date' => 'date',
            'posted_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<JournalEntry, $this> */
    public function journalEntry(): BelongsTo
    {
        return $this->belongsTo(JournalEntry::class, 'journal_entry_id');
    }

    /** @return BelongsTo<JournalEntry, $this> */
    public function openingJournalEntry(): BelongsTo
    {
        return $this->belongsTo(JournalEntry::class, 'opening_journal_entry_id');
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
