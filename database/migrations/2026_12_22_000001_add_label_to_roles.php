<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** A role keeps its fixed name for the code and permissions; this is the name people read and can change. */
    public function up(): void
    {
        Schema::table('roles', function (Blueprint $table) {
            $table->string('label', 60)->nullable()->after('name');
        });
    }

    public function down(): void
    {
        Schema::table('roles', function (Blueprint $table) {
            $table->dropColumn('label');
        });
    }
};
