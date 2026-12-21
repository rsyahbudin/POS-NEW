<?php

namespace App\Support;

use App\Domain\Settings\Models\Outlet;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Throwable;

/** The cafe's own logo for places outside the app UI, such as the browser tab icon. */
final class Branding
{
    /** @return array{name: string, logo: string|null} the cafe's name and logo for the sign-in pages and other public screens */
    public static function profile(): array
    {
        try {
            return Cache::remember('branding.profile', 3600, function () {
                $o = Outlet::query()->orderBy('id')->firstOrFail(['name', 'logo_path']);

                return ['name' => $o->name, 'logo' => $o->logo_path ? self::icon() : null];
            });
        } catch (Throwable) {
            return ['name' => (string) config('app.name'), 'logo' => null];
        }
    }

    /** URL of the outlet logo (with a cache-busting version), or null when none is uploaded. */
    public static function icon(): ?string
    {
        try {
            // an empty string stands for "no logo" so that case is cached too
            $url = Cache::remember('branding.icon', 3600, function () {
                $path = Outlet::query()->orderBy('id')->value('logo_path');
                if (! $path) {
                    return '';
                }
                $version = Storage::disk('public')->exists($path) ? Storage::disk('public')->lastModified($path) : 0;

                return MediaUrl::public($path).'?v='.$version;
            });

            return $url === '' ? null : $url;
        } catch (Throwable) {
            return null; // never break a page over an icon
        }
    }
}
