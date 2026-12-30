<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Event bookings are only written down: finance invoices them, so no money of theirs goes through the till or the books. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('event_bookings', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->string('code', 20);
            $t->string('title', 120);
            $t->string('name', 80);
            $t->string('phone', 20)->nullable();
            $t->date('date');
            $t->string('time', 5)->nullable();
            $t->unsignedInteger('pax');
            $t->string('place', 100)->nullable();
            $t->unsignedBigInteger('value')->nullable();
            $t->string('billing', 10)->default('unpaid');
            $t->string('invoice_no', 60)->nullable();
            $t->string('note', 1000)->nullable();
            $t->timestamp('cancelled_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['outlet_id', 'code']);
            $t->index(['outlet_id', 'date']);
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('manage-event-bookings', 'web');
        // whoever already looks after bookings
        Role::query()->where('guard_name', 'web')->with('permissions')->get()
            ->filter(fn (Role $r) => in_array($r->name, ['owner', 'manager'], true) || $r->permissions->contains('name', 'manage-bookings'))
            ->each(fn (Role $r) => $r->givePermissionTo($permission));
    }

    public function down(): void
    {
        Schema::dropIfExists('event_bookings');
        Permission::query()->where('name', 'manage-event-bookings')->delete();
    }
};
