<?php

namespace App\Http\Controllers\Asset;

use App\Domain\Asset\Actions\AdjustAssetQuantityAction;
use App\Domain\Asset\Actions\PostAssetDepreciationAction;
use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Asset\Models\AssetDepreciationRun;
use App\Domain\Asset\Models\AssetLog;
use App\Domain\Settings\OutletContext;
use App\Domain\Settings\SettingsRepository;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Audit;
use App\Support\ReportFile;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\Response as HttpResponse;

/** Register of the outlet's equipment: what exists, where, in what condition, and its service history. */
class AssetController extends Controller
{
    public function __construct(private OutletContext $outlet) {}

    public function index(Request $request): Response
    {
        $assets = Asset::query()->where('outlet_id', $this->outlet->id())->with('logs')->orderBy('category')->orderBy('name')->get();
        $users = User::query()->pluck('name', 'id');

        $active = $assets->where('condition', '!=', 'retired');
        $deps = $assets->mapWithKeys(fn (Asset $a) => [$a->id => AssetDepreciation::for($a)]);

        return Inertia::render('assets/index', [
            'assets' => $assets->map(function (Asset $a) use ($users, $deps) {
                $d = $deps[$a->id];

                return [
                    'id' => $a->id, 'code' => $a->code, 'name' => $a->name, 'category' => $a->category, 'brand' => $a->brand, 'model' => $a->model, 'serial' => $a->serial,
                    'quantity' => $a->quantity, 'purchased_on' => $a->purchased_on?->toDateString(), 'purchase_price' => $a->purchase_price, 'location' => $a->location,
                    'condition' => $a->condition, 'notes' => $a->notes,
                    'useful_life_years' => $d['useful_life_years'],
                    'useful_life_months' => $d['useful_life_months'],
                    'useful_life_label' => $d['useful_life_label'],
                    'acquisition' => $d['acquisition'],
                    'accumulated_depreciation' => $d['accumulated'],
                    'book_value' => $d['book_value'],
                    'logs' => $a->logs->sortByDesc('id')->take(15)->map(fn (AssetLog $l) => [
                        'id' => $l->id, 'type' => $l->type, 'happened_on' => $l->happened_on->toDateString(), 'cost' => $l->cost, 'qty_delta' => $l->qty_delta, 'qty_after' => $l->qty_after, 'note' => $l->note, 'user' => $users[$l->user_id] ?? null,
                    ])->values()->all(),
                ];
            })->values()->all(),
            'summary' => [
                'items' => (int) $active->sum('quantity'),
                'value' => (int) $active->sum(fn (Asset $a) => $deps[$a->id]['acquisition']),
                'book_value' => (int) $active->sum(fn (Asset $a) => $deps[$a->id]['book_value']),
                'attention' => $assets->whereIn('condition', ['needs_service', 'broken'])->count(),
            ],
            'conditions' => collect(Asset::CONDITIONS)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
            'logTypes' => collect(AssetLog::TYPES + AssetLog::QTY_OUT + AssetLog::QTY_IN)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
            'serviceLogTypes' => collect(AssetLog::TYPES)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
            'qtyOutReasons' => collect(AssetLog::QTY_OUT)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
            'qtyInReasons' => collect(AssetLog::QTY_IN)->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])->values()->all(),
            'categories' => collect(AssetDepreciation::categoryNames())
                ->merge($assets->pluck('category')->filter())
                ->unique()
                ->values()
                ->all(),
            'categoryDefaults' => AssetDepreciation::categoryDefaults(),
            'defaultLife' => AssetDepreciation::defaultLife(),
            'can' => [
                'manage' => $this->actor($request)->can('manage-assets'),
                'post_depreciation' => $this->actor($request)->can('manage-assets')
                    || $this->actor($request)->can('manage-accounting'),
            ],
            'journalsEnabled' => (bool) app(SettingsRepository::class)->get('assets.post_journals', true),
            'depreciationRuns' => AssetDepreciationRun::query()
                ->where('outlet_id', $this->outlet->id())
                ->whereNotNull('posted_at')
                ->orderByDesc('year')->orderByDesc('month')
                ->limit(12)
                ->get(['year', 'month', 'expense_amount', 'opening_amount', 'asset_count', 'posted_at'])
                ->map(fn (AssetDepreciationRun $r) => [
                    'year' => $r->year,
                    'month' => $r->month,
                    'expense_amount' => $r->expense_amount,
                    'opening_amount' => $r->opening_amount,
                    'asset_count' => $r->asset_count,
                    'posted_at' => $r->posted_at?->toIso8601String(),
                ])->all(),
        ]);
    }

    /** Post penyusutan for one month, or catch up through that month. */
    public function postDepreciation(Request $request, PostAssetDepreciationAction $action): RedirectResponse
    {
        abort_unless(
            $this->actor($request)->can('manage-assets') || $this->actor($request)->can('manage-accounting'),
            403,
        );

        $data = $request->validate([
            'year' => 'required|integer|min:2020|max:2100',
            'month' => 'required|integer|min:1|max:12',
            'catch_up' => 'nullable|boolean',
        ]);

        $year = (int) $data['year'];
        $month = (int) $data['month'];
        $now = Carbon::now();
        if ($year > (int) $now->year || ($year === (int) $now->year && $month > (int) $now->month)) {
            return back()->with('error', 'Belum bisa posting untuk bulan yang akan datang.');
        }

        $runs = ! empty($data['catch_up'])
            ? $action->catchUp($this->outlet->id(), $year, $month, $this->actor($request), force: true)
            : [$action->handle($this->outlet->id(), $year, $month, $this->actor($request), force: true)];

        $expense = collect($runs)->sum(fn (AssetDepreciationRun $r) => (int) $r->expense_amount);
        $opening = collect($runs)->sum(fn (AssetDepreciationRun $r) => (int) $r->opening_amount);
        $n = count($runs);

        return back()->with(
            'success',
            $n === 0
                ? 'Tidak ada aset untuk disusutkan.'
                : "Posting {$n} bulan · beban Rp ".number_format($expense, 0, ',', '.').($opening > 0 ? ' · saldo awal akumulasi Rp '.number_format($opening, 0, ',', '.') : '').'.',
        );
    }

    /** Save category rules: masa manfaat + persen/nominal. */
    public function saveCategoryLives(Request $request, SettingsRepository $settings): RedirectResponse
    {
        $data = $request->validate([
            'default_life_amount' => 'required|integer|min:1|max:600',
            'default_life_unit' => ['required', Rule::in(['month', 'year'])],
            'default_rate_mode' => ['required', Rule::in(AssetDepreciation::RATE_MODES)],
            'default_rate_amount' => 'required|integer|min:1',
            'categories' => 'required|array|min:1|max:40',
            'categories.*.name' => 'required|string|max:40',
            'categories.*.life_amount' => 'required|integer|min:1|max:600',
            'categories.*.life_unit' => ['required', Rule::in(['month', 'year'])],
            'categories.*.rate_mode' => ['required', Rule::in(AssetDepreciation::RATE_MODES)],
            'categories.*.rate_amount' => 'required|integer|min:1',
        ]);

        $seen = [];
        $categories = [];
        foreach ($data['categories'] as $row) {
            $name = trim($row['name']);
            $key = mb_strtolower($name);
            if ($name === '' || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $categories[] = [
                'name' => $name,
                'life_amount' => (int) $row['life_amount'],
                'life_unit' => $row['life_unit'],
                'rate_mode' => $row['rate_mode'],
                'rate_amount' => (int) $row['rate_amount'],
            ];
        }
        abort_if($categories === [], 422, 'Minimal satu kategori.');

        $settings->set(AssetDepreciation::SETTING_KEY, [
            'default' => [
                'life_amount' => (int) $data['default_life_amount'],
                'life_unit' => $data['default_life_unit'],
                'rate_mode' => $data['default_rate_mode'],
                'rate_amount' => (int) $data['default_rate_amount'],
            ],
            'categories' => $categories,
        ]);
        Audit::log('asset.category_lives', null, ['count' => count($categories)]);

        return back()->with('success', 'Depresiasi kategori disimpan.');
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validated($request);
        AssetDepreciation::ensureCategory($data['category']);
        $asset = Asset::create($data + [
            'outlet_id' => $this->outlet->id(),
            'code' => $this->nextCode(),
        ]);
        Audit::log('asset.created', $asset, ['name' => $asset->name, 'code' => $asset->code]);

        return back()->with('success', 'Aset ditambahkan.');
    }

    public function update(Request $request, Asset $asset): RedirectResponse
    {
        $this->own($asset);
        $data = $this->validated($request, $asset);
        unset($data['quantity']);
        AssetDepreciation::ensureCategory($data['category']);
        $asset->update($data);
        Audit::log('asset.updated', $asset, ['name' => $asset->name]);

        return back()->with('success', 'Aset disimpan.');
    }

    /** Reduce or add units with a reason (pecah, hilang, dijual, beli lagi, koreksi). */
    public function adjustQuantity(Request $request, Asset $asset, AdjustAssetQuantityAction $action): RedirectResponse
    {
        $this->own($asset);
        $data = $request->validate([
            'direction' => ['required', Rule::in(['in', 'out'])],
            'reason' => ['required', 'string', 'max:12'],
            'qty' => 'required|integer|min:1|max:9999',
            'happened_on' => 'required|date',
            'note' => 'nullable|string|max:120',
        ]);

        $action->handle(
            $asset,
            $data['direction'],
            $data['reason'],
            (int) $data['qty'],
            $data['happened_on'],
            $data['note'] ?? null,
            $this->actor($request),
        );

        return back()->with('success', 'Jumlah aset diperbarui.');
    }

    public function destroy(Asset $asset): RedirectResponse
    {
        $this->own($asset);
        $asset->delete();
        Audit::log('asset.deleted', null, ['name' => $asset->name, 'code' => $asset->code]);

        return back()->with('success', 'Aset dihapus.');
    }

    /** Service, repair, move or note; can also update the asset's condition and location. */
    public function log(Request $request, Asset $asset): RedirectResponse
    {
        $this->own($asset);
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(AssetLog::TYPES))], 'happened_on' => 'required|date', 'cost' => 'nullable|integer|min:0', 'note' => 'nullable|string|max:200',
            'condition' => ['nullable', Rule::in(array_keys(Asset::CONDITIONS))], 'location' => 'nullable|string|max:60',
        ]);
        $asset->logs()->create(['type' => $data['type'], 'happened_on' => $data['happened_on'], 'cost' => $data['cost'] ?? 0, 'note' => $data['note'] ?? null, 'user_id' => $this->actor($request)->id]);
        $changes = array_filter(['condition' => $data['condition'] ?? null, 'location' => $data['location'] ?? null]);
        if ($changes !== []) {
            $asset->update($changes);
        }
        Audit::log('asset.log', $asset, ['type' => $data['type'], 'cost' => $data['cost'] ?? 0]);

        return back()->with('success', 'Riwayat dicatat.');
    }

    public function export(Request $request): HttpResponse
    {
        $assets = Asset::query()->where('outlet_id', $this->outlet->id())->orderBy('category')->orderBy('name')->get();
        $deps = $assets->mapWithKeys(fn (Asset $a) => [$a->id => AssetDepreciation::for($a)]);
        $rows = $assets->map(function (Asset $a) use ($deps) {
            $d = $deps[$a->id];

            return [
                $a->code, $a->name, $a->category ?? '', trim(($a->brand ?? '').' '.($a->model ?? '')), $a->serial ?? '', $a->quantity, $a->location ?? '',
                Asset::CONDITIONS[$a->condition] ?? $a->condition, $a->purchased_on?->translatedFormat('d M Y') ?? '', $a->purchase_price,
                $d['acquisition'], $d['useful_life_label'], $d['accumulated'], $d['book_value'],
            ];
        })->all();

        return ReportFile::download((string) $request->input('format', 'xlsx'), 'Daftar aset '.now()->toDateString(), [
            new ReportSheet(
                'Daftar aset',
                'Per '.now()->setTimezone('Asia/Jakarta')->translatedFormat('d M Y').' · nilai buku = perolehan − akumulasi (aturan per kategori)',
                ['Kode', 'Nama', 'Kategori', 'Merek / model', 'No. seri', 'Jumlah', 'Lokasi', 'Kondisi', 'Tgl beli', 'Harga satuan', 'Nilai perolehan', 'Aturan depresiasi', 'Akum. depresiasi', 'Nilai buku'],
                $rows,
                ['Total', '', '', '', '', (int) $assets->sum('quantity'), '', '', '', '', (int) $deps->sum('acquisition'), '', (int) $deps->sum('accumulated'), (int) $deps->sum('book_value')],
            ),
        ]);
    }

    private function own(Asset $asset): void
    {
        abort_unless($asset->outlet_id === $this->outlet->id(), 404);
    }

    private function nextCode(): string
    {
        $n = (int) Asset::query()->where('outlet_id', $this->outlet->id())->count() + 1;
        do {
            $code = sprintf('AST-%04d', $n++);
        } while (Asset::query()->where('outlet_id', $this->outlet->id())->where('code', $code)->exists());

        return $code;
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?Asset $asset = null): array
    {
        return $request->validate([
            'name' => 'required|string|max:100',
            'category' => 'required|string|max:40',
            'brand' => 'nullable|string|max:60',
            'model' => 'nullable|string|max:60',
            'serial' => 'nullable|string|max:60',
            'quantity' => [$asset ? 'nullable' : 'required', 'integer', 'min:1', 'max:9999'],
            'purchased_on' => 'nullable|date',
            'purchase_price' => 'nullable|integer|min:0',
            'location' => 'nullable|string|max:60',
            'condition' => ['required', Rule::in(array_keys(Asset::CONDITIONS))],
            'notes' => 'nullable|string|max:1000',
        ]) + ['purchase_price' => (int) $request->input('purchase_price', 0)];
    }
}
