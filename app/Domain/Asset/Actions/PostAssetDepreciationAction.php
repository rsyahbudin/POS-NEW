<?php

namespace App\Domain\Asset\Actions;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\Exceptions\AccountingException;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Asset\Models\AssetDepreciationRun;
use App\Domain\Settings\SettingsRepository;
use App\Models\User;
use App\Support\Audit;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Posts monthly asset depreciation to the GL:
 * - Capitalize unposted assets: Dr Aset Tetap / Cr Modal (konversi register → buku)
 * - First-ever run: prior accum → Dr Modal / Cr Akumulasi (bukan laba rugi bulan ini)
 * - This month: Dr Beban Penyusutan / Cr Akumulasi Penyusutan
 */
class PostAssetDepreciationAction
{
    public function __construct(
        private PostJournalAction $post,
        private SettingsRepository $settings,
    ) {}

    public function enabled(): bool
    {
        return (bool) $this->settings->get('assets.post_journals', true);
    }

    public function handle(int $outletId, int $year, int $month, ?User $actor = null, bool $force = false): AssetDepreciationRun
    {
        if (! $force && ! $this->enabled()) {
            throw new AccountingException('Posting penyusutan aset dimatikan di pengaturan.');
        }
        if ($month < 1 || $month > 12) {
            throw new AccountingException('Bulan penyusutan tidak valid.');
        }

        return DB::transaction(function () use ($outletId, $year, $month, $actor) {
            $periodDate = Carbon::create($year, $month, 1)->toDateString();
            $asOf = Carbon::create($year, $month, 1)->endOfMonth();
            $memoMonth = $asOf->translatedFormat('M Y');

            $run = AssetDepreciationRun::query()->firstOrCreate(
                ['outlet_id' => $outletId, 'year' => $year, 'month' => $month],
                ['period_date' => $periodDate, 'created_by' => $actor?->id],
            );
            $run = AssetDepreciationRun::query()->whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->posted_at !== null) {
                return $run;
            }

            /** @var Collection<int, Asset> $assets */
            $assets = Asset::query()
                ->where('outlet_id', $outletId)
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            $this->capitalize($assets, $outletId, $asOf->toDateString(), $actor?->id);

            $hasPrior = AssetDepreciationRun::query()
                ->where('outlet_id', $outletId)
                ->whereNotNull('posted_at')
                ->where('id', '!=', $run->id)
                ->exists();

            $expense = 0;
            $opening = 0;
            $count = 0;
            foreach ($assets as $asset) {
                if (! $asset->isDepreciable() || $asset->purchased_on->gt($asOf)) {
                    continue;
                }

                $monthSlice = AssetDepreciation::forMonth(
                    (int) $asset->quantity,
                    (int) $asset->purchase_price,
                    $asset->category,
                    $asset->purchased_on,
                    $year,
                    $month,
                );
                if ($monthSlice['acquisition'] <= 0) {
                    continue;
                }

                $count++;
                $expense += $monthSlice['incremental'];
                if (! $hasPrior) {
                    $opening += max(0, $monthSlice['accumulated'] - $monthSlice['incremental']);
                }
            }

            $openingEntryId = null;
            if ($opening > 0) {
                $openingEntryId = $this->post->handle(
                    $asOf->toDateString(),
                    "Saldo awal akumulasi penyusutan {$memoMonth}",
                    [
                        ['account_id' => SystemAccount::OwnerEquity->resolve($outletId)->id, 'debit' => $opening],
                        ['account_id' => SystemAccount::AccumulatedDepreciation->resolve($outletId)->id, 'credit' => $opening],
                    ],
                    $run,
                    $actor?->id,
                    false,
                    $outletId,
                )->id;
            }

            $expenseEntryId = null;
            if ($expense > 0) {
                $expenseEntryId = $this->post->handle(
                    $asOf->toDateString(),
                    "Penyusutan aset {$memoMonth}",
                    [
                        ['account_id' => SystemAccount::DepreciationExpense->resolve($outletId)->id, 'debit' => $expense],
                        ['account_id' => SystemAccount::AccumulatedDepreciation->resolve($outletId)->id, 'credit' => $expense],
                    ],
                    $run,
                    $actor?->id,
                    false,
                    $outletId,
                )->id;
            }

            $run->update([
                'period_date' => $periodDate,
                'expense_amount' => $expense,
                'opening_amount' => $opening,
                'asset_count' => $count,
                'journal_entry_id' => $expenseEntryId,
                'opening_journal_entry_id' => $openingEntryId,
                'posted_at' => now(),
                'created_by' => $actor?->id ?? $run->created_by,
            ]);

            Audit::log('assets.depreciation_posted', null, [
                'year' => $year,
                'month' => $month,
                'expense' => $expense,
                'opening' => $opening,
                'assets' => $count,
            ], $actor);

            return $run->refresh();
        });
    }

    /** @param  Collection<int, Asset>  $assets */
    private function capitalize(Collection $assets, int $outletId, string $date, ?int $userId): void
    {
        $fa = SystemAccount::FixedAssets->resolve($outletId);
        $equity = SystemAccount::OwnerEquity->resolve($outletId);

        foreach ($assets as $asset) {
            if ($asset->capitalized_journal_id || ! $asset->isDepreciable()) {
                continue;
            }
            $cost = (int) $asset->quantity * (int) $asset->purchase_price;
            if ($cost <= 0) {
                continue;
            }

            $entry = $this->post->handle(
                $date,
                "Kapitalisasi aset {$asset->code} — {$asset->name}",
                [
                    ['account_id' => $fa->id, 'debit' => $cost],
                    ['account_id' => $equity->id, 'credit' => $cost],
                ],
                $asset,
                $userId,
                false,
                $outletId,
            );
            $asset->update(['capitalized_journal_id' => $entry->id]);
        }
    }

    /**
     * Post every missing month from the earliest asset purchase through $throughYear/$throughMonth.
     *
     * @return list<AssetDepreciationRun>
     */
    public function catchUp(int $outletId, int $throughYear, int $throughMonth, ?User $actor = null, bool $force = false): array
    {
        $earliest = Asset::query()
            ->where('outlet_id', $outletId)
            ->whereNotNull('purchased_on')
            ->where('condition', '!=', 'retired')
            ->orderBy('purchased_on')
            ->value('purchased_on');

        if ($earliest === null) {
            return [];
        }

        $cursor = Carbon::parse($earliest)->startOfMonth();
        $end = Carbon::create($throughYear, $throughMonth, 1)->startOfMonth();
        $runs = [];
        while ($cursor->lte($end)) {
            $runs[] = $this->handle($outletId, (int) $cursor->year, (int) $cursor->month, $actor, $force);
            $cursor = $cursor->addMonthNoOverflow();
        }

        return $runs;
    }
}
