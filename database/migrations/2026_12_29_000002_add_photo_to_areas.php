<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A photo and a short note per area, shown to guests who pick where to sit on the booking page. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('areas', function (Blueprint $t) {
            $t->string('photo_path')->nullable();
            $t->string('note', 120)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('areas', fn (Blueprint $t) => $t->dropColumn(['photo_path', 'note']));
    }
};
