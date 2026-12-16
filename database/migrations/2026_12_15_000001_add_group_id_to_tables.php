<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Party of tables that share one open bill (gabung sebelum / sesudah ada order). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tables', function (Blueprint $t) {
            $t->string('group_id', 26)->nullable()->after('status')->index();
        });
    }

    public function down(): void
    {
        Schema::table('tables', function (Blueprint $t) {
            $t->dropIndex(['group_id']);
            $t->dropColumn('group_id');
        });
    }
};
