<?php

use App\Domain\Accounting\Enums\AccountType;
use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Payment\Models\PaymentMethod;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Pay-from-phone (Midtrans) gets its own payment method and its own balance account, so the report can tell it apart
 * from QRIS taken at the cashier, and so what lands in the gateway balance can be matched against the payouts.
 * The gateway keeps a small fee per charge (0.7% for QRIS), booked as an expense like the card fee.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('accounts')->where('system_key', SystemAccount::CardFee->value)->update(['name' => SystemAccount::CardFee->definition()['name']]);

        foreach (DB::table('outlets')->pluck('id') as $outletId) {
            $account = Account::firstOrCreate(
                ['outlet_id' => $outletId, 'code' => '1-1250'],
                ['name' => 'Saldo Payment Gateway (Midtrans)', 'type' => AccountType::Asset],
            );
            PaymentMethod::firstOrCreate(
                ['outlet_id' => $outletId, 'name' => 'Bayar Online (Midtrans)'],
                ['type' => 'online', 'account_id' => $account->id, 'fee_bp' => 70, 'sort' => 5, 'is_active' => true],
            );
        }
    }

    public function down(): void
    {
        DB::table('payment_methods')->where('type', 'online')->whereNotIn('id', DB::table('payments')->select('payment_method_id'))->delete();
    }
};
