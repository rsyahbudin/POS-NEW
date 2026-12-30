<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** When an event or a dine-in booking starts and, if known, ends. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('event_bookings', fn (Blueprint $t) => $t->string('end_time', 5)->nullable());
        Schema::table('bookings', function (Blueprint $t) {
            $t->string('time', 5)->nullable();
            $t->string('end_time', 5)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('event_bookings', fn (Blueprint $t) => $t->dropColumn('end_time'));
        Schema::table('bookings', fn (Blueprint $t) => $t->dropColumn(['time', 'end_time']));
    }
};
