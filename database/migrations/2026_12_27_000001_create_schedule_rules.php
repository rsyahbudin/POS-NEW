<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Remembers the rules the automatic weekly schedule follows, and who may run it (everyone who already plans it). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('schedule_rules', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->unique()->constrained('outlets')->cascadeOnDelete();
            $t->jsonb('rules');
            $t->timestamps();
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $generate = Permission::findOrCreate('generate-schedule', 'web');
        Role::query()->where('guard_name', 'web')->whereHas('permissions', fn ($q) => $q->where('name', 'manage-schedule'))
            ->get()->each(fn (Role $role) => $role->givePermissionTo($generate));
    }

    public function down(): void
    {
        Permission::query()->where('name', 'generate-schedule')->delete();
        Schema::dropIfExists('schedule_rules');
    }
};
