<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The short mark the team writes on the roster ("1", "M"). Typed by hand, optional. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_shift_types', fn (Blueprint $t) => $t->string('code', 5)->nullable());
    }

    public function down(): void
    {
        Schema::table('work_shift_types', fn (Blueprint $t) => $t->dropColumn('code'));
    }
};
