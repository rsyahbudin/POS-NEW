<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A pattern for one team (GA, security) is filled by hand: the automatic schedule leaves it alone. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_shift_types', fn (Blueprint $t) => $t->boolean('in_auto')->default(true));
    }

    public function down(): void
    {
        Schema::table('work_shift_types', fn (Blueprint $t) => $t->dropColumn('in_auto'));
    }
};
