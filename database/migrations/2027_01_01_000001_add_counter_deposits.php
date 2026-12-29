<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * A down payment taken at the till for an ordinary (non-Ramadan) visit is stored as a booking of kind "dp": no menu,
 * no tables, only the money. The dates and amounts let the daily report say what came in and what left again.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->string('kind', 10)->default('ramadan')->index();
            $table->date('dp_closed_date')->nullable();
            $table->unsignedBigInteger('dp_closed_amount')->nullable();
        });
        Schema::table('booking_payments', function (Blueprint $table) {
            $table->date('business_date')->nullable()->index();
        });
        DB::statement("UPDATE booking_payments SET business_date = paid_at::date WHERE status = 'paid'");
        DB::statement("UPDATE bookings SET dp_closed_date = cancelled_at::date, dp_closed_amount = (SELECT COALESCE(SUM(amount), 0) FROM booking_payments p WHERE p.booking_id = bookings.id AND p.status = 'paid') WHERE dp_outcome IS NOT NULL");

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('record-dp', 'web');
        Role::query()->where('guard_name', 'web')->with('permissions')->get()
            ->filter(fn (Role $r) => in_array($r->name, ['owner', 'manager'], true) || $r->permissions->contains('name', 'receive-payment'))
            ->each(fn (Role $r) => $r->givePermissionTo($permission));
    }

    public function down(): void
    {
        Permission::query()->where('name', 'record-dp')->delete();
        Schema::table('bookings', fn (Blueprint $table) => $table->dropColumn(['kind', 'dp_closed_date', 'dp_closed_amount']));
        Schema::table('booking_payments', fn (Blueprint $table) => $table->dropColumn('business_date'));
    }
};
