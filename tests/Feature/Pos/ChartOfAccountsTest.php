<?php

use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use App\Support\BusinessDate;

it('lets the owner rename, deactivate, and delete an unused account', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/accounting/accounts', ['name' => 'Bank Mandiri', 'type' => 'asset'])->assertRedirect();
    $account = Account::query()->where('name', 'Bank Mandiri')->firstOrFail();

    $this->actingAs($owner)->put("/admin/accounting/accounts/{$account->id}", [
        'name' => 'Rekening Mandiri',
        'type' => 'asset',
        'is_active' => false,
    ])->assertRedirect();

    expect($account->fresh())
        ->name->toBe('Rekening Mandiri')
        ->is_active->toBeFalse();

    $this->actingAs($owner)->get('/admin/accounting')->assertInertia(fn ($p) => $p
        ->where('accounts', fn ($rows) => collect($rows)->firstWhere('id', $account->id)['can_delete'] === true));

    $this->actingAs($owner)->delete("/admin/accounting/accounts/{$account->id}")->assertRedirect();
    expect(Account::query()->whereKey($account->id)->exists())->toBeFalse();
});

it('keeps system accounts and accounts that are already in use', function () {
    $owner = userWithRole('owner');
    $cash = SystemAccount::CashDrawer->resolve($owner->outlet_id);

    $this->actingAs($owner)->put("/admin/accounting/accounts/{$cash->id}", [
        'name' => 'Kas Kasir',
        'type' => 'expense',
        'is_active' => true,
    ])->assertRedirect();

    $cash->refresh();
    expect($cash->name)->toBe('Kas Kasir')
        ->and($cash->type->value)->toBe('asset')
        ->and($cash->code)->toBe('1-1100');

    $this->actingAs($owner)->from('/admin/accounting')->delete("/admin/accounting/accounts/{$cash->id}")
        ->assertRedirect('/admin/accounting')
        ->assertSessionHasErrors('account');
    expect($cash->fresh())->not->toBeNull();

    $bank = Account::query()->where('code', '1-1210')->firstOrFail();
    $this->actingAs($owner)->from('/admin/accounting')->delete("/admin/accounting/accounts/{$bank->id}")
        ->assertSessionHasErrors('account');
    expect($bank->fresh())->not->toBeNull();

    $this->actingAs($owner)->post('/admin/accounting/accounts', ['name' => 'Titipan', 'type' => 'asset']);
    $this->actingAs($owner)->post('/admin/accounting/accounts', ['name' => 'Lawan', 'type' => 'equity']);
    $left = Account::query()->where('name', 'Titipan')->firstOrFail();
    $right = Account::query()->where('name', 'Lawan')->firstOrFail();
    $this->actingAs($owner)->post('/admin/accounting/journals', [
        'date' => BusinessDate::for(),
        'memo' => 'Saldo awal titipan',
        'lines' => [
            ['account_id' => $left->id, 'debit' => 10000, 'credit' => 0],
            ['account_id' => $right->id, 'debit' => 0, 'credit' => 10000],
        ],
    ])->assertRedirect();

    $this->actingAs($owner)->from('/admin/accounting')->delete("/admin/accounting/accounts/{$left->id}")
        ->assertSessionHasErrors('account');
    expect($left->fresh())->not->toBeNull();
});

it('does not let a manager change the chart of accounts', function () {
    $account = Account::query()->where('code', '1-1210')->firstOrFail();

    $this->actingAs(userWithRole('manager'))->put("/admin/accounting/accounts/{$account->id}", [
        'name' => 'QRIS diubah',
        'type' => 'asset',
    ])->assertForbidden();
    $this->actingAs(userWithRole('manager'))->delete("/admin/accounting/accounts/{$account->id}")->assertForbidden();
});
