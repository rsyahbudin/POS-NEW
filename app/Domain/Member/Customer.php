<?php

namespace App\Domain\Member;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * A member of the loyalty programme, known by phone number. Orders link to a customer only when the guest joined;
 * a guest who left a phone number without joining stays an unlinked order.
 *
 * @property int $id
 * @property int $outlet_id
 * @property string $name
 * @property string $phone
 * @property string|null $email
 * @property string|null $instagram
 * @property string|null $tiktok
 * @property string|null $facebook
 * @property string|null $address
 * @property Carbon|null $birth_date
 * @property string|null $gender
 * @property string|null $occupation
 * @property string|null $allergies
 * @property string|null $notes
 * @property bool $marketing_consent
 * @property string $source
 * @property int $visits
 * @property int $total_spent
 * @property Carbon|null $last_visit_at
 * @property int $points
 * @property int|null $created_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class Customer extends Model
{
    protected $guarded = [];

    protected $table = 'customers';

    protected function casts(): array
    {
        return ['birth_date' => 'date:Y-m-d', 'marketing_consent' => 'boolean', 'last_visit_at' => 'datetime'];
    }

    /** @return HasMany<CustomerPoint, $this> */
    public function ledger(): HasMany
    {
        return $this->hasMany(CustomerPoint::class)->orderByDesc('id');
    }
}
