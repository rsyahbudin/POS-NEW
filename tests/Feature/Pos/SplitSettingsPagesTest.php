<?php

use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Pricing\Models\DiscountPreset;
use App\Domain\Pricing\Models\TaxRule;
use App\Domain\Settings\Models\Outlet;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

it('shows discounts and promos on their own page, with the discount list and menu choices', function () {
    DiscountPreset::create(['outlet_id' => (int) Outlet::query()->value('id'), 'name' => 'Staff 10%', 'type' => 'percent', 'value' => 1000, 'needs_pin' => false, 'is_active' => true]);

    $this->actingAs(userWithRole('owner'))->get('/admin/discounts')->assertOk()->assertInertia(
        fn ($p) => $p->component('admin/discounts')->has('discountPresets', 1)->has('promotions')->has('menuChoices.categories')->has('menuChoices.products'),
    );
});

it('shows payment methods and taxes on their own page', function () {
    $this->actingAs(userWithRole('owner'))->get('/admin/payment-settings')->assertOk()->assertInertia(
        fn ($p) => $p->component('admin/payments-tax')->has('paymentMethods')->has('cashAccounts')->has('taxRules'),
    );
});

it('keeps Pengaturan to system options only', function () {
    $this->actingAs(userWithRole('owner'))->get('/admin/settings')->assertOk()->assertInertia(
        fn ($p) => $p->component('admin/settings')->has('catalog')->missing('paymentMethods')->missing('taxRules')->missing('promotions')->missing('discountPresets'),
    );
});

it('guards each page with its own permission', function () {
    foreach (['/admin/discounts', '/admin/payment-settings'] as $url) {
        $this->actingAs(userWithRole('cashier'))->get($url)->assertForbidden();
        $this->actingAs(userWithRole('manager'))->get($url)->assertForbidden(); // managers do not edit these by default
    }

    Role::findByName('manager')->givePermissionTo('manage-pricing');
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $this->actingAs(userWithRole('manager'))->get('/admin/payment-settings')->assertOk();
    $this->actingAs(userWithRole('manager'))->get('/admin/discounts')->assertForbidden();
    $this->actingAs(userWithRole('manager'))->post('/admin/payment-methods', ['name' => 'X'])->assertSessionHasErrors(); // reaches validation, not 403
    $this->actingAs(userWithRole('manager'))->post('/admin/promotions', ['name' => 'X'])->assertForbidden();
});

it('deletes a payment method nobody used, but keeps one that already took payments', function () {
    $owner = userWithRole('owner');
    $outletId = (int) Outlet::query()->value('id');
    $spare = PaymentMethod::create(['outlet_id' => $outletId, 'name' => 'QRIS Lama', 'type' => 'qris', 'account_id' => method('qris')->account_id, 'is_active' => true]);

    $this->actingAs($owner)->delete("/admin/payment-methods/{$spare->id}")->assertSessionHasNoErrors();
    expect(PaymentMethod::query()->find($spare->id))->toBeNull();

    openShiftFor($owner);
    $order = placeOrder($owner);
    pay($order, $owner, 'qris');
    $used = method('qris');

    $this->actingAs($owner)->delete("/admin/payment-methods/{$used->id}")->assertSessionHasErrors('delete');
    expect(PaymentMethod::query()->find($used->id))->not->toBeNull();
});

it('keeps at least one cash payment method', function () {
    $owner = userWithRole('owner');
    $cash = method('cash');

    $this->actingAs($owner)->delete("/admin/payment-methods/{$cash->id}")->assertSessionHasErrors('delete');
    expect(PaymentMethod::query()->find($cash->id))->not->toBeNull();
});

it('deletes a service charge that no receipt used, and refuses one that was charged', function () {
    $owner = userWithRole('owner');
    $outletId = (int) Outlet::query()->value('id');
    $unused = TaxRule::query()->where('outlet_id', $outletId)->where('kind', 'service')->firstOrFail();

    $this->actingAs($owner)->delete("/admin/tax-rules/{$unused->id}")->assertSessionHasNoErrors();
    expect(TaxRule::query()->find($unused->id))->toBeNull();

    $tax = TaxRule::query()->where('outlet_id', $outletId)->where('kind', 'tax')->firstOrFail();
    enableTax();
    openShiftFor($owner);
    placeOrder($owner);

    $this->actingAs($owner)->delete("/admin/tax-rules/{$tax->id}")->assertSessionHasErrors('delete');
    expect(TaxRule::query()->find($tax->id))->not->toBeNull();
});

it('does not let a user without manage-pricing delete payment settings', function () {
    $rule = TaxRule::query()->firstOrFail();

    $this->actingAs(userWithRole('cashier'))->delete("/admin/tax-rules/{$rule->id}")->assertForbidden();
});

it('can keep a method for bookings while the till does not offer it', function () {
    $owner = userWithRole('owner');
    $transfer = PaymentMethod::query()->where('type', 'transfer')->firstOrFail();

    $this->actingAs($owner)->put("/admin/payment-methods/{$transfer->id}", [...$transfer->only(['name', 'account_id', 'is_active']), 'type' => 'transfer', 'at_cashier' => false])->assertSessionHasNoErrors();

    $offered = fn (string $url, string $prop) => collect($this->actingAs($owner)->get($url)->viewData('page')['props'][$prop])->pluck('type');
    expect($offered('/pos', 'paymentMethods'))->not->toContain('transfer')->toContain('cash')
        ->and($offered('/bookings', 'methods'))->toContain('transfer');

    $cash = PaymentMethod::query()->where('type', 'cash')->firstOrFail();
    $this->actingAs($owner)->put("/admin/payment-methods/{$cash->id}", [...$cash->only(['name', 'account_id', 'is_active']), 'type' => 'cash', 'at_cashier' => false]);
    expect($cash->refresh()->at_cashier)->toBeTrue();
});
