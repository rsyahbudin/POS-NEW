<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Settings\ResetTransactionData;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Owner-only: wipe training data before the shop opens for real. */
class DataResetController extends Controller
{
    public function show(ResetTransactionData $reset): Response
    {
        return Inertia::render('admin/reset-data', [
            'groups' => $reset->groups(),
            'locked' => $reset->locked(),
            'phrase' => ResetTransactionData::CONFIRM_PHRASE,
        ]);
    }

    public function store(Request $request, ResetTransactionData $reset): RedirectResponse
    {
        $data = $request->validate([
            'groups' => ['required', 'array', 'min:1'],
            'groups.*' => ['string', Rule::in(array_keys(ResetTransactionData::GROUPS))],
            'confirm' => ['required', 'string'],
            'password' => ['required', 'current_password'],
            'reset_stock' => ['required', 'boolean'],
            'lock' => ['required', 'boolean'],
        ]);

        if ($reset->locked()) {
            throw ValidationException::withMessages(['confirm' => 'Reset terkunci karena toko sudah resmi buka. Matikan "Kunci reset data" di Pengaturan › Keamanan bila memang perlu.']);
        }
        if (trim($data['confirm']) !== ResetTransactionData::CONFIRM_PHRASE) {
            throw ValidationException::withMessages(['confirm' => 'Ketik persis: '.ResetTransactionData::CONFIRM_PHRASE]);
        }

        $actor = $request->user();
        abort_unless($actor instanceof User, 403);
        $reset->handle($actor, array_values($data['groups']), (bool) $data['reset_stock'], (bool) $data['lock']);

        return back()->with('success', 'Data latihan dihapus. Menu, user, dan pengaturan tetap.');
    }
}
