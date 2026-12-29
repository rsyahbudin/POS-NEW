<?php

use App\Domain\Booking\BookingService;
use App\Domain\Booking\CounterDeposits;
use App\Domain\Booking\Models\Booking;
use App\Domain\Notification\DailyReportDetails;
use App\Domain\Notification\ReportDelivery;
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
    expect($dp->code)->toStartWith('DP-');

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
    $this->actingAs(userWithRole('waiter'))->get('/dp')->assertForbidden();
    $this->actingAs($cashier)->get('/dp')->assertOk();
    app(CounterDeposits::class)->record($cashier->outlet_id, recordDp(), $cashier);
    $visit = now()->addDays(5)->toDateString();
    $this->actingAs(userWithRole('owner'))->get("/admin/bookings?date={$visit}")->assertInertia(fn ($page) => $page->has('bookings', 0));
});
