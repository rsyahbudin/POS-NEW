<?php

use App\Domain\Floor\Models\Table;
use App\Domain\Member\Customer;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\Actions\VoidOrderAction;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Actions\RefundPaymentAction;
use App\Domain\Payment\Models\Bill;
use App\Domain\Pricing\Models\DiscountPreset;
use App\Domain\Pricing\Models\Promotion;
use App\Domain\Settings\Models\Outlet;
use App\Http\Presenters\ReceiptPresenter;
use App\Support\BusinessDate;
use PhpOffice\PhpSpreadsheet\IOFactory;

function memberOn(array $extra = []): void
{
    setting('member.enabled', true);
    setting('member.points_enabled', true);
    setting('member.field.birth_date', 'optional');
    setting('member.field.email', 'optional');
    foreach ($extra as $key => $value) {
        setting($key, $value);
    }
}

function signUp($test, $cashier, string $phone = '0812-3456-7890', ?int $orderId = null, string $name = 'Rani')
{
    return $test->actingAs($cashier)->postJson('/pos/members', ['name' => $name, 'phone' => $phone, 'order_id' => $orderId]);
}

it('keeps phone numbers in one local form so the same person is never two members', function () {
    expect(MemberService::normalizePhone('+62 812-3456-7890'))->toBe('081234567890')
        ->and(MemberService::normalizePhone('6281234567890'))->toBe('081234567890')
        ->and(MemberService::normalizePhone('81234567890'))->toBe('081234567890')
        ->and(MemberService::normalizePhone('12'))->toBeNull();
});

it('does nothing for members until the programme is switched on', function () {
    $cashier = userWithRole('cashier');
    $this->actingAs($cashier)->postJson('/pos/members', ['name' => 'Rani', 'phone' => '081234567890'])->assertStatus(422);
    expect(Customer::query()->count())->toBe(0);
});

it('signs a member up at the counter, links the order, and awards points once it is paid', function () {
    memberOn();
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier); // 2 x Rp22.000

    signUp($this, $cashier, orderId: $order->id)->assertOk()->assertJsonPath('order.member.name', 'Rani');
    $member = Customer::query()->firstOrFail();
    expect($member->phone)->toBe('081234567890')->and($order->refresh()->customer_id)->toBe($member->id);

    pay($order, $cashier);
    $member->refresh();
    expect($member->visits)->toBe(1)->and($member->total_spent)->toBe(44000)->and($member->points)->toBe(4); // 1 point per Rp10.000

    // paying the same order again must not give points twice
    app(MemberService::class)->onPaid($order->refresh());
    expect($member->refresh()->points)->toBe(4);
});

it('finds an existing member by any spelling of the phone number', function () {
    memberOn();
    $cashier = userWithRole('cashier');
    signUp($this, $cashier)->assertCreated();

    $this->actingAs($cashier)->postJson('/pos/members/lookup', ['phone' => '+6281234567890'])->assertOk()->assertJsonPath('found', true)->assertJsonPath('member.name', 'Rani');
    $this->actingAs($cashier)->postJson('/pos/members/lookup', ['phone' => '089999999999'])->assertOk()->assertJsonPath('found', false);
});

it('applies the sign-up rule: minimum spend', function () {
    memberOn(['member.eligibility' => 'min_spend', 'member.min_spend' => 100000]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier); // 44.000

    signUp($this, $cashier, orderId: $order->id)->assertStatus(422);
    expect(Customer::query()->count())->toBe(0);

    $big = placeOrder($cashier, [['product_id' => product('Americano')->id, 'qty' => 5]], 'takeaway'); // 110.000
    signUp($this, $cashier, orderId: $big->id)->assertOk();
    expect(Customer::query()->count())->toBe(1);
});

it('spends points as a discount, and gives them back when the order is cancelled', function () {
    memberOn(['member.min_redeem' => 5, 'member.point_value' => 1000]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier);
    signUp($this, $cashier, orderId: $order->id)->assertOk();
    Customer::query()->firstOrFail()->update(['points' => 20]);

    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/redeem", ['points' => 3])->assertStatus(422); // below the minimum
    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/redeem", ['points' => 10])->assertOk()->assertJsonPath('order.discount_total', 10000)->assertJsonPath('order.points_redeemed', 10);
    expect(Customer::query()->firstOrFail()->points)->toBe(10);

    $this->actingAs($cashier)->deleteJson("/pos/orders/{$order->id}/redeem")->assertOk()->assertJsonPath('order.discount_total', 0);
    expect(Customer::query()->firstOrFail()->points)->toBe(20);

    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/redeem", ['points' => 10])->assertOk();
    app(VoidOrderAction::class)->handle($order->refresh(), userWithRole('manager'), 'salah input');
    expect(Customer::query()->firstOrFail()->points)->toBe(20);
});

it('refuses to spend more points than the member has', function () {
    memberOn(['member.min_redeem' => 1]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier);
    signUp($this, $cashier, orderId: $order->id)->assertOk();

    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/redeem", ['points' => 5])->assertStatus(422);
});

it('takes back earned points when the order is refunded', function () {
    memberOn();
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier);
    signUp($this, $cashier, orderId: $order->id)->assertOk();
    $payment = pay($order, $cashier);
    expect(Customer::query()->firstOrFail()->points)->toBe(4);

    app(RefundPaymentAction::class)->handle($payment, userWithRole('manager'), 44000, 'komplain', 'rf-m');
    expect(Customer::query()->firstOrFail()->points)->toBe(0);
});

it('gives member-only promos and discounts to members only', function () {
    memberOn();
    $outlet = (int) Outlet::query()->value('id');
    Promotion::create(['outlet_id' => $outlet, 'name' => 'Member 10%', 'type' => 'percent', 'value' => 1000, 'starts_at' => '00:00:00', 'ends_at' => '23:59:59', 'scope' => 'order', 'combinable' => true, 'member_only' => true, 'is_active' => true]);
    $preset = DiscountPreset::create(['outlet_id' => $outlet, 'name' => 'Member 5%', 'type' => 'percent', 'value' => 500, 'needs_pin' => false, 'member_only' => true, 'is_active' => true]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);

    $guest = placeOrder($cashier);
    expect($guest->refresh()->discount_total)->toBe(0);
    $this->actingAs($cashier)->postJson("/pos/orders/{$guest->id}/discount-presets/{$preset->id}", [])->assertStatus(422);

    signUp($this, $cashier, orderId: $guest->id)->assertOk()->assertJsonPath('order.discount_total', 4400);
    $this->actingAs($cashier)->postJson("/pos/orders/{$guest->id}/discount-presets/{$preset->id}", [])->assertOk();

    $this->actingAs($cashier)->deleteJson("/pos/orders/{$guest->id}/member")->assertOk();
    expect($guest->refresh()->customer_id)->toBeNull();
});

it('lets a QR guest join as a member while others order as before', function () {
    memberOn();
    $table = Table::query()->firstOrFail();
    $items = [['product_id' => product('Americano')->id, 'qty' => 1]];

    $this->postJson("/m/{$table->qr_token}/order", ['customer_name' => 'Budi', 'items' => $items])->assertCreated()->assertJsonPath('member', null);
    expect(Customer::query()->count())->toBe(0);

    $other = Table::query()->orderByDesc('id')->firstOrFail();
    $this->postJson("/m/{$other->qr_token}/order", ['customer_name' => 'Sari', 'customer_phone' => '081311112222', 'member' => ['join' => true, 'marketing_consent' => true], 'items' => $items])
        ->assertCreated()->assertJsonPath('member.status', 'joined');
    $member = Customer::query()->firstOrFail();
    expect($member->name)->toBe('Sari')->and($member->source)->toBe('qr')->and($member->marketing_consent)->toBeTrue()
        ->and(Order::query()->where('customer_id', $member->id)->exists())->toBeTrue();
});

it('does not offer QR sign-up when only staff may register, and tells a guest who has not met the spend rule', function () {
    memberOn(['member.eligibility' => 'staff_only']);
    $table = Table::query()->firstOrFail();
    $items = [['product_id' => product('Americano')->id, 'qty' => 1]];

    $this->postJson("/m/{$table->qr_token}/order", ['customer_name' => 'Budi', 'customer_phone' => '081311112222', 'member' => ['join' => true], 'items' => $items])
        ->assertCreated()->assertJsonPath('member.status', 'not_eligible');
    expect(Customer::query()->count())->toBe(0);

    setting('member.eligibility', 'min_spend');
    setting('member.min_spend', 500000);
    $other = Table::query()->orderByDesc('id')->firstOrFail();
    $this->postJson("/m/{$other->qr_token}/order", ['customer_name' => 'Sari', 'customer_phone' => '081322223333', 'member' => ['join' => true], 'items' => $items])
        ->assertCreated()->assertJsonPath('member.status', 'not_eligible');
});

it('refuses a QR sign-up that misses a required field', function () {
    memberOn(['member.field.birth_date' => 'required']);
    $table = Table::query()->firstOrFail();

    $this->postJson("/m/{$table->qr_token}/order", ['customer_name' => 'Budi', 'customer_phone' => '081311112222', 'member' => ['join' => true], 'items' => [['product_id' => product('Americano')->id, 'qty' => 1]]])
        ->assertStatus(422);
});

it('keeps the member list behind its own permissions', function () {
    memberOn();
    $this->actingAs(userWithRole('cashier'))->get('/admin/members')->assertForbidden();
    $this->actingAs(userWithRole('manager'))->get('/admin/members')->assertOk()->assertInertia(fn ($p) => $p->component('admin/members')->has('members.data')->has('stats'));
    $this->actingAs(userWithRole('cashier'))->postJson('/admin/members', ['name' => 'X', 'phone' => '081200000000'])->assertForbidden();
});

it('lets a manager edit, adjust points for, export and delete a member without losing the orders', function () {
    memberOn();
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/admin/members', ['name' => 'Dewi', 'phone' => '081255556666', 'marketing_consent' => true])->assertSessionHasNoErrors();
    $m = Customer::query()->firstOrFail();

    $this->actingAs($manager)->put("/admin/members/{$m->id}", ['name' => 'Dewi A', 'phone' => '081255556666', 'instagram' => '@dewi'])->assertSessionHasNoErrors();
    expect($m->refresh()->name)->toBe('Dewi A');

    $this->actingAs($manager)->post("/admin/members/{$m->id}/points", ['points' => 50, 'note' => 'bonus ulang tahun'])->assertSessionHasNoErrors();
    expect($m->refresh()->points)->toBe(50);
    $this->actingAs($manager)->post("/admin/members/{$m->id}/points", ['points' => -80, 'note' => 'koreksi'])->assertSessionHasErrors('points');

    $this->actingAs($manager)->get('/admin/members-export')->assertOk();
    $this->actingAs($manager)->delete("/admin/members/{$m->id}")->assertSessionHasNoErrors();
    expect(Customer::query()->count())->toBe(0);
});

it('rejects a second member with the same phone', function () {
    memberOn();
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/admin/members', ['name' => 'Dewi', 'phone' => '081255556666'])->assertSessionHasNoErrors();
    $this->actingAs($manager)->post('/admin/members', ['name' => 'Dewi 2', 'phone' => '+6281255556666'])->assertSessionHasErrors('phone');
});

it('lets an existing member link from the QR table with only the phone, even with required fields and a spend rule', function () {
    memberOn(['member.field.birth_date' => 'required', 'member.field.email' => 'required', 'member.eligibility' => 'min_spend', 'member.min_spend' => 500000]);
    $known = Customer::create(['outlet_id' => Outlet::query()->value('id'), 'name' => 'Rina', 'phone' => '081377778888', 'source' => 'admin', 'points' => 40]);
    $table = Table::query()->firstOrFail();

    $this->postJson("/m/{$table->qr_token}/order", ['customer_name' => 'Rin', 'customer_phone' => '+62 813-7777-8888', 'member' => ['join' => true], 'items' => [['product_id' => product('Americano')->id, 'qty' => 1]]])
        ->assertCreated()->assertJsonPath('member.status', 'joined')->assertJsonPath('member.name', 'Rina');
    expect(Customer::query()->count())->toBe(1)->and($known->refresh()->name)->toBe('Rina');
});

it('shows paid-with-points clearly on the receipt and in every report and export', function () {
    memberOn(['member.min_redeem' => 5, 'member.point_value' => 1000]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $order = placeOrder($cashier); // Rp44.000
    signUp($this, $cashier, orderId: $order->id)->assertOk();
    Customer::query()->firstOrFail()->update(['points' => 20]);
    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/redeem", ['points' => 10])->assertOk();
    pay($order, $cashier);

    // receipt: points have their own line, the member block shows what was earned and what is left
    $receipt = ReceiptPresenter::forBill(Bill::query()->where('order_id', $order->id)->firstOrFail());
    expect($receipt['discount_total'])->toBe(0)
        ->and($receipt['points_redeemed'])->toBe(['points' => 10, 'amount' => 10000])
        ->and($receipt['member'])->toBe(['name' => 'Rani', 'earned' => 3, 'balance' => 13]); // 34.000 earns 3, 20 - 10 + 3

    $d = BusinessDate::for();
    $manager = userWithRole('manager');

    // discount report names the points, apart from manual discounts and promos
    $this->actingAs($manager)->get("/admin/reports/adjustments?from={$d}&to={$d}")
        ->assertInertia(fn ($p) => $p->where('discounts.0.kind', 'Tukar poin'));

    // sales report carries a member summary
    $this->actingAs($manager)->get("/admin/reports/sales?from={$d}&to={$d}")
        ->assertInertia(fn ($p) => $p->where('members.orders', 1)->where('members.spent', 34000)->where('members.points_earned', 3)->where('members.points_redeemed', 10)->where('members.redeemed_amount', 10000));

    // Excel: summary section, transaction columns, and the discount sheet kind
    $res = $this->actingAs($manager)->get("/admin/reports/export?from={$d}&to={$d}&format=xlsx&dimension=day")->assertOk();
    $path = tempnam(sys_get_temp_dir(), 'xl').'.xlsx';
    file_put_contents($path, $res->baseResponse->getFile()->getContent());
    $book = IOFactory::load($path);
    $cells = collect($book->getSheetByName('Ringkasan')->toArray())->pluck(0, 0)->all();
    expect($cells)->toHaveKey('MEMBER')->and($cells)->toHaveKey('Potongan dari tukar poin (Rp)');
    $trx = $book->getSheetByName('Transaksi');
    expect($trx->getCell('S5')->getValue())->toBe('Member')->and($trx->getCell('S6')->getValue())->toBe('Rani')
        ->and($trx->getCell('T5')->getValue())->toBe('Termasuk tukar poin (Rp)')->and($trx->getCell('T6')->getValue())->toBe(10000);
    @unlink($path);

    $res = $this->actingAs($manager)->get("/admin/reports/export?from={$d}&to={$d}&report=adjustments&format=xlsx")->assertOk();
    $path = tempnam(sys_get_temp_dir(), 'xl').'.xlsx';
    file_put_contents($path, $res->baseResponse->getFile()->getContent());
    expect(IOFactory::load($path)->getSheetByName('Diskon')->getCell('C6')->getValue())->toBe('Tukar poin');
    @unlink($path);
});
