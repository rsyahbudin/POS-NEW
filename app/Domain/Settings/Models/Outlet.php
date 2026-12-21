<?php

namespace App\Domain\Settings\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * @property int $id
 * @property string $name
 * @property string|null $address
 * @property string $timezone
 * @property string|null $npwp
 * @property string|null $logo_path
 * @property string|null $banner_path
 * @property string|null $tagline
 * @property string|null $opening_hours
 * @property string|null $phone
 * @property string|null $instagram
 * @property string|null $wifi_name
 * @property string|null $wifi_username
 * @property string|null $wifi_password
 * @property float|null $latitude
 * @property float|null $longitude
 * @property string|null $about
 * @property string|null $whatsapp
 * @property string|null $tiktok
 * @property string|null $facebook
 * @property string|null $website
 * @property string|null $maps_url
 * @property string|null $google_review_url
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class Outlet extends Model
{
    /** The primary outlet row and the cafe's name and logo are read on every page, so they sit in Redis until the outlet changes. */
    public const CACHE_PRIMARY = 'outlet.primary';

    public const CACHE_BRANDING = ['branding.profile', 'branding.icon'];

    protected $guarded = [];

    protected static function booted(): void
    {
        $forget = static function (): void {
            foreach ([self::CACHE_PRIMARY, ...self::CACHE_BRANDING] as $key) {
                Cache::forget($key);
            }
        };
        static::saved($forget);
        static::deleted($forget);
    }
}
