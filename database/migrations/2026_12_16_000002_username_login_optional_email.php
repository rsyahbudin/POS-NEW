<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('username', 40)->nullable()->after('name');
        });

        $used = [];
        foreach (DB::table('users')->orderBy('id')->get(['id', 'email']) as $user) {
            $base = $this->usernameFromEmail((string) $user->email, (int) $user->id);
            $username = $base;
            $n = 2;
            while (isset($used[$username])) {
                $suffix = (string) $n;
                $username = Str::limit($base, 40 - strlen($suffix) - 1, '').'-'.$suffix;
                $n++;
            }
            $used[$username] = true;
            DB::table('users')->where('id', $user->id)->update(['username' => $username]);
        }

        Schema::table('users', function (Blueprint $table) {
            $table->string('username', 40)->nullable(false)->unique()->change();
            $table->string('email')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['username']);
            $table->dropColumn('username');
        });
    }

    private function usernameFromEmail(string $email, int $id): string
    {
        $local = Str::lower(Str::before($email, '@'));
        $clean = preg_replace('/[^a-z0-9._-]+/', '', $local) ?? '';
        $clean = ltrim($clean, '._-');

        $username = $clean !== '' ? Str::limit($clean, 40, '') : 'user'.$id;

        return strlen($username) >= 3 ? $username : str_pad($username, 3, '0');
    }
};
