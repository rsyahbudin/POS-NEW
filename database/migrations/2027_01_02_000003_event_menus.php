<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Event packages live in menu categories kept for bookings. An event paid at the till is a dine-in booking with a name
 * and category; an invoiced one keeps its own menu so it can be printed to the bar and kitchen.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('categories', fn (Blueprint $t) => $t->boolean('booking_only')->default(false));
        Schema::table('bookings', function (Blueprint $t) {
            $t->string('title', 120)->nullable();
            $t->foreignId('event_category_id')->nullable()->constrained()->nullOnDelete();
        });
        Schema::table('event_bookings', function (Blueprint $t) {
            $t->json('lines')->nullable();
            $t->unsignedBigInteger('total')->default(0);
            $t->timestamp('printed_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('event_bookings', fn (Blueprint $t) => $t->dropColumn(['lines', 'total', 'printed_at']));
        Schema::table('bookings', function (Blueprint $t) {
            $t->dropConstrainedForeignId('event_category_id');
            $t->dropColumn('title');
        });
        Schema::table('categories', fn (Blueprint $t) => $t->dropColumn('booking_only'));
    }
};
