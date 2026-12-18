<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Member\Customer;
use App\Domain\Member\CustomerPoint;
use App\Domain\Member\MemberService;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Settings\OutletContext;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\ReportFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** The member list for the back office: profiles, points history, and the manager's corrections. */
class MemberController extends Controller
{
    public function __construct(private OutletContext $outlet, private MemberService $members) {}

    public function index(Request $request): Response
    {
        $id = $this->outlet->id();
        $q = trim((string) $request->query('q', ''));
        $list = Customer::query()->where('outlet_id', $id)
            ->when($q !== '', fn ($w) => $w->where(fn ($x) => $x->where('name', 'ilike', "%{$q}%")->orWhere('phone', 'like', '%'.preg_replace('/\D+/', '', $q).'%')))
            ->orderByDesc('last_visit_at')->orderByDesc('id')->paginate(30)->withQueryString();

        return Inertia::render('admin/members', [
            'members' => $list->through(fn (Customer $c) => $this->row($c)),
            'q' => $q,
            'stats' => [
                'total' => Customer::query()->where('outlet_id', $id)->count(),
                'new_month' => Customer::query()->where('outlet_id', $id)->where('created_at', '>=', now()->startOfMonth())->count(),
                'points' => (int) Customer::query()->where('outlet_id', $id)->sum('points'),
                'consent' => Customer::query()->where('outlet_id', $id)->where('marketing_consent', true)->count(),
            ],
            'config' => $this->members->publicConfig(),
            'canManage' => (bool) $request->user()?->can('manage-members'),
        ]);
    }

    /** @return array<string, mixed> */
    private function row(Customer $c): array
    {
        return [
            'id' => $c->id, 'name' => $c->name, 'phone' => $c->phone, 'email' => $c->email, 'instagram' => $c->instagram, 'tiktok' => $c->tiktok, 'facebook' => $c->facebook,
            'address' => $c->address, 'birth_date' => $c->birth_date?->toDateString(), 'gender' => $c->gender, 'occupation' => $c->occupation,
            'allergies' => $c->allergies, 'notes' => $c->notes, 'marketing_consent' => $c->marketing_consent, 'source' => $c->source,
            'visits' => $c->visits, 'total_spent' => $c->total_spent, 'points' => $c->points, 'last_visit_at' => $c->last_visit_at?->toIso8601String(),
            'joined_at' => $c->created_at?->toIso8601String(),
        ];
    }

    public function show(Customer $customer): JsonResponse
    {
        abort_unless($customer->outlet_id === $this->outlet->id(), 404);

        return response()->json([
            'ledger' => CustomerPoint::query()->where('customer_id', $customer->id)->latest('id')->limit(30)->get(['id', 'type', 'points', 'note', 'created_at'])
                ->map(fn ($l) => ['id' => $l->id, 'type' => $l->type, 'points' => $l->points, 'note' => $l->note, 'at' => $l->created_at?->toIso8601String()]),
            'orders' => Order::query()->where('customer_id', $customer->id)->latest('id')->limit(15)->get(['id', 'number', 'grand_total', 'status', 'business_date'])
                ->map(fn ($o) => ['id' => $o->id, 'number' => $o->number, 'total' => $o->grand_total, 'status' => $o->status->value, 'date' => $o->business_date->toDateString()]),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validated($request);
        try {
            $existing = $this->members->find($this->outlet->id(), $data['phone']);
            if ($existing) {
                return back()->withErrors(['phone' => "Nomor ini sudah terdaftar atas nama {$existing->name}."]);
            }
            $this->members->register($this->outlet->id(), $data, 'admin', $request->user());
        } catch (OrderException $e) {
            return back()->withErrors(['name' => $e->getMessage()]);
        }

        return back()->with('success', 'Member ditambahkan.');
    }

    public function update(Request $request, Customer $customer): RedirectResponse
    {
        abort_unless($customer->outlet_id === $this->outlet->id(), 404);
        $data = $this->validated($request);
        $phone = MemberService::normalizePhone($data['phone']);
        if ($phone === null) {
            return back()->withErrors(['phone' => 'Nomor HP tidak valid.']);
        }
        if (Customer::query()->where('outlet_id', $customer->outlet_id)->where('phone', $phone)->whereKeyNot($customer->id)->exists()) {
            return back()->withErrors(['phone' => 'Nomor ini sudah dipakai member lain.']);
        }
        $customer->update(array_intersect_key($data, array_flip(['name', 'email', 'instagram', 'tiktok', 'facebook', 'address', 'birth_date', 'gender', 'occupation', 'allergies', 'notes', 'marketing_consent'])) + ['phone' => $phone]);
        Audit::log('member.updated', $customer, ['member' => $customer->name], $request->user());

        return back()->with('success', 'Member disimpan.');
    }

    public function destroy(Request $request, Customer $customer): RedirectResponse
    {
        abort_unless($customer->outlet_id === $this->outlet->id(), 404);
        Audit::log('member.deleted', null, ['member' => $customer->name, 'phone' => $customer->phone], $request->user());
        $customer->delete(); // orders keep the name and phone typed on them; only the link goes

        return back()->with('success', 'Member dihapus. Riwayat order tetap ada.');
    }

    public function adjust(Request $request, Customer $customer): RedirectResponse
    {
        abort_unless($customer->outlet_id === $this->outlet->id(), 404);
        $data = $request->validate(['points' => 'required|integer|not_in:0|min:-100000|max:100000', 'note' => 'required|string|max:200']);
        try {
            $this->members->adjust($customer, (int) $data['points'], $data['note'], $request->user() ?? abort(403));
        } catch (OrderException $e) {
            return back()->withErrors(['points' => $e->getMessage()]);
        }

        return back()->with('success', 'Poin disesuaikan.');
    }

    public function export(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $rows = Customer::query()->where('outlet_id', $this->outlet->id())->orderBy('name')->get()->map(fn (Customer $c) => [
            $c->name, $c->phone, $c->email, $c->instagram, $c->tiktok, $c->facebook, $c->birth_date?->toDateString(), $c->gender, $c->occupation, $c->address,
            $c->marketing_consent ? 'Ya' : 'Tidak', $c->visits, $c->total_spent, $c->points, $c->last_visit_at?->format('d M Y'), $c->created_at?->format('d M Y'),
        ])->all();
        Audit::log('member.exported', null, ['rows' => count($rows)], $request->user());

        return ReportFile::download((string) $request->input('format', 'xlsx'), 'Data member', [
            new ReportSheet('Data member', 'Seluruh member terdaftar', ['Nama', 'Nomor HP', 'Email', 'Instagram', 'TikTok', 'Facebook', 'Tanggal lahir', 'Jenis kelamin', 'Pekerjaan', 'Alamat', 'Setuju promo', 'Kunjungan', 'Total belanja (Rp)', 'Poin', 'Terakhir datang', 'Bergabung'], $rows),
        ]);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'name' => 'required|string|max:60', 'phone' => 'required|string|max:30', 'email' => 'nullable|email|max:120', 'instagram' => 'nullable|string|max:60',
            'tiktok' => 'nullable|string|max:60', 'facebook' => 'nullable|string|max:60', 'address' => 'nullable|string|max:200', 'birth_date' => 'nullable|date|before_or_equal:today',
            'gender' => 'nullable|in:male,female', 'occupation' => 'nullable|string|max:60', 'allergies' => 'nullable|string|max:200',
            'notes' => 'nullable|string|max:300', 'marketing_consent' => 'boolean',
        ]);
    }
}
