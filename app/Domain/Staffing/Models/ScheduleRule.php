<?php

namespace App\Domain\Staffing\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The rules of the automatic weekly schedule of one outlet.
 *
 * @property int $id
 * @property int $outlet_id
 * @property array<string, mixed> $rules
 */
class ScheduleRule extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['rules' => 'array'];
    }
}
