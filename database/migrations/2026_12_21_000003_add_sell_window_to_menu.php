<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** A menu item or whole category that is sold only between two dates (seasonal or event menus). Empty = no limit. */
    public function up(): void
    {
        foreach (['products', 'categories'] as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->date('sell_from')->nullable();
                $t->date('sell_until')->nullable();
            });
        }
    }

    public function down(): void
    {
        foreach (['products', 'categories'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn(['sell_from', 'sell_until']));
        }
    }
};
