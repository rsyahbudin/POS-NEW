<?php

namespace App\Domain\Accounting;

use App\Domain\Accounting\Enums\AccountType;
use App\Domain\Accounting\Exceptions\AccountingException;
use App\Domain\Accounting\Models\Account;
use App\Domain\Settings\OutletContext;

/**
 * Accounts that automation depends on. Looked up by `system_key`.
 */
enum SystemAccount: string
{
    case CashDrawer = 'cash_drawer';
    case SalesRevenue = 'sales_revenue';
    case ServiceRevenue = 'service_revenue';
    case TaxPayable = 'tax_payable';
    case SalesDiscount = 'sales_discount';
    case CashVariance = 'cash_variance';
    case RoundingVariance = 'rounding_variance';
    case OwnerEquity = 'owner_equity';
    case InventoryAsset = 'inventory_asset';
    case PurchasePayment = 'purchase_payment';
    case Cogs = 'cogs';
    case WasteLoss = 'waste_loss';
    case StockVariance = 'stock_variance';
    case FixedAssets = 'fixed_assets';
    case AccumulatedDepreciation = 'accumulated_depreciation';
    case DepreciationExpense = 'depreciation_expense';
    case AssetLoss = 'asset_loss';
    case CardFee = 'card_fee';
    case BookingDeposit = 'booking_deposit';
    case ForfeitedDeposit = 'forfeited_deposit';

    public function resolve(?int $outletId = null): Account
    {
        $outletId ??= app(OutletContext::class)->id();

        return Account::query()
            ->where('outlet_id', $outletId)
            ->where('system_key', $this->value)
            ->first()
            ?? throw new AccountingException("Akun sistem {$this->value} belum ada.");
    }

    /** @return array{code: string, name: string, type: AccountType} */
    public function definition(): array
    {
        return match ($this) {
            self::CashDrawer => ['code' => '1-1100', 'name' => 'Kas Laci', 'type' => AccountType::Asset],
            self::SalesRevenue => ['code' => '4-1000', 'name' => 'Pendapatan Penjualan', 'type' => AccountType::Revenue],
            self::ServiceRevenue => ['code' => '4-2000', 'name' => 'Pendapatan Service Charge', 'type' => AccountType::Revenue],
            self::TaxPayable => ['code' => '2-1100', 'name' => 'Utang Pajak', 'type' => AccountType::Liability],
            self::SalesDiscount => ['code' => '4-3000', 'name' => 'Diskon Penjualan', 'type' => AccountType::Revenue],
            self::CashVariance => ['code' => '5-9100', 'name' => 'Selisih Kas', 'type' => AccountType::Expense],
            self::RoundingVariance => ['code' => '5-9200', 'name' => 'Selisih Pembulatan', 'type' => AccountType::Expense],
            self::OwnerEquity => ['code' => '3-1000', 'name' => 'Modal Pemilik', 'type' => AccountType::Equity],
            self::InventoryAsset => ['code' => '1-1300', 'name' => 'Persediaan Bahan', 'type' => AccountType::Asset],
            self::PurchasePayment => ['code' => '1-1230', 'name' => 'Kas Belanja Bahan', 'type' => AccountType::Asset],
            self::Cogs => ['code' => '5-1100', 'name' => 'Harga Pokok Penjualan', 'type' => AccountType::Expense],
            self::WasteLoss => ['code' => '5-1200', 'name' => 'Beban Bahan Terbuang', 'type' => AccountType::Expense],
            self::StockVariance => ['code' => '5-9300', 'name' => 'Selisih Stok', 'type' => AccountType::Expense],
            self::FixedAssets => ['code' => '1-1400', 'name' => 'Aset Tetap — Peralatan', 'type' => AccountType::Asset],
            self::AccumulatedDepreciation => ['code' => '1-1410', 'name' => 'Akumulasi Penyusutan', 'type' => AccountType::Asset],
            self::DepreciationExpense => ['code' => '5-6000', 'name' => 'Beban Penyusutan', 'type' => AccountType::Expense],
            self::AssetLoss => ['code' => '5-6100', 'name' => 'Beban Aset Hilang / Rusak', 'type' => AccountType::Expense],
            self::BookingDeposit => ['code' => '2-1200', 'name' => 'Uang Muka Booking', 'type' => AccountType::Liability],
            self::ForfeitedDeposit => ['code' => '4-4000', 'name' => 'Pendapatan DP Hangus', 'type' => AccountType::Revenue],
            self::CardFee => ['code' => '5-7000', 'name' => 'Beban Biaya Pembayaran (MDR / Gateway)', 'type' => AccountType::Expense],
        };
    }
}
