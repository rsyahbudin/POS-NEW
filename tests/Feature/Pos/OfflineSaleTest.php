<?php

use App\Domain\Ordering\Models\Order;

function offlineSale(string $uuid = 'sale-0001', int $tendered = 50000): array
{
    return ['uuid' => $uuid, 'offline_at' => now()->subMinutes(20)->toIso8601String(), 'customer_name' => 'Doni', 'tendered' => $tendered, 'total' => 22000,
        'items' => [['product_id' => product('Americano')->id, 'qty' => 1]]];
}

it('is off until the setting is on', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);
    $this->actingAs($cashier)->postJson('/pos/offline-sales', ['sales' => [offlineSale()]])->assertNotFound();
});

it('replays an offline cash sale as a paid takeaway order, once', function () {
    setting('offline.enabled', true);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);

    $res = $this->actingAs($cashier)->postJson('/pos/offline-sales', ['sales' => [offlineSale()]])->assertOk();
    $res->assertJsonPath('results.0.ok', true)->assertJsonPath('results.0.duplicate', false);
    $order = Order::query()->where('offline_uuid', 'sale-0001')->firstOrFail();
    expect($order->status->value)->toBe('paid')->and($order->type->value)->toBe('takeaway')->and($order->customer_name)->toBe('Doni')
        ->and($order->offline_at)->not->toBeNull();

    // the same sale sent again (flaky connection) never doubles the money
    $this->actingAs($cashier)->postJson('/pos/offline-sales', ['sales' => [offlineSale()]])->assertOk()->assertJsonPath('results.0.duplicate', true);
    expect(Order::query()->where('offline_uuid', 'sale-0001')->count())->toBe(1);
});

it('keeps a sale queued with a clear message when no shift is open, and does not block the next one', function () {
    setting('offline.enabled', true);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->postJson('/pos/offline-sales', ['sales' => [offlineSale('a-1'), offlineSale('a-2')]])->assertOk()
        ->assertJsonPath('results.0.ok', false)->assertJsonPath('results.1.ok', false);
    expect(Order::query()->whereNotNull('offline_uuid')->count())->toBe(0);
});

it('needs the sell-offline permission', function () {
    setting('offline.enabled', true);
    $waiter = userWithRole('waiter');
    $this->actingAs($waiter)->postJson('/pos/offline-sales', ['sales' => [offlineSale()]])->assertForbidden();
});
