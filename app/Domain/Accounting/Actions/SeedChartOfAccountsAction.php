<?php

namespace App\Domain\Accounting\Actions;

use App\Domain\Accounting\Enums\AccountType;
use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Expense\Models\ExpenseCategory;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;

class SeedChartOfAccountsAction
{
    public function handle(int $outletId): void
    {
        foreach (SystemAccount::cases() as $case) {
            $d = $case->definition();
            Account::firstOrCreate(
                ['outlet_id' => $outletId, 'code' => $d['code']],
                ['name' => $d['name'], 'type' => $d['type'], 'system_key' => $case->value, 'is_system' => true],
            );
        }

        $bank = fn (string $code, string $name) => Account::firstOrCreate(
            ['outlet_id' => $outletId, 'code' => $code],
            ['name' => $name, 'type' => AccountType::Asset],
        );
        $qris = $bank('1-1210', 'Bank — QRIS');
        $transfer = $bank('1-1220', 'Bank — Transfer');
        $edc = $bank('1-1240', 'Bank — EDC');
        $gateway = $bank('1-1250', 'Saldo Payment Gateway (Midtrans)');

        $cash = SystemAccount::CashDrawer->resolve($outletId);
        foreach ([
            ['Tunai', PaymentMethodType::Cash, $cash, 1],
            ['QRIS', PaymentMethodType::Qris, $qris, 2],
            ['Transfer Bank', PaymentMethodType::Transfer, $transfer, 3],
            ['EDC', PaymentMethodType::Card, $edc, 4],
            ['Bayar Online (Midtrans)', PaymentMethodType::Online, $gateway, 5],
            ['DP Booking', PaymentMethodType::Deposit, SystemAccount::BookingDeposit->resolve($outletId), 9],
        ] as [$name, $type, $account, $sort]) {
            PaymentMethod::firstOrCreate(
                ['outlet_id' => $outletId, 'name' => $name],
                ['type' => $type, 'account_id' => $account->id, 'sort' => $sort, 'fee_bp' => $type === PaymentMethodType::Online ? 70 : 0], // 0.7% is the QRIS rate of the gateway
            );
        }

        foreach (['Bahan Baku' => '5-1000', 'Gaji' => '5-2000', 'Listrik & Air' => '5-3000', 'Sewa' => '5-4000', 'Lain-lain' => '5-5000'] as $name => $code) {
            $acc = Account::firstOrCreate(
                ['outlet_id' => $outletId, 'code' => $code],
                ['name' => "Beban {$name}", 'type' => AccountType::Expense],
            );
            ExpenseCategory::firstOrCreate(['outlet_id' => $outletId, 'name' => $name], ['account_id' => $acc->id, 'allow_drawer' => in_array($name, ['Bahan Baku', 'Lain-lain'], true)]);
        }
    }
}
