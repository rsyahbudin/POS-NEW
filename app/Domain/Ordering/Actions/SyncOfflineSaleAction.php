<?php

namespace App\Domain\Ordering\Actions;

use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Actions\RecordPaymentAction;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\Bill;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Settings\OutletContext;
use App\Domain\Shift\ShiftResolver;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;

/**
 * Replays one emergency sale that was rung up on the cashier's device while the internet was down: a takeaway order paid in
 * cash. The server prices it again from the live menu, so the receipt printed offline can differ by promos or tax. Safe to
 * send twice: the client's uuid identifies the sale.
 */
class SyncOfflineSaleAction
{
    public function __construct(private PlaceOrderAction $place, private RecordPaymentAction $pay, private ShiftResolver $shifts, private OutletContext $outlet) {}

    /**
     * @param  array<string, mixed>  $sale  uuid, offline_at (ISO), customer_name, tendered, items[]
     * @return array{order: Order, duplicate: bool, total_differs: bool}
     */
    public function handle(User $user, array $sale): array
    {
        $uuid = (string) $sale['uuid'];
        $existing = Order::query()->where('offline_uuid', $uuid)->first();
        if ($existing !== null) {
            return ['order' => $existing, 'duplicate' => true, 'total_differs' => false];
        }
        if ($this->shifts->forUser($user) === null) {
            throw new OrderException('Belum ada shift terbuka. Buka shift dulu, penjualan tetap aman di perangkat.');
        }

        $method = PaymentMethod::query()->where('outlet_id', $this->outlet->id())->where('is_active', true)->where('type', PaymentMethodType::Cash)->orderBy('sort')->first()
            ?? throw new OrderException('Metode bayar tunai belum ada.');

        $order = $this->place->handle($user, [
            'type' => 'takeaway',
            'customer_name' => $sale['customer_name'] ?? null,
            'items' => $sale['items'],
        ]);
        $order->forceFill(['offline_uuid' => $uuid, 'offline_at' => CarbonImmutable::parse((string) $sale['offline_at'])])->save();

        $order->refresh();
        $bill = Bill::query()->where('order_id', $order->id)->where('is_unallocated', false)->orderBy('id')->firstOrFail();
        $tendered = max((int) ($sale['tendered'] ?? 0), (int) $bill->grand_total);
        $this->pay->handle($bill, $user, $method->id, $tendered, 'offline-'.$uuid);

        $expected = (int) ($sale['total'] ?? 0);
        $differs = $expected > 0 && $expected !== (int) $bill->grand_total;
        Audit::log('offline.synced', $order, ['uuid' => $uuid, 'offline_at' => $sale['offline_at'], 'device_total' => $expected, 'server_total' => (int) $bill->grand_total], $user);

        return ['order' => $order->refresh(), 'duplicate' => false, 'total_differs' => $differs];
    }
}
