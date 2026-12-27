<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Accounting\Actions\ClosePeriodAction;
use App\Domain\Accounting\Actions\PostManualJournalAction;
use App\Domain\Accounting\Actions\ReverseJournalAction;
use App\Domain\Accounting\Models\Account;
use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Accounting\Models\Period;
use App\Domain\Reporting\AccountingReports;
use App\Domain\Settings\OutletContext;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\BusinessDate;
use App\Support\ReportFile;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Read pages need `view-accounting` (manager can read); every write needs `manage-accounting` (owner). */
class AccountingController extends Controller
{
    public function __construct(private AccountingReports $reports, private OutletContext $outlet) {}

    public function index(Request $request): Response
    {
        [$from, $to] = $this->range($request);
        $outletId = $this->outlet->id();

        return Inertia::render('admin/accounting', [
            'filters' => ['from' => $from, 'to' => $to, 'account_id' => $request->integer('account_id') ?: null],
            'accounts' => $this->accountList($outletId),
            'balances' => $this->reports->balances($from, $to)->filter(fn ($r) => $r->debit + $r->credit > 0)->values(),
            'profitLoss' => $this->reports->profitLoss($from, $to),
            'balanceSheet' => $this->reports->balanceSheet($to),
            'cashFlow' => $this->reports->cashFlow($from, $to),
            'journals' => $this->reports->journals($from, $to),
            'ledger' => $request->integer('account_id') ? $this->reports->ledger($request->integer('account_id'), $from, $to) : null,
            'periods' => Period::query()->where('outlet_id', $outletId)->orderByDesc('year')->orderByDesc('month')->get(['id', 'year', 'month', 'closed_at']),
            'canManage' => $this->actor($request)->can('manage-accounting'),
        ]);
    }

    public function postJournal(Request $request, PostManualJournalAction $action): RedirectResponse
    {
        $data = $request->validate([
            'date' => 'required|date', 'memo' => 'required|string|max:200', 'lines' => 'required|array|min:2',
            'lines.*.account_id' => 'required|integer|exists:accounts,id', 'lines.*.debit' => 'nullable|integer|min:0', 'lines.*.credit' => 'nullable|integer|min:0',
        ]);
        $action->handle($this->actor($request), $data['date'], $data['memo'], $data['lines']);

        return back()->with('success', 'Jurnal diposting.');
    }

    public function reverse(JournalEntry $entry, Request $request, ReverseJournalAction $action): RedirectResponse
    {
        $data = $request->validate(['memo' => 'required|string|max:200']);
        $action->handle($entry, $data['memo'], $this->actor($request)->id, BusinessDate::for());
        Audit::log('journal.reversed', $entry, ['memo' => $data['memo']]);

        return back()->with('success', 'Jurnal pembalik dibuat.');
    }

    public function closePeriod(Request $request, ClosePeriodAction $action): RedirectResponse
    {
        $data = $request->validate(['year' => 'required|integer|min:2020', 'month' => 'required|integer|min:1|max:12']);
        $action->handle($this->actor($request), (int) $data['year'], (int) $data['month']);

        return back()->with('success', 'Periode ditutup.');
    }

    public function saveAccount(Request $request, ?Account $account = null): RedirectResponse
    {
        $outletId = $this->outlet->id();
        if ($account) {
            abort_unless($account->outlet_id === $outletId, 404);
        }
        $data = $request->validate([
            'code' => ['nullable', 'string', 'max:20', Rule::unique('accounts', 'code')->where('outlet_id', $outletId)->ignore($account?->id)],
            'name' => 'required|string|max:80',
            'type' => 'required|in:asset,liability,equity,revenue,expense', 'is_active' => 'boolean',
        ]);
        if ($account?->is_system) {
            unset($data['type'], $data['code']); // system accounts keep identity; automation depends on them
        } elseif ($account && ($data['type'] ?? null) !== $account->type->value && $this->typeLocked($account)) {
            return back()->withErrors(['account' => 'Tipe akun yang sudah terpakai tidak bisa diubah. Buat akun baru bila klasifikasinya beda.']);
        }
        if (! $account && blank($data['code'] ?? null)) {
            $data['code'] = $this->nextCode($outletId, $data['type']); // codes are internal; staff only see names
        } elseif ($account && ! $account->is_system && ($data['type'] ?? $account->type->value) !== $account->type->value) {
            $data['code'] = $this->nextCode($outletId, $data['type']);
        }
        if ($account) {
            $account->update($data);
            Audit::log('account.updated', $account, ['name' => $account->name]);
        } else {
            $account = Account::create($data + ['outlet_id' => $outletId]);
            Audit::log('account.created', $account, ['name' => $account->name]);
        }

        return back()->with('success', 'Akun disimpan.');
    }

    public function deleteAccount(Account $account): RedirectResponse
    {
        abort_unless($account->outlet_id === $this->outlet->id(), 404);
        if ($reason = $this->deleteBlocked($account, $this->usage())) {
            return back()->withErrors(['account' => $reason]);
        }
        Audit::log('account.deleted', $account, ['name' => $account->name, 'code' => $account->code]);
        $account->delete();

        return back()->with('success', 'Akun dihapus.');
    }

    /** @return list<array<string, mixed>> */
    private function accountList(int $outletId): array
    {
        $usage = $this->usage();

        return Account::query()->where('outlet_id', $outletId)->orderBy('code')->get(['id', 'code', 'name', 'type', 'is_system', 'is_active'])
            ->map(function (Account $account) use ($usage) {
                $blocked = $this->deleteBlocked($account, $usage);

                return [
                    'id' => $account->id,
                    'code' => $account->code,
                    'name' => $account->name,
                    'type' => $account->type->value,
                    'is_system' => $account->is_system,
                    'is_active' => $account->is_active,
                    'type_locked' => $account->is_system || $this->typeLocked($account, $usage),
                    'can_delete' => $blocked === null,
                    'delete_blocked' => $blocked,
                ];
            })->all();
    }

    private function typeLocked(Account $account, ?array $usage = null): bool
    {
        $usage ??= $this->usage();

        return isset($usage[$account->id]);
    }

    /** @param  array<int, true>  $usage */
    private function deleteBlocked(Account $account, array $usage): ?string
    {
        if ($account->is_system) {
            return 'Akun sistem dipakai pencatatan otomatis. Ganti namanya bila perlu, jangan dihapus.';
        }
        if (isset($usage[$account->id])) {
            return 'Akun ini sudah dipakai. Nonaktifkan saja supaya tidak muncul di pilihan baru.';
        }

        return null;
    }

    /** @return array<int, true> */
    private function usage(): array
    {
        $ids = [];
        foreach ([
            ['journal_lines', 'account_id'],
            ['payment_methods', 'account_id'],
            ['payments', 'account_id'],
            ['expense_categories', 'account_id'],
            ['expenses', 'source_account_id'],
            ['cash_movements', 'account_id'],
            ['shifts', 'deposit_account_id'],
            ['fixed_expenses', 'source_account_id'],
        ] as [$table, $column]) {
            foreach (DB::table($table)->whereNotNull($column)->distinct()->pluck($column) as $id) {
                $ids[(int) $id] = true;
            }
        }

        return $ids;
    }

    private function nextCode(int $outletId, string $type): string
    {
        $prefix = ['asset' => 1, 'liability' => 2, 'equity' => 3, 'revenue' => 4, 'expense' => 5][$type];
        $last = Account::query()->where('outlet_id', $outletId)->where('code', 'like', "{$prefix}-%")->pluck('code')
            ->map(fn (string $c) => (int) substr($c, 2))->max() ?? ($prefix * 1000);

        return $prefix.'-'.($last + 10);
    }

    public function export(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        [$from, $to] = $this->range($request);
        $report = (string) $request->input('report', 'profit_loss');
        $format = (string) $request->input('format', 'xlsx');
        // "all" puts the four statements in one workbook, one sheet each.
        $reports = $report === 'all' ? ['profit_loss', 'balance_sheet', 'cash_flow', 'journal'] : [$report];
        $sheets = array_map(fn (string $r) => $this->sheet($r, $from, $to, $request), $reports);
        $title = $report === 'all' ? 'Laporan Keuangan' : $sheets[0]->section()['title'];

        return ReportFile::download($format, "{$title} {$from} {$to}", $sheets, $title);
    }

    private function sheet(string $report, string $from, string $to, Request $request): ReportSheet
    {
        $range = CarbonImmutable::parse($from)->translatedFormat('d M Y').' s/d '.CarbonImmutable::parse($to)->translatedFormat('d M Y');
        $asOf = 'Per '.CarbonImmutable::parse($to)->translatedFormat('d M Y');

        return match ($report) {
            'journal' => new ReportSheet('Jurnal Umum', "Periode {$range}", ['Tanggal', 'Memo', 'Akun', 'Debit (Rp)', 'Kredit (Rp)'], $this->journalRows($from, $to)),
            'ledger' => $this->ledgerSheet($request->integer('account_id'), $from, $to, $range),
            'balance_sheet' => new ReportSheet('Neraca Sederhana', $asOf, ['Akun', 'Saldo (Rp)'], $this->balanceSheetRows($to)),
            'cash_flow' => $this->cashFlowSheet($from, $to, $range),
            'accounts' => new ReportSheet('Daftar Akun', 'Chart of accounts', ['Akun', 'Tipe', 'Status'], $this->accountRows()),
            default => new ReportSheet('Laba Rugi', "Periode {$range}", ['Akun', 'Jumlah (Rp)'], $this->profitLossRows($from, $to)),
        };
    }

    private function ledgerSheet(int $accountId, string $from, string $to, string $range): ReportSheet
    {
        $name = Account::query()->whereKey($accountId)->value('name') ?? 'Akun';
        $ledger = $this->reports->ledger($accountId, $from, $to);
        $rows = array_map(fn ($l) => [CarbonImmutable::parse($l['date'])->translatedFormat('d M Y'), $l['memo'], $l['debit'], $l['credit'], $l['balance']], $ledger['lines']);
        array_unshift($rows, ['Saldo awal', '', '', '', $ledger['opening']]);

        return new ReportSheet("Buku Besar {$name}", "Periode {$range}", ['Tanggal', 'Keterangan', 'Debit (Rp)', 'Kredit (Rp)', 'Saldo (Rp)'], $rows);
    }

    private function cashFlowSheet(string $from, string $to, string $range): ReportSheet
    {
        $rows = $this->reports->cashFlow($from, $to);

        return new ReportSheet('Arus Kas', "Periode {$range}", ['Akun kas / bank', 'Saldo awal (Rp)', 'Masuk (Rp)', 'Keluar (Rp)', 'Saldo akhir (Rp)'],
            $rows->map(fn ($a) => [$a->name, $a->opening, $a->inflow, $a->outflow, $a->closing])->all(),
            ['Total', (int) $rows->sum('opening'), (int) $rows->sum('inflow'), (int) $rows->sum('outflow'), (int) $rows->sum('closing')]);
    }

    /** @return array<int, array<int, mixed>> */
    private function accountRows(): array
    {
        $labels = ['asset' => 'Aset', 'liability' => 'Kewajiban', 'equity' => 'Ekuitas', 'revenue' => 'Pendapatan', 'expense' => 'Beban'];

        return Account::query()->where('outlet_id', $this->outlet->id())->orderBy('code')->get()
            ->map(fn (Account $a) => [$a->name, $labels[$a->type->value], $a->is_active ? 'Aktif' : 'Nonaktif'])->all();
    }

    /** @return array<int, array<int, mixed>> */
    private function journalRows(string $from, string $to): array
    {
        $rows = [];
        foreach ($this->reports->journals($from, $to, 5000) as $entry) {
            foreach ($entry->lines as $line) {
                $rows[] = [CarbonImmutable::parse($entry->date)->translatedFormat('d M Y'), $entry->memo, $line->name, (int) $line->debit, (int) $line->credit];
            }
        }

        return $rows;
    }

    /** @return array<int, array<int, mixed>> */
    private function profitLossRows(string $from, string $to): array
    {
        $pl = $this->reports->profitLoss($from, $to);
        $rows = [['PENDAPATAN', '']];
        foreach ($pl['revenue'] as $r) {
            $rows[] = [$r->name, $r->balance];
        }
        $rows[] = ['Total pendapatan', $pl['total_revenue']];
        $rows[] = ['BEBAN', ''];
        foreach ($pl['expense'] as $r) {
            $rows[] = [$r->name, $r->balance];
        }
        $rows[] = ['Total beban', $pl['total_expense']];
        $rows[] = ['LABA BERSIH', $pl['net_profit']];

        return $rows;
    }

    /** @return array<int, array<int, mixed>> */
    private function balanceSheetRows(string $asOf): array
    {
        $bs = $this->reports->balanceSheet($asOf);
        $rows = [['ASET', '']];
        foreach ($bs['assets'] as $r) {
            $rows[] = [$r->name, $r->balance];
        }
        $rows[] = ['Total aset', $bs['total_assets']];
        $rows[] = ['KEWAJIBAN', ''];
        foreach ($bs['liabilities'] as $r) {
            $rows[] = [$r->name, $r->balance];
        }
        $rows[] = ['EKUITAS', ''];
        foreach ($bs['equity'] as $r) {
            $rows[] = [$r->name, $r->balance];
        }
        $rows[] = ['Laba berjalan', $bs['current_earnings']];
        $rows[] = ['Total kewajiban + ekuitas', $bs['total_liabilities_equity']];

        return $rows;
    }

    /** @return array{0: string, 1: string} */
    private function range(Request $request): array
    {
        $request->validate(['from' => 'nullable|date', 'to' => 'nullable|date']);

        return [$request->input('from', substr(BusinessDate::for(), 0, 8).'01'), $request->input('to', BusinessDate::for())];
    }
}
