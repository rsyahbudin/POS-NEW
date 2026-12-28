<?php

use App\Domain\Floor\Models\Table;

it('gives the guest a receipt file for the order their phone followed, and nobody else', function () {
    $table = Table::query()->first();
    openShiftFor(userWithRole('cashier'), 0);
    $order = placeOrder(tableId: $table->id);
    $url = "/m/{$table->qr_token}/status";

    expect($this->getJson($url)->json('order'))->toBe($order->public_id);
    pay($order->fresh());

    // Once paid the table is empty for the next guest, but the phone that knows the order still gets the receipt.
    expect($this->getJson($url)->json('receipts'))->toBe([]);
    $pdf = $this->getJson("{$url}?order={$order->public_id}")->assertOk()->json('receipts.0.url');
    $res = $this->get($pdf)->assertOk()->assertHeader('content-type', 'application/pdf');
    expect($res->headers->get('content-disposition'))->toContain('attachment')->toContain($order->number);
});
