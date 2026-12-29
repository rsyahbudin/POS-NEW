<?php

use App\Domain\Catalog\Models\Station;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Actions\ConfirmRoundAction;
use App\Domain\Ordering\Actions\SubmitQrOrderAction;
use App\Domain\Ordering\Actions\VoidItemAction;
use App\Domain\Ordering\Actions\VoidOrderAction;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Printing\Models\Printer;
use App\Domain\Printing\Models\PrintJob;
use App\Domain\Printing\PrintDispatcher;
use App\Domain\Reporting\KitchenReports;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Shift\Models\Shift;
use App\Domain\Shift\ShiftCash;
use App\Models\User;
use App\Support\BusinessDate;
use App\Support\RealtimeConfig;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

// ---------------------------------------------------------------- realtime config

it('hands the browser its WebSocket settings at runtime, derived from the page host', function () {
    config(['broadcasting.default' => 'reverb', 'reverb.apps.apps.0.key' => 'abc123']);

    $local = RealtimeConfig::forRequest(Request::create('http://localhost:8000/pos'));
    expect($local)->toBe(['key' => 'abc123', 'host' => 'localhost', 'port' => 8080, 'scheme' => 'http']);

    $this->app->detectEnvironment(fn () => 'production');
    $prod = RealtimeConfig::forRequest(Request::create('https://hmtc.example.com/pos', 'GET', [], [], [], ['HTTPS' => 'on']));
    expect($prod)->toBe(['key' => 'abc123', 'host' => 'hmtc.example.com', 'port' => 443, 'scheme' => 'https']);

    config(['pos.realtime.host' => 'ws.example.com', 'pos.realtime.port' => 6001, 'pos.realtime.scheme' => 'https']);
    expect(RealtimeConfig::forRequest(Request::create('http://x.test/'))['host'])->toBe('ws.example.com');
});

it('gives no realtime config when broadcasting is not set up (screen falls back to polling)', function () {
    config(['broadcasting.default' => 'null']);
    expect(RealtimeConfig::forRequest(Request::create('http://localhost/')))->toBeNull();

    config(['broadcasting.default' => 'reverb', 'reverb.apps.apps.0.key' => '']);
    expect(RealtimeConfig::forRequest(Request::create('http://localhost/')))->toBeNull();
});

it('shares the realtime config only with signed-in staff', function () {
    config(['broadcasting.default' => 'reverb', 'reverb.apps.apps.0.key' => 'abc123']);
    $token = Table::query()->first()->qr_token;
    $this->get("/m/{$token}")->assertInertia(fn ($p) => $p->where('realtime', null));

    $this->actingAs(userWithRole('cashier'))->get('/pos')->assertInertia(fn ($p) => $p->where('realtime.key', 'abc123')->where('realtime.host', 'localhost'));
});

// ---------------------------------------------------------------- new QR order alerts (polling fallback)

it('lists auto-accepted QR rounds in the polled state so the cashier is alerted even without WebSocket', function () {
    setting('qr.auto_confirm', true);
    $round = app(SubmitQrOrderAction::class)->handle(Table::query()->first()->qr_token, ['customer_name' => 'Rani', 'items' => [['product_id' => product('Americano')->id, 'qty' => 1]]]);

    $cashier = userWithRole('cashier');
    $this->actingAs($cashier)->getJson('/pos/state')->assertJsonPath('recent_qr.0.id', $round->id)->assertJsonPath('recent_qr.0.customer_name', 'Rani');

    $this->travel(4)->minutes();
    $this->actingAs($cashier)->getJson('/pos/state')->assertJsonCount(0, 'recent_qr');
});

it('lists pending QR rounds in the polled state and keeps manually confirmed ones out of recent_qr', function () {
    $round = app(SubmitQrOrderAction::class)->handle(Table::query()->first()->qr_token, ['customer_name' => 'Budi', 'items' => [['product_id' => product('Americano')->id, 'qty' => 1]]]);
    $this->actingAs(userWithRole('cashier'))->getJson('/pos/state')->assertJsonPath('pending_qr.0.id', $round->id)->assertJsonCount(0, 'recent_qr');

    app(ConfirmRoundAction::class)->handle($round, userWithRole('cashier'));
    $this->actingAs(userWithRole('cashier'))->getJson('/pos/state')->assertJsonCount(0, 'pending_qr')->assertJsonCount(0, 'recent_qr');
    expect(OrderRound::query()->count())->toBe(1);
});

// ---------------------------------------------------------------- one shift for the whole store

it('lets the owner take payments through the shift the cashier opened', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 100000);
    $owner = userWithRole('owner');

    $this->actingAs($owner)->get('/pos')->assertInertia(fn ($p) => $p->where('shift.id', $shift->id)->where('shift.mine', false)->where('shift.owner', $cashier->name));
    $payment = pay(placeOrder(), $owner);
    expect($payment->shift_id)->toBe($shift->id)->and($payment->received_by)->toBe($owner->id);
    expect(app(ShiftCash::class)->summarize($shift->fresh())['cash_sales'])->toBe(44000);
});

it('needs the one open shift for everybody, and refuses a second one', function () {
    expect(fn () => pay(placeOrder(), userWithRole('cashier')))->toThrow(OrderException::class, 'shift'); // nobody opened it

    $first = openShiftFor(userWithRole('cashier'), 0);
    expect(fn () => openShiftFor(userWithRole('manager'), 0))->toThrow(OrderException::class, 'sudah dibuka');
    expect(Shift::query()->whereNull('closed_at')->count())->toBe(1)->and(pay(placeOrder(), userWithRole('owner'))->shift_id)->toBe($first->id);
});

it('lets whoever has the shift permission close the store\'s shift, and records both names', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 100000);
    $owner = userWithRole('owner');
    pay(placeOrder(), $owner); // 44.000 cash

    $this->actingAs($owner)->get('/shift')->assertOk()->assertInertia(fn ($p) => $p->where('shift.id', $shift->id)->where('shift.opened_by', $cashier->name)->where('can.operate', true));
    $this->actingAs($owner)->post('/shift/close', ['counted_cash' => 144000, 'cash_left' => 100000, 'close_key' => 'k'])->assertRedirect(route('shift.index'));

    $shift->refresh();
    expect($shift->closed_at)->not->toBeNull()->and($shift->closed_by)->toBe($owner->id)->and($shift->difference)->toBe(0);
    $this->actingAs($owner)->get('/shift')->assertInertia(fn ($p) => $p->where('shift', null)->where('recent.0.opened_by', $cashier->name)->where('recent.0.closed_by', $owner->name));
});

it('shows the shift and its history to every staff role but lets only the shift permission act', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);

    $this->actingAs(userWithRole('waiter'))->get('/shift')->assertOk()->assertInertia(fn ($p) => $p->where('shift.opened_by', $cashier->name)->where('can.operate', false));
    $this->actingAs(userWithRole('waiter'))->post('/shift/close', ['counted_cash' => 0, 'cash_left' => 0, 'close_key' => 'x'])->assertForbidden();
    $this->actingAs(userWithRole('waiter'))->post('/shift/open', ['opening_cash' => 0])->assertForbidden();
    // the kitchen opens the page to write its note, without seeing any money
    $this->actingAs(userWithRole('kitchen'))->get('/shift')->assertOk()->assertInertia(fn ($p) => $p
        ->where('can.view', false)->where('shift', null)->where('recent', [])->where('transactions', [])->where('unsettled', []));
});

// ---------------------------------------------------------------- optional kitchen display

it('closes the kitchen display and hides its menus when KDS is off (default)', function () {
    setting('kitchen.enabled', false);
    $kitchen = userWithRole('kitchen');
    $stationId = Station::query()->value('id');

    $this->actingAs($kitchen)->get('/kds')->assertRedirect('/');
    $this->actingAs($kitchen)->getJson("/kds/{$stationId}/tickets")->assertNotFound();
    $this->actingAs(userWithRole('owner'))->get('/dashboard')->assertInertia(fn ($p) => $p->where('features.kds', false));

    $item = placeOrder()->items->first();
    $this->actingAs($kitchen)->postJson("/kds/items/{$item->id}/advance")->assertNotFound();

    $this->actingAs(userWithRole('cashier'))->get('/pos')->assertInertia(fn ($p) => $p->where('settings.kds_enabled', false)->where('state.ready_items', []));
});

it('is opened from Settings and then works again', function () {
    setting('kitchen.enabled', false);
    $this->actingAs(userWithRole('owner'))->post('/admin/settings', ['values' => ['kitchen.enabled' => true]])->assertSessionHasNoErrors();
    $this->actingAs(userWithRole('kitchen'))->get('/kds')->assertRedirect();
    $this->actingAs(userWithRole('owner'))->get('/dashboard')->assertInertia(fn ($p) => $p->where('features.kds', true));
});

// ---------------------------------------------------------------- kitchen performance report

function timedItem(string $product, int $waitMin, int $makeMin): void
{
    static $n = 0;
    $n %= 6;
    $order = placeOrder(items: [['product_id' => product($product)->id, 'qty' => 1]], tableId: Table::query()->orderBy('id')->skip($n++)->value('id'));
    $item = $order->items->first();
    $t0 = now()->subMinutes(60);
    $item->round->update(['confirmed_at' => $t0]);
    $item->update(['status' => 'ready', 'preparing_at' => $t0->copy()->addMinutes($waitMin), 'ready_at' => $t0->copy()->addMinutes($waitMin + $makeMin)]);
}

it('measures how many minutes the kitchen takes per item', function () {
    timedItem('Americano', 2, 4);    // 6 min
    timedItem('Americano', 1, 7);    // 8 min
    timedItem('Nasi Goreng', 5, 20); // 25 min -> slow (> 20)
    $d = BusinessDate::for();
    $r = app(KitchenReports::class);

    $s = $r->summary($d, $d, 20);
    expect($s['items'])->toBe(3)->and($s['avg_minutes'])->toBe(13.0)->and($s['slow'])->toBe(1)
        ->and($s['avg_wait'])->toBe(2.7)->and($s['avg_make'])->toBe(10.3);

    $byProduct = $r->by('product', $d, $d)->keyBy('label');
    expect($byProduct['Nasi Goreng']->avg_minutes)->toBe(25.0)->and($byProduct['Americano']->avg_minutes)->toBe(7.0)->and($byProduct['Americano']->items)->toBe(2);
    foreach (KitchenReports::DIMENSIONS as $dim) {
        expect($r->by($dim, $d, $d))->not->toBeEmpty();
    }
});

it('ignores voided and never-finished items in the kitchen report', function () {
    timedItem('Americano', 1, 4);
    $order = placeOrder(items: [['product_id' => product('Croissant')->id, 'qty' => 1]], tableId: Table::query()->skip(8)->value('id')); // never marked ready
    expect($order->items->first()->ready_at)->toBeNull();

    $d = BusinessDate::for();
    expect(app(KitchenReports::class)->summary($d, $d, 20)['items'])->toBe(1);
});

it('serves the kitchen report page and exports, only to those who may see sales reports', function () {
    timedItem('Americano', 1, 3);
    $d = BusinessDate::for();
    $manager = userWithRole('manager');

    $this->actingAs($manager)->get("/admin/reports/kitchen?from={$d}&to={$d}&dimension=hour")->assertOk()
        ->assertInertia(fn ($p) => $p->component('admin/reports/kitchen')->where('summary.items', 1)->where('enabled', true));
    $this->actingAs($manager)->get("/admin/reports/kitchen/export?from={$d}&to={$d}&dimension=station&format=xlsx")->assertOk();
    $this->actingAs($manager)->get("/admin/reports/kitchen/export?from={$d}&to={$d}&format=pdf")->assertOk();
    $this->actingAs(userWithRole('cashier'))->get('/admin/reports/kitchen')->assertForbidden();
    $this->actingAs($manager)->get('/admin/reports/kitchen?dimension=bogus')->assertStatus(302);
});

// ---------------------------------------------------------------- PIN login

it('logs floor staff in with their own PIN and sends them home', function () {
    $cashier = userWithRole('cashier');
    $cashier->forceFill(['pin_hash' => Hash::make('123456')])->save();

    $this->post('/login/pin', ['pin' => '123456'])->assertRedirect('/');
    $this->assertAuthenticatedAs($cashier);
});

it('rejects a wrong PIN, an inactive user and PINs of office roles', function () {
    $cashier = userWithRole('cashier');
    $cashier->forceFill(['pin_hash' => Hash::make('123456')])->save();
    $manager = userWithRole('manager');
    $manager->forceFill(['pin_hash' => Hash::make('222222')])->save();

    $this->post('/login/pin', ['pin' => '000000'])->assertSessionHasErrors('pin');
    $this->post('/login/pin', ['pin' => '222222'])->assertSessionHasErrors('pin'); // manager: email + password only
    $this->assertGuest();

    $cashier->update(['is_active' => false]);
    $this->post('/login/pin', ['pin' => '123456'])->assertSessionHasErrors('pin');
    $this->assertGuest();
});

it('lets the owner choose per role who may use PIN login, or turn it off', function () {
    $manager = userWithRole('manager');
    $manager->forceFill(['pin_hash' => Hash::make('222222')])->save();
    Role::findByName('manager')->forceFill(['allow_pin_login' => true])->save();
    $this->post('/login/pin', ['pin' => '222222'])->assertRedirect('/');
    $this->post('/logout');

    Role::query()->update(['allow_pin_login' => false]);
    $this->get('/login')->assertInertia(fn ($p) => $p->where('pinLogin', false));
    $this->post('/login/pin', ['pin' => '222222'])->assertSessionHasErrors('pin');
});

it('blocks PIN guessing after ten wrong PINs, with a message instead of an error page', function () {
    RateLimiter::clear('pin-login:127.0.0.1');
    $cashier = userWithRole('cashier');
    $cashier->forceFill(['pin_hash' => Hash::make('123456')])->save();

    foreach (range(1, 10) as $i) {
        $this->post('/login/pin', ['pin' => sprintf('%06d', $i)])->assertSessionHasErrors('pin');
    }

    $this->post('/login/pin', ['pin' => '123456'])->assertSessionHasErrors('pin');
    expect(session('errors')->first('pin'))->toContain('Terlalu banyak PIN salah');
    $this->assertGuest();
    RateLimiter::clear('pin-login:127.0.0.1');
});

it('does not count right PINs, so a whole shift can sign in from one Wi-Fi', function () {
    RateLimiter::clear('pin-login:127.0.0.1');
    foreach (range(1, 15) as $i) {
        $user = userWithRole('cashier');
        $user->forceFill(['pin_hash' => Hash::make(sprintf('%06d', 100000 + $i))])->save();
        $this->post('/login/pin', ['pin' => sprintf('%06d', 100000 + $i)])->assertRedirect('/');
        $this->post('/logout');
    }
});

it('leaves owner 2FA off unless Pengaturan > Keamanan turns it on', function () {
    $this->actingAs(userWithRole('owner'))->get('/admin/menu')->assertOk();
});

// ---------------------------------------------------------------- cancelling without a manager

it('lets a cashier cancel an unpaid order or item without a PIN, with the reason and who did it reported', function () {
    $cashier = userWithRole('cashier');
    $order = placeOrder();
    $item = $order->items->first();

    app(VoidItemAction::class)->handle($item, $cashier, 'Salah input');
    expect($item->fresh()->voided_by)->toBe($cashier->id)->and($item->fresh()->void_reason)->toBe('Salah input');

    $other = placeOrder(items: [['product_id' => product('Americano')->id, 'qty' => 1]], tableId: Table::query()->skip(1)->value('id'));
    $this->actingAs($cashier)->postJson("/pos/orders/{$other->id}/void", ['reason' => 'Pelanggan batal'])->assertOk();
    expect($other->fresh()->status->value)->toBe('cancelled')->and($other->fresh()->cancel_reason)->toBe('Pelanggan batal');

    $d = BusinessDate::for();
    $this->actingAs(userWithRole('manager'))->get("/admin/reports/adjustments?from={$d}&to={$d}")
        ->assertInertia(fn ($p) => $p->where('voids.0.reason', fn ($r) => in_array($r, ['Salah input', 'Pelanggan batal'], true))->where('voids.0.actor', $cashier->name));
});

it('requires a manager PIN when the cancel reason is Tes print', function () {
    $cashier = userWithRole('cashier');
    $order = placeOrder();
    $item = $order->items->first();

    expect(fn () => app(VoidItemAction::class)->handle($item, $cashier, 'Tes print'))
        ->toThrow(OrderException::class, 'PIN');

    $this->actingAs($cashier)->postJson("/pos/items/{$item->id}/void", ['reason' => 'Tes print'])
        ->assertUnprocessable();
    $this->actingAs($cashier)->postJson("/pos/items/{$item->id}/void", ['reason' => 'Tes print', 'pin' => '222222'])
        ->assertOk();
    expect($item->fresh()->void_reason)->toBe('Tes print');
});

it('still demands a reason when cancelling, and refunds keep needing a manager', function () {
    $cashier = userWithRole('cashier');
    $order = placeOrder();
    expect(fn () => app(VoidItemAction::class)->handle($order->items->first(), $cashier, ' '))->toThrow(OrderException::class, 'Alasan');

    openShiftFor($cashier, 0);
    $paid = placeOrder(tableId: Table::query()->skip(2)->value('id'));
    pay($paid, $cashier);
    expect(fn () => app(VoidOrderAction::class)->handle($paid->fresh(), $cashier, 'x'))->toThrow(OrderException::class);
});

// ---------------------------------------------------------------- dine-in paid at the counter

it('takes a dine-in order at the counter with no table and gives it a call number', function () {
    $cashier = userWithRole('cashier');
    $res = $this->actingAs($cashier)->postJson('/pos/orders', ['type' => 'dine_in', 'counter' => true, 'items' => itemsPayload()])->assertCreated();

    expect($res->json('order.type'))->toBe('dine_in')->and($res->json('order.table'))->toBeNull()->and($res->json('order.call_number'))->toStartWith('A-');
    $this->actingAs($cashier)->postJson('/pos/orders', ['type' => 'dine_in', 'items' => itemsPayload()])->assertUnprocessable();
});

// ---------------------------------------------------------------- split bill

it('splits equally and per person, each bill payable on its own', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $cashier = userWithRole('cashier');
    $order = placeOrder(); // 44.000

    $res = $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/split", ['mode' => 'equal', 'count' => 2])->assertOk();
    expect(collect($res->json('order.bills'))->where('status', 'unpaid')->pluck('grand_total')->sort()->values()->all())->toBe([22000, 22000]);

    $line = $order->items->first(); // 2 x Americano: one each
    $res = $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/split", ['mode' => 'item', 'parts' => [
        ['label' => 'Orang 1', 'items' => [['order_item_id' => $line->id, 'qty' => 1]]],
        ['label' => 'Orang 2', 'items' => [['order_item_id' => $line->id, 'qty' => 1]]],
    ]])->assertOk();
    expect(collect($res->json('order.bills'))->where('status', 'unpaid')->sum('grand_total'))->toBe(44000);
});

// ---------------------------------------------------------------- multiple printers

function printer(string $kind, ?int $station = null, int $copies = 1): Printer
{
    $outlet = (int) Outlet::query()->value('id');
    $p = Printer::create(['outlet_id' => $outlet, 'name' => ucfirst($kind), 'kind' => $kind, 'station_id' => $station, 'paper_width' => 58, 'copies' => $copies]);
    PrintDispatcher::forgetRouting($outlet);

    return $p;
}

it('queues nothing when no printer is configured, so the cashier device keeps printing', function () {
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    expect(PrintJob::query()->count())->toBe(0);

    $this->actingAs(userWithRole('cashier'))->get('/pos')->assertInertia(fn ($p) => $p->where('print_routing.receipt', false)->where('print_routing.ticket', false));
});

it('routes the receipt, the bill and each station ticket to its own printer', function () {
    $bar = Station::query()->where('name', 'Bar')->value('id') ?? Station::query()->first()->id;
    $kitchen = Station::query()->where('id', '!=', $bar)->value('id') ?? $bar;
    $receipt = printer('receipt');
    $bill = printer('bill');
    $barPrinter = printer('ticket', $bar);
    $kitchenPrinter = printer('ticket', $kitchen);

    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder(items: [['product_id' => product('Americano')->id, 'qty' => 2], ['product_id' => product('Nasi Goreng')->id, 'qty' => 1]]);
    $jobs = PrintJob::query();

    $tickets = (clone $jobs)->where('kind', 'ticket')->get();
    expect($tickets->pluck('printer_id')->unique()->sort()->values()->all())->toBe(collect([$barPrinter->id, $kitchenPrinter->id])->unique()->sort()->values()->all());
    expect($tickets->first()->payload['items'][0])->toHaveKeys(['qty', 'name', 'note', 'modifiers']);

    // asking for the bill only marks the table; whoever asks picks where it prints (a waiter prints on their own Bluetooth printer)
    $this->actingAs(userWithRole('cashier'))->postJson("/pos/orders/{$order->id}/bill-request")->assertOk();
    expect((clone $jobs)->where('kind', 'bill')->count())->toBe(0);
    $this->actingAs(userWithRole('cashier'))->postJson("/pos/orders/{$order->id}/print-bill")->assertOk()->assertJsonPath('queued', 1);
    expect((clone $jobs)->where('kind', 'bill')->where('printer_id', $bill->id)->count())->toBe(1)
        ->and((clone $jobs)->where('kind', 'bill')->first()->payload['title'])->toBe('TAGIHAN');

    pay($order);
    expect((clone $jobs)->where('kind', 'receipt')->where('printer_id', $receipt->id)->count())->toBe(1);
});

it('lets a print station fetch, finish, fail and retry its jobs', function () {
    $receipt = printer('receipt', copies: 2);
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    $cashier = userWithRole('cashier');

    $res = $this->actingAs($cashier)->getJson("/print-station/jobs?printers={$receipt->id}")->assertOk();
    expect($res->json('pending'))->toHaveCount(1)->and($res->json('pending.0.payload.copies'))->toBe(2);
    $id = $res->json('pending.0.id');

    $this->actingAs($cashier)->postJson("/print-station/jobs/{$id}/done", ['ok' => false, 'error' => 'Printer mati'])->assertOk();
    $this->actingAs($cashier)->getJson("/print-station/jobs?printers={$receipt->id}")->assertJsonCount(0, 'pending')->assertJsonPath('recent.0.status', 'failed');

    $this->actingAs($cashier)->postJson("/print-station/jobs/{$id}/retry")->assertOk();
    $this->actingAs($cashier)->postJson("/print-station/jobs/{$id}/done", ['ok' => true])->assertOk();
    expect(PrintJob::query()->find($id)->status)->toBe('printed');
});

it('reprints a receipt to the printer as a COPY and manages printers from the admin page', function () {
    $receipt = printer('receipt');
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $order = placeOrder();
    pay($order);
    PrintJob::query()->delete();

    $bill = $order->bills()->first();
    $this->actingAs($cashier)->postJson("/pos/bills/{$bill->id}/print")->assertOk()->assertJsonPath('queued', 1);
    expect(PrintJob::query()->first()->payload['copy'])->toBeTrue();

    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/printers', ['name' => 'Bar', 'roles' => ['ticket'], 'station_id' => Station::query()->value('id'), 'paper_width' => 58, 'copies' => 1])->assertSessionHasNoErrors();
    $this->actingAs($owner)->get('/admin/printers')->assertInertia(fn ($p) => $p->has('printers', 2));
    $this->actingAs($cashier)->get('/admin/printers')->assertForbidden();
    $this->actingAs($owner)->delete('/admin/printers/'.$receipt->id)->assertSessionHasNoErrors();
});

it('routes tickets by menu item, then category, then station, and can print on several printers', function () {
    $bar = printer('ticket');
    $kitchen = printer('ticket');
    $drinks = product('Americano');
    $food = product('Nasi Goreng');

    // category default: drinks print on both printers
    $drinks->category->printers()->sync([$bar->id, $kitchen->id]);
    placeOrder(items: [['product_id' => $drinks->id, 'qty' => 1]]);
    expect(PrintJob::query()->where('kind', 'ticket')->pluck('printer_id')->sort()->values()->all())->toBe(collect([$bar->id, $kitchen->id])->sort()->values()->all());

    // a single item overrides its category
    PrintJob::query()->delete();
    $drinks->printers()->sync([$bar->id]);
    placeOrder(items: [['product_id' => $drinks->id, 'qty' => 1]], tableId: Table::query()->skip(1)->value('id'));
    expect(PrintJob::query()->where('kind', 'ticket')->pluck('printer_id')->all())->toBe([$bar->id]);

    // nothing chosen: falls back to the station's printers (here both printers take every station)
    PrintJob::query()->delete();
    $food->category->printers()->sync([]);
    $food->printers()->sync([]);
    placeOrder(items: [['product_id' => $food->id, 'qty' => 1]], tableId: Table::query()->skip(2)->value('id'));
    expect(PrintJob::query()->where('kind', 'ticket')->count())->toBe(2);
});

it('saves category and item printer choices from the menu admin', function () {
    $p = printer('ticket');
    $cat = product('Americano')->category;
    $owner = userWithRole('owner');

    $this->actingAs($owner)->post("/admin/categories/{$cat->id}/printers", ['printer_ids' => [$p->id]])->assertSessionHasNoErrors();
    expect($cat->printers()->pluck('printers.id')->all())->toBe([$p->id]);
    $this->actingAs($owner)->get('/admin/menu')->assertInertia(fn ($page) => $page->has('printers', 1)->where('categories.0.printer_ids', fn ($ids) => count($ids) <= 1));
    $this->actingAs($owner)->post("/admin/categories/{$cat->id}/printers", ['printer_ids' => [999999]])->assertSessionHasErrors('printer_ids.0');
});

// ---------------------------------------------------------------- every feature has its own permission

it('lets each feature be granted per role: cancel, print station, printers, kitchen and margin reports', function () {
    $role = Role::findOrCreate('custom-test', 'web')->syncPermissions(['create-order']);
    $user = User::factory()->create(['is_active' => true, 'outlet_id' => userWithRole('owner')->outlet_id]);
    $user->assignRole($role);

    // without the permissions
    $this->actingAs($user)->get('/print-station')->assertForbidden();
    $this->actingAs($user)->get('/admin/printers')->assertForbidden();
    $this->actingAs($user)->get('/admin/reports/kitchen')->assertForbidden();
    $this->actingAs($user)->get('/admin/reports/margin')->assertForbidden();
    $order = placeOrder();
    expect(fn () => app(VoidItemAction::class)->handle($order->items->first(), $user, 'salah'))->toThrow(OrderException::class, 'PIN');

    // with them
    $role->syncPermissions(['create-order', 'cancel-order', 'use-print-station', 'manage-printers', 'view-kitchen-report', 'view-margin-report']);
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $user = $user->fresh();
    $this->actingAs($user)->get('/print-station')->assertOk();
    $this->actingAs($user)->get('/admin/printers')->assertOk();
    $this->actingAs($user)->get('/admin/reports/kitchen')->assertOk();
    $this->actingAs($user)->get('/admin/reports/margin')->assertOk();
    app(VoidItemAction::class)->handle($order->items->first(), $user, 'salah input');
    expect($order->items->first()->fresh()->voided_by)->toBe($user->id);
});

it('lists the new permissions in the role editor', function () {
    $this->actingAs(userWithRole('owner'))->get('/admin/roles')->assertInertia(function ($page) {
        $names = collect($page->toArray()['props']['groups'])->flatMap(fn ($g) => collect($g['items'])->pluck('name'));
        foreach (['cancel-order', 'use-print-station', 'manage-printers', 'view-kitchen-report', 'view-margin-report', 'manage-inventory'] as $p) {
            expect($names)->toContain($p);
        }
    });
});

it('prints one bill of a split order on its own, or all of them', function () {
    printer('bill');
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $order = placeOrder($cashier, [['product_id' => product('Americano')->id, 'qty' => 2]]);
    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/split", ['mode' => 'equal', 'count' => 2])->assertOk();
    $bills = $order->bills()->get();
    expect($bills)->toHaveCount(2);

    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/print-bill", ['bill_id' => $bills->first()->id])->assertOk()->assertJsonPath('queued', 1);
    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/print-bill")->assertOk()->assertJsonPath('queued', 2);
});

it('marks a whole kitchen ticket ready in one tap and shows who ordered it', function () {
    setting('kitchen.enabled', true);
    $kitchen = userWithRole('kitchen');
    openShiftFor($cashier = userWithRole('cashier'), 0);
    $order = placeOrder($cashier, [['product_id' => product('Americano')->id, 'qty' => 1], ['product_id' => product('Croissant')->id, 'qty' => 1]], 'takeaway', null, ['customer_name' => 'Rani']);
    $item = $order->items()->firstOrFail();
    $stationId = (int) $item->station_id;
    $roundId = $item->order_round_id;

    $ticket = $this->actingAs($kitchen)->getJson("/kds/{$stationId}/tickets")->assertOk()->json('tickets.0');
    expect($ticket['customer'])->toBe('Rani');

    $this->actingAs($kitchen)->postJson("/kds/{$stationId}/rounds/{$roundId}/ready")->assertOk();
    expect($order->items()->where('station_id', $stationId)->where('status', '!=', 'ready')->count())->toBe(0);
});

it('tells the floor view how many items a table has, how many are ready and who is waiting', function () {
    openShiftFor($cashier = userWithRole('cashier'), 0);
    $order = placeOrder($cashier, [['product_id' => product('Americano')->id, 'qty' => 2]], 'dine_in', null, ['customer_name' => 'Rani']);
    $order->items()->update(['status' => 'ready']);

    $page = $this->actingAs($cashier)->get('/pos')->assertOk()->viewData('page');
    $table = collect($page['props']['state']['floor'])->flatMap(fn ($a) => $a['tables'])->firstWhere('order.id', $order->id);

    expect($table['order'])->toMatchArray(['customer_name' => 'Rani', 'items' => 2, 'ready' => 2, 'pending_qr' => 0]);
});

it('lets a waiter reprint a ticket and a paid receipt copy without the right to take payments', function () {
    openShiftFor($cashier = userWithRole('cashier'), 0);
    $waiter = userWithRole('waiter');
    $order = placeOrder($waiter, [['product_id' => product('Americano')->id, 'qty' => 1]]);
    $roundId = $order->rounds()->firstOrFail()->id;

    // no ticket printer on the server: the ticket comes back for the waiter's own device
    $res = $this->actingAs($waiter)->postJson("/pos/rounds/{$roundId}/reprint-ticket")->assertOk();
    expect($res->json('queued'))->toBe(0)->and($res->json('ticket.reprint'))->toBeTrue()->and($res->json('ticket.items.0.name'))->toContain('Americano');

    $printer = printer('ticket');
    $this->actingAs($waiter)->postJson("/pos/rounds/{$roundId}/reprint-ticket")->assertOk()->assertJsonPath('queued', 1)->assertJsonPath('ticket', null);
    expect(PrintJob::query()->where('printer_id', $printer->id)->latest('id')->first()->payload['reprint'])->toBeTrue();

    pay($order, $cashier);
    $bill = $order->bills()->firstOrFail();
    $this->actingAs($waiter)->postJson("/pos/bills/{$bill->id}/reprint")->assertOk();

    $this->actingAs(userWithRole('kitchen'))->postJson("/pos/rounds/{$roundId}/reprint-ticket")->assertForbidden();
});

it('gives a checker printer every item of the order, whatever printer the items are sent to', function () {
    $bar = printer('ticket');
    $kitchen = printer('ticket');
    $checker = printer('ticket');
    $checker->update(['is_checker' => true]);
    $drink = product('Americano');
    $food = product('Nasi Goreng');
    $drink->printers()->sync([$bar->id]);
    $food->printers()->sync([$kitchen->id]);

    placeOrder(items: [['product_id' => $drink->id, 'qty' => 1], ['product_id' => $food->id, 'qty' => 2]]);

    $jobs = PrintJob::query()->where('kind', 'ticket')->get()->keyBy('printer_id');
    $names = fn (int $id) => collect($jobs[$id]->payload['items'])->pluck('name')->sort()->values()->all();
    expect($names($bar->id))->toBe(['Americano'])
        ->and($names($kitchen->id))->toBe(['Nasi Goreng'])
        ->and($names($checker->id))->toBe(['Americano', 'Nasi Goreng'])
        ->and($jobs[$checker->id]->payload['checker'])->toBeTrue()
        ->and($jobs[$bar->id]->payload)->not->toHaveKey('checker');
});
