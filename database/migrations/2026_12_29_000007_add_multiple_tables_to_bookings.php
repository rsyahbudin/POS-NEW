<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** A party may take several joined tables, and seating them is a right of its own. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', fn (Blueprint $t) => $t->jsonb('table_ids')->nullable());
        DB::table('bookings')->whereNotNull('table_id')->orderBy('id')->each(
            fn (object $b) => DB::table('bookings')->where('id', $b->id)->update(['table_ids' => json_encode([(int) $b->table_id])]),
        );
        Schema::table('bookings', fn (Blueprint $t) => $t->dropConstrainedForeignId('table_id'));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('seat-bookings', 'web');
        Role::query()->where('guard_name', 'web')->with('permissions')->get()
            ->filter(fn (Role $r) => in_array($r->name, ['owner', 'manager'], true) || $r->permissions->whereIn('name', ['manage-bookings', 'receive-payment'])->isNotEmpty())
            ->each(fn (Role $r) => $r->givePermissionTo($permission));
    }

    public function down(): void
    {
        Schema::table('bookings', fn (Blueprint $t) => $t->foreignId('table_id')->nullable()->constrained('tables')->nullOnDelete());
        Schema::table('bookings', fn (Blueprint $t) => $t->dropColumn('table_ids'));
        Permission::query()->where('name', 'seat-bookings')->delete();
    }
};
