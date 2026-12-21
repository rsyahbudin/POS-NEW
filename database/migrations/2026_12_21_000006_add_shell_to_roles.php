<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Which screen shell a role gets is a property of the role (Peran & Akses): 'floor' = plain top bar for staff,
 * 'office' = sidebar, null = decide from the permissions the role holds.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('roles', function (Blueprint $table) {
            $table->string('shell', 10)->nullable();
        });

        // the shipped staff roles are floor staff whatever extra permissions they were given
        DB::table('roles')->whereIn('name', ['cashier', 'waiter', 'kitchen', 'mod'])->update(['shell' => 'floor']);
    }

    public function down(): void
    {
        Schema::table('roles', function (Blueprint $table) {
            $table->dropColumn('shell');
        });
    }
};
