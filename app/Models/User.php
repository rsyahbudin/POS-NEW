<?php

namespace App\Models;

use App\Domain\Catalog\Models\Station;
use App\Support\PermissionCatalog;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Laravel\Fortify\Contracts\PasskeyUser;
use Laravel\Fortify\PasskeyAuthenticatable;
use Laravel\Fortify\TwoFactorAuthenticatable;
use Spatie\Permission\Traits\HasRoles;

/**
 * @property int $id
 * @property string $name
 * @property string $username
 * @property string|null $email
 * @property Carbon|null $email_verified_at
 * @property string $password
 * @property string|null $two_factor_secret
 * @property string|null $two_factor_recovery_codes
 * @property Carbon|null $two_factor_confirmed_at
 * @property string|null $remember_token
 * @property int|null $outlet_id
 * @property string|null $full_name
 * @property string|null $job_title
 * @property string|null $pin_hash
 * @property string|null $pin_encrypted
 * @property int $pin_attempts
 * @property Carbon|null $pin_locked_until
 * @property bool $is_active
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'full_name', 'job_title', 'username', 'email', 'password', 'outlet_id', 'pin_hash', 'pin_encrypted', 'pin_must_change', 'is_active'])]
#[Hidden(['password', 'pin_hash', 'pin_encrypted', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token'])]
class User extends Authenticatable implements PasskeyUser
{
    protected $attributes = ['is_active' => true];

    /** @use HasFactory<UserFactory> */
    use HasFactory, HasRoles, Notifiable, PasskeyAuthenticatable, TwoFactorAuthenticatable;

    /**
     * The stations this person works for (Bar, Dapur...). They decide which ingredients this person counts and buys.
     *
     * @return BelongsToMany<Station, $this>
     */
    public function stations(): BelongsToMany
    {
        return $this->belongsToMany(Station::class, 'station_user');
    }

    public static function normalizeUsername(?string $username): string
    {
        return Str::lower(trim((string) $username));
    }

    /** What the person is at work, for reports: their job title, or the name of their role when none was set. */
    public function jobTitle(): string
    {
        return $this->job_title ?: PermissionCatalog::roleLabel((string) $this->getRoleNames()->first());
    }

    public static function blankToNull(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }

    /** @return list<mixed> */
    public static function usernameRules(?int $ignoreId = null): array
    {
        return [
            'required', 'string', 'min:3', 'max:40', 'regex:/^[a-z0-9][a-z0-9._-]*$/',
            Rule::unique('users', 'username')->ignore($ignoreId),
        ];
    }

    /** @return list<mixed> */
    public static function optionalEmailRules(?int $ignoreId = null): array
    {
        return [
            'nullable', 'string', 'email', 'max:255',
            Rule::unique('users', 'email')->ignore($ignoreId),
        ];
    }

    public static function usernameFromEmail(string $email): string
    {
        $local = Str::lower(Str::before($email, '@'));
        $clean = preg_replace('/[^a-z0-9._-]+/', '', $local) ?? '';
        $clean = ltrim($clean, '._-');

        $username = $clean !== '' ? Str::limit($clean, 40, '') : 'owner';

        return strlen($username) >= 3 ? $username : str_pad($username, 3, '0');
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'two_factor_confirmed_at' => 'datetime',
            'is_active' => 'boolean',
            'pin_locked_until' => 'datetime',
            'pin_must_change' => 'boolean',
        ];
    }
}
