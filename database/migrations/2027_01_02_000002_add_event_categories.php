<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** What kind of event it is, from a list the team keeps itself. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('event_categories', function (Blueprint $t) {
            $t->id();
            $t->string('name', 60)->unique();
            $t->timestamps();
        });
        Schema::table('event_bookings', function (Blueprint $t) {
            $t->foreignId('event_category_id')->nullable()->constrained()->nullOnDelete();
        });

        $now = now();
        DB::table('event_categories')->insert(array_map(fn (string $name) => ['name' => $name, 'created_at' => $now, 'updated_at' => $now],
            ['Arisan', 'Buka bersama', 'Gathering', 'Rapat', 'Ulang tahun', 'Lamaran / pernikahan', 'Lainnya']));
    }

    public function down(): void
    {
        Schema::table('event_bookings', fn (Blueprint $t) => $t->dropConstrainedForeignId('event_category_id'));
        Schema::dropIfExists('event_categories');
    }
};
