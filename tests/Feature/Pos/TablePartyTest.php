<?php

use App\Domain\Floor\Actions\GroupTablesAction;
use App\Domain\Floor\Enums\TableStatus;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Actions\MergeOrdersAction;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Exceptions\OrderException;

it('lets a waiter group empty tables before any bill exists', function () {
    $tables = Table::query()->orderBy('id')->take(3)->get();
    expect($tables)->toHaveCount(3);

    $waiter = userWithRole('waiter');
    $this->actingAs($waiter)
        ->postJson('/pos/tables/group', ['table_ids' => $tables->pluck('id')->all()])
        ->assertOk()
        ->assertJsonPath('message', fn ($m) => str_contains($m, 'digabung'));

    $fresh = $tables->map->fresh();
    expect($fresh[0]->group_id)->not->toBeNull()
        ->and($fresh[0]->group_id)->toBe($fresh[1]->group_id)
        ->and($fresh[0]->group_id)->toBe($fresh[2]->group_id)
        ->and($fresh[0]->status)->toBe(TableStatus::Empty)
        ->and($fresh[1]->status)->toBe(TableStatus::Empty)
        ->and($fresh[2]->status)->toBe(TableStatus::Empty);

    $order = placeOrder(user: $waiter, tableId: $tables[0]->id);
    expect($tables[0]->fresh()->status)->toBe(TableStatus::Occupied)
        ->and($tables[1]->fresh()->status)->toBe(TableStatus::Occupied)
        ->and($tables[1]->fresh()->group_id)->toBe($tables[0]->fresh()->group_id);

    // Ordering on the mate reuses the same open bill.
    $again = placeOrder(
        user: $waiter,
        tableId: $tables[1]->id,
        items: [['product_id' => product('Nasi Goreng')->id, 'qty' => 1]],
    );
    expect($again->id)->toBe($order->id)
        ->and($again->fresh()->subtotal)->toBe(44000 + 38000);
});

it('dissolves the party after the shared bill is paid', function () {
    $tables = Table::query()->orderBy('id')->take(2)->get();
    app(GroupTablesAction::class)->handle(
        $tables->pluck('id')->all(),
        userWithRole('waiter'),
        (int) $tables[0]->outlet_id,
    );

    $order = placeOrder(tableId: $tables[0]->id);
    openShiftFor(userWithRole('cashier'));
    pay($order);

    expect($tables[0]->fresh()->group_id)->toBeNull()
        ->and($tables[1]->fresh()->group_id)->toBeNull()
        ->and($tables[0]->fresh()->status)->toBe(TableStatus::Empty)
        ->and($tables[1]->fresh()->status)->toBe(TableStatus::Empty);
});

it('refuses to party-link two tables that already have separate open bills', function () {
    $tables = Table::query()->orderBy('id')->take(2)->get();
    placeOrder(tableId: $tables[0]->id);
    placeOrder(tableId: $tables[1]->id, items: [['product_id' => product('Nasi Goreng')->id, 'qty' => 1]]);

    expect(fn () => app(GroupTablesAction::class)->handle(
        $tables->pluck('id')->all(),
        userWithRole('cashier'),
        (int) $tables[0]->outlet_id,
    ))->toThrow(OrderException::class, 'bill terpisah');
});

it('ungroups one table from a party and clears a two-table party', function () {
    $tables = Table::query()->orderBy('id')->take(2)->get();
    app(GroupTablesAction::class)->handle(
        $tables->pluck('id')->all(),
        userWithRole('waiter'),
        (int) $tables[0]->outlet_id,
    );

    $this->actingAs(userWithRole('waiter'))
        ->postJson("/pos/tables/{$tables[0]->id}/ungroup")
        ->assertOk();

    expect($tables[0]->fresh()->group_id)->toBeNull()
        ->and($tables[1]->fresh()->group_id)->toBeNull();
});

it('keeps merged bill tables linked as a party until paid', function () {
    $tables = Table::query()->orderBy('id')->take(3)->get();
    $a = placeOrder(tableId: $tables[0]->id);
    $b = placeOrder(tableId: $tables[1]->id, items: [['product_id' => product('Nasi Goreng')->id, 'qty' => 1]]);

    app(MergeOrdersAction::class)->handle($b, $a->fresh(), userWithRole('cashier'));

    expect($a->fresh()->subtotal)->toBe(44000 + 38000)
        ->and($b->fresh()->status)->toBe(OrderStatus::Cancelled)
        ->and($tables[0]->fresh()->group_id)->toBe($tables[1]->fresh()->group_id)
        ->and($tables[0]->fresh()->status)->toBe(TableStatus::Occupied)
        ->and($tables[1]->fresh()->status)->toBe(TableStatus::Occupied);
});
