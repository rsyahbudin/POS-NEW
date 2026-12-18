<?php

namespace App\Domain\Member;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * One line of a member's points history. Points are signed: earned and returned points are positive, redeemed negative.
 *
 * @property int $id
 * @property int $outlet_id
 * @property int $customer_id
 * @property int|null $order_id
 * @property string $type
 * @property int $points
 * @property string|null $note
 * @property int|null $created_by
 * @property Carbon|null $created_at
 */
class CustomerPoint extends Model
{
    protected $guarded = [];
}
