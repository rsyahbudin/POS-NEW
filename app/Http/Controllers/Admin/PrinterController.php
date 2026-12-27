<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Catalog\Models\Station;
use App\Domain\Printing\Events\PrintJobCreated;
use App\Domain\Printing\Models\Printer;
use App\Domain\Printing\Models\PrintJob;
use App\Domain\Printing\PrintBridge;
use App\Domain\Printing\PrintDispatcher;
use App\Domain\Printing\PrintSamples;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\BusinessDate;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/** Which printers exist and what each one prints. The device a printer is plugged into is set on the print station page. */
class PrinterController extends Controller
{
    public function __construct(private OutletContext $outlet) {}

    public function index(PrintBridge $bridge): Response
    {
        return Inertia::render('admin/printers', [
            'printers' => Printer::query()->where('outlet_id', $this->outlet->id())->orderBy('id')->get()->map(fn (Printer $p) => [
                'id' => $p->id, 'name' => $p->name, 'roles' => $p->roleList(), 'station_id' => $p->station_id,
                'paper_width' => $p->paper_width, 'copies' => $p->copies, 'is_checker' => (bool) $p->is_checker, 'is_active' => $p->is_active, 'host' => $p->host, 'port' => $p->port,
            ])->all(),
            'stations' => Station::query()->where('outlet_id', $this->outlet->id())->orderBy('sort')->get(['id', 'name'])->all(),
            'bridge' => ['has_token' => $bridge->hasToken(), 'online' => $bridge->online(), 'last_seen' => $bridge->lastSeen()?->toIso8601String(), 'url' => url('/')],
            'failed' => PrintJob::query()->where('outlet_id', $this->outlet->id())->where('status', 'failed')->whereIn('printer_id', Printer::query()->whereNotNull('host')->select('id'))
                ->latest('id')->limit(10)->get()->map(fn (PrintJob $j) => [
                    'id' => $j->id, 'printer' => Printer::query()->whereKey($j->printer_id)->value('name'), 'kind' => $j->kind, 'reference' => $j->reference,
                    'error' => $j->error, 'at' => $j->updated_at?->toIso8601String(),
                ])->all(),
            'kinds' => collect(Printer::KINDS)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $printer = Printer::create($this->data($request) + ['outlet_id' => $this->outlet->id()]);
        PrintDispatcher::forgetRouting($this->outlet->id());
        Audit::log('printer.created', $printer, ['name' => $printer->name, 'roles' => $printer->roleList()]);

        return back()->with('success', 'Printer ditambahkan.');
    }

    public function update(Request $request, Printer $printer): RedirectResponse
    {
        abort_unless($printer->outlet_id === $this->outlet->id(), 404);
        $printer->update($this->data($request));
        PrintDispatcher::forgetRouting($this->outlet->id());
        Audit::log('printer.updated', $printer, ['name' => $printer->name, 'roles' => $printer->roleList()]);

        return back()->with('success', 'Printer disimpan.');
    }

    public function destroy(Printer $printer): RedirectResponse
    {
        abort_unless($printer->outlet_id === $this->outlet->id(), 404);
        $printer->delete();
        PrintDispatcher::forgetRouting($this->outlet->id());
        Audit::log('printer.deleted', null, ['name' => $printer->name]);

        return back()->with('success', 'Printer dihapus.');
    }

    /** Puts a failed network-printer job back in the queue for the bridge. */
    public function retryJob(PrintJob $job): RedirectResponse
    {
        abort_unless($job->outlet_id === $this->outlet->id() && $job->status === 'failed', 404);
        $job->update(['status' => 'pending', 'error' => null, 'created_at' => now()]);

        return back()->with('success', 'Dicetak ulang lewat jembatan cetak.');
    }

    /**
     * Queues one sample slip per role (tiket / bill / struk) — no order created.
     * LAN printers need the print bridge; device printers need Stasiun Cetak open.
     */
    public function test(Printer $printer): RedirectResponse
    {
        abort_unless($printer->outlet_id === $this->outlet->id(), 404);
        abort_unless($printer->is_active, 422, 'Printer nonaktif.');

        $station = $printer->station_id
            ? Station::query()->whereKey($printer->station_id)->value('name')
            : null;
        $roles = $printer->roleList();
        foreach ($roles as $role) {
            PrintJob::create([
                'outlet_id' => $this->outlet->id(),
                'printer_id' => $printer->id,
                'kind' => $role,
                'reference' => 'TES',
                'payload' => PrintSamples::payload($role, $printer->name, $station) + [
                    'copies' => $printer->copies,
                    'business_date' => BusinessDate::for(),
                ],
            ]);
            try {
                event(new PrintJobCreated($this->outlet->id(), $printer->id));
            } catch (Throwable $e) {
                report($e);
            }
        }

        $via = $printer->host ? 'jembatan cetak' : 'Stasiun Cetak';

        return back()->with(
            'success',
            'Tes '.implode(', ', array_map(fn ($r) => Printer::KINDS[$r] ?? $r, $roles))." masuk antrean ({$via}). Bukan transaksi nyata.",
        );
    }

    /** Makes a new bridge token. It is shown once; the old one stops working. */
    public function bridgeToken(PrintBridge $bridge): JsonResponse
    {
        $token = $bridge->issue();
        Audit::log('printer.bridge_token_issued', null, []);

        return response()->json(['token' => $token]);
    }

    /** @return array<string, mixed> */
    private function data(Request $request): array
    {
        $data = $request->validate([
            'name' => 'required|string|max:60',
            'roles' => ['required', 'array', 'min:1'],
            'roles.*' => [Rule::in(array_keys(Printer::KINDS))],
            'station_id' => ['nullable', 'integer', Rule::exists('stations', 'id')->where('outlet_id', $this->outlet->id())],
            'paper_width' => ['required', Rule::in([58, 80])],
            'copies' => 'required|integer|min:1|max:5',
            'host' => ['nullable', 'string', 'max:100', 'regex:/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/',
                // Digits and dots only means the person meant an IP address; "192.168.100" would otherwise pass as a hostname and fail at print time (ENOTFOUND).
                fn (string $attribute, mixed $value, Closure $fail) => is_string($value) && preg_match('/^[0-9.]+$/', $value) === 1 && filter_var($value, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) === false
                    ? $fail('Alamat IP harus lengkap 4 angka, contoh 192.168.1.50.')
                    : null,
            ],
            'port' => 'nullable|integer|min:1|max:65535',
            'is_checker' => 'boolean',
            'is_active' => 'boolean',
        ]);
        // the kind column keeps the main role for older code; tickets win over bills over receipts
        $roles = array_values(array_intersect(['ticket', 'receipt', 'bill'], $data['roles']));
        $data['roles'] = $roles;
        $data['kind'] = $roles[0];
        // a checker prints every item, so it belongs to no station
        $data['is_checker'] = in_array('ticket', $roles, true) && (bool) ($data['is_checker'] ?? false);
        $data['station_id'] = in_array('ticket', $roles, true) && ! $data['is_checker'] ? ($data['station_id'] ?? null) : null;
        $data['host'] = ($data['host'] ?? '') === '' ? null : $data['host'];
        $data['port'] = (int) ($data['port'] ?? 9100);
        $data['is_active'] = (bool) ($data['is_active'] ?? true);

        return $data;
    }
}
