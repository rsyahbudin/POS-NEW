<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // a method can stay in use for bookings while the till does not offer it
        Schema::table('payment_methods', fn (Blueprint $table) => $table->boolean('at_cashier')->default(true));
    }

    public function down(): void
    {
        Schema::table('payment_methods', fn (Blueprint $table) => $table->dropColumn('at_cashier'));
    }
};
