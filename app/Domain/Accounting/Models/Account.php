<?php

namespace App\Domain\Accounting\Models;

use App\Domain\Accounting\Enums\AccountType;
use App\Domain\Accounting\SystemAccount;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property int $outlet_id
 * @property string $code
 * @property string $name
 * @property AccountType $type
 * @property string|null $system_key
 * @property bool $is_system
 * @property bool $is_active
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class Account extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['type' => AccountType::class, 'is_system' => 'boolean', 'is_active' => 'boolean'];
    }

    /** Money that can actually pay a bill: bank accounts and the supply cash, never stock or equipment. */
    public function scopeSpendable(Builder $query): Builder
    {
        return $query->where('type', AccountType::Asset->value)->where('is_active', true)
            ->where(fn (Builder $q) => $q->whereNull('system_key')->orWhere('system_key', SystemAccount::PurchasePayment->value));
    }
}
