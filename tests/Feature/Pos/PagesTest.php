<?php

use App\Domain\Catalog\Models\Station;
use App\Domain\Expense\Models\ExpenseCategory;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Payment\Actions\RefundPaymentAction;
use App\Domain\Reporting\SalesReports;
use App\Support\BusinessDate;
use PhpOffice\PhpSpreadsheet\IOFactory;

it('redirects guests to login and routes staff by role from /', function () {
    $this->get('/dashboard')->assertRedirect(route('login'));
    $this->actingAs(userWithRole('owner'))->get('/')->assertRedirect(route('dashboard'));
    $this->actingAs(userWithRole('cashier'))->get('/')->assertRedirect(route('pos.index'));
    $this->actingAs(userWithRole('kitchen'))->get('/')->assertRedirect(route('kds.index'));
});

it('renders every staff page for an authorised user with the expected props', function (string $role, string $url, string $component) {
    $this->actingAs(userWithRole($role))->get($url)->assertOk()->assertInertia(fn ($p) => $p->component($component));
})->with([
    ['owner', '/dashboard', 'dashboard'],
    ['cashier', '/pos', 'pos/index'],
    ['cashier', '/shift', 'shift/index'],
    ['manager', '/admin/menu', 'admin/menu'],
    ['manager', '/admin/tables', 'admin/tables'],
    ['manager', '/admin/expenses', 'admin/expenses'],
    ['manager', '/admin/reports/sales', 'admin/reports/sales'],
    ['manager', '/admin/reports/adjustments', 'admin/reports/adjustments'],
    ['manager', '/admin/accounting', 'admin/accounting'],
    ['manager', '/admin/day-close', 'admin/day-close'],
    ['owner', '/admin/users', 'admin/users'],
    ['owner', '/admin/settings', 'admin/settings'],
]);

it('renders the KDS for a station', function () {
    $station = Station::query()->first();
    $this->actingAs(userWithRole('kitchen'))->get("/kds/{$station->id}")->assertOk()->assertInertia(fn ($p) => $p->component('kds/show')->has('tickets'));
});

it('gives the manager read-only accounting and the owner write access', function () {
    $this->actingAs(userWithRole('manager'))->get('/admin/accounting')->assertInertia(fn ($p) => $p->where('canManage', false));
    $this->actingAs(userWithRole('owner'))->get('/admin/accounting')->assertInertia(fn ($p) => $p->where('canManage', true));
});

it('never sends the Telegram token to the browser', function () {
    setting('telegram.bot_token', 'SECRET');
    $this->actingAs(userWithRole('owner'))->get('/admin/settings')->assertInertia(fn ($p) => $p->where('settings', fn ($s) => collect($s)->get('telegram.bot_token') === '••••••••'));
});

it('exports reports as xlsx and pdf', function () {
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    $today = BusinessDate::for();
    $manager = userWithRole('manager');

    $this->actingAs($manager)->get("/admin/reports/export?from={$today}&to={$today}&dimension=product&format=xlsx")->assertOk()->assertDownload();
    $this->actingAs($manager)->get("/admin/reports/export?from={$today}&to={$today}&dimension=day&format=pdf")->assertOk();
    $this->actingAs($manager)->get("/admin/accounting/export?from={$today}&to={$today}&report=profit_loss&format=pdf")->assertOk();
    $this->actingAs($manager)->get("/admin/accounting/export?from={$today}&to={$today}&report=journal&format=xlsx")->assertOk();

    $all = $this->actingAs($manager)->get("/admin/accounting/export?from={$today}&to={$today}&report=all&format=xlsx")->assertOk()->assertDownload();
    expect(IOFactory::load($all->baseResponse->getFile()->getPathname())->getSheetNames())
        ->toBe(['Laba Rugi', 'Neraca Sederhana', 'Arus Kas', 'Jurnal Umum']);
});

it('prints a PDF of QR codes for the tables', function () {
    $res = $this->actingAs(userWithRole('manager'))->get('/admin/tables-qr.pdf');
    $res->assertOk();
    expect($res->headers->get('content-type'))->toContain('pdf');
});

it('reports sales per order not per bill and nets out refunds', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $o = placeOrder();
    $p = pay($o);
    app(RefundPaymentAction::class)->handle($p, userWithRole('manager'), 4000, 'komplain', 'r');
    $d = BusinessDate::for();
    $s = app(SalesReports::class);

    expect($s->summary($d, $d))->toBe(['orders' => 1, 'gross' => 44000, 'refunds' => 4000, 'net' => 40000, 'discounts' => 0, 'subtotal' => 44000, 'gross_sales' => 44000, 'charges' => 0, 'tax' => 0, 'service' => 0, 'rounding' => 0, 'net_sales' => 40000, 'items' => 2, 'average' => 40000])
        ->and($s->by('day', $d, $d)->first())->toMatchObject(['subtotal' => 44000, 'refunds' => 4000, 'total' => 40000, 'average' => 40000])
        ->and($s->by('type', $d, $d)->first()->display)->toBeIn(['Dine-in', 'Takeaway', 'Online / Ojol'])
        ->and($s->dashboard($d)['revenue'])->toBe(40000)
        ->and($s->by('product', $d, $d)->first()->total)->toBe(44000)
        ->and($s->by('method', $d, $d)->first()->total)->toBe(40000);
    // variants and options only exist when the order had some; BundleTest covers them
    foreach (array_diff(SalesReports::DIMENSIONS, ['variant', 'modifier']) as $dim) {
        expect($s->by($dim, $d, $d))->not->toBeEmpty();
    }
    expect($s->by('variant', $d, $d))->toBeEmpty()->and($s->by('modifier', $d, $d))->toBeEmpty();
});

it('opens the tables page and the QR print on a fresh outlet with no areas or tables', function () {
    $manager = userWithRole('manager');
    Table::query()->withoutGlobalScopes()->forceDelete();
    Area::query()->delete();

    $this->actingAs($manager)->get('/admin/tables')->assertOk()->assertInertia(fn ($p) => $p->component('admin/tables')->has('areas', 0));
    $this->actingAs($manager)->get('/admin/tables-qr.pdf')->assertOk();

    $this->actingAs($manager)->post('/admin/areas', ['name' => 'Indoor'])->assertSessionHas('success');
    $area = Area::query()->firstOrFail();
    $this->actingAs($manager)->post('/admin/tables', ['name' => 'A1', 'capacity' => 4, 'area_id' => $area->id])->assertSessionHas('success');
    $this->actingAs($manager)->get('/admin/tables')->assertInertia(fn ($p) => $p->has('areas', 1)->has('areas.0.tables', 1));
});

it('renames an area, and deletes it only once it has no tables', function () {
    $manager = userWithRole('manager');
    $area = Area::query()->firstOrFail();
    $this->actingAs($manager)->put("/admin/areas/{$area->id}", ['name' => 'Taman'])->assertSessionHas('success');
    expect($area->fresh()->name)->toBe('Taman');

    $this->actingAs($manager)->delete("/admin/areas/{$area->id}")->assertSessionHas('error');
    expect(Area::query()->whereKey($area->id)->exists())->toBeTrue();

    $area->tables()->each(fn ($t) => $t->delete());
    $this->actingAs($manager)->delete("/admin/areas/{$area->id}")->assertSessionHas('success');
    expect(Area::query()->whereKey($area->id)->exists())->toBeFalse();
    $this->actingAs(userWithRole('waiter'))->delete('/admin/areas/'.Area::query()->firstOrFail()->id)->assertForbidden();
});

it('keeps ingredient purchases out of the cash-out form while stock is tracked, and points to Stok > Belanja', function () {
    $manager = userWithRole('manager');
    openShiftFor($manager, 0);
    $supplyId = (int) ExpenseCategory::query()->where('name', 'Bahan Baku')->value('id');

    $this->actingAs($manager)->get('/shift')->assertInertia(fn ($page) => $page->where('supply_hint', null)->where('categories', fn ($c) => collect($c)->contains('id', $supplyId)));

    setting('inventory.enabled', true);
    $this->actingAs($manager)->get('/shift')->assertInertia(fn ($page) => $page->where('supply_hint.link', '/stock/purchase')->where('categories', fn ($c) => ! collect($c)->contains('id', $supplyId)));
    $this->actingAs($manager)->post('/shift/movements', ['direction' => 'out', 'amount' => 20000, 'category_id' => $supplyId])->assertSessionHas('error');
});
