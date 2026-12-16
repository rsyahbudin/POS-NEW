<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** GL accounts + monthly depreciation runs for aset tetap. */
return new class extends Migration
{
    private const ACCOUNTS = [
        'fixed_assets' => ['1-1400', 'Aset Tetap — Peralatan', 'asset'],
        'accumulated_depreciation' => ['1-1410', 'Akumulasi Penyusutan', 'asset'],
        'depreciation_expense' => ['5-6000', 'Beban Penyusutan', 'expense'],
    ];

    public function up(): void
    {
        foreach (DB::table('outlets')->pluck('id') as $outletId) {
            foreach (self::ACCOUNTS as $key => [$code, $name, $type]) {
                $exists = DB::table('accounts')
                    ->where('outlet_id', $outletId)
                    ->where(fn ($q) => $q->where('code', $code)->orWhere('system_key', $key))
                    ->exists();
                if (! $exists) {
                    DB::table('accounts')->insert([
                        'outlet_id' => $outletId,
                        'code' => $code,
                        'name' => $name,
                        'type' => $type,
                        'system_key' => $key,
                        'is_system' => true,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }
        }

        Schema::table('assets', function (Blueprint $t) {
            $t->foreignId('capitalized_journal_id')->nullable()->after('notes')->constrained('journal_entries')->nullOnDelete();
        });

        Schema::create('asset_depreciation_runs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained('outlets')->cascadeOnDelete();
            $t->unsignedSmallInteger('year');
            $t->unsignedTinyInteger('month');
            $t->date('period_date');
            $t->bigInteger('expense_amount')->default(0);
            $t->bigInteger('opening_amount')->default(0);
            $t->unsignedInteger('asset_count')->default(0);
            $t->foreignId('journal_entry_id')->nullable()->constrained('journal_entries')->nullOnDelete();
            $t->foreignId('opening_journal_entry_id')->nullable()->constrained('journal_entries')->nullOnDelete();
            $t->timestamp('posted_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['outlet_id', 'year', 'month']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('asset_depreciation_runs');
        Schema::table('assets', function (Blueprint $t) {
            $t->dropConstrainedForeignId('capitalized_journal_id');
        });
        DB::table('accounts')->whereIn('system_key', array_keys(self::ACCOUNTS))->delete();
    }
};
