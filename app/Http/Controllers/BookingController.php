<?php

namespace App\Http\Controllers;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingService;
use App\Domain\Booking\DepositGateway;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingPayment;
use App\Domain\Floor\Models\Area;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\ItemBuilder;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Settings\Models\Outlet;
use App\Http\Presenters\MenuPresenter;
use App\Support\MediaUrl;
use BaconQrCode\Renderer\Image\SvgImageBackEnd;
use BaconQrCode\Renderer\ImageRenderer;
use BaconQrCode\Renderer\RendererStyle\RendererStyle;
use BaconQrCode\Writer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

/** The public booking page: no login. A booking is reached again with its own unguessable link. */
class BookingController extends Controller
{
    public function __construct(private BookingConfig $config, private BookingService $bookings) {}

    public function create(Request $request): Response
    {
        return $this->form($request, null);
    }

    public function show(Request $request, string $token): Response
    {
        return $this->form($request, $this->find($token));
    }

    private function form(Request $request, ?Booking $booking): Response
    {
        $outlet = Outlet::query()->findOrFail((int) ($booking->outlet_id ?? Outlet::query()->orderBy('id')->value('id')));
        $config = $this->config->all();
        $today = now()->toDateString();
        $first = max($today, $config['start_date'] ?? $today);
        $date = (string) $request->query('date', $booking?->date->format('Y-m-d') ?? $first);
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : $first;
        $categories = [...$config['package_categories'], ...$config['addon_categories']];

        return Inertia::render('booking/form', [
            'outlet' => ['name' => $outlet->name, 'logo' => MediaUrl::public($outlet->logo_path), 'whatsapp' => $outlet->whatsapp],
            'enabled' => $config['enabled'],
            'date' => $date,
            'min' => $first,
            'max' => $config['end_date'],
            'closed' => $this->config->closedReason($outlet->id, $date),
            'cutoff' => $this->config->cutoff($outlet->id, $date)->format('H:i'),
            'rules' => array_values(array_filter(array_map('trim', explode("\n", $config['rules'])))),
            'menu' => $config['enabled'] && $categories !== [] ? MenuPresenter::categories($outlet->id, false, $date, $categories) : [],
            'packages' => $config['package_categories'],
            'strict' => $config['strict_package'],
            'areas' => Area::query()->where('outlet_id', $outlet->id)->orderBy('sort')->get()->map(fn (Area $a) => ['id' => $a->id, 'name' => $a->name, 'note' => $a->note, 'photo' => MediaUrl::public($a->photo_path)]),
            // ambience photos; the venue banner and area photos stand in until the owner uploads some
            'photos' => array_values(array_filter(array_map(
                fn (?string $path) => MediaUrl::public($path),
                $config['photos'] ?: [$outlet->banner_path, ...Area::query()->where('outlet_id', $outlet->id)->orderBy('sort')->pluck('photo_path')->all()],
            ))),
            'headline' => $config['headline'] ?: "Booking bukber di {$outlet->name}",
            'dp' => ['percent' => $config['dp_percent'], 'cheapest' => $this->bookings->cheapestPackage($outlet->id, $date)],
            'transfer' => $config['transfer_info'],
            'needsProof' => $this->needsProof(),
            'online' => app(OnlinePaymentService::class)->enabled(),
            'booking' => $booking ? $this->present($booking) : null,
        ]);
    }

    /** @return array<string, mixed> */
    private function present(Booking $b): array
    {
        $b->load('payments');
        $pending = $b->payments->where('channel', 'midtrans')->where('status', 'pending')->sortByDesc('id')->first();

        return [
            'token' => $b->token, 'code' => $b->code, 'status' => $b->status, 'date' => $b->date->format('Y-m-d'), 'name' => $b->name, 'phone' => $b->phone, 'instagram' => $b->instagram,
            'pax' => $b->pax, 'area_choice_1' => $b->area_choice_1, 'area_choice_2' => $b->area_choice_2, 'note' => $b->note,
            'total' => $b->total, 'dp_required' => $b->dp_required, 'paid' => $b->paid(),
            'proofs' => $b->payments->where('channel', 'transfer')->whereNotNull('proof_path')->where('status', '!=', 'paid')
                ->map(fn ($p) => ['amount' => $p->amount, 'rejected' => $p->status === 'failed'])->values()->all(),
            'editable' => $b->status !== 'cancelled' && $b->sent_at === null && $this->config->closedReason($b->outlet_id, $b->date->format('Y-m-d')) === null,
            'lines' => array_map(fn (array $l) => [
                'request' => $l['request'], 'name' => $l['row']['name_snapshot'], 'qty' => $l['row']['qty'], 'total' => $l['row']['line_total'],
                'options' => array_column($l['row']['modifiers_snapshot'] ?? [], 'name'), 'note' => $l['row']['note'],
            ], $b->lines),
            'qris' => $pending && $pending->expires_at?->isFuture() ? ['id' => $pending->public_id, 'qr' => 'data:image/svg+xml;base64,'.base64_encode((new Writer(new ImageRenderer(new RendererStyle(320, 1), new SvgImageBackEnd)))->writeString((string) $pending->qr_string)), 'amount' => $pending->amount] : null,
        ];
    }

    public function store(Request $request): RedirectResponse
    {
        $outletId = (int) Outlet::query()->orderBy('id')->value('id');
        $data = $this->validated($request);
        $proof = $request->validate(self::proofRules($this->needsProof()));
        $booking = DB::transaction(function () use ($outletId, $data, $proof) {
            $booking = $this->bookings->save($outletId, $data, null);
            if (isset($proof['proof'])) {
                $this->bookings->attachProof($booking, $proof['proof'], (int) $proof['transfer_amount']);
            }

            return $booking;
        });

        return redirect()->route('booking.show', $booking->token)->with('success', 'Booking terkirim.');
    }

    public function update(Request $request, string $token): RedirectResponse
    {
        $booking = $this->find($token);
        $this->bookings->save($booking->outlet_id, $this->validated($request), null, $booking);

        return redirect()->route('booking.show', $booking->token)->with('success', 'Booking diperbarui.');
    }

    public function proof(Request $request, string $token): RedirectResponse
    {
        $data = $request->validate(self::proofRules(true));
        $this->bookings->attachProof($this->find($token), $data['proof'], (int) $data['transfer_amount']);

        return back()->with('success', 'Bukti transfer terkirim. Tim kami akan memeriksanya.');
    }

    /** While the deposit is paid by manual transfer, a new booking only goes in with its slip. */
    private function needsProof(): bool
    {
        $config = $this->config->all();

        return $config['dp_percent'] > 0 && ! app(OnlinePaymentService::class)->enabled();
    }

    /** @return array<string, mixed> */
    private static function proofRules(bool $required): array
    {
        $need = $required ? 'required' : 'nullable';

        return ['proof' => [$need, 'image', 'max:8192'], 'transfer_amount' => [$need, 'required_with:proof', 'integer', 'min:1', 'max:1000000000']];
    }

    /** The exact total (tax and service included) and minimum down payment of a cart, for the form. */
    public function quote(Request $request, ItemBuilder $items): JsonResponse
    {
        $rules = self::rules();
        $data = $request->validate(array_filter($rules, fn (string $key) => $key === 'date' || $key === 'pax' || str_starts_with($key, 'items'), ARRAY_FILTER_USE_KEY));
        $outletId = (int) Outlet::query()->orderBy('id')->value('id');
        $price = $this->bookings->price($outletId, $items->build(array_values($data['items']), $outletId, false, $data['date']));
        $pax = (int) $data['pax'];
        $cheapest = $this->bookings->cheapestPackage($outletId, $data['date']);

        return response()->json([
            'subtotal' => $price->subtotal,
            'charges' => array_map(fn (array $c) => ['name' => $c['name'], 'amount' => $c['amount'], 'inclusive' => $c['is_inclusive']], $price->charges),
            'rounding' => $price->rounding,
            'total' => $price->grandTotal,
            'dp' => $this->bookings->minDeposit($outletId, $data['date'], $pax, $price->grandTotal),
            // where the minimum down payment comes from, so the guest can be told
            'cheapest' => $cheapest,
            'floor' => $pax * $cheapest,
        ]);
    }

    public function pay(Request $request, string $token, DepositGateway $gateway): RedirectResponse
    {
        $booking = $this->find($token);
        if ($booking->status === 'cancelled') {
            throw new OrderException('Booking ini sudah dibatalkan.');
        }
        $full = (bool) $request->boolean('full');
        $paid = $booking->paid();
        $amount = max(0, ($full ? $booking->total : $booking->dp_required) - $paid);
        if ($amount <= 0) {
            throw new OrderException('Sudah terbayar.');
        }
        $gateway->start($booking, $amount);

        return back();
    }

    public function status(string $token, string $payment, DepositGateway $gateway): JsonResponse
    {
        $row = BookingPayment::query()->where('public_id', $payment)->where('booking_id', $this->find($token)->id)->firstOrFail();

        return response()->json(['status' => $gateway->refresh($row)->status]);
    }

    private function find(string $token): Booking
    {
        return Booking::query()->where('token', $token)->firstOrFail();
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate(self::rules());
    }

    /** @return array<string, mixed> */
    public static function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'phone' => ['required', 'string', 'min:8', 'max:30'],
            'instagram' => ['nullable', 'string', 'max:60'],
            'date' => ['required', 'date_format:Y-m-d'],
            'pax' => ['required', 'integer', 'min:1', 'max:1000'],
            'area_choice_1' => ['nullable', 'integer', 'exists:areas,id'],
            'area_choice_2' => ['nullable', 'integer', 'exists:areas,id'],
            'note' => ['nullable', 'string', 'max:300'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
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
            'items.*.qty' => ['required', 'integer', 'min:1', 'max:999'],
            'items.*.note' => ['nullable', 'string', 'max:120'],
        ];
    }
}
