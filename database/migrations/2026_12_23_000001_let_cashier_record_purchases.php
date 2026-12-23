<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * The cashier does the shopping run and pays from the drawer, so the cashier role may record a purchase and pay it
 * from the drawer. Whether the stock waits for a manager's approval stays a setting (Stok & HPP). Owners can still
 * take either permission away per role.
 */
return new class extends Migration
{
    private const PERMISSIONS = ['record-purchase', 'pay-purchase-from-drawer'];

    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        foreach (Role::query()->where('guard_name', 'web')->where('name', 'cashier')->get() as $role) {
            foreach (self::PERMISSIONS as $name) {
                $role->givePermissionTo(Permission::findOrCreate($name, 'web'));
            }
        }
    }

    public function down(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        foreach (Role::query()->where('guard_name', 'web')->where('name', 'cashier')->get() as $role) {
            $role->revokePermissionTo(self::PERMISSIONS);
        }
    }
};
