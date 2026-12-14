<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** A menu item or category can carry its own target margin; null falls back to the category, then the shop-wide setting. */
    public function up(): void
    {
        Schema::table('categories', fn (Blueprint $t) => $t->unsignedTinyInteger('target_margin')->nullable()->after('station_id'));
        Schema::table('products', fn (Blueprint $t) => $t->unsignedTinyInteger('target_margin')->nullable()->after('base_price'));
    }

    public function down(): void
    {
        Schema::table('categories', fn (Blueprint $t) => $t->dropColumn('target_margin'));
        Schema::table('products', fn (Blueprint $t) => $t->dropColumn('target_margin'));
    }
};
