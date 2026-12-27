<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A checker printer gets every item of an order on one ticket, to tick off as the food and drinks arrive. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('printers', fn (Blueprint $t) => $t->boolean('is_checker')->default(false));
    }

    public function down(): void
    {
        Schema::table('printers', fn (Blueprint $t) => $t->dropColumn('is_checker'));
    }
};
