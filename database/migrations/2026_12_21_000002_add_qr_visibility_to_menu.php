<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * show_in_qr: sold at the cashier but never offered on the table QR (event or buffet menus).
     * categories.is_active: switch a whole category off at the cashier and QR (an event menu that is only on for event days).
     */
    public function up(): void
    {
        Schema::table('products', function (Blueprint $t) {
            $t->boolean('show_in_qr')->default(true);
        });
        Schema::table('categories', function (Blueprint $t) {
            $t->boolean('show_in_qr')->default(true);
            $t->boolean('is_active')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('products', fn (Blueprint $t) => $t->dropColumn('show_in_qr'));
        Schema::table('categories', fn (Blueprint $t) => $t->dropColumn(['show_in_qr', 'is_active']));
    }
};
