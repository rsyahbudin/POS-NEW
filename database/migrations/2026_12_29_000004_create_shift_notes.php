<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** One note per station per business day, sent along with the daily report. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shift_notes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->date('business_date');
            $t->string('station', 20);
            $t->text('body');
            $t->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $t->timestamps();
            $t->unique(['outlet_id', 'business_date', 'station']);
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('write-shift-notes', 'web');
        // everybody who already works a shift: till, floor or kitchen
        Role::query()->where('guard_name', 'web')->with('permissions')->get()
            ->filter(fn (Role $r) => in_array($r->name, ['owner', 'manager', 'kitchen'], true) || $r->permissions->whereIn('name', ['open-close-shift', 'create-order', 'update-kitchen-status'])->isNotEmpty())
            ->each(fn (Role $r) => $r->givePermissionTo($permission));
    }

    public function down(): void
    {
        Schema::dropIfExists('shift_notes');
        Permission::query()->where('name', 'write-shift-notes')->delete();
    }
};
