<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A bundle line can also be "one of these menu items" (Kopi or Teh), not only a fixed one or a whole category. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bundle_items', fn (Blueprint $t) => $t->jsonb('choice_ids')->nullable());
    }

    public function down(): void
    {
        Schema::table('bundle_items', fn (Blueprint $t) => $t->dropColumn('choice_ids'));
    }
};
