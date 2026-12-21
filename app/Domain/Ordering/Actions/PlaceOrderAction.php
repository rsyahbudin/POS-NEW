<?php

namespace App\Domain\Ordering\Actions;

use App\Domain\Floor\Actions\SyncTableStatusAction;
use App\Domain\Floor\Models\Table;
use App\Domain\Floor\TableParty;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Enums\OrderType;
use App\Domain\Ordering\Enums\RoundSource;
use App\Domain\Ordering\Enums\RoundStatus;
use App\Domain\Ordering\Events\OrderRoundConfirmed;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\ItemBuilder;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Ordering\StationLabels;
use App\Domain\Ordering\StockService;
use App\Domain\Payment\SplitGuard;
use App\Domain\Pricing\Actions\ApplyPromotionsAction;
use App\Domain\Pricing\Actions\RecalculateOrderAction;
use App\Domain\Printing\PrintDispatcher;
use App\Domain\Settings\OutletContext;
use App\Models\User;
use App\Support\Audit;
use App\Support\BusinessDate;
use App\Support\Realtime;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Cashier / waiter places a round. Adds to the table's open order when there is
 * one (each round = one kitchen ticket), otherwise opens a new order.
 */
class PlaceOrderAction
{
    public function __construct(
        private ItemBuilder $items,
        private StockService $stock,
        private DailyCounter $counter,
        private RecalculateOrderAction $recalculate,
        private ApplyPromotionsAction $promotions,
        private SyncTableStatusAction $syncTable,
        private OutletContext $outlet,
        private SplitGuard $split,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function handle(User $user, array $data): Order
    {
        $outletId = $this->outlet->id();
        $type = OrderType::from((string) $data['type']);

        if ($type === OrderType::DineIn && empty($data['table_id']) && empty($data['counter']) && empty($data['order_id'])) {
            throw new OrderException('Pilih meja untuk dine-in.');
        }
        if ($type === OrderType::Online && blank($data['platform'] ?? null)) {
            throw new OrderException('Isi nama platform untuk order online.');
        }

        $items = is_array($data['items'] ?? null) ? array_values($data['items']) : [];
        $rows = $this->items->build($items, $outletId);

        return DB::transaction(function () use ($user, $data, $type, $rows, $outletId) {
            $order = $this->resolveOrder($user, $data, $type, $outletId);
            $this->split->forNewItems($order);

            $round = OrderRound::create([
                'order_id' => $order->id,
                'source' => RoundSource::Pos,
                'status' => RoundStatus::Confirmed,
                'confirmed_by' => $user->id,
                'confirmed_at' => now(),
                'created_by' => $user->id,
            ]);

            foreach ($rows as $row) {
                $item = $round->items()->create($row + ['order_id' => $order->id, 'status' => 'new']);
                $this->stock->reserve($item);
            }

            Audit::log('order.placed', $order, [
                'order' => $order->number, 'new' => $order->wasRecentlyCreated, 'where' => $order->table->name ?? $order->call_number ?? $order->platform,
                'items' => collect($rows)->map(fn ($r) => $r['qty'].'× '.$r['name_snapshot'])->implode(', '),
            ], $user);
            $this->promotions->handle($order);
            $this->recalculate->handle($order);
            $this->syncTable->handle($order->table_id);

            Realtime::dispatch(new OrderRoundConfirmed(
                $outletId, $order->id, $round->id,
                array_map('intval', collect($rows)->pluck('station_id')->filter()->unique()->values()->all()),
                $order->table?->public_id,
                stationNames: StationLabels::names(collect($rows)->pluck('station_id')),
            ));

            PrintDispatcher::later(fn (PrintDispatcher $d) => $d->tickets($round));

            return $order->refresh()->load(['items', 'table']);
        });
    }

    /** @param  array<string, mixed>  $data */
    private function resolveOrder(User $user, array $data, OrderType $type, int $outletId): Order
    {
        if (! empty($data['order_id'])) {
            $order = Order::query()->lockForUpdate()->whereKey((int) $data['order_id'])->firstOrFail();
            $this->assertEditable($order);
            $this->fillGuest($order, $data);

            return $order;
        }

        if ($type === OrderType::DineIn && ! empty($data['table_id'])) {
            $table = Table::query()->lockForUpdate()->whereKey((int) $data['table_id'])->firstOrFail();
            $memberIds = TableParty::memberIds($table);
            Table::query()->whereIn('id', $memberIds)->lockForUpdate()->get();
            $existing = Order::query()
                ->whereIn('table_id', $memberIds)
                ->whereIn('status', ['open', 'partially_paid'])
                ->lockForUpdate()->latest('id')->first();
            if ($existing) {
                $this->fillGuest($existing, $data);

                return $existing;
            }
        }

        $date = BusinessDate::for();
        $number = sprintf('ORD-%s-%04d', CarbonImmutable::parse($date)->format('ymd'), $this->counter->next($outletId, $date, 'order'));
        $call = ($type === OrderType::Takeaway || empty($data['table_id'])) && $type !== OrderType::Online ? sprintf('A-%03d', $this->counter->next($outletId, $date, 'call')) : null;

        return Order::create([
            'outlet_id' => $outletId,
            'number' => $number,
            'type' => $type,
            'platform' => $data['platform'] ?? null,
            'table_id' => $type === OrderType::DineIn ? ($data['table_id'] ?? null) : null,
            'status' => OrderStatus::Open,
            'customer_name' => filled($data['customer_name'] ?? null) ? trim((string) $data['customer_name']) : null,
            'customer_phone' => self::normalizePhone($data['customer_phone'] ?? null),
            'call_number' => $call,
            'business_date' => $date,
            'opened_by' => $user->id,
        ]);
    }

    private function assertEditable(Order $order): void
    {
        if (! $order->status->isEditable()) {
            throw new OrderException('Order sudah dikunci dan tidak bisa diubah.');
        }
    }

    /** @param  array<string, mixed>  $data */
    private function fillGuest(Order $order, array $data): void
    {
        $patch = [];
        $name = filled($data['customer_name'] ?? null) ? trim((string) $data['customer_name']) : null;
        $phone = self::normalizePhone($data['customer_phone'] ?? null);
        if ($name !== null && ! filled($order->customer_name)) {
            $patch['customer_name'] = $name;
        }
        if ($phone !== null && ! filled($order->customer_phone)) {
            $patch['customer_phone'] = $phone;
        }
        if ($patch !== []) {
            $order->update($patch);
        }
    }

    private static function normalizePhone(mixed $raw): ?string
    {
        $phone = trim((string) ($raw ?? ''));
        if ($phone === '') {
            return null;
        }

        return mb_substr($phone, 0, 30);
    }
}
