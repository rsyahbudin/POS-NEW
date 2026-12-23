<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A staff member's job title, apart from their role. The role decides what the person may do in the app; the title is
 * what they are at work (Barista, Purchasing...) and is what attendance reports show, so giving someone an extra
 * permission never changes how they are listed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->string('job_title', 60)->nullable()->after('full_name'));
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('job_title'));
    }
};
