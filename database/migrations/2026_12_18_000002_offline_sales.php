<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    /** Anyone who already takes payments may record an emergency offline sale. */
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $t) {
            $t->string('offline_uuid', 40)->nullable()->unique();
            $t->timestamp('offline_at')->nullable();
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Permission::findOrCreate('sell-offline', 'web');
        foreach (Role::query()->where('guard_name', 'web')->get() as $role) {
            if (in_array($role->name, ['owner', 'manager'], true) || $role->permissions->pluck('name')->contains('receive-payment')) {
                $role->givePermissionTo('sell-offline');
            }
        }
    }

    public function down(): void
    {
        Permission::query()->where('name', 'sell-offline')->delete();
        Schema::table('orders', function (Blueprint $t) {
            $t->dropColumn(['offline_uuid', 'offline_at']);
        });
    }
};
