<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Catalog\Models\Station;
use App\Domain\Payment\Online\OnlineActor;
use App\Domain\Settings\OutletContext;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Staffing\Models\FaceTemplate;
use App\Domain\Staffing\Models\JobTitle;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Audit;
use App\Support\PermissionCatalog;
use App\Support\ReportFile;
use App\Support\StaffPin;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;

/** Users are deactivated, never deleted (their transactions must stay attributable). */
class UserController extends Controller
{
    public function index(Request $request, OutletContext $outlet, SettingsRepository $settings): Response
    {
        // Face data is managed from here too, but only by people who may manage attendance, and only while attendance is switched on.
        $face = (bool) $settings->get('attendance.enabled', false) && (bool) $request->user()?->can('manage-attendance');
        $samples = $face ? FaceTemplate::query()->where('outlet_id', $outlet->id())->selectRaw('user_id, count(*) as n')->groupBy('user_id')->pluck('n', 'user_id') : collect();

        /** @var list<string> $pinRoles */
        $pinRoles = Role::query()->where('allow_pin_login', true)->pluck('name')->all();

        return Inertia::render('admin/users', [
            'face' => $face,
            'stations' => Station::query()->where('outlet_id', $outlet->id())->where('is_active', true)->orderBy('sort')->get(['id', 'name']),
            'users' => User::query()->where(fn ($q) => $q->whereNull('email')->orWhere('email', '!=', OnlineActor::EMAIL))->with('stations:id')->orderBy('name')->get()->map(fn (User $u) => [
                'pin_login' => $u->roles()->where('allow_pin_login', true)->exists(),
                'id' => $u->id, 'name' => $u->name, 'full_name' => $u->full_name, 'job_title' => $u->job_title, 'username' => $u->username, 'email' => $u->email, 'is_active' => $u->is_active, 'face_samples' => (int) ($samples[$u->id] ?? 0),
                'station_ids' => $u->stations->pluck('id')->all(), 'role' => $u->getRoleNames()->first(), 'has_pin' => $u->pin_hash !== null, 'pin_temp' => (bool) $u->pin_must_change, 'has_2fa' => $u->two_factor_confirmed_at !== null,
            ]),
            'jobTitles' => JobTitle::query()->orderBy('name')->get(['id', 'name']),
            'canViewPins' => (bool) $request->user()?->can('view-staff-pins'),
            'roles' => Role::query()->orderBy('id')->pluck('name')->map(fn (string $n) => ['name' => $n, 'label' => PermissionCatalog::roleLabel($n), 'pin_login' => in_array($n, $pinRoles, true)])->all(),
        ]);
    }

    public function store(Request $request, OutletContext $outlet): RedirectResponse
    {
        $this->normalizeAccount($request);
        $data = $request->validate([
            'name' => 'required|string|max:80', 'full_name' => 'nullable|string|max:120', 'job_title' => ['nullable', Rule::exists('job_titles', 'name')], 'username' => User::usernameRules(), 'email' => User::optionalEmailRules(),
            'password' => ['nullable', 'string', 'min:8'], 'role' => ['required', Rule::exists('roles', 'name')],
            'pin' => 'nullable|digits:6', 'station_ids' => 'nullable|array', 'station_ids.*' => ['integer', Rule::exists('stations', 'id')->where('outlet_id', $outlet->id())],
        ]);
        $this->guardRoleAssignment($request, $data['role']);
        // A role that signs in with a PIN gets a temporary one when none is typed; its owner replaces it at the first sign-in.
        $signsInWithPin = Role::query()->where('name', $data['role'])->where('allow_pin_login', true)->exists();
        if (blank($data['pin'] ?? null) && $signsInWithPin) {
            $data['pin'] = StaffPin::generate();
        }
        $this->guardPinUnique($data['pin'] ?? null);

        // Staff who sign in with a PIN never type a password, so they need none: the account gets one nobody knows (an owner can still reset it).
        $pinOnly = filled($data['pin'] ?? null) && Role::query()->where('name', $data['role'])->where('allow_pin_login', true)->exists();
        if (blank($data['password'] ?? null)) {
            if (! $pinOnly) {
                throw ValidationException::withMessages(['password' => 'Password wajib diisi, kecuali peran login PIN yang diberi PIN.']);
            }
            $data['password'] = Str::random(40);
        }

        $user = User::create([
            'name' => $data['name'], 'full_name' => User::blankToNull($data['full_name'] ?? null), 'job_title' => User::blankToNull($data['job_title'] ?? null), 'username' => $data['username'], 'email' => $data['email'] ?? null, 'password' => $data['password'], 'outlet_id' => $outlet->id(),
            'pin_hash' => isset($data['pin']) ? Hash::make($data['pin']) : null, 'pin_encrypted' => isset($data['pin']) ? Crypt::encryptString($data['pin']) : null, 'pin_must_change' => $signsInWithPin && isset($data['pin']), 'email_verified_at' => isset($data['email']) ? now() : null,
        ]);
        $user->syncRoles([$data['role']]);
        $user->stations()->sync($data['station_ids'] ?? []);
        Audit::log('user.created', $user, ['role' => $data['role']]);

        $shown = $signsInWithPin && isset($data['pin']) && $this->actor($request)->can('view-staff-pins')
            ? " PIN sementara: {$data['pin']}. Staf menggantinya saat masuk pertama kali."
            : '';

        return back()->with('success', 'User dibuat.'.$shown);
    }

    public function update(Request $request, User $user, OutletContext $outlet): RedirectResponse
    {
        $this->normalizeAccount($request);
        $data = $request->validate([
            'name' => 'required|string|max:80', 'full_name' => 'nullable|string|max:120', 'job_title' => ['nullable', Rule::exists('job_titles', 'name')], 'username' => User::usernameRules($user->id), 'email' => User::optionalEmailRules($user->id),
            'role' => ['required', Rule::exists('roles', 'name')],
            'station_ids' => 'nullable|array', 'station_ids.*' => ['integer', Rule::exists('stations', 'id')->where('outlet_id', $outlet->id())],
        ]);
        $this->guardRoleAssignment($request, $data['role']);

        $email = $data['email'] ?? null;
        $user->update([
            'name' => $data['name'],
            'full_name' => User::blankToNull($data['full_name'] ?? null),
            'job_title' => User::blankToNull($data['job_title'] ?? null),
            'username' => $data['username'],
            'email' => $email,
            'email_verified_at' => $email === null ? null : ($user->email === $email ? $user->email_verified_at : now()),
        ]);
        if ($request->has('station_ids')) {
            $user->stations()->sync($data['station_ids'] ?? []);
        }
        if ($user->getRoleNames()->first() !== $data['role']) {
            Audit::log('user.role_changed', $user, ['from' => $user->getRoleNames()->first(), 'to' => $data['role']]);
            $user->syncRoles([$data['role']]);
        }

        return back()->with('success', 'User diperbarui.');
    }

    public function toggle(Request $request, User $user): RedirectResponse
    {
        if ($user->id === $this->actor($request)->id) {
            return back()->with('error', 'Tidak bisa menonaktifkan akun sendiri.');
        }
        $user->update(['is_active' => ! $user->is_active]);
        Audit::log($user->is_active ? 'user.activated' : 'user.deactivated', $user);

        return back()->with('success', $user->is_active ? 'User diaktifkan.' : 'User dinonaktifkan.');
    }

    public function resetPassword(Request $request, User $user): RedirectResponse
    {
        $data = $request->validate(['password' => 'required|string|min:8']);
        $user->update(['password' => $data['password']]);
        Audit::log('user.password_reset', $user);

        return back()->with('success', 'Password direset.');
    }

    /** Every staff PIN that can still be read back; each viewing is audited. */
    public function pins(Request $request): JsonResponse
    {
        $pins = User::query()->whereNotNull('pin_hash')->get()->mapWithKeys(fn (User $u) => [
            $u->id => $u->pin_encrypted !== null ? Crypt::decryptString($u->pin_encrypted) : null,
        ]);
        Audit::log('user.pins_viewed', $request->user());

        return response()->json($pins);
    }

    /** The temporary PINs still waiting to be replaced, as a sheet to hand out. Each download is audited. */
    public function pinSheet(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $users = User::query()->where('pin_must_change', true)->whereNotNull('pin_encrypted')->with('roles')->orderBy('name')->get();
        Audit::log('user.pins_exported', $request->user(), ['count' => $users->count()]);

        return ReportFile::download('xlsx', 'PIN sementara staf', [
            new ReportSheet('PIN sementara', 'Berikan ke tiap staf. PIN ini diganti sendiri saat masuk pertama kali.', ['Nama', 'Nama lengkap', 'Username', 'Jabatan', 'Peran', 'PIN sementara'],
                $users->map(fn (User $u) => [$u->name, $u->full_name ?? '', $u->username, $u->job_title ?? '', PermissionCatalog::roleLabel((string) $u->getRoleNames()->first()), Crypt::decryptString((string) $u->pin_encrypted)])->all()),
        ]);
    }

    public function setPin(Request $request, User $user): RedirectResponse
    {
        $data = $request->validate(['pin' => 'required|digits:6']);
        $this->guardPinUnique($data['pin'], $user->id);
        $user->forceFill(['pin_hash' => Hash::make($data['pin']), 'pin_encrypted' => Crypt::encryptString($data['pin']), 'pin_must_change' => true, 'pin_attempts' => 0, 'pin_locked_until' => null])->save();
        Audit::log('user.pin_set', $user);

        return back()->with('success', 'PIN disimpan. Pemiliknya menggantinya saat masuk berikutnya.');
    }

    private function normalizeAccount(Request $request): void
    {
        $request->merge([
            'username' => User::normalizeUsername($request->input('username')),
            'email' => User::blankToNull($request->input('email')),
        ]);
    }

    private function guardRoleAssignment(Request $request, string $role): void
    {
        abort_if($role === 'owner' && ! $this->actor($request)->hasRole('owner'), 403);
    }

    /** A PIN identifies the approving manager, so two staff must not share one. */
    private function guardPinUnique(?string $pin, ?int $exceptId = null): void
    {
        if ($pin === null) {
            return;
        }
        abort_if(StaffPin::taken($pin, $exceptId), 422, 'PIN sudah dipakai staf lain. Pilih PIN lain.');
    }
}
