<?php

namespace App\Http\Controllers\Qr;

use App\Domain\Booking\BookingService;
use App\Domain\Floor\Models\GuestFeedback;
use App\Domain\Floor\Models\ServiceCall;
use App\Domain\Floor\Models\Table;
use App\Domain\Floor\ServiceCalls;
use App\Domain\Member\Customer;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\Actions\SubmitQrOrderAction;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Enums\BillStatus;
use App\Domain\Payment\Models\Bill;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Settings\SettingsRepository;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Support\BusinessDate;
use App\Support\MediaUrl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Public, login-free, table-scoped. Exposes nothing but this table's menu and order status. */
class QrMenuController extends Controller
{
    public function show(string $token): Response|\Illuminate\Http\Response
    {
        Inertia::setRootView('public');

        $table = Table::query()->where('qr_token', $token)->first();
        if (! $table || ! $table->qr_enabled) {
            return response(Inertia::render('qr/unavailable')->toResponse(request())->getContent() ?: '', 404);
        }

        return Inertia::render('qr/menu', [
            'token' => $token,
            'table' => ['name' => $table->name, 'public_id' => $table->public_id],
            'outlet' => Outlet::query()->find($table->outlet_id)?->name,
            'venue' => $this->venue($table->outlet_id),
            'menu' => MenuPresenter::categories($table->outlet_id, true),
            'outletId' => $table->outlet_id,
            'status' => $this->status($table),
            'qris' => app(OnlinePaymentService::class)->enabled(),
            'call' => ['enabled' => app(ServiceCalls::class)->enabled(), 'reasons' => ServiceCall::REASONS],
            'kds' => (bool) app(SettingsRepository::class)->get('kitchen.enabled', false),
            'reviewPopup' => (bool) app(SettingsRepository::class)->get('qr.review_popup', true) && filled(Outlet::query()->whereKey($table->outlet_id)->value('google_review_url')),
            'welcomeText' => trim((string) app(SettingsRepository::class)->get('qr.welcome_text', '')),
            'feedback' => (bool) app(SettingsRepository::class)->get('qr.feedback', false),
            'member' => app(MemberService::class)->publicConfig(),
            'autoConfirm' => SubmitQrOrderAction::autoConfirms(app(SettingsRepository::class), app(OnlinePaymentService::class)),
        ]);
    }

    public function feedback(string $token, Request $request): JsonResponse
    {
        $table = Table::query()->where('qr_token', $token)->first();
        abort_unless($table && $table->qr_enabled && (bool) app(SettingsRepository::class)->get('qr.feedback', false), 404);
        $data = $request->validate([
            'rating' => 'required|integer|between:1,4',
            'message' => 'nullable|string|max:500',
            'name' => 'nullable|string|max:60',
        ]);
        GuestFeedback::query()->create($data + ['outlet_id' => $table->outlet_id, 'table_id' => $table->id, 'business_date' => BusinessDate::for()]);

        return response()->json(['ok' => true]);
    }

    /** @return array<string, mixed> what the guest sees about the cafe: banner, hours, contact, wifi */
    private function venue(int $outletId): array
    {
        $o = Outlet::query()->findOrFail($outletId);

        return [
            'logo' => MediaUrl::public($o->logo_path), 'banner' => MediaUrl::public($o->banner_path), 'tagline' => $o->tagline, 'hours' => $o->opening_hours,
            'address' => $o->address, 'phone' => $o->phone, 'instagram' => $o->instagram, 'wifi_name' => $o->wifi_name, 'wifi_username' => $o->wifi_username, 'wifi_password' => $o->wifi_password,
            'about' => $o->about, 'whatsapp' => $o->whatsapp, 'tiktok' => $o->tiktok, 'facebook' => $o->facebook, 'website' => $o->website, 'maps_url' => $o->maps_url,
            'review_url' => $o->google_review_url,
        ];
    }

    /** @return array<string, mixed> */
    public function status(Table|string $table): array
    {
        $table = $table instanceof Table ? $table : Table::query()->where('qr_token', $table)->firstOrFail();
        $order = Order::query()->where('table_id', $table->id)->whereIn('status', ['open', 'partially_paid'])->with('rounds.items')->latest('id')->first();

        $call = $this->callState($table);
        if (! $order) {
            return ['order' => null, 'rounds' => [], 'total' => 0, 'sold_out' => [], 'call' => $call];
        }

        $rounds = $order->rounds->sortBy('id')->map(function ($r) {
            $items = $r->items->whereNotIn('status', ['rejected']);
            $statuses = $items->pluck('status')->map->value;
            $label = match (true) {
                $r->status->value === 'pending' => 'Menunggu Konfirmasi',
                $r->status->value === 'rejected' => 'Ditolak',
                $statuses->isNotEmpty() && $statuses->every(fn ($s) => in_array($s, ['ready', 'voided'], true)) => 'Siap',
                $statuses->contains('preparing') || $statuses->contains('ready') => 'Dibuat',
                default => 'Diterima',
            };

            return [
                'id' => $r->id, 'status' => $label, 'reject_reason' => $r->reject_reason, 'created_at' => $r->created_at?->toIso8601String(),
                'items' => $r->items->map(fn ($i) => ['name' => $i->name_snapshot, 'qty' => $i->qty, 'price' => $i->line_total, 'note' => $i->note, 'modifiers' => collect($i->modifiers_snapshot ?? [])->pluck('name')->all(), 'voided' => $i->status->value === 'voided'])->values()->all(),
            ];
        })->values()->all();

        // Provisional total: confirmed live items plus pending rounds at menu price.
        $pendingTotal = (int) $order->rounds->where('status.value', 'pending')->flatMap->items->sum('line_total');

        $member = $order->customer_id ? Customer::query()->find($order->customer_id) : null;

        // money already in: payments so far plus a booking's down payment waiting to be used
        $paid = (int) $order->paid_total + app(BookingService::class)->unusedDeposit($order->id);

        return ['order' => $order->public_id, 'rounds' => $rounds, 'total' => $order->grand_total + $pendingTotal, 'paid' => $paid, 'sold_out' => [], 'call' => $call, 'member' => $member ? ['name' => $member->name, 'points' => app(MemberService::class)->pointsEnabled() ? $member->points : null] : null];
    }

    /** @return array{status: string, reason: string, at: string}|null the guest's latest call of the last 10 minutes */
    private function callState(Table $table): ?array
    {
        $c = ServiceCall::query()->where('table_id', $table->id)->where('created_at', '>=', now()->subMinutes(10))->latest('id')->first();

        return $c === null ? null : ['status' => $c->status, 'reason' => $c->reasonLabel(), 'at' => ($c->handled_at ?? $c->created_at)?->toIso8601String() ?? ''];
    }

    public function call(string $token, Request $request, ServiceCalls $calls): JsonResponse
    {
        $table = Table::query()->where('qr_token', $token)->first();
        abort_unless($table && $table->qr_enabled, 404);
        $data = $request->validate(['reason' => 'nullable|string|max:20']);
        $calls->request($table, (string) ($data['reason'] ?? 'help'));

        return response()->json(['call' => $this->callState($table)]);
    }

    public function statusJson(string $token, Request $request): JsonResponse
    {
        $table = Table::query()->where('qr_token', $token)->firstOrFail();

        return response()->json([...$this->status($table), 'receipts' => $this->receipts($table, (string) $request->query('order'))]);
    }

    /**
     * Paid bills of an order this phone has followed. The order id is unguessable and only shown while the
     * order is open, so the next guests at the table do not get the previous guests' receipts.
     *
     * @return list<array{label: string|null, total: int, url: string}>
     */
    private function receipts(Table $table, string $orderPublicId): array
    {
        if ($orderPublicId === '') {
            return [];
        }
        $order = Order::query()->where('public_id', $orderPublicId)->where('table_id', $table->id)
            ->where('created_at', '>=', now()->subDay())->first();

        return $order === null ? [] : array_values(Bill::query()->where('order_id', $order->id)->where('status', BillStatus::Paid)->orderBy('id')->get()
            ->map(fn (Bill $b) => ['label' => $b->label, 'total' => $b->grand_total, 'url' => route('receipt.pdf', $b->public_id, false)])->all());
    }

    public function store(string $token, Request $request, SubmitQrOrderAction $action): JsonResponse
    {
        $data = $request->validate([
            'customer_name' => ['required', 'string', 'max:40'],
            'customer_phone' => ['nullable', 'string', 'max:30'],
            'member' => ['nullable', 'array'],
            'member.join' => ['nullable', 'boolean'],
            'member.marketing_consent' => ['nullable', 'boolean'],
            'member.birth_date' => ['nullable', 'date'],
            'member.email' => ['nullable', 'string', 'max:120'],
            'member.instagram' => ['nullable', 'string', 'max:60'],
            'member.tiktok' => ['nullable', 'string', 'max:60'],
            'member.facebook' => ['nullable', 'string', 'max:60'],
            'member.gender' => ['nullable', 'in:male,female'],
            'member.occupation' => ['nullable', 'string', 'max:60'],
            'member.address' => ['nullable', 'string', 'max:200'],
            'member.allergies' => ['nullable', 'string', 'max:200'],
            'items' => ['required', 'array', 'min:1', 'max:40'],
            'items.*.product_id' => ['required', 'integer'],
            'items.*.variant_id' => ['nullable', 'integer'],
            'items.*.modifier_ids' => ['nullable', 'array'],
            'items.*.modifier_ids.*' => ['integer'],
            'items.*.parts' => ['nullable', 'array', 'max:30'],
            'items.*.parts.*.product_id' => ['required', 'integer'],
            'items.*.parts.*.variant_id' => ['nullable', 'integer'],
            'items.*.parts.*.line_id' => ['nullable', 'integer'],
            'items.*.parts.*.modifier_ids' => ['nullable', 'array'],
            'items.*.parts.*.modifier_ids.*' => ['integer'],
            'items.*.qty' => ['required', 'integer', 'min:1', 'max:20'],
            'items.*.note' => ['nullable', 'string', 'max:120'],
        ]);
        $round = $action->handle($token, $data);

        return response()->json(['round_id' => $round->id, 'member' => $action->member, 'status' => $this->status($token)], 201);
    }
}
