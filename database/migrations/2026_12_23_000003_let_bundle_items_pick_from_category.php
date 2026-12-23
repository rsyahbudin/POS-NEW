<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A bundle line is either one fixed menu item or "one menu item of this category, the guest picks". The second kind
 * follows the category: a new menu item there is offered at once, and one that is sold out or off sale is left out.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bundle_items', function (Blueprint $table) {
            $table->unsignedBigInteger('product_id')->nullable()->change();
            $table->foreignId('category_id')->nullable()->after('product_id')->constrained('categories')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('bundle_items', fn (Blueprint $table) => $table->dropConstrainedForeignId('category_id'));
    }
};
