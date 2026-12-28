<?php

namespace App\Domain\Import\Importers;

use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Payment\Online\OnlineActor;
use App\Domain\Staffing\Models\JobTitle;
use App\Models\User;
use App\Support\Audit;
use App\Support\PermissionCatalog;
use App\Support\StaffPin;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;

/**
 * Staff accounts in bulk. Only roles that sign in with a PIN can be imported: every new account gets its own temporary
 * PIN, which the person replaces at the first sign-in. A username that already exists only has its names updated.
 */
class UsersImporter extends Importer
{
    public function key(): string
    {
        return 'users';
    }

    public function title(): string
    {
        return 'Daftar staf';
    }

    public function permission(): string
    {
        return 'manage-users';
    }

    public function columns(): array
    {
        return [
            'name' => ['label' => 'Nama', 'aliases' => ['nama panggilan', 'nama staf', 'panggilan'], 'required' => true],
            'full_name' => ['label' => 'Nama lengkap', 'aliases' => ['nama lengkap staf', 'fullname', 'full name']],
            'username' => ['label' => 'Username', 'aliases' => ['user', 'user name', 'akun']],
            'job_title' => ['label' => 'Jabatan', 'aliases' => ['posisi', 'job title', 'jabatan kerja']],
            'role' => ['label' => 'Peran', 'aliases' => ['role', 'peran akses', 'hak akses'], 'required' => true],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Satu baris = satu staf. Setiap staf baru langsung mendapat PIN sementara 6 digit yang unik, dan menggantinya sendiri saat masuk pertama kali.',
            '2. Peran harus yang masuk dengan PIN (mis. Kasir, Waiter, Dapur/Bar, MOD). Akun owner atau manager dibuat lewat tombol User baru karena memakai password.',
            '3. Username boleh kosong: dibuat dari Nama (huruf kecil, tanpa spasi). Username hanya huruf kecil, angka, titik, garis bawah, atau strip, 3 sampai 40 karakter.',
            '4. Jabatan itu posisi kerja di laporan absensi dan harus dipilih dari daftar Kelola jabatan di halaman User. Jabatan tidak mengubah izin. Kosong: laporan memakai nama peran.',
            '5. Username yang sudah ada hanya diperbarui Nama, Nama lengkap, dan Jabatan-nya. Peran dan PIN-nya tidak diubah.',
            '6. Setelah impor, PIN sementara dilihat lewat tombol Lihat PIN atau diunduh lewat Unduh PIN sementara di halaman User. Izin Lihat PIN staf diperlukan.',
        ];
    }

    public function templateRows(int $outletId): array
    {
        return User::query()->where('outlet_id', $outletId)->where('is_active', true)->with('roles')->orderBy('name')->get()
            ->filter(fn (User $u) => $u->email !== OnlineActor::EMAIL)
            ->map(fn (User $u) => [$u->name, $u->full_name, $u->job_title, $u->username, $this->roleLabel((string) $u->getRoleNames()->first())])->values()->all();
    }

    public function exampleRows(): array
    {
        return [
            ['Budi', 'Budi Santoso', 'Barista', 'budi', 'Kasir'],
            ['Sari', 'Sari Wulandari', 'Junior Waiter/es', '', 'Waiter'],
            ['Eko', '', 'Procurement', 'eko.dapur', 'Dapur/Bar'],
        ];
    }

    public function lists(int $outletId): array
    {
        return [
            'job_title' => JobTitle::query()->orderBy('name')->pluck('name')->all(),
            'role' => $this->pinRoles()->map(fn (Role $r) => $this->roleLabel($r->name))->values()->all(),
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        $roles = $this->pinRoles();
        $byRole = [];
        foreach ($roles as $r) {
            $byRole[mb_strtolower($r->name)] = $r->name;
            $byRole[mb_strtolower($this->roleLabel($r->name))] = $r->name;
        }
        $existing = User::query()->pluck('id', 'username')->mapWithKeys(fn ($id, $u) => [mb_strtolower((string) $u) => $id])->all();
        $taken = $existing;
        $titles = JobTitle::query()->pluck('name')->mapWithKeys(fn (string $n) => [mb_strtolower($n) => $n])->all();
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['name'] ?? null;
            $roleCell = $c['role'] ?? null;
            $role = $roleCell === null ? null : ($byRole[mb_strtolower($roleCell)] ?? null);
            $given = User::normalizeUsername($c['username'] ?? '');
            $username = $given !== '' ? $given : $this->usernameFrom((string) $name, $taken);
            $isNew = ! isset($existing[$username]);

            $titleCell = $c['job_title'] ?? null;
            $title = $titleCell === null ? null : ($titles[mb_strtolower($titleCell)] ?? null);

            $error = match (true) {
                $name === null => 'Nama kosong.',
                mb_strlen($name) > 80 => 'Nama terlalu panjang (maks 80).',
                mb_strlen((string) ($c['full_name'] ?? '')) > 120 => 'Nama lengkap terlalu panjang (maks 120).',
                $titleCell !== null && $title === null => "Jabatan \"{$titleCell}\" belum ada di daftar. Tambah lewat Kelola jabatan di halaman User.",
                $roleCell === null => 'Peran kosong.',
                $role === null => "Peran \"{$roleCell}\" tidak dikenal atau tidak masuk dengan PIN. Pilih salah satu dari daftar.",
                preg_match('/^[a-z0-9][a-z0-9._-]{2,39}$/', $username) !== 1 => 'Username harus 3 sampai 40 karakter: huruf kecil, angka, titik, garis bawah, atau strip.',
                isset($taken[$username]) && $taken[$username] === 'file' => "Username \"{$username}\" muncul dua kali di file.",
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            $taken[$username] = $isNew ? 'file' : $existing[$username];
            $out[] = $this->result($row['line'], $isNew ? 'new' : 'update', null, $c + ['username' => $username], [
                'name' => $name, 'full_name' => $c['full_name'] ?? null, 'job_title' => $title, 'username' => $username, 'role' => $role,
            ]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        $newCount = count(array_filter($results, fn (array $r) => $r['status'] === 'new'));
        $pins = $newCount > 0 ? StaffPin::generateMany($newCount) : [];
        $new = 0;
        $updated = 0;

        DB::transaction(function () use ($results, $ctx, &$pins, &$new, &$updated) {
            foreach ($results as $r) {
                $rec = $r['record'];
                $user = User::query()->where('username', $rec['username'])->first();
                if ($user !== null) {
                    $user->update(['name' => $rec['name'], 'full_name' => User::blankToNull($rec['full_name'] ?? null), 'job_title' => User::blankToNull($rec['job_title'] ?? null)]);
                    $updated++;

                    continue;
                }
                $pin = (string) array_shift($pins);
                $user = User::create([
                    'name' => $rec['name'], 'full_name' => User::blankToNull($rec['full_name'] ?? null), 'job_title' => User::blankToNull($rec['job_title'] ?? null), 'username' => $rec['username'], 'email' => null,
                    // staff who sign in with a PIN never type a password: the account gets one nobody knows
                    'password' => Str::random(40), 'outlet_id' => $ctx->outletId,
                    'pin_hash' => Hash::make($pin), 'pin_encrypted' => Crypt::encryptString($pin), 'pin_must_change' => true,
                ]);
                $user->syncRoles([$rec['role']]);
                $new++;
            }
        });
        Audit::log('import.users', null, ['users_new' => $new, 'users_updated' => $updated], $ctx->user);

        $hint = $new > 0 ? ' Lihat atau unduh PIN sementara di halaman User (izin Lihat PIN staf).' : '';

        return "Impor selesai: {$new} staf baru, {$updated} diperbarui.{$hint}";
    }

    /** @return Collection<int, Role> */
    private function pinRoles(): Collection
    {
        return Role::query()->where('allow_pin_login', true)->where('name', '!=', 'owner')->orderBy('id')->get();
    }

    private function roleLabel(string $name): string
    {
        return PermissionCatalog::roleLabel($name);
    }

    /**
     * A username from the name: lower case, no spaces, unique among the accounts and the rows read so far.
     *
     * @param  array<string, mixed>  $taken
     */
    private function usernameFrom(string $name, array $taken): string
    {
        $base = Str::of(Str::ascii($name))->lower()->replaceMatches('/[^a-z0-9]+/', '.')->trim('.')->limit(30, '')->toString();
        $base = strlen($base) < 3 ? str_pad($base, 3, 'x') : $base;
        $candidate = $base;
        for ($i = 2; isset($taken[$candidate]); $i++) {
            $candidate = $base.$i;
        }

        return $candidate;
    }
}
