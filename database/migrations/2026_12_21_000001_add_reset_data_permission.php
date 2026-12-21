<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    /** Wiping practice data is an owner-only tool; no other role receives it. */
    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Permission::findOrCreate('reset-data', 'web');
        Role::query()->where('guard_name', 'web')->where('name', 'owner')->first()?->givePermissionTo('reset-data');
    }

    public function down(): void
    {
        Permission::query()->where('name', 'reset-data')->delete();
    }
};
