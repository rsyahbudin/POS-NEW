<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Members (loyalty customers), their points ledger, and member-only discounts and promos. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->string('name', 60);
            $t->string('phone', 30);
            $t->string('email', 120)->nullable();
            $t->string('instagram', 60)->nullable();
            $t->string('tiktok', 60)->nullable();
            $t->string('address', 200)->nullable();
            $t->date('birth_date')->nullable();
            $t->string('gender', 10)->nullable();
            $t->string('occupation', 60)->nullable();
            $t->string('allergies', 200)->nullable();
            $t->string('notes', 300)->nullable();
            $t->boolean('marketing_consent')->default(false);
            $t->string('source', 10)->default('cashier'); // qr | cashier | admin
            $t->unsignedInteger('visits')->default(0);
            $t->unsignedBigInteger('total_spent')->default(0);
            $t->timestamp('last_visit_at')->nullable();
            $t->integer('points')->default(0);
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['outlet_id', 'phone']);
        });

        Schema::create('customer_points', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->foreignId('customer_id')->constrained('customers')->cascadeOnDelete();
            $t->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $t->string('type', 10); // earn | redeem | adjust | reversal
            $t->integer('points'); // signed
            $t->string('note', 200)->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['customer_id', 'id']);
            $t->unique(['order_id', 'type']); // one earn and one redeem per order
        });

        Schema::table('orders', function (Blueprint $t) {
            $t->foreignId('customer_id')->nullable()->after('customer_phone')->constrained('customers')->nullOnDelete();
            $t->unsignedInteger('points_redeemed')->default(0)->after('customer_id');
        });
        Schema::table('promotions', fn (Blueprint $t) => $t->boolean('member_only')->default(false));
        Schema::table('discount_presets', fn (Blueprint $t) => $t->boolean('member_only')->default(false));
    }

    public function down(): void
    {
        Schema::table('discount_presets', fn (Blueprint $t) => $t->dropColumn('member_only'));
        Schema::table('promotions', fn (Blueprint $t) => $t->dropColumn('member_only'));
        Schema::table('orders', function (Blueprint $t) {
            $t->dropConstrainedForeignId('customer_id');
            $t->dropColumn('points_redeemed');
        });
        Schema::dropIfExists('customer_points');
        Schema::dropIfExists('customers');
    }
};
