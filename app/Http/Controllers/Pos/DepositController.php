<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingSeating;
use App\Domain\Booking\CounterDeposits;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\EventCategory;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\BookingController;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Http\Presenters\OrderPresenter;
use App\Models\User;
use App\Support\BusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class DepositController extends Controller
{
    public function __construct(private CounterDeposits $deposits, private OutletContext $outlet, private BookingConfig $config) {}

    public function index(Request $request): Response
    {
        $id = $this->outlet->id();
        $month = $request->string('month')->toString();
        $month = preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) ? $month : substr(BusinessDate::for(), 0, 7);
        $all = Booking::query()->with(['payments', 'order:id,number,status,grand_total'])->where('outlet_id', $id)->where('kind', 'dp')
            ->orderBy('date')->orderBy('id')->get()->map(fn (Booking $b) => $this->deposits->present($b));

        return Inertia::render('staffing/deposits', [
            'today' => BusinessDate::for(),
            'month' => $month,
            'visitDay' => now()->toDateString(),
            'tables' => app(BookingSeating::class)->floor($id),
            'ramadan' => $this->config->inSeason($id),
            // loaded only when the form is opened: the whole menu is heavy
            'menu' => Inertia::optional(fn () => MenuPresenter::categories($id, withBookingOnly: true)),
            'categories' => EventCategory::query()->orderBy('name')->get(['id', 'name']),
            'waiting' => $all->where('active', true)->values(),
            'done' => $all->where('active', false)->filter(fn (array $d) => str_starts_with($d['date'], $month))->sortByDesc('date')->values(),
            'methods' => PaymentMethod::query()->where('outlet_id', $id)->where('is_active', true)
                ->whereIn('type', [PaymentMethodType::Cash->value, PaymentMethodType::Transfer->value, PaymentMethodType::Qris->value, PaymentMethodType::Card->value])
                ->orderBy('sort')->get(['id', 'name', 'type']),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->details($request, BusinessDate::for());
        if ((int) $request->input('amount') > 0) {
            $data += $this->money($request);
        }
        $booking = $this->deposits->record($this->outlet->id(), $data, $this->user($request));

        return back()->with('success', "Booking {$booking->code} dicatat.");
    }

    public function update(Request $request, int $deposit): RedirectResponse
    {
        $booking = $this->find($deposit);
        // an old date may stay as it is, a new one cannot lie in the past
        $earliest = min(BusinessDate::for(), $booking->date->format('Y-m-d'));
        $this->deposits->update($booking, $this->details($request, $earliest), $this->user($request));

        return back()->with('success', 'Booking diperbarui.');
    }

    public function pay(Request $request, int $deposit): RedirectResponse
    {
        $this->deposits->addPayment($this->find($deposit), $this->money($request), $this->user($request));

        return back()->with('success', 'DP dicatat.');
    }

    public function cancel(Request $request, int $deposit): RedirectResponse
    {
        $this->deposits->cancel($this->find($deposit), $this->user($request));

        return back()->with('success', 'Booking dibatalkan.');
    }

    /** @return array{name: string, phone: string, date: string, pax: int, note?: string|null, title?: string|null, event_category_id?: int|null, items?: list<array<string, mixed>>} */
    private function details(Request $request, string $earliest): array
    {
        /** @var array{name: string, phone: string, date: string, pax: int|string, note?: string|null, title?: string|null, event_category_id?: int|null, items?: list<array<string, mixed>>} $data */
        $data = $request->validate($this->itemRules() + [
            'name' => ['required', 'string', 'max:80'], 'phone' => ['required', 'string', 'max:20'],
            'date' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.$earliest],
            'pax' => ['required', 'integer', 'min:1', 'max:2000'], 'note' => ['nullable', 'string', 'max:200'],
            'title' => ['nullable', 'string', 'max:120'], 'event_category_id' => ['nullable', 'integer', Rule::exists('event_categories', 'id')],
        ]);

        return ['pax' => (int) $data['pax']] + $data;
    }

    /** @return array<string, list<string>> the same menu rules as the Ramadan booking, but the menu is optional */
    private function itemRules(): array
    {
        $rules = array_filter(BookingController::rules(), fn (string $key) => str_starts_with($key, 'items'), ARRAY_FILTER_USE_KEY);

        return ['items' => ['sometimes', 'array', 'max:200']] + $rules;
    }

    /** @return array{amount: int, payment_method_id: int, paid_on: string} */
    private function money(Request $request): array
    {
        $data = $request->validate([
            'amount' => ['required', 'integer', 'min:1'], 'payment_method_id' => ['required', 'integer'],
            'paid_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.BusinessDate::for()],
        ]);

        return ['amount' => (int) $data['amount'], 'payment_method_id' => (int) $data['payment_method_id'], 'paid_on' => (string) $data['paid_on']];
    }

    public function settle(Request $request, int $deposit): RedirectResponse
    {
        $data = $request->validate(['return' => ['required', 'boolean']]);
        $this->deposits->settle($this->find($deposit), (bool) $data['return'], $this->user($request));

        return back()->with('success', $data['return'] ? 'DP dikembalikan.' : 'DP dicatat hangus.');
    }

    /** Arrived guests get a table from the staff booking screen, without opening the till. */
    public function seat(Request $request, int $deposit): RedirectResponse
    {
        $data = $request->validate(['table_ids' => ['required', 'array', 'min:1', 'max:30'], 'table_ids.*' => ['integer']]);
        $order = $this->deposits->seat($this->find($deposit), array_map('intval', $data['table_ids']), $this->user($request));

        return back()->with('success', "Meja disimpan, order {$order->number}.");
    }

    /** The down payments the cashier can put on this order, and those already on it. */
    public function forOrder(Order $order): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $today = BusinessDate::for();
        $list = Booking::query()->with(['payments', 'order:id,number,status,grand_total'])->where('outlet_id', $order->outlet_id)->where('kind', 'dp')
            ->where('status', '!=', 'cancelled')->whereNull('dp_outcome')->orderBy('date')->orderBy('id')->get()
            // without money, a booking whose day has passed is only clutter
            ->filter(fn (Booking $b) => $b->order_id === $order->id || ($this->deposits->blocked($b, $order->id) === null && ($b->date->format('Y-m-d') >= $today || $b->paid() > 0)))
            ->map(fn (Booking $b) => $this->deposits->present($b))->values();

        return response()->json(['today' => BusinessDate::for(), 'deposits' => $list]);
    }

    public function attach(Request $request, Order $order, int $deposit): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $this->deposits->attach($this->find($deposit), $order, $this->user($request), $request->boolean('with_menu'));

        return response()->json(['order' => OrderPresenter::full($order->refresh())]);
    }

    public function detach(Request $request, Order $order, int $deposit): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $this->deposits->detach($this->find($deposit), $order, $this->user($request));

        return response()->json(['order' => OrderPresenter::full($order->refresh())]);
    }

    private function find(int $id): Booking
    {
        return Booking::query()->where('outlet_id', $this->outlet->id())->where('kind', 'dp')->findOrFail($id);
    }

    private function user(Request $request): User
    {
        /** @var User */
        return $request->user();
    }
}
