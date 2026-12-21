<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\StaffPin;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * A person sets their own PIN: forced after a manager handed out a temporary one, or whenever they want a new one.
 * Their PIN is then known to them alone, so it is no longer kept in a form a manager can read back.
 */
class PinChangeController extends Controller
{
    private const MAX_WRONG = 5;

    private const WINDOW_SECONDS = 600;

    public function show(Request $request): Response
    {
        abort_if($request->user()?->pin_hash === null, 404);

        return Inertia::render('auth/change-pin', ['forced' => (bool) $request->user()->pin_must_change]);
    }

    public function update(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_if($user === null || $user->pin_hash === null, 404);
        $forced = (bool) $user->pin_must_change;

        $data = $request->validate([
            'current_pin' => [$forced ? 'nullable' : 'required', 'digits:6'],
            'pin' => ['required', 'digits:6', 'confirmed'],
        ]);

        $key = "pin-change:{$user->id}";
        if (RateLimiter::tooManyAttempts($key, self::MAX_WRONG)) {
            throw ValidationException::withMessages(['pin' => 'Terlalu banyak percobaan. Coba lagi dalam '.RateLimiter::availableIn($key).' detik.']);
        }
        // Someone who just signed in with the temporary PIN need not type it again; later changes ask for the current one.
        if (! $forced && ! Hash::check((string) $data['current_pin'], (string) $user->pin_hash)) {
            RateLimiter::hit($key, self::WINDOW_SECONDS);

            throw ValidationException::withMessages(['current_pin' => 'PIN saat ini salah.']);
        }
        if ($data['pin'] === ($data['current_pin'] ?? null) || Hash::check($data['pin'], (string) $user->pin_hash)) {
            throw ValidationException::withMessages(['pin' => 'PIN baru harus berbeda dari yang lama.']);
        }
        if (StaffPin::weak($data['pin'])) {
            throw ValidationException::withMessages(['pin' => 'PIN terlalu mudah ditebak (mis. 123456 atau 111111). Pilih yang lain.']);
        }
        // Same message for "taken" as for anything else unusable, and counted, so the answer cannot be used to probe other people's PINs.
        if (StaffPin::taken($data['pin'], $user->id)) {
            RateLimiter::hit($key, self::WINDOW_SECONDS);

            throw ValidationException::withMessages(['pin' => 'PIN ini tidak bisa dipakai. Pilih yang lain.']);
        }

        $user->forceFill(['pin_hash' => Hash::make($data['pin']), 'pin_encrypted' => Crypt::encryptString($data['pin']), 'pin_must_change' => false, 'pin_attempts' => 0, 'pin_locked_until' => null])->save();
        RateLimiter::clear($key);
        Audit::log('user.pin_changed_self', $user);

        return redirect('/')->with('success', 'PIN diganti.');
    }
}
