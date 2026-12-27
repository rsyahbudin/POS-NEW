<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Expense\Actions\RecordExpenseAction;
use App\Domain\Expense\Models\Expense;
use App\Domain\Expense\Models\ExpenseCategory;
use App\Domain\Settings\OutletContext;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Support\BusinessDate;
use App\Support\ImageOptimizer;
use App\Support\MediaUrl;
use App\Support\ReportFile;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class ExpenseController extends Controller
{
    public function __construct(private OutletContext $outlet) {}

    public function index(Request $request): Response
    {
        $id = $this->outlet->id();
        $from = $request->input('from', substr(BusinessDate::for(), 0, 8).'01');
        $to = $request->input('to', BusinessDate::for());

        return Inertia::render('admin/expenses', [
            'filters' => compact('from', 'to'),
            'expenses' => Expense::query()->where('outlet_id', $id)->whereBetween('date', [$from, $to])->with('category')->latest('date')->latest('id')->get()->map(fn ($e) => [
                'id' => $e->id, 'date' => $e->date->format('Y-m-d'), 'category' => $e->category->name, 'amount' => $e->amount, 'note' => $e->note,
                'receipt' => $e->receipt_path ? MediaUrl::public($e->receipt_path) : null, 'from_drawer' => $e->cash_movement_id !== null,
            ]),
            'categories' => ExpenseCategory::query()->where('outlet_id', $id)->orderBy('name')->get(['id', 'name', 'account_id', 'allow_drawer']),
            'canManageCategories' => (bool) $request->user()?->can('manage-settings'),
            'sources' => Account::query()->where('outlet_id', $id)->spendable()->orderBy('name')->get(['id', 'name']),
            'today' => BusinessDate::for(),
        ]);
    }

    public function export(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $request->validate(['from' => 'nullable|date', 'to' => 'nullable|date']);
        $from = (string) $request->input('from', substr(BusinessDate::for(), 0, 8).'01');
        $to = (string) $request->input('to', BusinessDate::for());
        $expenses = Expense::query()->where('outlet_id', $this->outlet->id())->whereBetween('date', [$from, $to])->with('category')->orderBy('date')->orderBy('id')->get();
        $range = CarbonImmutable::parse($from)->translatedFormat('d M Y').' s/d '.CarbonImmutable::parse($to)->translatedFormat('d M Y');

        $byCategory = $expenses->groupBy(fn (Expense $e) => $e->category->name)->map(fn ($g, $name) => [(string) $name, $g->count(), (int) $g->sum('amount')])->values()->all();

        return ReportFile::download((string) $request->input('format', 'xlsx'), "Pengeluaran {$from} {$to}", [
            new ReportSheet('Pengeluaran', "Periode {$range}", ['Tanggal', 'Kategori', 'Nominal (Rp)', 'Catatan'],
                $expenses->map(fn (Expense $e) => [$e->date->translatedFormat('d M Y'), $e->category->name, $e->amount, $e->note ?? ''])->all(),
                ['Total', '', (int) $expenses->sum('amount'), '']),
            new ReportSheet('Per kategori', "Periode {$range}", ['Kategori', 'Jumlah transaksi', 'Total (Rp)'], $byCategory, ['Total', $expenses->count(), (int) $expenses->sum('amount')]),
        ]);
    }

    public function store(Request $request, RecordExpenseAction $action, ImageOptimizer $images): RedirectResponse
    {
        $data = $request->validate([
            'date' => 'required|date', 'category_id' => 'required|integer', 'amount' => 'required|integer|min:1',
            'source_account_id' => 'required|integer', 'note' => 'nullable|string|max:200', 'receipt' => 'nullable|image|max:15360',
        ]);
        if (Account::query()->whereKey($data['source_account_id'])->where('system_key', SystemAccount::CashDrawer->value)->exists()) {
            return back()->with('error', 'Uang laci dicatat kasir di halaman Shift (Belanja / uang keluar), supaya hitungan kas laci tetap cocok.');
        }
        if (! Account::query()->where('outlet_id', $this->outlet->id())->spendable()->whereKey($data['source_account_id'])->exists()) {
            return back()->withErrors(['source_account_id' => 'Pilih rekening atau kas yang memang dipakai membayar.']);
        }
        $receipt = $request->hasFile('receipt') ? $images->store($request->file('receipt'), 'receipts') : null;
        $action->handle($this->actor($request), $data['date'], (int) $data['category_id'], (int) $data['amount'], (int) $data['source_account_id'], $data['note'] ?? null, $receipt);

        return back()->with('success', 'Pengeluaran dicatat.');
    }

    /** Expense categories are owner-managed; each one maps to an expense account. */
    public function saveCategory(Request $request, ?ExpenseCategory $category = null): RedirectResponse
    {
        $id = $this->outlet->id();
        $data = $request->validate(['name' => 'required|string|max:60', 'account_id' => ['nullable', Rule::exists('accounts', 'id')->where('outlet_id', $id)->where('type', 'expense')], 'allow_drawer' => 'nullable|boolean']);
        $data['allow_drawer'] = (bool) ($data['allow_drawer'] ?? false);
        if ($category) {
            $category->update([
                'name' => $data['name'],
                'allow_drawer' => $data['allow_drawer'],
                ...($data['account_id'] ?? null ? ['account_id' => $data['account_id']] : []),
            ]);
        } else {
            $data['account_id'] ??= $this->expenseAccountFor($id, $data['name'])->id;
            ExpenseCategory::create($data + ['outlet_id' => $id]);
        }

        return back()->with('success', 'Kategori beban disimpan.');
    }

    private function expenseAccountFor(int $outletId, string $name): Account
    {
        $label = preg_match('/^beban\s+/iu', $name) ? $name : 'Beban '.$name;
        $existing = Account::query()->where('outlet_id', $outletId)->where('type', 'expense')->where('name', $label)->first();
        if ($existing) {
            return $existing;
        }

        $last = Account::query()->where('outlet_id', $outletId)->where('code', 'like', '5-%')->pluck('code')
            ->map(fn (string $code) => (int) substr($code, 2))->max() ?? 5000;

        return Account::create([
            'outlet_id' => $outletId,
            'code' => '5-'.($last + 10),
            'name' => $label,
            'type' => 'expense',
            'is_system' => false,
            'is_active' => true,
        ]);
    }
}
