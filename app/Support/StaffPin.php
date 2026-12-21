<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Crypt;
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
        // a readable PIN is compared as plain text; only PINs that were never stored readable need the slow hash check
        return User::query()->whereNotNull('pin_hash')->when($exceptUserId, fn ($q) => $q->where('id', '!=', $exceptUserId))->get(['id', 'pin_hash', 'pin_encrypted'])
            ->contains(fn (User $u) => $u->pin_encrypted !== null
                ? hash_equals(Crypt::decryptString($u->pin_encrypted), $pin)
                : Hash::check($pin, (string) $u->pin_hash));
    }

    /** All one digit (111111) or a straight run up or down (123456, 654321). */
    public static function weak(string $pin): bool
    {
        if (preg_match('/^(\d)\1{5}$/', $pin) === 1) {
            return true;
        }

        return str_contains('0123456789', $pin) || str_contains('9876543210', $pin);
    }

    /**
     * Several PINs at once for a batch of new accounts: unique among themselves and among the people who hold one.
     * Readable PINs are compared as plain values; only PINs their owners chose themselves cost a hash check.
     *
     * @return list<string>
     */
    public static function generateMany(int $count): array
    {
        $used = [];
        $hidden = [];
        foreach (User::query()->whereNotNull('pin_hash')->get(['pin_hash', 'pin_encrypted']) as $u) {
            if ($u->pin_encrypted !== null) {
                $used[Crypt::decryptString($u->pin_encrypted)] = true;
            } else {
                $hidden[] = (string) $u->pin_hash;
            }
        }
        $pins = [];
        while (count($pins) < $count) {
            $pin = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            if (isset($used[$pin]) || self::weak($pin) || array_filter($hidden, fn (string $h) => Hash::check($pin, $h)) !== []) {
                continue;
            }
            $used[$pin] = true;
            $pins[] = $pin;
        }

        return $pins;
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
