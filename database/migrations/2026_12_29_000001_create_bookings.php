<?php

use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Payment\Models\PaymentMethod;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Table bookings with a pre-ordered menu and a down payment. The down payment is money owed to the guest until the
 * bill is paid with it, so it sits in its own liability account.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bookings', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->string('code', 16)->unique();
            $t->string('token', 40)->unique();
            $t->date('date');
            $t->string('name', 60);
            $t->string('phone', 30);
            $t->unsignedInteger('pax');
            $t->foreignId('area_choice_1')->nullable()->constrained('areas')->nullOnDelete();
            $t->foreignId('area_choice_2')->nullable()->constrained('areas')->nullOnDelete();
            $t->foreignId('table_id')->nullable()->constrained('tables')->nullOnDelete();
            $t->string('note', 300)->nullable();
            $t->string('status', 12)->default('pending'); // pending | confirmed | cancelled
            $t->string('source', 8)->default('public'); // public | staff
            $t->json('lines');
            $t->unsignedBigInteger('total')->default(0);
            $t->unsignedBigInteger('dp_required')->default(0);
            $t->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $t->timestamp('sent_at')->nullable();
            $t->foreignId('confirmed_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamp('cancelled_at')->nullable();
            $t->string('cancel_reason', 200)->nullable();
            $t->string('dp_outcome', 10)->nullable(); // forfeited | returned
            $t->timestamps();
            $t->index(['outlet_id', 'date', 'status']);
        });

        Schema::create('booking_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('booking_id')->constrained()->cascadeOnDelete();
            $t->string('public_id', 40)->unique();
            $t->unsignedBigInteger('amount');
            $t->string('channel', 10); // transfer | midtrans
            $t->string('status', 10)->default('pending'); // pending | paid | expired | failed
            $t->foreignId('payment_method_id')->nullable()->constrained('payment_methods')->nullOnDelete();
            $t->string('provider', 20)->nullable();
            $t->text('qr_string')->nullable();
            $t->timestamp('expires_at')->nullable();
            $t->timestamp('paid_at')->nullable();
            $t->foreignId('verified_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['status', 'channel']);
        });

        Schema::create('booking_days', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id')->constrained()->cascadeOnDelete();
            $t->date('date');
            $t->string('cutoff_time', 5)->nullable();
            $t->boolean('closed')->default(false);
            $t->unique(['outlet_id', 'date']);
        });

        foreach (DB::table('outlets')->pluck('id') as $outletId) {
            $accounts = [];
            foreach ([SystemAccount::BookingDeposit, SystemAccount::ForfeitedDeposit] as $case) {
                $d = $case->definition();
                $accounts[$case->value] = Account::firstOrCreate(
                    ['outlet_id' => $outletId, 'code' => $d['code']],
                    ['name' => $d['name'], 'type' => $d['type'], 'system_key' => $case->value, 'is_system' => true],
                );
            }
            PaymentMethod::firstOrCreate(
                ['outlet_id' => $outletId, 'name' => 'DP Booking'],
                ['type' => 'deposit', 'account_id' => $accounts[SystemAccount::BookingDeposit->value]->id, 'fee_bp' => 0, 'sort' => 9, 'is_active' => true],
            );
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $permission = Permission::findOrCreate('manage-bookings', 'web');
        foreach (['owner', 'manager'] as $role) {
            Role::query()->where('name', $role)->where('guard_name', 'web')->first()?->givePermissionTo($permission);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('booking_days');
        Schema::dropIfExists('booking_payments');
        Schema::dropIfExists('bookings');
        DB::table('payment_methods')->where('type', 'deposit')->whereNotIn('id', DB::table('payments')->select('payment_method_id'))->delete();
        Permission::query()->where('name', 'manage-bookings')->delete();
    }
};
