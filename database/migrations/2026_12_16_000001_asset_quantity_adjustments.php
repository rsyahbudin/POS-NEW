<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Quantity changes on assets keep a reason; disposal of capitalized units writes off book value. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('asset_logs', function (Blueprint $t) {
            $t->integer('qty_delta')->nullable()->after('cost');
            $t->unsignedInteger('qty_after')->nullable()->after('qty_delta');
        });

        foreach (DB::table('outlets')->pluck('id') as $outletId) {
            $exists = DB::table('accounts')
                ->where('outlet_id', $outletId)
                ->where(fn ($q) => $q->where('code', '5-6100')->orWhere('system_key', 'asset_loss'))
                ->exists();
            if (! $exists) {
                DB::table('accounts')->insert([
                    'outlet_id' => $outletId,
                    'code' => '5-6100',
                    'name' => 'Beban Aset Hilang / Rusak',
                    'type' => 'expense',
                    'system_key' => 'asset_loss',
                    'is_system' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('asset_logs', function (Blueprint $t) {
            $t->dropColumn(['qty_delta', 'qty_after']);
        });
        DB::table('accounts')->where('system_key', 'asset_loss')->delete();
    }
};
