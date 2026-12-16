<?php

namespace App\Console\Commands;

use App\Domain\Asset\Actions\PostAssetDepreciationAction;
use App\Domain\Settings\OutletContext;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;

/** Posts last month's asset depreciation (when assets.post_journals is on). */
class PostAssetDepreciation extends Command
{
    protected $signature = 'assets:depreciate {--year=} {--month=} {--catch-up : Post every missing month through the target}';

    protected $description = 'Post asset depreciation journals (beban + akumulasi) for a calendar month';

    public function handle(OutletContext $outlet, PostAssetDepreciationAction $action): int
    {
        if (! $action->enabled()) {
            $this->warn('Posting dimatikan (assets.post_journals).');

            return self::SUCCESS;
        }

        $target = CarbonImmutable::today()->startOfMonth()->subMonthNoOverflow();
        $year = (int) ($this->option('year') ?: $target->year);
        $month = (int) ($this->option('month') ?: $target->month);
        $outletId = $outlet->id();

        $runs = $this->option('catch-up')
            ? $action->catchUp($outletId, $year, $month)
            : [$action->handle($outletId, $year, $month)];

        foreach ($runs as $run) {
            $this->info("{$run->year}-{$run->month}: beban Rp {$run->expense_amount}, opening Rp {$run->opening_amount}, aset {$run->asset_count}");
        }

        return self::SUCCESS;
    }
}
