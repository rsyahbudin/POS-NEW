<?php

use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingService;
use App\Domain\Booking\Models\Booking;
use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\Product;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Payment\Actions\RecordPaymentAction;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\Actions\OpenShiftAction;
use App\Http\Presenters\MenuPresenter;
use App\Http\Presenters\ReceiptPresenter;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2027-02-10 10:00'));
    $this->product = Product::query()->where('is_active', true)->whereDoesntHave('variants')->whereDoesntHave('modifierGroups')->firstOrFail();
    $snacks = Category::create(['outlet_id' => $this->product->outlet_id, 'name' => 'Snack Ramadhan', 'sort' => 99, 'is_active' => true]);
    $this->snack = $this->product->replicate();
    $this->snack->fill(['category_id' => $snacks->id, 'name' => 'Kurma', 'sku' => null])->save();
    app(BookingConfig::class)->save(['enabled' => true, 'package_categories' => [$this->product->category_id], 'addon_categories' => [$this->snack->category_id]]);
    Storage::fake('local');
    $this->form = fn (array $over = []) => $over + [
        'proof' => UploadedFile::fake()->image('slip.jpg'), 'transfer_amount' => 50000,
        'name' => 'Sari', 'phone' => '081234567890', 'date' => '2027-02-12', 'pax' => 4,
        'items' => [['product_id' => $this->product->id, 'qty' => 2]],
    ];
});

it('is closed until switched on', function () {
    app(BookingConfig::class)->save(['enabled' => false]);

    $this->post('/booking', ($this->form)())->assertSessionHas('error');
    expect(Booking::count())->toBe(0);
});

it('takes a guest booking, with the minimum deposit counting every seat', function () {
    $this->get('/booking')->assertOk();
    $this->post('/booking', ($this->form)(['instagram' => '@sari.id']))->assertRedirect();

    $b = Booking::firstOrFail();
    $service = app(BookingService::class);
    expect($b->instagram)->toBe('sari.id')
        ->and($b->status)->toBe('pending')
        ->and($b->total)->toBe($service->total($b->outlet_id, [['line_total' => $this->product->base_price * 2]]))
        ->and($b->dp_required)->toBe((int) ceil(max($b->total, 4 * $service->cheapestPackage($b->outlet_id, '2027-02-12')) / 2));
    $this->get("/booking/{$b->token}")->assertOk();
});

it('holds guests to the closing time and the package rule, but not the team', function () {
    $this->post('/booking', ($this->form)(['items' => [['product_id' => $this->snack->id, 'qty' => 2]]]))->assertSessionHas('error');

    $this->travelTo(CarbonImmutable::parse('2027-02-12 15:01'));
    $this->post('/booking', ($this->form)())->assertSessionHas('error');
    expect(Booking::count())->toBe(0);

    $this->actingAs(userWithRole('owner'))->post('/admin/bookings', ($this->form)(['items' => [['product_id' => $this->snack->id, 'qty' => 2]]]))->assertSessionHasNoErrors();
    expect(Booking::firstOrFail()->source)->toBe('staff');
});

it('keeps the team page for people with the booking permission', function () {
    $this->actingAs(userWithRole('waiter'))->get('/admin/bookings')->assertForbidden();
    $this->actingAs(userWithRole('manager'))->get('/admin/bookings?date=2027-02-12')->assertOk();
});

it('books the deposit as money owed, then kept or handed back on cancelling', function () {
    $owner = userWithRole('owner');
    $transfer = PaymentMethod::where('type', 'transfer')->firstOrFail();
    $owed = fn () => (int) JournalEntry::query()->join('journal_lines', 'journal_lines.journal_entry_id', '=', 'journal_entries.id')
        ->where('journal_lines.account_id', SystemAccount::BookingDeposit->resolve($transfer->outlet_id)->id)->selectRaw('SUM(credit - debit) v')->value('v');

    foreach ([true, false] as $return) {
        $this->post('/booking', ($this->form)());
        $b = Booking::latest('id')->firstOrFail();
        $this->actingAs($owner)->post("/admin/bookings/{$b->id}/payments", ['amount' => 50000, 'payment_method_id' => $transfer->id])->assertSessionHasNoErrors();
        expect($b->load('payments')->paid())->toBe(50000)->and($owed())->toBe(50000);

        $this->post("/admin/bookings/{$b->id}/cancel", ['return_deposit' => $return])->assertSessionHasNoErrors();
        expect($b->refresh()->dp_outcome)->toBe($return ? 'returned' : 'forfeited')->and($owed())->toBe(0);
    }
});

it('becomes an order on its table at kitchen time and takes the deposit off the bill', function () {
    $owner = userWithRole('owner');
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $table = Table::query()->firstOrFail();
    $this->post('/booking', ($this->form)(['date' => '2027-02-10']));
    $b = Booking::firstOrFail();
    $service = app(BookingService::class);

    expect(fn () => $service->send($b, $owner))->toThrow(OrderException::class);
    $this->actingAs($owner)->post("/admin/bookings/{$b->id}/confirm");
    $this->post("/booking-list/{$b->id}/tables", ['table_ids' => [$table->id]]);
    $this->post("/admin/bookings/{$b->id}/payments", ['amount' => 20000, 'payment_method_id' => PaymentMethod::where('type', 'transfer')->value('id')]);

    $this->artisan('bookings:send');
    expect($b->refresh()->sent_at)->toBeNull();

    $this->travelTo(CarbonImmutable::parse('2027-02-10 14:31'));
    $this->artisan('bookings:send');
    $order = $b->refresh()->order;
    expect($order)->not->toBeNull()->and($order->table_id)->toBe($table->id)->and($order->items)->toHaveCount(1)
        ->and($order->grand_total)->toBe($b->total)->and($service->unusedDeposit($order->id))->toBe(20000);

    $bill = $order->bills()->firstOrFail();
    $this->actingAs($cashier)->postJson("/pos/bills/{$bill->id}/deposit")->assertOk();
    expect($bill->refresh()->paid_total)->toBe(20000)->and($service->unusedDeposit($order->id))->toBe(0);
    $this->postJson("/pos/bills/{$bill->id}/deposit")->assertStatus(422);
});

it('reports bookings by arrival date and exports them', function () {
    $this->post('/booking', ($this->form)());
    $owner = userWithRole('owner');

    $props = $this->actingAs($owner)->get('/admin/bookings-report?from=2027-02-01&to=2027-02-28')->assertOk()->viewData('page')['props'];
    expect($props['summary']['bookings'])->toBe(1)->and($props['summary']['pax'])->toBe(4)->and($props['menu'][0]['qty'])->toBe(2);
    $this->get('/admin/bookings-report/export?from=2027-02-01&to=2027-02-28')->assertOk()->assertDownload();
    $this->get('/admin/bookings-report/export?from=2027-02-01&to=2027-02-28&format=pdf')->assertOk()->assertDownload();
    $this->actingAs(userWithRole('waiter'))->get('/admin/bookings-report')->assertForbidden();
});

it('shows the area photo and note that were uploaded on the table page', function () {
    Storage::fake('public');
    $area = Area::query()->firstOrFail();

    $this->actingAs(userWithRole('owner'))->post("/admin/areas/{$area->id}", [
        '_method' => 'put', 'name' => $area->name, 'note' => 'Outdoor', 'photo' => UploadedFile::fake()->image('a.jpg', 1600, 900),
    ])->assertSessionHasNoErrors();
    $seen = collect($this->get('/booking')->viewData('page')['props']['areas'])->firstWhere('id', $area->id);
    expect($seen['note'])->toBe('Outdoor')->and($seen['photo'])->not->toBeNull();

    $this->post("/admin/areas/{$area->id}", ['_method' => 'put', 'name' => $area->name, 'remove_photo' => 1]);
    expect($area->refresh()->photo_path)->toBeNull();
});

it('shows the ambience photos the team uploads on the booking page', function () {
    Storage::fake('public');
    $owner = userWithRole('owner');

    $this->actingAs($owner)->post('/admin/bookings/photos', ['photos' => [UploadedFile::fake()->image('a.jpg', 1600, 900), UploadedFile::fake()->image('b.jpg', 900, 900)]])
        ->assertSessionHasNoErrors();
    expect($this->get('/booking')->viewData('page')['props']['photos'])->toHaveCount(2);

    $path = app(BookingConfig::class)->all()['photos'][0];
    $this->delete('/admin/bookings/photos', ['path' => $path])->assertSessionHasNoErrors();
    expect(app(BookingConfig::class)->all()['photos'])->toHaveCount(1);
});

it('says what the total and the minimum down payment are made of', function () {
    $items = ($this->form)()['items'];
    $quote = $this->postJson('/booking/quote', ['date' => ($this->form)()['date'], 'pax' => 20, 'items' => $items])->assertOk()->json();

    expect($quote['subtotal'] + array_sum(array_column(array_filter($quote['charges'], fn ($c) => ! $c['inclusive']), 'amount')) + $quote['rounding'])->toBe($quote['total'])
        ->and($quote['floor'])->toBe(20 * $quote['cheapest'])
        ->and($quote['dp'])->toBe((int) ceil(max($quote['total'], $quote['floor']) * 0.5));
});

it('refuses a guest booking with fewer packages than people only in strict mode', function () {
    $short = ($this->form)(['pax' => 30]);
    app(BookingConfig::class)->save(['strict_package' => true]);
    $this->post('/booking', $short)->assertSessionHas('error');
    expect(Booking::count())->toBe(0);

    app(BookingConfig::class)->save(['strict_package' => false]);
    $this->post('/booking', $short)->assertSessionMissing('error');
    expect(Booking::count())->toBe(1);
});

it('takes a transfer slip with the booking and counts the money only after the team accepts it', function () {
    // no account filled in yet: a slip is still required
    $this->post('/booking', ($this->form)(['proof' => null, 'transfer_amount' => null]))->assertSessionHasErrors('proof');
    expect(Booking::count())->toBe(0);

    $this->post('/booking', ($this->form)())->assertSessionHasNoErrors();
    $b = Booking::with('payments')->firstOrFail();
    $slip = $b->payments->first();
    expect($b->paid())->toBe(0)->and($slip->status)->toBe('pending');
    Storage::disk('local')->assertExists($slip->proof_path);
    $this->get("/admin/bookings/{$b->id}/proof/{$slip->id}")->assertRedirect();

    $owner = userWithRole('owner');
    $method = PaymentMethod::query()->where('type', 'transfer')->orWhere('type', 'qris')->value('id');
    $this->actingAs($owner)->get("/admin/bookings/{$b->id}/proof/{$slip->id}")->assertOk();
    $this->post("/admin/bookings/{$b->id}/proof/{$slip->id}", ['accept' => true, 'amount' => 48000, 'payment_method_id' => $method])->assertSessionHasNoErrors();
    expect($b->fresh()->load('payments')->paid())->toBe(48000);
});

it('keeps a phone number the way wa.me wants it, however it was typed', function (string $typed) {
    expect(BookingService::whatsapp($typed))->toBe('6281234567890');
})->with(['081234567890', '+62 812-3456-7890', '6281234567890', '81234567890', '+62 0812 3456 7890', '006281234567890']);

it('will not open the public link for manual transfer without an account to send to', function () {
    $settings = ['enabled' => true, 'cutoff_time' => '15:00', 'print_time' => '14:30', 'dp_percent' => 50, 'package_categories' => [$this->product->category_id], 'rules' => 'x', 'strict_package' => false];
    $this->actingAs(userWithRole('owner'))->post('/admin/booking-settings', $settings)->assertSessionHas('error');
    $this->post('/admin/booking-settings', $settings + ['transfer_info' => 'BCA 123'])->assertSessionHas('success');
});

it('numbers bookings in order and keeps the number when the booking is changed', function () {
    $this->post('/booking', ($this->form)());
    $this->post('/booking', ($this->form)());
    expect(Booking::orderBy('id')->pluck('code')->all())->toBe(['BK-27-0001', 'BK-27-0002']);

    $b = Booking::orderBy('id')->firstOrFail();
    $this->put("/booking/{$b->token}", ($this->form)(['pax' => 6, 'date' => '2027-02-13']))->assertSessionHasNoErrors();
    expect($b->fresh()->code)->toBe('BK-27-0001')->and($b->fresh()->pax)->toBe(6)->and(Booking::count())->toBe(2);
});

it('puts a cash deposit in the open drawer and takes it out again when handed back', function () {
    $owner = userWithRole('owner');
    $cash = PaymentMethod::where('type', 'cash')->firstOrFail();
    $this->post('/booking', ($this->form)());
    $b = Booking::firstOrFail();
    $pay = fn () => $this->actingAs($owner)->post("/admin/bookings/{$b->id}/payments", ['amount' => 40000, 'payment_method_id' => $cash->id]);

    $pay()->assertSessionHas('error');
    expect($b->payments()->where('status', 'paid')->count())->toBe(0);

    $shift = app(OpenShiftAction::class)->handle($owner, 100000);
    $pay()->assertSessionHas('success');
    $this->post("/admin/bookings/{$b->id}/cancel", ['return_deposit' => true])->assertSessionHas('success');
    expect($shift->movements()->where('direction', 'in')->sum('amount'))->toEqual(40000)
        ->and($shift->movements()->where('direction', 'out')->sum('amount'))->toEqual(40000);
});

it('lets floor and kitchen staff see who is coming and what to prepare, without phones or money', function () {
    $this->post('/booking', ($this->form)());

    foreach (['waiter', 'kitchen', 'cashier'] as $role) {
        $this->actingAs(userWithRole($role))->get('/booking-list?date=2027-02-12')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('staffing/bookings')->has('bookings', 1)->has('menu', 1)->has('days', 1)
                ->where('menu.0.qty', 2)->missing('bookings.0.phone')->missing('bookings.0.total'));
    }
});

it('seats a party on joined tables, keeps others off them, and joins them on the till', function () {
    $tables = Table::query()->limit(2)->pluck('id')->all();
    $this->post('/booking', ($this->form)(['date' => '2027-02-10']));
    $this->post('/booking', ($this->form)(['date' => '2027-02-10', 'name' => 'Budi']));
    [$a, $b] = Booking::orderBy('id')->get()->all();

    $this->actingAs(userWithRole('kitchen'))->post("/booking-list/{$a->id}/tables", ['table_ids' => $tables])->assertForbidden();
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $this->actingAs($cashier)->post("/booking-list/{$a->id}/tables", ['table_ids' => $tables])->assertSessionHas('success');
    $this->post("/booking-list/{$b->id}/tables", ['table_ids' => [$tables[1]]])->assertSessionHas('error');
    $this->get('/booking-list?date=2027-02-10')->assertInertia(fn (Assert $page) => $page->where('seating', fn ($areas) => collect($areas)
        ->flatMap(fn ($x) => $x['tables'])->whereNotNull('booking')->count() === 2));

    $owner = userWithRole('owner');
    $this->actingAs($owner)->post("/admin/bookings/{$a->id}/confirm");
    app(BookingService::class)->send($a->fresh(), $owner);
    expect(Table::query()->whereIn('id', $tables)->pluck('group_id')->unique()->filter())->toHaveCount(1);
});

it('takes a two hundred seat party, and keeps a huge range out of the PDF', function () {
    $this->actingAs(userWithRole('owner'))
        ->post('/admin/bookings', ($this->form)(['pax' => 200, 'items' => [['product_id' => $this->product->id, 'qty' => 200]]]))
        ->assertSessionHasNoErrors();
    expect(session('error'))->toBeNull();
    $b = Booking::firstOrFail();
    expect($b->lines[0]['row']['qty'])->toBe(200);

    foreach (range(1, 300) as $i) {
        $b->replicate()->fill(['code' => "X-{$i}", 'token' => "token{$i}"])->save();
    }
    $this->get('/admin/bookings-report/export?from=2027-02-12&to=2027-02-12&format=pdf')->assertSessionHas('error');
});

it('never collects the down payment twice, on the phone or at the till', function () {
    $owner = userWithRole('owner');
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $table = Table::query()->firstOrFail();
    $this->post('/booking', ($this->form)(['date' => '2027-02-10']));
    $b = Booking::firstOrFail();
    $this->actingAs($owner)->post("/admin/bookings/{$b->id}/confirm");
    $this->post("/booking-list/{$b->id}/tables", ['table_ids' => [$table->id]]);
    $this->post("/admin/bookings/{$b->id}/payments", ['amount' => 20000, 'payment_method_id' => PaymentMethod::where('type', 'transfer')->value('id')]);
    app(BookingService::class)->send($b->refresh(), $owner);
    $order = $b->refresh()->order;
    $bill = $order->bills()->firstOrFail();

    app(SettingsRepository::class)->set('qris.enabled', true);
    app(SettingsRepository::class)->set('qris.provider', 'fake');
    expect(app(OnlinePaymentService::class)->start($order)->amount)->toBe($bill->remaining() - 20000)
        ->and($this->getJson("/m/{$table->qr_token}/status")->json('paid'))->toBe(20000);

    $preBill = ReceiptPresenter::forBill($bill);
    expect($preBill['deposit'])->toBe(20000)->and($preBill['due'])->toBe($bill->remaining() - 20000);

    $cash = PaymentMethod::where('type', 'cash')->value('id');
    $due = $bill->remaining() - 20000;
    app(RecordPaymentAction::class)->handle($bill, $cashier, $cash, $due, 'till-1');
    expect($bill->refresh()->status->value)->toBe('paid')
        ->and((int) $bill->payments()->sum('amount'))->toBe($bill->grand_total)
        ->and($bill->payments()->count())->toBe(2)
        ->and(app(BookingService::class)->unusedDeposit($order->id))->toBe(0);
});

it('marks a booked table on the till until the order reaches it', function () {
    $owner = userWithRole('owner');
    $table = Table::query()->firstOrFail();
    $this->post('/booking', ($this->form)(['date' => '2027-02-10']));
    $b = Booking::firstOrFail();
    $mark = fn () => collect(MenuPresenter::floor($table->outlet_id))->flatMap(fn (array $a) => $a['tables'])->firstWhere('id', $table->id)['booking'];

    expect($mark())->toBeNull();
    $this->actingAs($owner)->post("/booking-list/{$b->id}/tables", ['table_ids' => [$table->id]]);
    expect($mark())->toBe(['name' => 'Sari', 'pax' => 4]);

    $this->post("/admin/bookings/{$b->id}/confirm");
    app(BookingService::class)->send($b->refresh(), $owner);
    expect($mark())->toBeNull();
});
