<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Member\Customer;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use App\Http\Presenters\OrderPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Member work at the counter: look up by phone, sign up, link to the order, spend points. */
class MemberController extends Controller
{
    public function __construct(private OutletContext $outlet, private MemberService $members) {}

    /** @return array<string, mixed> */
    private function card(Customer $c): array
    {
        return ['id' => $c->id, 'name' => $c->name, 'phone' => $c->phone, 'points' => $c->points, 'visits' => $c->visits, 'total_spent' => $c->total_spent, 'last_visit_at' => $c->last_visit_at?->toIso8601String()];
    }

    private function orderJson(Order $order): JsonResponse
    {
        return response()->json(['order' => OrderPresenter::full($order->refresh())]);
    }

    /** Is this phone a member, and if not may it join now? */
    public function lookup(Request $request): JsonResponse
    {
        $data = $request->validate(['phone' => 'required|string|max:30', 'order_id' => 'nullable|integer']);
        $id = $this->outlet->id();
        $found = $this->members->find($id, $data['phone']);
        if ($found) {
            return response()->json(['found' => true, 'member' => $this->card($found)]);
        }
        $order = isset($data['order_id']) ? Order::query()->where('outlet_id', $id)->find((int) $data['order_id']) : null;
        $check = $this->members->eligibility($id, $data['phone'], $order !== null ? (int) $order->subtotal : 0, true);

        return response()->json(['found' => false, 'eligible' => $check['ok'], 'reason' => $check['reason']]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => 'required|string|max:60', 'phone' => 'required|string|max:30', 'order_id' => 'nullable|integer', 'marketing_consent' => 'boolean',
            'birth_date' => 'nullable|date', 'email' => 'nullable|string|max:120', 'instagram' => 'nullable|string|max:60', 'tiktok' => 'nullable|string|max:60', 'facebook' => 'nullable|string|max:60',
            'gender' => 'nullable|in:male,female', 'occupation' => 'nullable|string|max:60', 'address' => 'nullable|string|max:200', 'allergies' => 'nullable|string|max:200',
        ]);
        $id = $this->outlet->id();
        $order = isset($data['order_id']) ? Order::query()->where('outlet_id', $id)->findOrFail((int) $data['order_id']) : null;
        $check = $this->members->eligibility($id, $data['phone'], $order !== null ? (int) $order->subtotal : 0, true);
        if (! $check['ok'] && $this->members->find($id, $data['phone']) === null) {
            throw new OrderException((string) $check['reason']);
        }
        $customer = $this->members->register($id, $data, 'cashier', $request->user());
        if ($order) {
            $this->members->attach($order, $customer);

            return $this->orderJson($order);
        }

        return response()->json(['member' => $this->card($customer)], 201);
    }

    public function attach(Order $order, Request $request): JsonResponse
    {
        $data = $request->validate(['customer_id' => 'required|integer']);
        $customer = Customer::query()->where('outlet_id', $this->outlet->id())->findOrFail((int) $data['customer_id']);
        abort_unless($order->outlet_id === $customer->outlet_id, 404);
        $this->members->attach($order, $customer);

        return $this->orderJson($order);
    }

    public function detach(Order $order): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $this->members->detach($order);

        return $this->orderJson($order);
    }

    public function redeem(Order $order, Request $request): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        $data = $request->validate(['points' => 'required|integer|min:1|max:1000000']);
        $this->members->redeem($order, (int) $data['points'], $request->user() ?? abort(403));

        return $this->orderJson($order);
    }

    public function unredeem(Order $order): JsonResponse
    {
        abort_unless($order->outlet_id === $this->outlet->id(), 404);
        if (! $order->status->isEditable()) {
            throw new OrderException('Order sudah dikunci.');
        }
        $this->members->unredeem($order);

        return $this->orderJson($order);
    }
}
