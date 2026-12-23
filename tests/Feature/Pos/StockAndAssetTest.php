<?php

use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Inventory\InventoryService;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Inventory\Models\Purchase;
use App\Domain\Inventory\Models\StockCount;
use App\Domain\Inventory\Models\StockMovement;
use App\Domain\Inventory\StockCountService;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Settings\Models\Outlet;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

function stockItem(string $name, float $stock, float $cost = 100): Ingredient
{
    return Ingredient::create(['outlet_id' => (int) Outlet::query()->value('id'), 'name' => $name, 'unit' => 'g', 'stock' => $stock, 'avg_cost' => $cost, 'min_stock' => 10]);
}

// ---------------------------------------------------------------- staff stock list and counting

it('shows staff the stock list without costs, and keeps the admin stock pages for managers', function () {
    stockItem('Gula', 5);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->get('/stock')->assertOk()->assertInertia(fn ($p) => $p->component('stock/index')->has('ingredients', 1)->missing('ingredients.0.avg_cost')->where('ingredients.0.low', true)->where('canCount', true));
    $this->actingAs($cashier)->get('/admin/inventory')->assertForbidden();
});

it('hides the system quantity from counting staff, but not from managers', function () {
    stockItem('Gula', 500);
    $this->actingAs(userWithRole('cashier'))->get('/stock/count')->assertInertia(fn ($p) => $p->where('blind', true)->where('ingredients.0.system', null));
    $this->actingAs(userWithRole('manager'))->get('/stock/count')->assertInertia(fn ($p) => $p->where('blind', false)->where('ingredients.0.system', 500));

    setting('inventory.blind_count', false);
    $this->actingAs(userWithRole('cashier'))->get('/stock/count')->assertInertia(fn ($p) => $p->where('ingredients.0.system', 500));
});

it('applies a staff count as a difference only after a manager approves it', function () {
    setting('inventory.count_needs_approval', true);
    $sugar = stockItem('Gula', 100);
    $coffee = stockItem('Kopi', 50);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->post('/stock/count/save', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => 90], ['ingredient_id' => $coffee->id, 'counted' => null]]])->assertSessionHasNoErrors();
    $this->actingAs($cashier)->get('/stock/count')->assertInertia(fn ($p) => $p->where('ingredients.0.counted', fn ($v) => $v === null || (float) $v === 90.0));

    $this->actingAs($cashier)->post('/stock/count/submit', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => 90]], 'note' => 'Senin pagi'])->assertSessionHasNoErrors();
    $count = StockCount::query()->first();
    expect($count->status)->toBe('submitted')->and($sugar->fresh()->stock)->toBe(100.0);

    $sugar->update(['stock' => 95]); // a sale happens before the manager looks
    $this->actingAs(userWithRole('manager'))->post("/admin/inventory/counts/{$count->id}/approve")->assertSessionHasNoErrors();

    expect($count->fresh()->status)->toBe('approved')->and($sugar->fresh()->stock)->toBe(85.0)->and($coffee->fresh()->stock)->toBe(50.0);
    expect(StockMovement::query()->where('type', 'opname')->where('ingredient_id', $sugar->id)->value('qty'))->toBe(-10.0);
});

it('adjusts stock at once when approval is switched off, and not at all when rejected', function () {
    $sugar = stockItem('Gula', 100);
    $cashier = userWithRole('cashier');
    setting('inventory.count_needs_approval', false);

    $this->actingAs($cashier)->post('/stock/count/submit', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => 80]]])->assertSessionHasNoErrors();
    expect($sugar->fresh()->stock)->toBe(80.0)->and(StockCount::query()->first()->status)->toBe('approved');

    setting('inventory.count_needs_approval', true);
    $this->actingAs($cashier)->post('/stock/count/submit', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => 10]]])->assertSessionHasNoErrors();
    $pending = StockCount::query()->where('status', 'submitted')->first();
    $this->actingAs(userWithRole('manager'))->post("/admin/inventory/counts/{$pending->id}/reject", ['reason' => 'hitung ulang'])->assertSessionHasNoErrors();
    expect($pending->fresh()->status)->toBe('rejected')->and($sugar->fresh()->stock)->toBe(80.0);
    $this->actingAs(userWithRole('manager'))->post("/admin/inventory/counts/{$pending->id}/approve")->assertSessionHas('error');
});

it('refuses an empty count and a second submit of the same draft', function () {
    $sugar = stockItem('Gula', 100);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->post('/stock/count/submit', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => null]]])->assertSessionHas('error');
    $draft = app(StockCountService::class)->draftFor($cashier, (int) $sugar->outlet_id);
    app(StockCountService::class)->save($draft, [$sugar->id => 90]);
    app(StockCountService::class)->submit($draft, $cashier);
    expect(fn () => app(StockCountService::class)->save($draft, [$sugar->id => 1]))->toThrow(OrderException::class);
});

it('lists staff counts for the manager to review', function () {
    setting('inventory.count_needs_approval', true);
    $sugar = stockItem('Gula', 100);
    $this->actingAs(userWithRole('waiter'))->post('/stock/count/submit', ['lines' => [['ingredient_id' => $sugar->id, 'counted' => 90]]])->assertSessionHasNoErrors();

    $this->actingAs(userWithRole('manager'))->get('/admin/inventory')->assertInertia(fn ($p) => $p->has('counts', 1)->where('counts.0.status', 'submitted')->where('counts.0.lines.0.diff', -10)->where('counts.0.lines.0.value', -1000));
});

// ---------------------------------------------------------------- assets

it('keeps an equipment register: add, change, log service, and see value and attention counts', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/assets', ['name' => 'Mesin espresso', 'category' => 'Mesin kopi', 'quantity' => 1, 'purchase_price' => 15000000, 'purchased_on' => now()->subYear()->toDateString(), 'condition' => 'good', 'location' => 'Bar'])->assertSessionHasNoErrors();
    $this->actingAs($manager)->post('/assets', ['name' => 'Grinder', 'category' => 'Grinder', 'quantity' => 2, 'purchase_price' => 2000000, 'condition' => 'good'])->assertSessionHasNoErrors();
    $this->actingAs($manager)->post('/assets', ['name' => 'Kulkas lama', 'category' => 'Kulkas & freezer', 'quantity' => 1, 'purchase_price' => 3000000, 'condition' => 'retired'])->assertSessionHasNoErrors();
    $machine = Asset::query()->where('name', 'Mesin espresso')->first();
    expect($machine->code)->toBe('AST-0001');

    $this->actingAs($manager)->post("/assets/{$machine->id}/logs", ['type' => 'repair', 'happened_on' => '2026-10-20', 'cost' => 350000, 'note' => 'Ganti seal', 'condition' => 'needs_service'])->assertSessionHasNoErrors();
    $this->actingAs($manager)->post("/assets/{$machine->id}/logs", ['type' => 'move', 'happened_on' => '2026-10-21', 'location' => 'Gudang'])->assertSessionHasNoErrors();
    expect($machine->fresh()->condition)->toBe('needs_service')->and($machine->fresh()->location)->toBe('Gudang')->and($machine->logs()->count())->toBe(2);

    // Mesin kopi = 5 thn; 1 tahun → akum 20% dari 15jt = 3jt → nilai buku 12jt. Grinder tanpa tgl beli = penuh.
    $this->actingAs($manager)->get('/assets')->assertInertia(fn ($p) => $p
        ->component('assets/index')
        ->where('summary.items', 3)
        ->where('summary.value', 15000000 + 4000000)
        ->where('summary.book_value', 12000000 + 4000000)
        ->where('summary.attention', 1)
        ->where('can.manage', true)
        ->has('assets', 3)
        ->where('assets.0.useful_life_years', 5)
        ->where('assets.0.useful_life_label', '5 tahun · 20%/tahun')
        ->has('categoryDefaults')
        ->has('defaultLife'));

    $this->actingAs($manager)->put('/assets/category-lives', [
        'default_life_amount' => 5,
        'default_life_unit' => 'year',
        'default_rate_mode' => 'percent',
        'default_rate_amount' => 20,
        'categories' => [
            ['name' => 'Mesin kopi', 'life_amount' => 24, 'life_unit' => 'month', 'rate_mode' => 'percent', 'rate_amount' => 5],
            ['name' => 'Grinder', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'nominal', 'rate_amount' => 400_000],
            ['name' => 'Kulkas & freezer', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
        ],
    ])->assertSessionHasNoErrors();
    $this->actingAs($manager)->get('/assets')->assertInertia(fn ($p) => $p
        ->where('defaultLife.life_amount', 5)
        ->where('defaultLife.rate_mode', 'percent')
        ->where('assets', fn ($rows) => collect($rows)->contains(fn ($a) => $a['name'] === 'Mesin espresso' && $a['useful_life_label'] === '24 bulan · 5%/bulan' && $a['useful_life_months'] === 24)
            && collect($rows)->contains(fn ($a) => $a['name'] === 'Grinder' && $a['useful_life_label'] === '5 tahun · Rp 400.000/tahun')));

    $this->actingAs($manager)->put("/assets/{$machine->id}", ['name' => 'Mesin espresso 2 group', 'category' => 'Mesin kopi', 'quantity' => 1, 'condition' => 'good'])->assertSessionHasNoErrors();
    expect($machine->fresh()->name)->toBe('Mesin espresso 2 group');
    $this->actingAs($manager)->get('/assets/export?format=xlsx')->assertOk();
    $this->actingAs($manager)->get('/assets/export?format=pdf')->assertOk();
    $this->actingAs($manager)->delete("/assets/{$machine->id}")->assertSessionHasNoErrors();
    expect(Asset::query()->count())->toBe(2);
});

it('lets staff look at the equipment list but not change it', function () {
    $asset = Asset::create(['outlet_id' => (int) Outlet::query()->value('id'), 'code' => 'AST-0001', 'name' => 'Blender', 'quantity' => 1, 'condition' => 'good']);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->get('/assets')->assertOk()->assertInertia(fn ($p) => $p->where('can.manage', false));
    $this->actingAs($cashier)->post('/assets', ['name' => 'X', 'quantity' => 1, 'condition' => 'good'])->assertForbidden();
    $this->actingAs($cashier)->delete("/assets/{$asset->id}")->assertForbidden();
    $this->actingAs($cashier)->post("/assets/{$asset->id}/logs", ['type' => 'note', 'happened_on' => '2026-10-20'])->assertForbidden();
});

it('auto-assigns asset codes, accepts new categories, and rejects unknown conditions', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/assets', ['name' => 'A', 'category' => 'Mesin kopi', 'quantity' => 1, 'condition' => 'good'])->assertSessionHasNoErrors();
    expect(Asset::query()->where('name', 'A')->value('code'))->toBe('AST-0001');
    $this->actingAs($manager)->post('/assets', ['name' => 'B', 'category' => 'Alat barista', 'quantity' => 1, 'condition' => 'good'])->assertSessionHasNoErrors();
    expect(AssetDepreciation::categoryNames())->toContain('Alat barista');
    $this->actingAs($manager)->post('/assets', ['name' => 'C', 'category' => 'Mesin kopi', 'quantity' => 1, 'condition' => 'weird'])->assertSessionHasErrors('condition');
});

// ---------------------------------------------------------------- staff shopping

function shopper(): User
{
    $role = Role::findByName('cashier');
    $role->givePermissionTo('record-purchase');
    app(PermissionRegistrar::class)->forgetCachedPermissions();

    return userWithRole('cashier');
}

it('lets a shopping employee record purchases and applies stock and cost immediately', function () {
    $beans = stockItem('Biji kopi', 1000, 50);
    $shopper = shopper();
    $payload = ['purchased_on' => '2026-10-21', 'supplier' => 'Pasar', 'items' => [['ingredient_id' => $beans->id, 'qty' => 1000, 'unit_cost' => 70]]];

    $this->actingAs($shopper)->post('/stock/purchase', $payload)->assertSessionHasNoErrors();
    $purchase = Purchase::query()->first();
    expect($purchase->status)->toBe('approved')->and($purchase->total)->toBe(70000)
        ->and($beans->fresh()->stock)->toBe(2000.0)->and($beans->fresh()->avg_cost)->toBe(60.0);
    expect(StockMovement::query()->where('type', 'purchase')->count())->toBe(1);
});

it('still lets a manager reject a leftover pending purchase without touching stock', function () {
    $beans = stockItem('Biji kopi', 1000, 50);
    $purchase = Purchase::create([
        'outlet_id' => $beans->outlet_id, 'purchased_on' => '2026-10-21', 'user_id' => shopper()->id, 'status' => 'pending', 'total' => 0,
    ]);
    $purchase->items()->create(['ingredient_id' => $beans->id, 'qty' => 5, 'unit_cost' => 99999, 'total' => 499995]);

    $this->actingAs(userWithRole('manager'))->post("/admin/inventory/purchases/{$purchase->id}/reject", ['reason' => 'harga tidak wajar'])->assertSessionHasNoErrors();
    expect($purchase->fresh()->status)->toBe('rejected')->and($beans->fresh()->stock)->toBe(1000.0)->and($beans->fresh()->avg_cost)->toBe(50.0);
});

it('applies staff and manager shopping at once', function () {
    $beans = stockItem('Biji kopi', 0, 0);
    $this->actingAs(shopper())->post('/stock/purchase', ['purchased_on' => '2026-10-21', 'items' => [['ingredient_id' => $beans->id, 'qty' => 10, 'unit_cost' => 5]]])->assertSessionHasNoErrors();
    expect($beans->fresh()->stock)->toBe(10.0);

    $this->actingAs(userWithRole('manager'))->post('/stock/purchase', ['purchased_on' => '2026-10-21', 'items' => [['ingredient_id' => $beans->id, 'qty' => 10, 'unit_cost' => 5]]])->assertSessionHasNoErrors();
    expect($beans->fresh()->stock)->toBe(20.0);
});

it('does not let anyone approve their own stock count, except the owner', function () {
    $beans = stockItem('Biji kopi', 100, 10);
    $user = shopper();
    $user->givePermissionTo('manage-inventory');

    $purchase = Purchase::create([
        'outlet_id' => $beans->outlet_id, 'purchased_on' => '2026-10-21', 'user_id' => $user->id, 'status' => 'pending', 'total' => 50,
    ]);
    $purchase->items()->create(['ingredient_id' => $beans->id, 'qty' => 5, 'unit_cost' => 10, 'total' => 50]);
    expect(fn () => app(InventoryService::class)->approvePurchase($purchase, $user))->toThrow(OrderException::class, 'orang lain');
    app(InventoryService::class)->approvePurchase($purchase, userWithRole('owner'));

    $count = StockCount::create(['outlet_id' => $beans->outlet_id, 'user_id' => $user->id, 'status' => 'submitted']);
    $count->lines()->create(['ingredient_id' => $beans->id, 'counted' => 90, 'system_qty' => 100]);
    expect(fn () => app(StockCountService::class)->approve($count, $user))->toThrow(OrderException::class, 'orang lain');
    expect(fn () => app(StockCountService::class)->reject($count, $user, 'x'))->toThrow(OrderException::class);
});

it('keeps costs and the shopping screen away from staff without the permission', function () {
    $waiter = userWithRole('waiter');
    $this->actingAs($waiter)->get('/stock/purchase')->assertForbidden();
    $this->actingAs($waiter)->post('/stock/purchase', ['purchased_on' => '2026-10-21', 'items' => []])->assertForbidden();
    $this->actingAs(shopper())->get('/stock/purchase')->assertOk()->assertInertia(fn ($p) => $p->component('stock/purchase')->where('needsApproval', false)->missing('ingredients.0.avg_cost'));
    $this->actingAs(shopper())->get('/admin/inventory')->assertForbidden();
});

it('lets shopping staff import a purchase list but not create ingredients through it', function () {
    $gula = stockItem('Gula', 10, 5);
    $shopper = shopper();
    $file = sheetFile([['Bahan *', 'Satuan', 'Jumlah *', 'Total harga *', 'Pemasok'], ['Gula', 'g', '1.000', '15.000', 'Toko A'], ['Teh', 'g', '10', '20', '']]);

    $preview = previewOf($this, 'purchase', $file, $shopper)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['ok' => 1, 'error' => 1]);
    $this->actingAs($shopper)->postJson('/import/purchase/apply', ['rows' => $preview['payload'], 'extra' => ['purchased_on' => '2026-10-21']])->assertOk()->assertJsonPath('message', fn ($m) => str_contains($m, 'Pembelian dicatat'));
    $purchase = Purchase::query()->first();
    expect($purchase->status)->toBe('approved')->and($purchase->total)->toBe(15000)
        ->and($gula->fresh()->stock)->toBe(1010.0)
        ->and(Ingredient::query()->where('name', 'Teh')->exists())->toBeFalse();
    $this->actingAs(userWithRole('waiter'))->get('/import/purchase/template')->assertForbidden();
});

it('adds an ingredient from a purchase or recipe form and hands it straight back, for managers only', function () {
    $manager = userWithRole('manager');
    $body = ['name' => 'Ayam', 'unit' => 'g', 'stock' => 1400, 'unit_cost' => 50, 'packs' => [['name' => 'ekor', 'factor' => 700]]];

    $res = $this->actingAs($manager)->postJson('/admin/inventory/ingredients/quick', $body)->assertCreated();
    expect($res->json('ingredient.name'))->toBe('Ayam')->and($res->json('ingredient.unit'))->toBe('g')
        ->and(collect($res->json('ingredient.choices'))->pluck('name')->all())->toContain('ekor');
    $ayam = Ingredient::query()->where('name', 'Ayam')->firstOrFail();
    expect($ayam->stock)->toBe(1400.0)->and($ayam->avg_cost)->toBe(50.0);

    $this->actingAs($manager)->postJson('/admin/inventory/ingredients/quick', $body)->assertStatus(422);        // the name is taken
    $this->actingAs(userWithRole('cashier'))->postJson('/admin/inventory/ingredients/quick', ['name' => 'Gula', 'unit' => 'g'])->assertForbidden();

    $this->actingAs($manager)->get('/stock/purchase')->assertInertia(fn ($p) => $p->where('canCreateIngredient', true));
});

it('shows shoppers the last price and the last purchase, and prefills the low ingredients', function () {
    $beans = stockItem('Biji kopi', 5, 50);
    $beans->update(['min_stock' => 100]);
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/stock/purchase', ['purchased_on' => '2026-10-21', 'supplier' => 'Pasar', 'items' => [['ingredient_id' => $beans->id, 'qty' => 10, 'unit_cost' => 70]]])->assertSessionHasNoErrors();

    $this->actingAs($manager)->get('/stock/purchase?menipis=1')->assertInertia(fn ($p) => $p->where('lastPrices.'.$beans->id, 70)->where('lastPurchase.items.0.ingredient_id', $beans->id)->where('lowIds', [$beans->id]));
    $this->actingAs($manager)->get('/stock/purchase')->assertInertia(fn ($p) => $p->where('lowIds', []));
});

it('pays a purchase from the drawer: one cash-out in the open shift, no second journal, and only with the permission and a shift', function () {
    $beans = stockItem('Biji kopi', 0, 50);
    $shopper = shopper();
    $body = ['purchased_on' => '2026-10-21', 'paid_from' => 'drawer', 'items' => [['ingredient_id' => $beans->id, 'qty' => 10, 'unit_cost' => 100]]];

    $this->actingAs($shopper)->post('/stock/purchase', $body)->assertSessionHasErrors('paid_from');   // no permission yet
    Role::findByName('cashier')->givePermissionTo('pay-purchase-from-drawer');
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $this->actingAs($shopper)->post('/stock/purchase', $body)->assertSessionHasErrors('paid_from');   // no open shift
    expect(Purchase::query()->count())->toBe(0);

    $shift = openShiftFor($shopper);
    $this->actingAs($shopper)->post('/stock/purchase', $body)->assertSessionHasNoErrors();
    $purchase = Purchase::query()->firstOrFail();
    $move = $shift->movements()->firstOrFail();
    expect($purchase->paid_from)->toBe('drawer')->and($purchase->cash_movement_id)->toBe($move->id)->and($move->direction)->toBe('out')->and($move->amount)->toBe(1000)->and($purchase->status)->toBe('approved');
    expect($beans->fresh()->stock)->toBe(10.0)->and($shift->movements()->count())->toBe(1);
});

it('keeps the receipt photo and the own-money note on a purchase, and autosaving a count stays quiet', function () {
    Storage::fake('receipts');
    $beans = stockItem('Biji kopi', 0, 50);
    $shopper = shopper();
    $this->actingAs($shopper)->post('/stock/purchase', [
        'purchased_on' => '2026-10-21', 'paid_from' => 'own', 'receipt' => UploadedFile::fake()->image('nota.jpg', 600, 400),
        'items' => [['ingredient_id' => $beans->id, 'qty' => 2, 'unit_cost' => 100]],
    ])->assertSessionHasNoErrors();
    $purchase = Purchase::query()->firstOrFail();
    expect($purchase->paid_from)->toBe('own')->and($purchase->receipt_path)->not->toBeNull()->and($purchase->cash_movement_id)->toBeNull();

    $this->actingAs($shopper)->post('/stock/count/save', ['lines' => [['ingredient_id' => $beans->id, 'counted' => 3]], 'auto' => true])->assertSessionMissing('success');
    $this->actingAs($shopper)->post('/stock/count/save', ['lines' => [['ingredient_id' => $beans->id, 'counted' => 3]]])->assertSessionHas('success');
});

it('shows the stock value and last count date to managers only', function () {
    $beans = stockItem('Biji kopi', 10, 50);
    $this->actingAs(userWithRole('manager'))->get('/stock')->assertInertia(fn ($p) => $p->where('showValue', true)->where('ingredients.0.value', 500)->where('ingredients.0.counted_at', null));
    $this->actingAs(userWithRole('cashier'))->get('/stock')->assertInertia(fn ($p) => $p->where('showValue', false)->where('ingredients.0.value', null));
});

it('lets the cashier record a purchase and pay it from the drawer out of the box', function () {
    $beans = stockItem('Biji kopi', 0, 50);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier);

    $this->actingAs($cashier)->post('/stock/purchase', ['purchased_on' => '2026-10-21', 'paid_from' => 'drawer', 'items' => [['ingredient_id' => $beans->id, 'qty' => 10, 'unit_cost' => 100]]])->assertSessionHasNoErrors();

    expect(Purchase::query()->count())->toBe(1)->and(Purchase::query()->first()->cash_movement_id)->not->toBeNull();
});
