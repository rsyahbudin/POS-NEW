<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    /** The PIN is also kept encrypted so a permitted user can read it back; only the owner gets the permission by default. */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->text('pin_encrypted')->nullable();
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Permission::findOrCreate('view-staff-pins', 'web');
        Role::query()->where('guard_name', 'web')->where('name', 'owner')->first()?->givePermissionTo('view-staff-pins');
    }

    public function down(): void
    {
        Permission::query()->where('name', 'view-staff-pins')->delete();
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('pin_encrypted');
        });
    }
};
