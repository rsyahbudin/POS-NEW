<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Floor, bar and kitchen staff may look at bookings without being able to manage them. */
return new class extends Migration
{
    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('view-bookings', 'web');
        Role::query()->where('guard_name', 'web')->with('permissions')->get()
            ->filter(fn (Role $r) => in_array($r->name, ['owner', 'manager', 'kitchen'], true) || $r->permissions->whereIn('name', ['manage-bookings', 'create-order', 'update-kitchen-status', 'receive-payment'])->isNotEmpty())
            ->each(fn (Role $r) => $r->givePermissionTo($permission));
    }

    public function down(): void
    {
        Permission::query()->where('name', 'view-bookings')->delete();
    }
};
