<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Booking\CounterDeposits;
use App\Domain\Booking\Models\Booking;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use App\Http\Presenters\OrderPresenter;
use App\Models\User;
use App\Support\BusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class DepositController extends Controller
{
    public function __construct(private CounterDeposits $deposits, private OutletContext $outlet) {}

    public function index(): Response
    {
        $id = $this->outlet->id();
        $query = fn () => Booking::query()->with(['payments', 'order:id,number'])->where('outlet_id', $id)->where('kind', 'dp');
        $all = $query()->orderBy('date')->orderBy('id')->get()->map(fn (Booking $b) => $this->deposits->present($b));

        return Inertia::render('staffing/deposits', [
            'today' => BusinessDate::for(),
            'waiting' => $all->filter(fn (array $d) => $d['left'] > 0)->values(),
            // finished ones are only for looking back, so the latest are enough
            'done' => $all->filter(fn (array $d) => $d['left'] <= 0)->sortByDesc('id')->take(50)->values(),
            'methods' => PaymentMethod::query()->where('outlet_id', $id)->where('is_active', true)
                ->whereIn('type', [PaymentMethodType::Cash->value, PaymentMethodType::Transfer->value, PaymentMethodType::Qris->value, PaymentMethodType::Card->value])
                ->orderBy('sort')->get(['id', 'name', 'type']),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'], 'phone' => ['required', 'string', 'max:20'],
            'date' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.BusinessDate::for()],
            'pax' => ['required', 'integer', 'min:1', 'max:2000'], 'amount' => ['required', 'integer', 'min:1'],
            'payment_method_id' => ['required', 'integer'], 'paid_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.BusinessDate::for()],
            'note' => ['nullable', 'string', 'max:200'],
        ]);
        $data['pax'] = (int) $data['pax'];
        $data['amount'] = (int) $data['amount'];
        $data['payment_method_id'] = (int) $data['payment_method_id'];
        $booking = $this->deposits->record($this->outlet->id(), $data, $this->user($request));

        return back()->with('success', "DP {$booking->code} dicatat.");
    }

    public function settle(Request $request, int $deposit): RedirectResponse
    {
        $data = $request->validate(['return' => ['required', 'boolean']]);
        $this->deposits->settle($this->find($deposit), (bool) $data['return'], $this->user($request));

        return back()->with('success', $data['return'] ? 'DP dikembalikan.' : 'DP dicatat hangus.');
    }

    /** The down payments the cashier can put on this order, and those already on it. */
    public function forOrder(Order $order): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $list = Booking::query()->with(['payments', 'order:id,number'])->where('outlet_id', $order->outlet_id)->where('kind', 'dp')->whereNull('dp_outcome')
            ->orderBy('date')->orderBy('id')->get()->map(fn (Booking $b) => $this->deposits->present($b))
            ->filter(fn (array $d) => $d['left'] > 0 && (! $d['open'] || $d['order_id'] === $order->id))->values();

        return response()->json(['today' => BusinessDate::for(), 'deposits' => $list]);
    }

    public function attach(Request $request, Order $order, int $deposit): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $this->deposits->attach($this->find($deposit), $order, $this->user($request));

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
