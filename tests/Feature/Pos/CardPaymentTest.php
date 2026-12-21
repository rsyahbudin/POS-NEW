<?php

use App\Domain\Accounting\Models\JournalLine;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Payment\Actions\RecordPaymentAction;
use App\Domain\Payment\Actions\RefundPaymentAction;
use App\Domain\Payment\Models\Payment;

beforeEach(function () {
    openShiftFor(userWithRole('cashier'), 0);
    method('card')->update(['fee_bp' => 150]); // 1.5% MDR
});

function payCard($order, ?string $approval = 'APP123'): Payment
{
    $bill = $order->bills()->firstOrFail();

    return app(RecordPaymentAction::class)->handle($bill, userWithRole('cashier'), method('card')->id, $bill->remaining(), (string) Str::uuid(), $approval);
}

function balanceOf($account): int
{
    return (int) JournalLine::query()->where('account_id', $account->id)->sum('debit') - (int) JournalLine::query()->where('account_id', $account->id)->sum('credit');
}

it('records an EDC payment without an approval code and without any fee when the MDR is not known', function () {
    method('card')->update(['fee_bp' => 0]);
    $order = placeOrder(userWithRole('cashier'), null, 'takeaway');
    $payment = payCard($order, null);

    expect($payment->fee)->toBe(0)->and($payment->reference)->toBeNull();
    expect(balanceOf(method('card')->account))->toBe($payment->amount);
    assertJournalsBalanced();
});

it('keeps the MDR fee on the payment and books the net into the bank and the fee as an expense', function () {
    $order = placeOrder(userWithRole('cashier'), null, 'takeaway');
    $payment = payCard($order);
    $fee = (int) round($payment->amount * 0.015);

    expect($payment->fee)->toBe($fee)->and($payment->reference)->toBe('APP123');
    expect(balanceOf(method('card')->account))->toBe($payment->amount - $fee)
        ->and(balanceOf(SystemAccount::CardFee->resolve()))->toBe($fee);
    assertJournalsBalanced();
});

it('gives the fee share back on a partial refund and still balances', function () {
    $order = placeOrder(userWithRole('cashier'), null, 'takeaway');
    $payment = payCard($order);
    $fee = $payment->fee;

    app(RefundPaymentAction::class)->handle($payment, userWithRole('manager'), (int) ($payment->amount / 2), 'komplain', 'rf-card-1');

    $share = (int) round($fee * (int) ($payment->amount / 2) / $payment->amount);
    expect(balanceOf(SystemAccount::CardFee->resolve()))->toBe($fee - $share);
    assertJournalsBalanced();
});

it('charges no fee on cash, and only a card method may carry one', function () {
    $order = placeOrder(userWithRole('cashier'), null, 'takeaway');
    expect(pay($order)->fee)->toBe(0);

    $owner = userWithRole('owner');
    $this->actingAs($owner)->put('/admin/payment-methods/'.method('qris')->id, [
        'name' => 'QRIS', 'type' => 'qris', 'account_id' => method('qris')->account_id, 'fee_bp' => 300, 'is_active' => true,
    ])->assertRedirect();
    expect(method('qris')->fresh()->fee_bp)->toBe(0);

    $this->actingAs($owner)->put('/admin/payment-methods/'.method('card')->id, [
        'name' => 'EDC BCA', 'type' => 'card', 'account_id' => method('card')->account_id, 'fee_bp' => 70, 'is_active' => true,
    ])->assertRedirect();
    expect(method('card')->fresh()->fee_bp)->toBe(70);
});
