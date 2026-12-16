<?php

use App\Domain\Accounting\Exceptions\AccountingException;
use App\Domain\Asset\Actions\PostAssetDepreciationAction;
use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Asset\Models\AssetDepreciationRun;
use App\Domain\Reporting\AccountingReports;
use App\Domain\Settings\Models\Outlet;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/** Debit − credit for a system account. */
function depBal(string $key): int
{
    return (int) DB::table('journal_lines')
        ->join('accounts', 'accounts.id', '=', 'journal_lines.account_id')
        ->where('accounts.system_key', $key)
        ->selectRaw('coalesce(sum(debit - credit), 0) as b')
        ->value('b');
}

function makeAsset(array $extra = []): Asset
{
    return Asset::create([
        'outlet_id' => (int) Outlet::query()->value('id'),
        'code' => 'AST-'.substr(uniqid(), -4),
        'name' => 'Mesin uji',
        'category' => 'Mesin kopi',
        'quantity' => 1,
        'purchase_price' => 12_000_000,
        'purchased_on' => '2025-12-15',
        'condition' => 'good',
        ...$extra,
    ]);
}

it('computes one calendar month of depreciation', function () {
    $slice = AssetDepreciation::forMonth(
        1,
        12_000_000,
        'Mesin kopi',
        Carbon::parse('2025-12-15'),
        2026,
        12,
    );
    // as of 2026-12-31 vs 2026-11-30 → one more month at 20%/year
    expect($slice['incremental'])->toBe(200_000)
        ->and($slice['accumulated'])->toBe(2_400_000);
});

it('posts capitalization, opening accum, and monthly expense into P&L and neraca', function () {
    setting('assets.post_journals', true);
    $outlet = (int) Outlet::query()->value('id');
    $manager = userWithRole('manager');
    makeAsset();

    // Post December 2026 only (catch-up from purchase month would also work).
    $run = app(PostAssetDepreciationAction::class)->handle($outlet, 2026, 12, $manager);

    expect($run->posted_at)->not->toBeNull()
        ->and($run->expense_amount)->toBe(200_000)
        ->and($run->opening_amount)->toBe(2_200_000) // accum through Nov
        ->and(depBal('fixed_assets'))->toBe(12_000_000)
        ->and(depBal('accumulated_depreciation'))->toBe(-2_400_000)
        ->and(depBal('depreciation_expense'))->toBe(200_000);

    $pl = app(AccountingReports::class)->profitLoss('2026-12-01', '2026-12-31');
    expect($pl['expense']->firstWhere('code', '5-6000')?->balance)->toBe(200_000);

    $bs = app(AccountingReports::class)->balanceSheet('2026-12-31');
    expect($bs['assets']->firstWhere('code', '1-1400')?->balance)->toBe(12_000_000)
        ->and($bs['assets']->firstWhere('code', '1-1410')?->balance)->toBe(-2_400_000);

    // Idempotent
    $again = app(PostAssetDepreciationAction::class)->handle($outlet, 2026, 12, $manager);
    expect($again->id)->toBe($run->id)
        ->and(AssetDepreciationRun::query()->where('outlet_id', $outlet)->where('year', 2026)->where('month', 12)->count())->toBe(1)
        ->and(depBal('depreciation_expense'))->toBe(200_000);

    expect((int) DB::table('journal_lines')->sum('debit'))->toBe((int) DB::table('journal_lines')->sum('credit'));
});

it('posts nothing when the setting is off unless forced', function () {
    setting('assets.post_journals', false);
    $outlet = (int) Outlet::query()->value('id');
    makeAsset(['code' => 'AST-OF1']);

    expect(fn () => app(PostAssetDepreciationAction::class)->handle($outlet, 2026, 11))
        ->toThrow(AccountingException::class);

    $run = app(PostAssetDepreciationAction::class)->handle($outlet, 2026, 11, userWithRole('manager'), force: true);
    expect($run->posted_at)->not->toBeNull()->and($run->expense_amount)->toBeGreaterThan(0);
});

it('lets a manager post from the assets page', function () {
    setting('assets.post_journals', true);
    makeAsset(['code' => 'AST-HT1']);

    $this->actingAs(userWithRole('manager'))
        ->post('/assets/depreciation', ['year' => 2026, 'month' => 12, 'catch_up' => true])
        ->assertRedirect()
        ->assertSessionHas('success');

    expect(depBal('depreciation_expense'))->toBeGreaterThan(0)
        ->and(depBal('fixed_assets'))->toBe(12_000_000);
});
