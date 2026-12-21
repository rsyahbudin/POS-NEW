<?php

use App\Domain\Accounting\Enums\AccountType;
use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Card (EDC) payments: the bank keeps a fee (MDR, a percent of each charge), so the money that lands in the account
 * is smaller than the sale. Each payment snapshots its fee; the journal books it as an expense.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payment_methods', function (Blueprint $t) {
            $t->unsignedSmallInteger('fee_bp')->default(0)->after('account_id'); // MDR in basis points, 150 = 1.5%
        });

        Schema::table('payments', function (Blueprint $t) {
            $t->bigInteger('fee')->default(0)->after('change'); // MDR kept by the bank for this payment
        });

        // the expense account every outlet needs once cards exist
        $d = SystemAccount::CardFee->definition();
        foreach (DB::table('outlets')->pluck('id') as $outletId) {
            Account::firstOrCreate(
                ['outlet_id' => $outletId, 'code' => $d['code']],
                ['name' => $d['name'], 'type' => AccountType::Expense, 'system_key' => SystemAccount::CardFee->value, 'is_system' => true],
            );
        }

        // an "EDC" method set up as a bank transfer so far becomes a card method
        DB::table('payment_methods')->where('type', 'transfer')->whereRaw("lower(name) like 'edc%'")->update(['type' => 'card']);
    }

    public function down(): void
    {
        DB::table('payment_methods')->where('type', 'card')->update(['type' => 'transfer']);
        Schema::table('payments', fn (Blueprint $t) => $t->dropColumn('fee'));
        Schema::table('payment_methods', fn (Blueprint $t) => $t->dropColumn('fee_bp'));
    }
};
