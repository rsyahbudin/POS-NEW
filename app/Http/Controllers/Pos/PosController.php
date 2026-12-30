<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Catalog\Models\Product;
use App\Domain\Floor\ServiceCalls;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\Actions\SubmitQrOrderAction;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Ordering\StationLabels;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Pricing\Models\DiscountPreset;
use App\Domain\Printing\Models\Printer;
use App\Domain\Settings\OutletContext;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\Actions\OpenShiftAction;
use App\Domain\Shift\ShiftResolver;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Http\Presenters\OrderPresenter;
use App\Support\BusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Inertia\Inertia;
use Inertia\Response;

class PosController extends Controller
{
    public function __construct(private OutletContext $outlet, private SettingsRepository $settings, private ServiceCalls $calls) {}

    public function index(Request $request): Response
    {
        $user = $this->actor($request);
        $outletId = $this->outlet->id();
        $shift = app(ShiftResolver::class)->forUser($user);

        return Inertia::render('pos/index', [
            'menu' => MenuPresenter::categories($outletId),
            'paymentMethods' => Cache::remember(PaymentMethod::cacheKey($outletId), 600, fn () => PaymentMethod::query()->where('outlet_id', $outletId)->where('is_active', true)->where('at_cashier', true)->whereNotIn('type', [PaymentMethodType::Online->value, PaymentMethodType::Deposit->value])->orderBy('sort')->get(['id', 'name', 'type', 'fee_bp'])->toArray()),
            'shift' => $shift ? ['id' => $shift->id, 'opened_at' => $shift->opened_at->toIso8601String(), 'mine' => $shift->user_id === $user->id, 'owner' => $shift->user?->name] : null,
            'suggestedOpening' => app(OpenShiftAction::class)->suggestedOpeningCash(),
            'can' => [
                'pay' => $user->can('receive-payment'),
                'void' => $user->can('void'),
                'refund' => $user->can('refund'),
                'discount' => $user->can('discount-within-limit') || $user->can('discount-custom'),
                'discount_custom' => $user->can('discount-custom'),
                'mark_sold_out' => $user->can('mark-sold-out'),
                'handle_calls' => $user->can('handle-calls'),
                'open_shift' => $user->can('open-close-shift'),
                'confirm_qr' => $user->can('receive-payment'),
                'reprint_receipt' => $user->canAny(['receive-payment', 'reprint-receipt']),
                'reprint_ticket' => $user->can('reprint-ticket'),
                'group_tables' => $user->canAny(['create-order', 'receive-payment', 'manage-shifts-any']),
                'create_order' => $user->can('create-order'),
            ],
            'settings' => [
                'discount_limit_percent' => (int) $this->settings->get('discount.cashier_limit_percent', 10),
                'keep_ringing' => (bool) $this->settings->get('alert.keep_ringing', true),
                'repeat_seconds' => max(2, (int) $this->settings->get('alert.repeat_seconds', 5)),
                'qr_alert_seconds' => (int) $this->settings->get('qr.confirm_alert_seconds', 180),
                // QR orders go straight to the kitchen, so the cashier has nothing to confirm and the inbox button is hidden.
                'qr_auto' => SubmitQrOrderAction::autoConfirms($this->settings, app(OnlinePaymentService::class)),
                'kds_enabled' => (bool) $this->settings->get('kitchen.enabled', false),
                'quick_cash' => array_values(array_filter(array_map('intval', explode(',', (string) $this->settings->get('pos.quick_cash', '50000,100000,150000,200000'))))),
                'receipt_whatsapp' => (bool) $this->settings->get('pos.receipt_whatsapp', false),
                'outlet_id' => $outletId,
            ],
            'discountPresets' => Cache::remember(DiscountPreset::cacheKey($outletId), 600, fn () => DiscountPreset::query()->where('outlet_id', $outletId)->where('is_active', true)->orderBy('sort')->orderBy('name')->get(['id', 'name', 'type', 'value', 'needs_pin', 'member_only'])->toArray()),
            // printers without an IP are served by a device: the POS screen prints the queue of the ones this device enabled
            'device_printers' => $user->can('use-print-station')
                ? Printer::query()->where('outlet_id', $outletId)->where('is_active', true)->whereNull('host')->orderBy('id')->get(['id', 'name', 'paper_width'])->all()
                : [],
            'offline' => ['enabled' => (bool) $this->settings->get('offline.enabled', false) && $user->can('sell-offline'), 'outlet' => $this->outlet->get()->name ?: 'Outlet'],
            'memberConfig' => app(MemberService::class)->publicConfig() + ['can_serve' => (bool) $user->can('serve-members')],
            'state' => $this->state(),
            'calls' => $user->can('handle-calls') ? $this->calls->pending('pos') : [],
        ]);
    }

    /** Polled by the screen (and refreshed on websocket events) to stay in sync. */
    /** @return array<string, mixed> */
    public function state(): array
    {
        $outletId = $this->outlet->id();

        $pending = OrderRound::query()->where('status', 'pending')->where('source', 'qr')
            ->whereHas('order', fn ($q) => $q->where('outlet_id', $outletId))
            ->with(['items', 'order.table'])->oldest()->get()
            ->map(fn (OrderRound $r) => OrderPresenter::round($r) + [
                'order_id' => $r->order_id, 'table' => $r->order->table?->name, 'table_id' => $r->order->table_id,
                'stations' => StationLabels::names($r->items->pluck('station_id')),
            ])->all();

        // QR rounds the system accepted by itself (auto-confirm): cashier still gets a notification.
        $recentQr = OrderRound::query()->where('source', 'qr')->where('status', 'confirmed')->whereNull('confirmed_by')
            ->where('created_at', '>=', now()->subMinutes(3))
            ->whereHas('order', fn ($q) => $q->where('outlet_id', $outletId))->with(['order.table', 'items:id,order_round_id,station_id'])->latest('id')->limit(20)->get()
            ->map(fn (OrderRound $r) => ['id' => $r->id, 'order_id' => $r->order_id, 'table' => $r->order->table?->name, 'customer_name' => $r->customer_name, 'stations' => StationLabels::names($r->items->pluck('station_id'))])->all();

        $kds = (bool) $this->settings->get('kitchen.enabled', false);
        $ready = ! $kds ? [] : OrderItem::query()->where('status', 'ready')->where('ready_at', '>=', now()->subMinutes((int) $this->settings->get('pos.ready_alert_minutes', 15)))
            ->whereHas('order', fn ($q) => $q->where('outlet_id', $outletId)->whereIn('status', ['open', 'partially_paid']))
            ->with('order.table')->get()
            ->map(fn (OrderItem $i) => ['id' => $i->id, 'name' => $i->name_snapshot, 'qty' => $i->qty, 'table' => $i->order->table->name ?? $i->order->call_number ?? $i->order->number, 'order_id' => $i->order_id])->all();

        $orders = Order::query()->where('outlet_id', $outletId)->whereIn('status', ['open', 'partially_paid'])
            ->whereNull('table_id')->latest('id')->limit(30)->get()
            ->map(fn ($o) => ['id' => $o->id, 'number' => $o->number, 'type' => $o->type->value, 'call_number' => $o->call_number, 'platform' => $o->platform, 'customer_name' => $o->customer_name, 'created_at' => $o->created_at?->toIso8601String(), 'grand_total' => $o->grand_total, 'status' => $o->status->value])->all();

        return [
            'floor' => MenuPresenter::floor($outletId),
            'pending_qr' => $pending,
            'recent_qr' => $recentQr,
            'ready_items' => $ready,
            'takeaway_orders' => $orders,
            'sold_out' => Product::query()->where('outlet_id', $outletId)->where('is_available', false)->pluck('id')->all(),
        ];
    }

    public function stateJson(): JsonResponse
    {
        return response()->json($this->state());
    }

    /**
     * The transactions of the store's open shift (plus unpaid and cancelled bills of today). The shift is one unit for
     * every staff role, so everybody sees all of it; with no open shift it falls back to today's bills.
     */
    public function history(Request $request): JsonResponse
    {
        $shift = app(ShiftResolver::class)->current();
        $today = BusinessDate::for();
        $orders = Order::query()
            ->where('outlet_id', $this->outlet->id())
            ->where(fn ($q) => $shift !== null
                ? $q->where('shift_id', $shift->id)->orWhere(fn ($w) => $w->whereNull('shift_id')->where('business_date', $today))
                : $q->where('business_date', $today))
            ->with(['table:id,name', 'opener:id,name', 'bills:id,order_id,label,status,grand_total,is_unallocated', 'payments:id,order_id,received_by', 'payments.receiver:id,name'])
            ->latest('id')->limit(300)->get();

        $paid = $orders->whereIn('status', [OrderStatus::Paid, OrderStatus::Refunded]);

        return response()->json([
            'shift' => $shift ? ['opened_by' => $shift->user?->name, 'opened_at' => $shift->opened_at->toIso8601String()] : null,
            'summary' => [
                'paid' => $paid->count(),
                'total' => (int) $paid->sum(fn (Order $o) => $o->grand_total - $o->refunded_total),
                'open' => $orders->whereIn('status', [OrderStatus::Open, OrderStatus::PartiallyPaid])->count(),
                'cancelled' => $orders->where('status', OrderStatus::Cancelled)->count(),
            ],
            'orders' => $orders->map(fn (Order $o) => [
                'id' => $o->id, 'number' => $o->number, 'where' => $o->table->name ?? $o->call_number ?? $o->platform ?? ucfirst((string) $o->type->value),
                'at' => $o->created_at?->toIso8601String(), 'status' => $o->status->value, 'status_label' => $o->status->label(),
                'total' => $o->grand_total, 'refunded' => $o->refunded_total, 'by' => $o->opener?->name,
                'paid_by' => $o->payments->map(fn ($p) => $p->receiver?->name)->filter()->unique()->values()->all(),
                'bills' => $o->bills->where('is_unallocated', false)->map(fn ($b) => ['id' => $b->id, 'label' => $b->label, 'status' => $b->status->value, 'total' => $b->grand_total])->values()->all(),
            ])->values()->all(),
        ]);
    }

    /** What one order of the history list contains: the items as sold, the charges, discounts and how it was paid. */
    public function historyOrder(Order $order): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $order->load(['items', 'charges', 'discounts', 'payments.method:id,name', 'payments.receiver:id,name']);

        return response()->json([
            'number' => $order->number,
            'items' => $order->items->map(fn ($i) => [
                'id' => $i->id, 'name' => $i->name_snapshot, 'qty' => $i->qty, 'unit_price' => $i->unit_price, 'line_total' => $i->line_total,
                'modifiers' => collect($i->modifiers_snapshot ?? [])->map(fn ($m) => (string) ($m['name'] ?? ''))->filter()->values()->all(),
                'note' => $i->note, 'voided' => $i->voided_at !== null, 'void_reason' => $i->void_reason,
                'comp' => $i->comp_type?->value,
            ])->values()->all(),
            'subtotal' => $order->subtotal, 'discount' => $order->discount_total, 'rounding' => $order->rounding, 'total' => $order->grand_total, 'refunded' => $order->refunded_total,
            'charges' => $order->charges->map(fn ($c) => ['name' => $c->name_snapshot, 'amount' => $c->amount, 'inclusive' => $c->is_inclusive])->values()->all(),
            'payments' => $order->payments->map(fn ($p) => ['method' => $p->method->name ?? '-', 'amount' => $p->amount, 'by' => $p->receiver?->name])->values()->all(),
        ]);
    }
}
