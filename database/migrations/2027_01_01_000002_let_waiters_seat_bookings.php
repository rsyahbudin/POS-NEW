<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Waiters receive booked guests at the door, so they may put them on a table. */
return new class extends Migration
{
    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Role::query()->where('guard_name', 'web')->where('name', 'waiter')->first()
            ?->givePermissionTo(Permission::findOrCreate('seat-bookings', 'web'));
    }

    public function down(): void
    {
        Role::query()->where('guard_name', 'web')->where('name', 'waiter')->first()?->revokePermissionTo('seat-bookings');
    }
};
