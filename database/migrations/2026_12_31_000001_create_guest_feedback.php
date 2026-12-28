<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** What guests say about their visit, written from the table's QR page. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('guest_feedback', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->foreignId('table_id')->nullable()->constrained()->nullOnDelete();
            $t->date('business_date');
            $t->unsignedTinyInteger('rating');
            $t->string('message', 500)->nullable();
            $t->string('name', 60)->nullable();
            $t->timestamps();
            $t->index(['outlet_id', 'business_date']);
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('view-feedback', 'web');
        foreach (['owner', 'manager'] as $name) {
            Role::query()->where('name', $name)->where('guard_name', 'web')->first()?->givePermissionTo($permission);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('guest_feedback');
        Permission::query()->where('name', 'view-feedback')->delete();
    }
};
