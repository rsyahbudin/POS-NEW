<?php

use App\Domain\Payment\Actions\SplitBillAction;
use App\Domain\Pricing\Actions\RecalculateOrderAction;
use App\Domain\Pricing\PriceCalculator;

beforeEach(function () {
    enableTax();
    openShiftFor(userWithRole('cashier'), 0);
});

function takeaway(array $items)
{
    return placeOrder(userWithRole('cashier'), $items, 'takeaway');
}

it('charges no tax or service on a tax-exempt menu item', function () {
    $event = product('Nasi Goreng');
    $event->update(['tax_exempt' => true]);

    $order = takeaway([['product_id' => $event->id, 'qty' => 1]]);

    expect($order->subtotal)->toBe(38000)->and($order->charge_total)->toBe(0)->and($order->grand_total)->toBe(38000)
        ->and($order->items->first()->tax_exempt)->toBeTrue();
    pay($order);
    assertJournalsBalanced();
});

it('taxes only the regular part of a mixed order', function () {
    $regularOnly = takeaway([['product_id' => product('Americano')->id, 'qty' => 2]]);
    $event = product('Nasi Goreng');
    $event->update(['tax_exempt' => true]);

    $mixed = takeaway([['product_id' => product('Americano')->id, 'qty' => 2], ['product_id' => $event->id, 'qty' => 1]]);

    expect($regularOnly->charge_total)->toBeGreaterThan(0)
        ->and($mixed->charge_total)->toBe($regularOnly->charge_total)
        ->and($mixed->subtotal)->toBe(44000 + 38000);
    pay($mixed);
    assertJournalsBalanced();
});

it('exempts a whole category and keeps the exemption on orders already placed', function () {
    $item = product('Nasi Goreng');
    $item->category->update(['tax_exempt' => true]);
    $order = takeaway([['product_id' => $item->id, 'qty' => 1]]);
    expect($order->charge_total)->toBe(0);

    // the menu changes afterwards: the order line keeps what it was sold as
    $item->category->update(['tax_exempt' => false]);
    app(RecalculateOrderAction::class)->handle($order->fresh());
    expect($order->fresh()->charge_total)->toBe(0)->and($order->fresh()->grand_total)->toBe(38000);

    // and a new order after the change is taxed
    expect(takeaway([['product_id' => $item->id, 'qty' => 1]])->charge_total)->toBeGreaterThan(0);
});

it('shares an order discount between the taxable and the exempt part', function () {
    $rule = ['key' => 1, 'name' => 'PB1', 'kind' => 'tax', 'rate_bp' => 1000, 'sequence' => 1, 'base' => 'after_discount', 'is_inclusive' => false];
    $calc = app(PriceCalculator::class);

    // 100.000 of which 40.000 exempt, Rp10.000 off the order: 90.000 net, 60% of it taxable = 54.000, tax 5.400
    $r = $calc->calculate(100000, 0, [['type' => 'fixed', 'value' => 10000]], [$rule], 0, 40000, 0);
    expect($r->chargeTotal)->toBe(5400)->and($r->grandTotal)->toBe(95400);

    // an item discount on an exempt item lowers only the exempt part
    $r = $calc->calculate(100000, 10000, [], [$rule], 0, 40000, 10000);
    expect($r->chargeTotal)->toBe(6000)->and($r->grandTotal)->toBe(96000);

    // nothing exempt = the old result; everything exempt = no charges
    expect($calc->calculate(100000, 0, [], [$rule])->chargeTotal)->toBe(10000)
        ->and($calc->calculate(100000, 0, [], [$rule], 0, 100000, 0)->chargeTotal)->toBe(0);
});

it('prices split bills by their own items', function () {
    $event = product('Nasi Goreng');
    $event->update(['tax_exempt' => true]);
    $order = takeaway([['product_id' => product('Americano')->id, 'qty' => 1], ['product_id' => $event->id, 'qty' => 1]]);
    [$regular, $exempt] = $order->items->sortBy('product_id')->pluck('id')->all();
    if ($order->items->firstWhere('id', $regular)->tax_exempt) {
        [$regular, $exempt] = [$exempt, $regular];
    }

    $bills = app(SplitBillAction::class)->handle($order, 'item', ['parts' => [
        ['label' => 'Biasa', 'items' => [['order_item_id' => $regular, 'qty' => 1]]],
        ['label' => 'Event', 'items' => [['order_item_id' => $exempt, 'qty' => 1]]],
    ]], userWithRole('cashier'));

    expect($bills[0]->charge_total)->toBeGreaterThan(0)->and($bills[1]->charge_total)->toBe(0)->and($bills[1]->grand_total)->toBe(38000)
        ->and($order->fresh()->charge_total)->toBe($bills[0]->charge_total);
});

it('saves the tax-exempt switch from the menu forms', function () {
    $owner = userWithRole('owner');
    $item = product('Americano');

    $this->actingAs($owner)->put("/admin/categories/{$item->category_id}", ['name' => $item->category->name, 'tax_exempt' => true])->assertSessionHasNoErrors();
    expect($item->category->fresh()->tax_exempt)->toBeTrue();

    $this->actingAs($owner)->get('/admin/menu')->assertInertia(fn ($p) => $p->where('categories.0.tax_exempt', fn ($v) => is_bool($v)));
    $this->actingAs($owner)->getJson("/admin/products/{$item->id}/detail")->assertOk()->assertJsonPath('tax_exempt', true);
});

it('quotes the cart total with tax before the order is sent, matching the real order', function () {
    $cashier = userWithRole('cashier');
    $americano = product('Americano');
    $event = product('Nasi Goreng');
    $event->update(['tax_exempt' => true]);
    $items = [['product_id' => $americano->id, 'qty' => 2], ['product_id' => $event->id, 'qty' => 1]];

    $quote = $this->actingAs($cashier)->postJson('/pos/orders/quote', ['type' => 'takeaway', 'items' => $items])
        ->assertOk()->json('quote');
    $real = takeaway($items);

    expect($quote['subtotal'])->toBe($real->subtotal)
        ->and($quote['grand_total'])->toBe($real->grand_total)
        ->and(collect($quote['charges'])->sum('amount'))->toBeGreaterThan(0)
        ->and($quote['grand_total'])->toBeGreaterThan($quote['subtotal']);
});

it('includes the open order when quoting an add-on round', function () {
    $cashier = userWithRole('cashier');
    $first = takeaway([['product_id' => product('Americano')->id, 'qty' => 1]]);

    $quote = $this->actingAs($cashier)->postJson('/pos/orders/quote', [
        'type' => 'takeaway', 'order_id' => $first->id, 'items' => [['product_id' => product('Americano')->id, 'qty' => 1]],
    ])->assertOk()->json('quote');

    expect($quote['subtotal'])->toBe($first->subtotal * 2);
});
