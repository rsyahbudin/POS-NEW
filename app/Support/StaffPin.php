<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Hash;

/**
 * Rules for the 6-digit staff PIN. A PIN alone identifies a person at sign-in and at the manager approval prompt, so
 * no two people may hold the same one, and obvious ones are refused when a person picks their own.
 */
final class StaffPin
{
    /** Whether another person already holds this PIN. */
    public static function taken(string $pin, ?int $exceptUserId = null): bool
    {
        return User::query()->whereNotNull('pin_hash')->when($exceptUserId, fn ($q) => $q->where('id', '!=', $exceptUserId))->get()
            ->contains(fn (User $u) => Hash::check($pin, (string) $u->pin_hash));
    }

    /** All one digit (111111) or a straight run up or down (123456, 654321). */
    public static function weak(string $pin): bool
    {
        if (preg_match('/^(\d)\1{5}$/', $pin) === 1) {
            return true;
        }

        return str_contains('0123456789', $pin) || str_contains('9876543210', $pin);
    }

    /** A random PIN that nobody holds and that is not obvious. */
    public static function generate(): string
    {
        do {
            $pin = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        } while (self::weak($pin) || self::taken($pin));

        return $pin;
    }
}
