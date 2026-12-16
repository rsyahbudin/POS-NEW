<?php

namespace App\Domain\Asset\Actions;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Asset\Models\AssetLog;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Settings\SettingsRepository;
use App\Models\User;
use App\Support\Audit;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Changes how many units of an asset remain, with a reason in the asset history.
 * Capitalized units that leave are written off: accum. depreciation + remaining book value.
 */
class AdjustAssetQuantityAction
{
    public function __construct(
        private PostJournalAction $post,
        private SettingsRepository $settings,
    ) {}

    public function handle(
        Asset $asset,
        string $direction,
        string $reason,
        int $qty,
        string $happenedOn,
        ?string $note,
        User $user,
    ): Asset {
        if (! in_array($direction, ['in', 'out'], true)) {
            throw new OrderException('Arah ubah jumlah tidak valid.');
        }
        $reasons = $direction === 'out' ? AssetLog::QTY_OUT : AssetLog::QTY_IN;
        if (! isset($reasons[$reason])) {
            throw new OrderException('Alasan ubah jumlah tidak valid.');
        }
        if ($qty < 1) {
            throw new OrderException('Jumlah unit harus lebih dari 0.');
        }

        return DB::transaction(function () use ($asset, $direction, $reason, $qty, $happenedOn, $note, $user) {
            $asset = Asset::query()->whereKey($asset->id)->lockForUpdate()->firstOrFail();
            $before = (int) $asset->quantity;
            if ($direction === 'out' && $qty > $before) {
                throw new OrderException("Jumlah keluar melebihi sisa ({$before} unit).");
            }
            $after = $direction === 'out' ? $before - $qty : $before + $qty;
            if ($after > 9999) {
                throw new OrderException('Jumlah unit maksimal 9999.');
            }

            $delta = $direction === 'out' ? -$qty : $qty;
            $label = ($direction === 'out' ? AssetLog::QTY_OUT : AssetLog::QTY_IN)[$reason];
            $summary = ($delta > 0 ? '+' : '').$delta.' unit · sisa '.$after;
            $text = trim($summary.($note ? ' · '.$note : ''));
            if (mb_strlen($text) > 200) {
                $text = mb_substr($text, 0, 200);
            }

            $asset->logs()->create([
                'type' => $reason,
                'happened_on' => $happenedOn,
                'cost' => 0,
                'qty_delta' => $delta,
                'qty_after' => $after,
                'note' => $text,
                'user_id' => $user->id,
            ]);

            $asset->update([
                'quantity' => $after,
                'condition' => $after === 0 ? 'retired' : $asset->condition,
            ]);

            $this->postJournal($asset->fresh(), $direction, $qty, $before, $happenedOn, $label, $user);

            Audit::log('asset.quantity', $asset, [
                'reason' => $label,
                'qty_delta' => $delta,
                'qty_after' => $after,
            ], $user);

            return $asset->fresh();
        });
    }

    private function postJournal(
        Asset $asset,
        string $direction,
        int $qty,
        int $before,
        string $date,
        string $label,
        User $user,
    ): void {
        if (! (bool) $this->settings->get('assets.post_journals', true)) {
            return;
        }
        if ($asset->capitalized_journal_id === null) {
            return;
        }
        $unit = (int) $asset->purchase_price;
        $cost = $qty * $unit;
        if ($cost <= 0) {
            return;
        }

        $outletId = (int) $asset->outlet_id;
        $fa = SystemAccount::FixedAssets->resolve($outletId);
        $memo = "{$label} {$asset->code} — {$asset->name} ({$qty} unit)";

        if ($direction === 'in') {
            $this->post->handle($date, $memo, [
                ['account_id' => $fa->id, 'debit' => $cost],
                ['account_id' => SystemAccount::OwnerEquity->resolve($outletId)->id, 'credit' => $cost],
            ], $asset, $user->id, false, $outletId);

            return;
        }

        $dep = AssetDepreciation::compute(
            $before,
            $unit,
            $asset->category,
            $asset->purchased_on,
            Carbon::parse($date),
        );
        $accum = $before > 0
            ? (int) round($dep['accumulated'] * $qty / $before)
            : 0;
        $accum = max(0, min($cost, $accum));
        $book = $cost - $accum;

        $lines = [];
        if ($accum > 0) {
            $lines[] = ['account_id' => SystemAccount::AccumulatedDepreciation->resolve($outletId)->id, 'debit' => $accum];
        }
        if ($book > 0) {
            $lines[] = ['account_id' => SystemAccount::AssetLoss->resolve($outletId)->id, 'debit' => $book];
        }
        $lines[] = ['account_id' => $fa->id, 'credit' => $cost];

        $this->post->handle($date, $memo, $lines, $asset, $user->id, false, $outletId);
    }
}
