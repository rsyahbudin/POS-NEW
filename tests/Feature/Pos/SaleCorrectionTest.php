<?php

use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Payment\Actions\CorrectSaleAction;
use App\Domain\Shift\Actions\CloseShiftAction;
use App\Domain\Shift\ShiftCash;

it('corrects a paid sale of a closed shift all the way through payment, journal and cash count', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 0);
    enableTax();
    $order = placeOrder();
    $payment = pay($order);
    $wrong = $order->fresh()->grand_total;

    // the drawer really held the right amount, which was Rp 8.000 less than the till says
    $item = $order->items()->firstOrFail();
    app(CloseShiftAction::class)->handle($shift, $cashier, $wrong - 8800, 0, null, 'salah input');
    expect($shift->fresh()->difference)->toBe(-8800)->and(accountBalance('cash_variance'))->toBe(8800);

    $result = app(CorrectSaleAction::class)->handle($order, [$item->id => ['unit_price' => $item->unit_price - 4000]], userWithRole('owner'), 'harga salah');

    $order->refresh();
    $bill = $order->bills()->firstOrFail();
    expect($order->grand_total)->toBeLessThan($wrong)
        ->and($order->paid_total)->toBe($order->grand_total)
        ->and($bill->grand_total)->toBe($order->grand_total)->and($bill->paid_total)->toBe($order->grand_total)
        ->and($payment->fresh()->amount)->toBe($order->grand_total)
        ->and($order->subtotal)->toBe(($item->unit_price - 4000) * 2);

    // expected cash follows the corrected sale, so the count that was right now shows no difference
    $summary = app(ShiftCash::class)->summarize($shift->fresh());
    expect($shift->fresh()->expected_cash)->toBe($summary['expected'])
        ->and($shift->fresh()->difference)->toBe($shift->fresh()->counted_cash - $summary['expected'])
        ->and($result['shift']['closed'])->toBeTrue();
    assertJournalsBalanced();
    expect(accountBalance('sales_revenue'))->toBe(-$order->subtotal);
    $this->assertDatabaseHas('activity_log', ['event' => 'sale.corrected']);
});

it('drops a doubled option and takes its price off the line', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    pay($order);
    $item = $order->items()->firstOrFail();
    $item->update(['unit_price' => 24000, 'line_total' => 48000, 'modifiers_snapshot' => [
        ['group' => 'Sambal', 'name' => 'Bawang', 'price_delta' => 1000],
        ['group' => 'Sambal', 'name' => 'Bawang', 'price_delta' => 1000],
    ], 'modifier_ids' => [1, 1]]);

    app(CorrectSaleAction::class)->handle($order, [$item->id => ['unit_price' => 23000, 'keep' => [0]]], userWithRole('owner'), 'opsi dobel');

    expect($item->fresh()->modifiers_snapshot)->toHaveCount(1)->and($item->fresh()->line_total)->toBe(46000);
    assertJournalsBalanced();
});

it('previews without saving anything', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    pay($order);
    $item = $order->items()->firstOrFail();
    $before = $order->fresh()->grand_total;

    $result = app(CorrectSaleAction::class)->handle($order, [$item->id => ['unit_price' => 1000]], userWithRole('owner'), '', dryRun: true);

    expect($result['dry_run'])->toBeTrue()->and($result['after']['grand_total'])->toBeLessThan($before)
        ->and($order->fresh()->grand_total)->toBe($before)->and($item->fresh()->unit_price)->toBe(22000);
    $this->assertDatabaseMissing('activity_log', ['event' => 'sale.corrected']);
});

it('refuses what it cannot keep consistent', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    $payment = pay($order);
    $item = $order->items()->firstOrFail();

    expect(fn () => app(CorrectSaleAction::class)->handle($order, [$item->id => ['unit_price' => $item->unit_price]], userWithRole('owner'), 'x'))
        ->toThrow(OrderException::class, 'Tidak ada yang berubah');

    $payment->update(['refunded_total' => 1000]);
    $order->update(['refunded_total' => 1000]);
    expect(fn () => app(CorrectSaleAction::class)->handle($order, [$item->id => ['unit_price' => 1000]], userWithRole('owner'), 'x'))
        ->toThrow(OrderException::class, 'refund');
});

it('fixes a whole day from the command: a price, doubled options, preview first', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    pay($order);
    $item = $order->items()->firstOrFail();
    $item->update(['unit_price' => 24000, 'line_total' => 48000, 'modifiers_snapshot' => [
        ['group' => 'Sambal', 'name' => 'Bawang', 'price_delta' => 1000],
        ['group' => 'Sambal', 'name' => 'Bawang', 'price_delta' => 1000],
    ], 'modifier_ids' => [1, 1]]);
    $day = $order->business_date->toDateString();
    $name = $item->name_snapshot;

    $this->artisan('pos:correct-sales', ['date' => $day, '--list' => true])->expectsOutputToContain($name)->assertSuccessful();

    // preview changes nothing
    $this->artisan('pos:correct-sales', ['date' => $day, '--set' => ["{$name}=20000"], '--dedupe-options' => true])->assertSuccessful();
    expect($item->fresh()->unit_price)->toBe(24000);

    $this->artisan('pos:correct-sales', ['date' => $day, '--set' => ["{$name}=20000"], '--dedupe-options' => true, '--apply' => true])->assertFailed();
    $this->artisan('pos:correct-sales', ['date' => $day, '--set' => ["{$name}=20000"], '--dedupe-options' => true, '--apply' => true, '--reason' => 'salah input', '--no-interaction' => true])->assertSuccessful();

    // 20.000 for the dish plus the one option that is left (1.000)
    expect($item->fresh()->unit_price)->toBe(21000)->and($item->fresh()->modifiers_snapshot)->toHaveCount(1)
        ->and($order->fresh()->subtotal)->toBe(42000)->and($order->fresh()->paid_total)->toBe($order->fresh()->grand_total);
    assertJournalsBalanced();
});

it('only dedupes options when no price is given, and rejects a bad --set', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    pay($order);
    $item = $order->items()->firstOrFail();
    $day = $order->business_date->toDateString();

    $this->artisan('pos:correct-sales', ['date' => $day, '--set' => ['tanpa-sama-dengan']])->assertFailed();
    $this->artisan('pos:correct-sales', ['date' => $day])->assertFailed();
    $this->artisan('pos:correct-sales', ['date' => 'kemarin', '--dedupe-options' => true])->assertFailed();
    $this->artisan('pos:correct-sales', ['date' => $day, '--dedupe-options' => true, '--apply' => true, '--reason' => 'x', '--no-interaction' => true])->expectsOutputToContain('Tidak ada penjualan yang perlu dikoreksi')->assertSuccessful();
    expect($item->fresh()->unit_price)->toBe(22000);
});

it('renames an option in the history without touching any amount, payment or journal', function () {
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder();
    $payment = pay($order);
    $item = $order->items()->firstOrFail();
    $item->update(['modifiers_snapshot' => [['group' => 'Sambal', 'name' => 'Bawang', 'price_delta' => 0]], 'modifier_ids' => [1]]);
    $day = $order->business_date->toDateString();
    $journals = DB::table('journal_entries')->count();
    $before = $order->fresh()->only(['subtotal', 'grand_total', 'paid_total']);

    $this->artisan('pos:correct-sales', ['date' => $day, '--rename-option' => ['Bawang=Goreng'], '--apply' => true, '--reason' => 'ganti nama', '--no-interaction' => true])->assertSuccessful();

    expect($item->fresh()->modifiers_snapshot[0]['name'])->toBe('Goreng')
        ->and($order->fresh()->only(['subtotal', 'grand_total', 'paid_total']))->toBe($before)
        ->and($payment->fresh()->amount)->toBe($before['grand_total'])
        ->and(DB::table('journal_entries')->count())->toBe($journals);
});
