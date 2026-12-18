<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    private const NAMES = ['view-members', 'manage-members', 'serve-members'];

    /** Owner and manager run the member list; anyone who already takes payments may sign up and look up members at the counter. */
    public function up(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        foreach (self::NAMES as $name) {
            Permission::findOrCreate($name, 'web');
        }
        foreach (Role::query()->where('guard_name', 'web')->get() as $role) {
            $has = $role->permissions->pluck('name');
            if ($role->name === 'owner') {
                $role->givePermissionTo(self::NAMES);
            } elseif ($role->name === 'manager') {
                $role->givePermissionTo(self::NAMES);
            } elseif ($has->contains('receive-payment')) {
                $role->givePermissionTo('serve-members');
            }
        }
    }

    public function down(): void
    {
        Permission::query()->whereIn('name', self::NAMES)->delete();
    }
};
