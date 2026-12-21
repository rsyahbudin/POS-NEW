<?php

namespace App\Domain\Ordering\Actions;

use App\Domain\Floor\Models\Table;
use App\Domain\Floor\TableParty;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Enums\OrderType;
use App\Domain\Ordering\Enums\RoundSource;
use App\Domain\Ordering\Enums\RoundStatus;
use App\Domain\Ordering\Events\QrOrderSubmitted;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\ItemBuilder;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Ordering\StationLabels;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Settings\SettingsRepository;
use App\Support\Audit;
use App\Support\BusinessDate;
use App\Support\Realtime;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Guest self-order. Lands as a pending round; nothing reaches the kitchen until
 * a cashier confirms it. Prices are rebuilt on the server.
 */
class SubmitQrOrderAction
{
    public function __construct(
        private ItemBuilder $items,
        private DailyCounter $counter,
        private SettingsRepository $settings,
        private ConfirmRoundAction $confirm,
        private OnlinePaymentService $online,
        private MemberService $members,
    ) {}

    /**
     * What happened to the guest's member sign-up on the last submit: null when they did not ask for it.
     *
     * @var array{status: string, message: string|null, name: string|null, points: int|null}|null
     */
    public ?array $member = null;

    public static function autoConfirms(SettingsRepository $settings, OnlinePaymentService $online): bool
    {
        return (bool) $settings->get('qr.auto_confirm', false) || $online->enabled();
    }

    /** @param  array<string, mixed>  $data */
    public function handle(string $token, array $data): OrderRound
    {
        $name = trim((string) ($data['customer_name'] ?? ''));
        if ($name === '') {
            throw new OrderException('Nama panggilan wajib diisi.');
        }
        $phone = trim((string) ($data['customer_phone'] ?? ''));
        $phone = $phone === '' ? null : mb_substr($phone, 0, 30);

        $round = DB::transaction(function () use ($token, $data, $name, $phone) {
            $table = Table::query()->where('qr_token', $token)->lockForUpdate()->first();
            if (! $table || ! $table->qr_enabled) {
                throw new OrderException('QR meja ini tidak aktif.');
            }

            $window = (int) $this->settings->get('qr.window_minutes', 10);
            $max = (int) $this->settings->get('qr.max_submits_per_window', 5);
            $memberIds = TableParty::memberIds($table);
            $recent = OrderRound::query()
                ->where('source', RoundSource::Qr)
                ->where('created_at', '>=', now()->subMinutes($window))
                ->whereHas('order', fn ($q) => $q->whereIn('table_id', $memberIds))
                ->count();
            if ($recent >= $max) {
                throw new OrderException('Terlalu banyak pesanan dari meja ini. Coba lagi beberapa menit lagi atau panggil staf.');
            }

            $rows = $this->items->build(is_array($data['items'] ?? null) ? array_values($data['items']) : [], $table->outlet_id, fromQr: true);

            $order = Order::query()
                ->whereIn('table_id', $memberIds)
                ->whereIn('status', ['open', 'partially_paid'])
                ->lockForUpdate()->latest('id')->first();

            if (! $order) {
                $date = BusinessDate::for();
                $order = Order::create([
                    'outlet_id' => $table->outlet_id,
                    'number' => sprintf('ORD-%s-%04d', CarbonImmutable::parse($date)->format('ymd'), $this->counter->next($table->outlet_id, $date, 'order')),
                    'type' => OrderType::DineIn,
                    'table_id' => $table->id,
                    'status' => OrderStatus::Open,
                    'customer_name' => $name,
                    'customer_phone' => $phone,
                    'business_date' => $date,
                ]);
            } elseif ($phone !== null && ! filled($order->customer_phone)) {
                $order->update(['customer_phone' => $phone]);
            }

            $round = OrderRound::create([
                'order_id' => $order->id,
                'source' => RoundSource::Qr,
                'status' => RoundStatus::Pending,
                'customer_name' => $name,
                'last_alerted_at' => now(),
            ]);
            foreach ($rows as $row) {
                $round->items()->create($row + ['order_id' => $order->id, 'status' => 'pending']);
            }

            $this->joinMember($order, $data, (int) collect($rows)->sum('line_total'));

            Audit::log('qr.submitted', $round, ['order' => $order->number, 'table' => $table->name, 'customer' => $name, 'items' => collect($rows)->map(fn ($r) => $r['qty'].'× '.$r['name_snapshot'])->implode(', ')], null);

            return $round;
        });

        // Skip the cashier when the setting says so, and always when guests pay by QRIS from their phone (they pay
        // first, so there is nothing to vet). If anything blocks it (e.g. portion stock ran out), the round simply
        // stays pending for the cashier to handle.
        $auto = false;
        if (self::autoConfirms($this->settings, $this->online)) {
            try {
                $this->confirm->handle($round, null);
                $auto = true;
            } catch (OrderException) {
                $auto = false;
            }
        }

        $order = $round->order;
        Realtime::dispatch(new QrOrderSubmitted($order->outlet_id, $order->id, $round->id, $name, $order->table?->name, $auto, StationLabels::names($round->items()->pluck('station_id'))));

        return $round->refresh();
    }

    /**
     * A guest who ticked "Ikut member" joins when the rules allow it. Missing required data refuses the order with a clear
     * message; a guest who does not meet the spend or visit rule yet still orders, and is told what is missing.
     *
     * @param  array<string, mixed>  $data
     */
    private function joinMember(Order $order, array $data, int $cartTotal): void
    {
        $this->member = null;
        $ask = is_array($data['member'] ?? null) ? $data['member'] : [];
        if (! (bool) ($ask['join'] ?? false) || ! $this->members->enabled()) {
            return;
        }
        $phone = $data['customer_phone'] ?? null;
        // A number that is already a member just links; the spend and visit rules only gate new sign-ups.
        $known = $this->members->find($order->outlet_id, is_string($phone) ? $phone : null) !== null;
        $check = $known ? ['ok' => true, 'reason' => null] : $this->members->eligibility($order->outlet_id, is_string($phone) ? $phone : null, (int) $order->subtotal + $cartTotal, false);
        if (! $check['ok']) {
            $this->member = ['status' => 'not_eligible', 'message' => $check['reason'], 'name' => null, 'points' => null];

            return;
        }
        $customer = $this->members->register($order->outlet_id, $ask + ['name' => $data['customer_name'] ?? '', 'phone' => $phone], 'qr');
        $this->members->attach($order, $customer);
        $this->member = ['status' => 'joined', 'message' => null, 'name' => $customer->name, 'points' => $customer->points];
    }
}
