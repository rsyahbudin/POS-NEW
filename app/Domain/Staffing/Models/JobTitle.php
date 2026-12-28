<?php

namespace App\Domain\Staffing\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $id
 * @property string $name
 */
class JobTitle extends Model
{
    protected $fillable = ['name'];
}
