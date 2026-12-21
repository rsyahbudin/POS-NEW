<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Face enrolment on its own: lets a MOD register staff faces without seeing the team recap or the attendance log. */
return new class extends Migration
{
    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('enroll-faces', 'web');
        foreach (['owner', 'manager', 'mod'] as $name) {
            Role::query()->where('name', $name)->where('guard_name', 'web')->first()?->givePermissionTo($permission);
        }
    }

    public function down(): void
    {
        Permission::query()->where('name', 'enroll-faces')->delete();
    }
};
