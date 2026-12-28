<?php

use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Catalog\Models\Product;
use App\Domain\Catalog\Models\Station;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\ItemBuilder;
use App\Domain\Ordering\StockService;
use App\Domain\Printing\Models\Printer;
use App\Domain\Printing\Models\PrintJob;
use App\Domain\Printing\PrintDispatcher;
use App\Domain\Reporting\SalesReports;
use App\Domain\Settings\Models\Outlet;
use App\Http\Presenters\MenuPresenter;
use App\Models\User;
use App\Support\BusinessDate;
use Carbon\CarbonImmutable;
use Spatie\Permission\Models\Role;

function bundlePrinter(): Printer
{
    $outlet = (int) Outlet::query()->value('id');
    $p = Printer::create(['outlet_id' => $outlet, 'name' => 'Ticket '.Printer::query()->count(), 'kind' => 'ticket', 'paper_width' => 58, 'copies' => 1]);
    PrintDispatcher::forgetRouting($outlet);

    return $p;
}

/** A bundle of 1 Americano and 2 Croissant for Rp50.000. */
function makeBundle(): Product
{
    $americano = product('Americano');
    $bundle = Product::create([
        'outlet_id' => $americano->outlet_id, 'category_id' => $americano->category_id, 'station_id' => null,
        'name' => 'Paket Hemat', 'base_price' => 50000, 'is_bundle' => true,
    ]);
    $bundle->bundleItems()->create(['product_id' => $americano->id, 'qty' => 1, 'sort' => 0]);
    $bundle->bundleItems()->create(['product_id' => product('Croissant')->id, 'qty' => 2, 'sort' => 1]);

    return $bundle;
}

it('prices a bundle as one line and prints each menu item on its own printer', function () {
    $bar = bundlePrinter();
    $kitchen = bundlePrinter();
    product('Americano')->printers()->sync([$bar->id]);
    product('Croissant')->printers()->sync([$kitchen->id]);
    $bundle = makeBundle();

    $order = placeOrder(items: [['product_id' => $bundle->id, 'qty' => 2]]);

    expect($order->items)->toHaveCount(1)->and($order->subtotal)->toBe(100000);
    $jobs = PrintJob::query()->where('kind', 'ticket')->get()->keyBy('printer_id');
    expect($jobs)->toHaveCount(2);
    $barLine = $jobs[$bar->id]->payload['items'][0];
    $kitchenLine = $jobs[$kitchen->id]->payload['items'][0];
    expect($jobs[$bar->id]->payload['items'])->toHaveCount(1)
        ->and($barLine['name'])->toBe('Americano')->and($barLine['qty'])->toBe(2)->and($barLine['bundle'])->toBe('Paket Hemat')
        ->and($kitchenLine['name'])->toBe('Croissant')->and($kitchenLine['qty'])->toBe(4);
});

it('counts the portions of the menu items inside a bundle and gives them back on release', function () {
    $bundle = makeBundle();
    $croissant = product('Croissant');
    $before = $croissant->stock_qty;

    $order = placeOrder(items: [['product_id' => $bundle->id, 'qty' => 2]]);
    expect($croissant->fresh()->stock_qty)->toBe($before - 4);

    app(StockService::class)->release($order->items->first()->fresh());
    expect($croissant->fresh()->stock_qty)->toBe($before);
});

it('refuses a bundle when a menu item inside it is short, sold out or not sold', function () {
    $bundle = makeBundle();
    $croissant = product('Croissant');

    $croissant->update(['stock_qty' => 3]);
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 2]]))->toThrow(OrderException::class, 'Stok Croissant tinggal 3');

    $croissant->update(['stock_qty' => null, 'is_available' => false]);
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1]]))->toThrow(OrderException::class, 'sedang habis');

    $croissant->update(['is_available' => true, 'is_active' => false]);
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1]]))->toThrow(OrderException::class, 'tidak dijual');
});

it('lets a role with the bundle permission build bundles and rejects bad contents', function () {
    $owner = userWithRole('owner');
    $americano = product('Americano');
    $body = fn (array $components, array $extra = []) => [
        'name' => 'Paket A', 'category_id' => $americano->category_id, 'base_price' => 45000, 'is_bundle' => true, 'components' => $components,
    ] + $extra;

    $this->actingAs($owner)->post('/admin/products', $body([['product_id' => $americano->id, 'qty' => 2], ['product_id' => product('Croissant')->id, 'qty' => 1]]))->assertSessionHasNoErrors();
    $saved = Product::query()->where('name', 'Paket A')->firstOrFail();
    expect($saved->is_bundle)->toBeTrue()->and($saved->bundleItems)->toHaveCount(2);
    $this->actingAs($owner)->get('/admin/menu')->assertInertia(fn ($p) => $p->where('canBundles', true));

    // empty, duplicated, nested and variant contents are all refused
    $this->actingAs($owner)->post("/admin/products/{$saved->id}", $body([]))->assertSessionHasErrors('components');
    $this->actingAs($owner)->post("/admin/products/{$saved->id}", $body([['product_id' => $americano->id, 'qty' => 1], ['product_id' => $americano->id, 'qty' => 1]]))->assertSessionHasErrors('components');
    $this->actingAs($owner)->post('/admin/products', $body([['product_id' => $saved->id, 'qty' => 1]], ['name' => 'Paket B']))->assertSessionHasErrors('components');
});

it('keeps the chosen variant of a menu item in the bundle and prints it on the ticket', function () {
    $owner = userWithRole('owner');
    $latte = product('Caffe Latte');
    $hot = $latte->variants()->create(['name' => 'Hot', 'price' => 28000, 'sort' => 0]);
    $iced = $latte->variants()->create(['name' => 'Iced', 'price' => 30000, 'sort' => 1]);
    $body = fn (array $components) => ['name' => 'Paket Kopi', 'category_id' => $latte->category_id, 'base_price' => 40000, 'is_bundle' => true, 'components' => $components];

    $other = product('Americano');
    $foreign = $other->variants()->create(['name' => 'Large', 'price' => 25000, 'sort' => 0]);
    $this->actingAs($owner)->post('/admin/products', $body([['product_id' => $latte->id, 'variant_id' => $foreign->id, 'qty' => 1]]))->assertSessionHasErrors('components');

    $this->actingAs($owner)->post('/admin/products', $body([['product_id' => $latte->id, 'variant_id' => $iced->id, 'qty' => 2]]))->assertSessionHasNoErrors();
    $bundle = Product::query()->where('name', 'Paket Kopi')->firstOrFail();
    expect($bundle->bundleItems->first()->variant_id)->toBe($iced->id);

    $printer = bundlePrinter();
    $order = placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1]]);
    $line = PrintJob::query()->where('printer_id', $printer->id)->firstOrFail()->payload['items'][0];
    expect($order->subtotal)->toBe(40000)->and($line['name'])->toBe('Caffe Latte (Iced)')->and($line['qty'])->toBe(2);

    // the variant going sold out stops the bundle
    $iced->update(['is_available' => false]);
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1]], tableId: Table::query()->skip(1)->value('id')))->toThrow(OrderException::class, 'sedang habis');
    unset($hot);
});

it('leaves bundles alone for someone who manages the menu but not bundles', function () {
    $role = Role::findOrCreate('menu-only', 'web');
    $role->givePermissionTo('manage-menu');
    $user = User::factory()->create();
    $user->assignRole($role);
    $americano = product('Americano');

    $this->actingAs($user)->get('/admin/menu')->assertInertia(fn ($p) => $p->where('canBundles', false));
    $this->actingAs($user)->post('/admin/products', [
        'name' => 'Paket X', 'category_id' => $americano->category_id, 'base_price' => 10000, 'is_bundle' => true,
        'components' => [['product_id' => $americano->id, 'qty' => 1]],
    ])->assertSessionHasNoErrors();

    $made = Product::query()->where('name', 'Paket X')->firstOrFail();
    expect($made->is_bundle)->toBeFalse()->and($made->bundleItems)->toHaveCount(0);
});

it('lets the guest choose variant and options inside a bundle, adds paid options to the price and sends each choice to the right ticket', function () {
    $owner = userWithRole('owner');
    $bar = bundlePrinter();
    $kitchen = bundlePrinter();
    $tea = product('Americano');
    $chicken = product('Nasi Goreng');
    $tea->printers()->sync([$bar->id]);
    $chicken->printers()->sync([$kitchen->id]);
    $hot = $tea->variants()->create(['name' => 'Hot', 'price' => 22000, 'sort' => 0]);
    $ice = $tea->variants()->create(['name' => 'Ice', 'price' => 22000, 'sort' => 1]);
    $sweet = ModifierGroup::create(['outlet_id' => $tea->outlet_id, 'name' => 'Manis', 'min_select' => 1, 'max_select' => 1, 'is_required' => true]);
    $sweetYes = $sweet->modifiers()->create(['name' => 'Manis', 'price_delta' => 0]);
    $sweet->modifiers()->create(['name' => 'Tawar', 'price_delta' => 0]);
    $tea->modifierGroups()->sync([$sweet->id]);
    $sambal = ModifierGroup::create(['outlet_id' => $tea->outlet_id, 'name' => 'Sambal', 'min_select' => 0, 'max_select' => 1, 'is_required' => false]);
    $matah = $sambal->modifiers()->create(['name' => 'Matah', 'price_delta' => 2000]);
    $chicken->modifierGroups()->sync([$sambal->id]);

    $this->actingAs($owner)->post('/admin/products', [
        'name' => 'Paket 1', 'category_id' => $tea->category_id, 'base_price' => 30000, 'is_bundle' => true,
        'components' => [
            ['product_id' => $chicken->id, 'qty' => 1, 'ask_modifiers' => true],
            ['product_id' => $tea->id, 'qty' => 1, 'ask_modifiers' => true],
        ],
    ])->assertSessionHasNoErrors();
    $bundle = Product::query()->where('name', 'Paket 1')->firstOrFail();
    $tableId = fn (int $n) => Table::query()->skip($n)->value('id');

    // the menu hands the guest exactly the choices that are open
    $menu = collect(MenuPresenter::categories($bundle->outlet_id))->flatMap(fn ($c) => $c['products'])->firstWhere('id', $bundle->id);
    expect(collect($menu['bundle'])->pluck('name')->all())->toBe(['Nasi Goreng', 'Americano'])
        ->and($menu['bundle'][1]['variants'])->toHaveCount(2)->and($menu['bundle'][1]['modifier_groups'])->toHaveCount(1);

    // missing variant or a required option is refused
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['product_id' => $tea->id, 'modifier_ids' => [$sweetYes->id]]]]]))->toThrow(OrderException::class, 'Pilih varian untuk Americano');
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['product_id' => $tea->id, 'variant_id' => $ice->id]]]], tableId: $tableId(1)))->toThrow(OrderException::class, 'Pilih minimal 1 untuk Manis');
    // an option that belongs to another menu item is refused
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['product_id' => $tea->id, 'variant_id' => $ice->id, 'modifier_ids' => [$sweetYes->id, $matah->id]]]]], tableId: $tableId(2)))->toThrow(OrderException::class, 'tidak valid');

    $order = placeOrder(items: [['product_id' => $bundle->id, 'qty' => 2, 'parts' => [
        ['product_id' => $chicken->id, 'modifier_ids' => [$matah->id]],
        ['product_id' => $tea->id, 'variant_id' => $ice->id, 'modifier_ids' => [$sweetYes->id]],
    ]]], tableId: $tableId(3));

    // Rp30.000 + the Rp2.000 sambal, twice; the choices are on the line the receipt shows
    expect($order->subtotal)->toBe(64000);
    $item = $order->items->first();
    expect(collect($item->modifiers_snapshot)->pluck('name')->all())->toBe(['Matah', 'Ice, Manis']);

    $jobs = PrintJob::query()->where('kind', 'ticket')->get()->keyBy('printer_id');
    expect($jobs[$kitchen->id]->payload['items'][0])->toMatchArray(['name' => 'Nasi Goreng', 'qty' => 2, 'modifiers' => ['Matah']])
        ->and($jobs[$bar->id]->payload['items'][0])->toMatchArray(['name' => 'Americano (Ice)', 'qty' => 2, 'modifiers' => ['Manis']]);
});

it('puts who ordered, from where, the order type, the batch and the item notes on the ticket', function () {
    $printer = bundlePrinter();
    openShiftFor($cashier = userWithRole('cashier'), 0);
    $order = placeOrder($cashier, [['product_id' => product('Americano')->id, 'qty' => 1, 'note' => 'less ice']], 'takeaway', null, ['customer_name' => 'Rani']);

    $payload = PrintJob::query()->where('printer_id', $printer->id)->firstOrFail()->payload;

    expect($payload['customer'])->toBe('Rani')->and($payload['type'])->toBe('TAKE AWAY')->and($payload['source'])->toBe('POS')
        ->and($payload['by'])->toBe($cashier->name)->and($payload['batch'])->toBe(1)
        ->and($payload['items'][0]['note'])->toBe('less ice');
});

it('takes the kitchen or bar screen from the category unless the menu item has its own', function () {
    $bar = Station::query()->first();
    $other = Station::query()->where('id', '!=', $bar->id)->first() ?? Station::create(['outlet_id' => $bar->outlet_id, 'name' => 'Extra', 'is_active' => true]);
    $americano = product('Americano');
    $americano->category->update(['station_id' => $bar->id]);
    $americano->update(['station_id' => null]);

    openShiftFor($cashier = userWithRole('cashier'), 0);
    $order = placeOrder($cashier, [['product_id' => $americano->id, 'qty' => 1]]);
    expect($order->items->first()->station_id)->toBe($bar->id);

    $americano->update(['station_id' => $other->id]);
    $again = placeOrder($cashier, [['product_id' => $americano->id, 'qty' => 1]]);
    expect($again->items->last()->station_id)->toBe($other->id);

    $manager = userWithRole('manager');
    $this->actingAs($manager)->put("/admin/categories/{$americano->category_id}", ['name' => $americano->category->name, 'station_id' => null])->assertRedirect();
    expect($americano->category->fresh()->station_id)->toBeNull();
});

it('reports how often each variant and each option was sold', function () {
    $latte = product('Caffe Latte');
    $variant = $latte->variants()->first();
    $group = $latte->modifierGroups()->with('modifiers')->first();
    $option = $group->modifiers->first();

    openShiftFor($cashier = userWithRole('cashier'), 0);
    $order = placeOrder($cashier, [['product_id' => $latte->id, 'variant_id' => $variant->id, 'qty' => 2, 'modifier_ids' => [$option->id]]], 'takeaway');
    pay($order, $cashier);
    $today = now()->toDateString();

    $variants = app(SalesReports::class)->by('variant', $today, $today);
    expect($variants->first()->orders)->toBe(2)->and($variants->first()->label)->toContain($variant->name);

    $options = app(SalesReports::class)->by('modifier', $today, $today);
    expect($options->first()->label)->toBe("{$group->name}: {$option->name}")->and($options->first()->orders)->toBe(2)->and($options->first()->total)->toBe(2 * $option->price_delta);
});

it('narrows the option and variant reports to one menu item', function () {
    $latte = product('Caffe Latte');
    $other = product('Americano');
    $group = $latte->modifierGroups()->with('modifiers')->first();
    $option = $group->modifiers->first();

    openShiftFor($cashier = userWithRole('cashier'), 0);
    pay(placeOrder($cashier, [['product_id' => $latte->id, 'variant_id' => $latte->variants()->first()->id, 'qty' => 2, 'modifier_ids' => [$option->id]]], 'takeaway'), $cashier);
    pay(placeOrder($cashier, [['product_id' => $other->id, 'qty' => 1]], 'takeaway'), $cashier);
    $today = now()->toDateString();
    $reports = app(SalesReports::class);

    expect($reports->by('modifier', $today, $today, null, $latte->id)->first()->orders)->toBe(2)
        ->and($reports->by('modifier', $today, $today, null, $other->id))->toBeEmpty()
        ->and($reports->by('variant', $today, $today, null, $other->id))->toBeEmpty()
        ->and($reports->by('variant', $today, $today, null, $latte->id))->not->toBeEmpty();

    $owner = userWithRole('owner');
    $this->actingAs($owner)->get("/admin/reports/sales?from={$today}&to={$today}&dimension=modifier&product={$latte->id}")
        ->assertInertia(fn ($p) => $p->where('filters.product', $latte->id)->has('menus')->has('rows', 1));
    $this->actingAs($owner)->get("/admin/reports/sales?from={$today}&to={$today}&dimension=day&product={$latte->id}")
        ->assertInertia(fn ($p) => $p->where('filters.product', null)->where('menus', []));
    $this->actingAs($owner)->get('/admin/reports/sales?dimension=modifier&product=999999')->assertSessionHasErrors('product');
});

it('keeps event menus off the table QR while the cashier can still sell them', function () {
    $event = product('Americano');
    $event->category->update(['show_in_qr' => false]);
    $table = Table::query()->firstOrFail();

    $qrNames = collect(MenuPresenter::categories($event->outlet_id, true))->flatMap(fn ($c) => $c['products'])->pluck('name');
    $posNames = collect(MenuPresenter::categories($event->outlet_id))->flatMap(fn ($c) => $c['products'])->pluck('name');
    expect($qrNames)->not->toContain('Americano')->and($posNames)->toContain('Americano');

    $this->postJson("/m/{$table->qr_token}/order", ['customer_name' => 'Budi', 'items' => [['product_id' => $event->id, 'qty' => 1]]])->assertStatus(422);
    expect(fn () => placeOrder(items: [['product_id' => $event->id, 'qty' => 1]]))->not->toThrow(OrderException::class);

    // a single menu item can be hidden from the QR too, and a switched-off category is gone from both
    $event->category->update(['show_in_qr' => true]);
    $event->update(['show_in_qr' => false]);
    expect(collect(MenuPresenter::categories($event->outlet_id, true))->flatMap(fn ($c) => $c['products'])->pluck('name'))->not->toContain('Americano');
    $event->category->update(['is_active' => false]);
    expect(collect(MenuPresenter::categories($event->outlet_id))->flatMap(fn ($c) => $c['products'])->pluck('name'))->not->toContain('Americano');
    expect(fn () => placeOrder(items: [['product_id' => $event->id, 'qty' => 1]], tableId: Table::query()->skip(1)->value('id')))->toThrow(OrderException::class, 'tidak dijual');
});

it('counts a menu item sold alone and inside bundles as one number, and keeps its option picks inside bundles', function () {
    $tea = product('Americano');
    $chicken = product('Nasi Goreng');
    $sambal = ModifierGroup::create(['outlet_id' => $tea->outlet_id, 'name' => 'Sambal', 'min_select' => 0, 'max_select' => 1, 'is_required' => false]);
    $matah = $sambal->modifiers()->create(['name' => 'Matah', 'price_delta' => 0]);
    $chicken->modifierGroups()->sync([$sambal->id]);
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/products', [
        'name' => 'Paket 1', 'category_id' => $tea->category_id, 'base_price' => 30000, 'is_bundle' => true,
        'components' => [['product_id' => $chicken->id, 'qty' => 1, 'ask_modifiers' => true], ['product_id' => $tea->id, 'qty' => 1, 'ask_modifiers' => false]],
    ])->assertSessionHasNoErrors();
    $bundle = Product::query()->where('name', 'Paket 1')->firstOrFail();

    openShiftFor($cashier = userWithRole('cashier'), 0);
    pay(placeOrder($cashier, [['product_id' => $bundle->id, 'qty' => 3, 'parts' => [['product_id' => $chicken->id, 'modifier_ids' => [$matah->id]], ['product_id' => $tea->id]]]], 'takeaway'), $cashier);
    pay(placeOrder($cashier, [['product_id' => $chicken->id, 'qty' => 2, 'modifier_ids' => [$matah->id]]], 'takeaway'), $cashier);
    $today = now()->toDateString();
    $reports = app(SalesReports::class);

    $row = $reports->by('menu_all', $today, $today)->firstWhere('label', 'Nasi Goreng');
    expect($row->orders)->toBe(5)->and($row->direct)->toBe(2)->and($row->bundle)->toBe(3)
        ->and($reports->by('menu_all', $today, $today)->pluck('label'))->not->toContain('Paket 1');

    $sambalRows = $reports->by('modifier', $today, $today, null, $chicken->id);
    expect($sambalRows->firstWhere('label', 'Sambal: Matah')->orders)->toBe(5);

    $this->actingAs($owner)->get("/admin/reports/sales?from={$today}&to={$today}&dimension=menu_all")->assertOk();
    $this->actingAs($owner)->get("/admin/reports/export?from={$today}&to={$today}&dimension=menu_all&format=pdf")->assertOk();
    $this->actingAs($owner)->get("/admin/reports/export?from={$today}&to={$today}&dimension=modifier&format=xlsx&product={$chicken->id}")->assertOk();
});

it('sells a menu item or a whole category only inside its dates', function () {
    $item = product('Americano');
    $today = CarbonImmutable::parse(BusinessDate::for());
    $names = fn () => collect(MenuPresenter::categories($item->outlet_id))->flatMap(fn ($c) => $c['products'])->pluck('name');
    $placing = fn (int $n) => fn () => placeOrder(items: [['product_id' => $item->id, 'qty' => 1]], tableId: Table::query()->skip($n)->value('id'));

    // not started yet / already over: gone from the menu and refused at the till
    $item->update(['sell_from' => $today->addDays(3)->toDateString()]);
    expect($names())->not->toContain('Americano');
    expect($placing(0))->toThrow(OrderException::class, 'tidak dijual');
    $item->update(['sell_from' => null, 'sell_until' => $today->subDay()->toDateString()]);
    expect($names())->not->toContain('Americano');
    expect($placing(1))->toThrow(OrderException::class, 'tidak dijual');

    // today is inside the window on both ends, and no dates means always
    $item->update(['sell_from' => $today->toDateString(), 'sell_until' => $today->toDateString()]);
    expect($names())->toContain('Americano');
    expect($placing(2))->not->toThrow(OrderException::class);
    $item->update(['sell_from' => null, 'sell_until' => null]);
    expect($names())->toContain('Americano');

    // the same dates work on the category
    $item->category->update(['sell_until' => $today->subDay()->toDateString()]);
    expect($names())->not->toContain('Americano');
    expect($placing(3))->toThrow(OrderException::class, 'tidak dijual');
});

it('saves the sell dates from the menu forms and refuses an end before the start', function () {
    $owner = userWithRole('owner');
    $item = product('Americano');
    $category = $item->category;

    $this->actingAs($owner)->put("/admin/categories/{$category->id}", ['name' => $category->name, 'sell_from' => '2027-01-01', 'sell_until' => '2027-01-31'])->assertSessionHasNoErrors();
    expect($category->fresh()->sell_until->toDateString())->toBe('2027-01-31');
    $this->actingAs($owner)->put("/admin/categories/{$category->id}", ['name' => $category->name, 'sell_from' => '2027-02-01', 'sell_until' => '2027-01-01'])->assertSessionHasErrors('sell_until');

    $this->actingAs($owner)->get('/admin/menu')->assertInertia(fn ($p) => $p->where('categories.0.sell_from', fn ($v) => $v === null || is_string($v)));
});

it('lets a bundle line be open to a whole category: the guest picks one, and a new menu item of it is offered at once', function () {
    $owner = userWithRole('owner');
    $coffee = product('Americano');
    $croissant = product('Croissant');
    expect($croissant->category_id)->not->toBe($coffee->category_id);
    $printer = bundlePrinter();
    $coffee->printers()->sync([$printer->id]);

    $body = ['name' => 'Paket Booking', 'category_id' => $croissant->category_id, 'base_price' => 100000, 'is_bundle' => true, 'show_in_qr' => false,
        'components' => [['category_id' => $coffee->category_id, 'qty' => 1], ['product_id' => $croissant->id, 'qty' => 1]]];
    $this->actingAs($owner)->post('/admin/products', $body)->assertSessionHasNoErrors();
    $bundle = Product::query()->where('name', 'Paket Booking')->firstOrFail();
    $line = $bundle->bundleItems->firstWhere('category_id', $coffee->category_id);
    expect($line->product_id)->toBeNull();

    // a menu item added later, one that is off sale and a sold-out one: the picker follows the category
    $latte = product('Caffe Latte');
    $hidden = Product::create(['outlet_id' => $coffee->outlet_id, 'category_id' => $coffee->category_id, 'name' => 'Kopi Mati', 'base_price' => 1000, 'is_active' => false]);
    $fresh = Product::create(['outlet_id' => $coffee->outlet_id, 'category_id' => $coffee->category_id, 'name' => 'Kopi Baru', 'base_price' => 20000]);
    $menu = collect(MenuPresenter::categories($coffee->outlet_id))->flatMap(fn ($c) => $c['products'])->firstWhere('id', $bundle->id);
    $choices = collect($menu['bundle'])->firstWhere('line_id', $line->id)['category']['items'];
    expect(collect($choices)->pluck('name'))->toContain('Americano', 'Kopi Baru')->not->toContain('Kopi Mati', 'Croissant');
    unset($latte, $hidden);

    // the guest must pick, from that category only
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1]]))->toThrow(OrderException::class, 'Pilih menu dari');
    expect(fn () => placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['line_id' => $line->id, 'product_id' => $croissant->id]]]], tableId: Table::query()->skip(1)->value('id')))->toThrow(OrderException::class, 'bukan dari');

    $order = placeOrder(items: [['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['line_id' => $line->id, 'product_id' => $fresh->id]]]], tableId: Table::query()->skip(2)->value('id'));
    expect($order->subtotal)->toBe(100000);
    $item = $order->items->first();
    expect(collect($item->bundle_snapshot)->pluck('name')->all())->toContain('Kopi Baru', 'Croissant');
    expect(collect($item->modifiers_snapshot)->firstWhere('group', $coffee->category->name)['name'])->toBe('Kopi Baru');
});

it('keeps a category that a bundle uses from being deleted', function () {
    $owner = userWithRole('owner');
    $coffee = product('Americano');
    $empty = Category::create(['outlet_id' => $coffee->outlet_id, 'name' => 'Pilihan']);
    $bundle = Product::create(['outlet_id' => $coffee->outlet_id, 'category_id' => $coffee->category_id, 'name' => 'Paket X', 'base_price' => 1, 'is_bundle' => true]);
    $bundle->bundleItems()->create(['category_id' => $empty->id, 'qty' => 1, 'sort' => 0]);

    $this->actingAs($owner)->delete("/admin/categories/{$empty->id}")->assertSessionHas('error');
    expect(Category::query()->whereKey($empty->id)->exists())->toBeTrue();
});

it('lists menu items of the same position by name, so an imported menu comes out alphabetical', function () {
    $coffee = product('Americano');
    foreach (['Zebra Latte', 'Alpha Latte', 'Mocha Latte'] as $name) {
        Product::create(['outlet_id' => $coffee->outlet_id, 'category_id' => $coffee->category_id, 'name' => $name, 'base_price' => 10000, 'sort' => 7]);
    }
    $names = collect(MenuPresenter::categories($coffee->outlet_id))->firstWhere('id', $coffee->category_id)['products'];
    $sevens = collect($names)->pluck('name')->filter(fn ($n) => str_ends_with($n, ' Latte') && in_array($n, ['Zebra Latte', 'Alpha Latte', 'Mocha Latte'], true))->values()->all();
    expect($sevens)->toBe(['Alpha Latte', 'Mocha Latte', 'Zebra Latte']);
});

it('puts recommended (favorite) menu items first in their category', function () {
    $coffee = product('Americano');
    $pick = Product::create(['outlet_id' => $coffee->outlet_id, 'category_id' => $coffee->category_id, 'name' => 'Zzz Rekomendasi', 'base_price' => 10000, 'is_favorite' => true, 'sort' => 9]);
    $first = collect(MenuPresenter::categories($coffee->outlet_id))->firstWhere('id', $coffee->category_id)['products'][0];
    expect($first['id'])->toBe($pick->id);
});

it('lets the guest pick one of a listed set of menu items', function () {
    $first = Product::query()->where('is_bundle', false)->doesntHave('variants')->firstOrFail();
    [$main, $kopi, $teh, $other] = array_map(fn (string $name) => Product::create([
        'outlet_id' => $first->outlet_id, 'category_id' => $first->category_id, 'name' => $name, 'base_price' => 10000,
    ]), ['Soto', 'Kopiah', 'Teh Manis Uji', 'Lain']);
    $this->actingAs(userWithRole('owner'));
    $save = fn (array $choices) => $this->post('/admin/products', [
        'name' => 'Paket Soto', 'category_id' => $main->category_id, 'base_price' => 30000, 'is_bundle' => 1,
        'components' => [['product_id' => $main->id, 'qty' => 1], ['choice_ids' => $choices, 'qty' => 1]],
    ]);

    $save([$kopi->id])->assertSessionHasErrors('components');
    $save([$kopi->id, $teh->id])->assertSessionHasNoErrors();

    $bundle = Product::query()->where('name', 'Paket Soto')->with('bundleItems')->firstOrFail();
    $line = $bundle->bundleItems->firstWhere('choice_ids', '!=', null);
    $build = fn (int $pick) => app(ItemBuilder::class)->build([['product_id' => $bundle->id, 'qty' => 1, 'parts' => [['line_id' => $line->id, 'product_id' => $pick]]]], $bundle->outlet_id);

    expect($build($teh->id)[0]['bundle_snapshot'])->toHaveCount(2)
        ->and(collect($build($teh->id)[0]['bundle_snapshot'])->pluck('product_id'))->toContain($teh->id)
        ->and(fn () => $build($other->id))->toThrow(OrderException::class);
    $payload = collect(MenuPresenter::categories($bundle->outlet_id))->flatMap(fn ($c) => $c['products'])->firstWhere('id', $bundle->id);
    expect(collect($payload['bundle'])->firstWhere('line_id', $line->id)['category']['items'])->toHaveCount(2);
});
