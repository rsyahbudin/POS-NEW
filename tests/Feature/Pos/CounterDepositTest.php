<?php

use App\Domain\Booking\BookingService;
use App\Domain\Booking\CounterDeposits;
use App\Domain\Booking\Models\Booking;
use App\Domain\Floor\Models\Table;
use App\Domain\Notification\DailyReportDetails;
use App\Domain\Notification\ReportDelivery;
use App\Domain\Ordering\Models\Order;
use App\Domain\Shift\ShiftCash;
use App\Domain\Shift\ZReport;
use App\Domain\Shift\ZReportSummary;
use App\Support\BusinessDate;

function recordDp(int $amount = 20000, string $type = 'transfer', ?string $paidOn = null): array
{
    return [
        'name' => 'Sari', 'phone' => '081234567890', 'date' => now()->addDays(5)->toDateString(), 'pax' => 4, 'amount' => $amount,
        'payment_method_id' => method($type)->id, 'paid_on' => $paidOn ?? BusinessDate::for(),
    ];
}

it('records a down payment on the day it arrived and takes it off the bill later', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $yesterday = now()->subDay()->toDateString();
    $this->actingAs($cashier)->post('/dp', recordDp(20000, 'transfer', $yesterday))->assertSessionHas('success');
    $dp = Booking::query()->where('kind', 'dp')->sole();
    expect($dp->code)->toStartWith('DI-');

    $order = placeOrder($cashier);
    $this->actingAs($cashier)->postJson("/pos/orders/{$order->id}/dp/{$dp->id}")->assertOk()->assertJsonPath('order.deposit_left', 20000);
    pay($order->refresh(), $cashier, 'cash', 24000);

    expect($order->refresh()->status->value)->toBe('paid')
        ->and(app(BookingService::class)->unusedDeposit($order->id))->toBe(0);
    $details = app(DailyReportDetails::class);
    expect($details->for($yesterday)['deposits'])->toMatchArray(['used' => 0, 'outstanding' => 20000])
        ->and($details->for($yesterday)['deposits']['received'])->toHaveCount(1)
        ->and($details->for(BusinessDate::for())['deposits'])->toMatchArray(['used' => 20000, 'outstanding' => 0, 'received' => []]);

    $report = app(ReportDelivery::class);
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($yesterday));
    expect($report->dailyHtml($yesterday, $summary))->toContain('DP pelanggan', 'masih disimpan')
        ->and(view('emails.daily-report', $report->dailyData($yesterday, $summary))->render())->not->toContain('<td>Service</td>')
        ->and($report->dailyTextFor('Kemarin', $summary, $yesterday))->not->toContain('Service:')
        ->and($report->dailyTextFor('Kemarin', $summary, $yesterday))->toContain('DP diterima')
        ->and(view('emails.daily-report', $report->dailyData($yesterday, $summary))->render())->toContain('DP pelanggan', 'Sari');
});

it('hands back or keeps what was not used, and refuses cash dated another day', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 0);
    $this->actingAs($cashier)->post('/dp', recordDp(50000, 'cash', now()->subDay()->toDateString()))->assertSessionHas('error');
    $this->actingAs($cashier)->post('/dp', recordDp(50000, 'cash'))->assertSessionHas('success');
    $dp = Booking::query()->where('kind', 'dp')->sole();

    $this->actingAs($cashier)->post("/dp/{$dp->id}/settle", ['return' => true])->assertSessionHas('success');
    expect($dp->refresh()->dp_outcome)->toBe('returned')
        ->and($dp->status)->toBe('cancelled')
        ->and((int) $shift->movements()->where('direction', 'out')->sum('amount'))->toBe(50000)
        ->and(app(DailyReportDetails::class)->for(BusinessDate::for())['deposits']['outstanding'])->toBe(0);
    $this->actingAs($cashier)->post("/dp/{$dp->id}/settle", ['return' => true])->assertSessionHas('error');
});

it('keeps what is left after a small bill, and lets an unused one be taken off again', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $deposits = app(CounterDeposits::class);
    $dp = $deposits->record($cashier->outlet_id, recordDp(100000), $cashier);
    $order = placeOrder($cashier);
    $deposits->attach($dp, $order, $cashier);
    $deposits->detach($dp->refresh(), $order, $cashier);
    expect($dp->refresh()->order_id)->toBeNull();

    $deposits->attach($dp, $order, $cashier);
    app(BookingService::class)->applyDeposit($order->bills()->firstOrFail(), $cashier);
    expect($deposits->left($dp->refresh()))->toBe(56000);
    $deposits->settle($dp, false, $cashier);
    expect($dp->refresh()->dp_closed_amount)->toBe(56000)->and($dp->status)->toBe('confirmed');
});

it('keeps down payments to people who may record them, and out of the Ramadan pages', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $this->actingAs(userWithRole('waiter'))->get('/bookings')->assertForbidden();
    $this->actingAs($cashier)->get('/bookings')->assertOk();
    app(CounterDeposits::class)->record($cashier->outlet_id, recordDp(), $cashier);
    $visit = now()->addDays(5)->toDateString();
    $this->actingAs(userWithRole('owner'))->get("/admin/bookings?date={$visit}")->assertInertia(fn ($page) => $page->has('bookings', 0));
});

it('books without money, can be edited and topped up, and shows the bill total', function () {
    $cs = userWithRole('cashier');
    openShiftFor($cs, 0);
    $data = collect(recordDp())->except(['amount', 'payment_method_id', 'paid_on'])->all();
    $this->actingAs($cs)->post('/dp', $data)->assertSessionHas('success');
    $dp = Booking::query()->where('kind', 'dp')->sole();
    expect($dp->paid())->toBe(0);

    $later = now()->addDays(9)->toDateString();
    $this->actingAs($cs)->put("/dp/{$dp->id}", ['date' => $later, 'pax' => 12] + $data)->assertSessionHas('success');
    expect($dp->refresh()->pax)->toBe(12)->and($dp->date->toDateString())->toBe($later);

    $order = placeOrder($cs);
    $this->actingAs($cs)->getJson("/pos/orders/{$order->id}/dp")->assertOk()->assertJsonCount(1, 'deposits');
    $this->actingAs($cs)->postJson("/pos/orders/{$order->id}/dp/{$dp->id}")->assertOk();
    $this->actingAs($cs)->post("/dp/{$dp->id}/pay", ['amount' => 10000, 'payment_method_id' => method('transfer')->id, 'paid_on' => BusinessDate::for()])
        ->assertSessionHas('success');
    pay($order->refresh(), $cs, 'cash', 34000);

    $shown = app(CounterDeposits::class)->present($dp->refresh());
    expect($shown)->toMatchArray(['bill_total' => 44000, 'amount' => 10000, 'left' => 0, 'active' => false]);
});

it('does not count the same money twice on a second bill, and cancels a booking without money', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $deposits = app(CounterDeposits::class);
    $dp = $deposits->record($cashier->outlet_id, recordDp(100000), $cashier);
    $order = placeOrder($cashier);
    $deposits->attach($dp, $order, $cashier);
    app(BookingService::class)->applyDeposit($order->bills()->firstOrFail(), $cashier);

    $this->actingAs($cashier)->postJson('/pos/orders/'.placeOrder($cashier)->id."/dp/{$dp->id}")->assertStatus(422);

    $empty = $deposits->record($cashier->outlet_id, collect(recordDp())->except(['amount', 'payment_method_id', 'paid_on'])->all(), $cashier);
    $this->actingAs($cashier)->post("/dp/{$empty->id}/cancel")->assertSessionHas('success');
    expect($empty->refresh()->status)->toBe('cancelled');
});

it('keeps a pre-ordered menu and puts it on the bill once when asked', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $data = collect(recordDp())->except(['amount', 'payment_method_id', 'paid_on'])->all()
        + ['items' => [['product_id' => product('Americano')->id, 'qty' => 3]]];
    $this->actingAs($cashier)->post('/dp', $data)->assertSessionHas('success');
    $dp = Booking::query()->where('kind', 'dp')->sole();
    expect($dp->lines)->toHaveCount(1)->and($dp->total)->toBeGreaterThan(0);

    $visit = $dp->date->toDateString();
    $this->actingAs($cashier)->get("/booking-list?type=dinein&date={$visit}")
        ->assertInertia(fn ($page) => $page->where('type', 'dinein')->has('bookings', 1)->has('menu', 1));

    $order = placeOrder($cashier);
    $url = "/pos/orders/{$order->id}/dp/{$dp->id}";
    $this->actingAs($cashier)->postJson($url, ['with_menu' => true])->assertOk();
    expect($order->refresh()->items()->sum('qty'))->toBe(5)->and($dp->refresh()->sent_at)->not->toBeNull();
    $this->actingAs($cashier)->postJson($url, ['with_menu' => true])->assertStatus(422);
    $this->actingAs($cashier)->put("/dp/{$dp->id}", ['items' => [['product_id' => product('Americano')->id, 'qty' => 1]]] + $data)->assertSessionHas('error');
});

it('lets a waiter seat arrived guests, which sends their menu to their table', function () {
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    $data = collect(recordDp())->except(['amount', 'payment_method_id', 'paid_on'])->all()
        + ['items' => [['product_id' => product('Americano')->id, 'qty' => 4]]];
    $dp = app(CounterDeposits::class)->record($cashier->outlet_id, $data, $cashier);
    $waiter = userWithRole('waiter');
    $table = Table::query()->where('outlet_id', $cashier->outlet_id)->firstOrFail();
    $url = "/booking-list/dinein/{$dp->id}/seat";

    $this->actingAs($waiter)->post($url, ['table_ids' => [$table->id]])->assertSessionHas('error');
    $dp->update(['date' => now()->toDateString()]);
    $this->actingAs($waiter)->post($url, ['table_ids' => [$table->id]])->assertSessionHas('success');
    $order = Order::query()->findOrFail($dp->refresh()->order_id);
    expect($order->table_id)->toBe($table->id)->and((int) $order->items()->sum('qty'))->toBe(4)->and($dp->sent_at)->not->toBeNull();
    $this->actingAs($waiter)->post($url, ['table_ids' => [$table->id]])->assertSessionHas('error');
});

it('lists non-cash booking money on the shift it came in, apart from sales', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 100000);
    $book = fn (string $type, int $amount, ?string $paidOn = null) => $this->actingAs($cashier)->post('/dp', recordDp($amount, $type, $paidOn))->assertSessionHas('success');

    $book('card', 200000);
    $book('transfer', 50000, now()->subDay()->toDateString());
    $book('cash', 25000);

    $cash = app(ShiftCash::class);
    expect(array_column($cash->bookingMoney($shift->refresh()), 'total'))->toBe([200000])
        ->and($cash->summarize($shift)['expected'])->toBe(125000);
});
