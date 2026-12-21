<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A menu item, or a whole category, can be sold without tax and service charge (event menus). The order line keeps
     * its own copy, so changing the menu later never changes an order that was already placed.
     */
    public function up(): void
    {
        foreach (['products', 'categories', 'order_items'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->boolean('tax_exempt')->default(false));
        }
    }

    public function down(): void
    {
        foreach (['products', 'categories', 'order_items'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn('tax_exempt'));
        }
    }
};
