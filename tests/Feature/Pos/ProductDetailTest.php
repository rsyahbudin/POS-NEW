<?php

use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Inventory\Models\RecipeLine;

beforeEach(fn () => setting('inventory.enabled', true));

it('shows one menu item in full: setup, options, recipe cost and sales', function () {
    $item = product('Americano');
    $item->update(['description' => 'Double shot', 'show_in_qr' => false, 'sell_from' => '2020-01-01', 'sell_until' => '2099-12-31']);
    $sambal = ModifierGroup::create(['outlet_id' => $item->outlet_id, 'name' => 'Sambal', 'min_select' => 1, 'max_select' => 1, 'is_required' => true]);
    $matah = $sambal->modifiers()->create(['name' => 'Matah', 'price_delta' => 2000]);
    $item->modifierGroups()->sync([$sambal->id]);
    $beans = Ingredient::create(['outlet_id' => $item->outlet_id, 'name' => 'Biji kopi', 'unit' => 'g', 'stock' => 1000, 'avg_cost' => 100, 'is_active' => true]);
    RecipeLine::create(['product_id' => $item->id, 'ingredient_id' => $beans->id, 'qty' => 18]);

    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder($cashier, [['product_id' => $item->id, 'qty' => 3, 'modifier_ids' => [$matah->id]]], 'takeaway'), $cashier);

    $owner = userWithRole('owner');
    $json = $this->actingAs($owner)->getJson("/admin/products/{$item->id}/detail")->assertOk()->json();

    expect($json['name'])->toBe('Americano')->and($json['description'])->toBe('Double shot')
        ->and($json['show_in_qr'])->toBeFalse()->and($json['on_sale_today'])->toBeTrue()
        ->and($json['option_groups'][0]['name'])->toBe('Sambal')->and($json['option_groups'][0]['options'][0]['price_delta'])->toBe(2000)
        ->and($json['cost']['lines'][0]['ingredient'])->toBe('Biji kopi')->and($json['cost']['base']['cost'])->toBe(1800)
        ->and($json['sales'])->toMatchArray(['qty' => 3, 'direct' => 3, 'bundle' => 0, 'rank' => 1])
        ->and($json['sales']['last_sold'])->not->toBeNull();
});

it('hides cost from people without inventory access, and sales from people without sales reports', function () {
    $item = product('Americano');
    $waiter = userWithRole('waiter');
    $waiter->givePermissionTo('manage-menu');

    $json = $this->actingAs($waiter)->getJson("/admin/products/{$item->id}/detail")->assertOk()->json();
    expect($json['cost'])->toBeNull()->and($json['sales'])->toBeNull()->and($json['name'])->toBe('Americano');
});

it('keeps the detail page for managers of the menu only', function () {
    $item = product('Americano');
    $this->actingAs(userWithRole('waiter'))->getJson("/admin/products/{$item->id}/detail")->assertForbidden();
});
