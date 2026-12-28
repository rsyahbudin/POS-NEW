<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A guest's photo of a manual bank transfer; the money counts only after the team accepts it. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('booking_payments', fn (Blueprint $t) => $t->string('proof_path')->nullable());
    }

    public function down(): void
    {
        Schema::table('booking_payments', fn (Blueprint $t) => $t->dropColumn('proof_path'));
    }
};
