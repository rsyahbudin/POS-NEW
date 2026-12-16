<?php

use App\Domain\Asset\Actions\PostAssetDepreciationAction;
use App\Domain\Asset\Models\Asset;
use App\Domain\Asset\Models\AssetLog;
use App\Domain\Settings\Models\Outlet;
use Illuminate\Support\Facades\DB;

function qtyAsset(array $extra = []): Asset
{
    return Asset::create([
        'outlet_id' => (int) Outlet::query()->value('id'),
        'code' => 'AST-Q'.substr(uniqid(), -3),
        'name' => 'Gelas',
        'category' => 'Peralatan makan',
        'quantity' => 48,
        'purchase_price' => 15_000,
        'purchased_on' => '2026-01-10',
        'condition' => 'good',
        ...$extra,
    ]);
}

it('records why units left the register and keeps the remaining count', function () {
    $asset = qtyAsset();
    $manager = userWithRole('manager');

    $this->actingAs($manager)->post("/assets/{$asset->id}/quantity", [
        'direction' => 'out',
        'reason' => 'broken',
        'qty' => 3,
        'happened_on' => '2026-12-16',
        'note' => 'pecah di bar',
    ])->assertRedirect()->assertSessionHasNoErrors();

    expect($asset->fresh()->quantity)->toBe(45)
        ->and($asset->fresh()->condition)->toBe('good');

    $log = AssetLog::query()->where('asset_id', $asset->id)->first();
    expect($log->type)->toBe('broken')
        ->and($log->qty_delta)->toBe(-3)
        ->and($log->qty_after)->toBe(45)
        ->and($log->note)->toContain('pecah di bar');

    $this->actingAs($manager)->get('/assets')->assertInertia(fn ($p) => $p
        ->where('assets', fn ($rows) => collect($rows)->contains(
            fn ($a) => $a['id'] === $asset->id
                && $a['quantity'] === 45
                && collect($a['logs'])->contains(fn ($l) => $l['type'] === 'broken' && $l['qty_delta'] === -3),
        )));
});

it('retires the asset when the last units leave, and refuses more than the remainder', function () {
    $asset = qtyAsset(['quantity' => 2, 'code' => 'AST-Q02']);
    $manager = userWithRole('manager');

    $this->actingAs($manager)->post("/assets/{$asset->id}/quantity", [
        'direction' => 'out', 'reason' => 'lost', 'qty' => 3, 'happened_on' => '2026-12-16',
    ])->assertRedirect()->assertSessionHas('error');
    expect($asset->fresh()->quantity)->toBe(2);

    $this->actingAs($manager)->post("/assets/{$asset->id}/quantity", [
        'direction' => 'out', 'reason' => 'lost', 'qty' => 2, 'happened_on' => '2026-12-16',
    ])->assertRedirect()->assertSessionHasNoErrors();

    expect($asset->fresh()->quantity)->toBe(0)
        ->and($asset->fresh()->condition)->toBe('retired');
});

it('adds units back when stock is bought again', function () {
    $asset = qtyAsset(['quantity' => 10, 'code' => 'AST-Q03']);
    $manager = userWithRole('manager');

    $this->actingAs($manager)->post("/assets/{$asset->id}/quantity", [
        'direction' => 'in', 'reason' => 'restock', 'qty' => 12, 'happened_on' => '2026-12-16',
    ])->assertRedirect()->assertSessionHasNoErrors();

    expect($asset->fresh()->quantity)->toBe(22)
        ->and(AssetLog::query()->where('asset_id', $asset->id)->value('type'))->toBe('restock');
});

it('does not change quantity from the ordinary edit form', function () {
    $asset = qtyAsset(['quantity' => 8, 'code' => 'AST-Q04']);
    $manager = userWithRole('manager');

    $this->actingAs($manager)->put("/assets/{$asset->id}", [
        'name' => 'Gelas kaca',
        'category' => 'Peralatan makan',
        'quantity' => 1,
        'condition' => 'good',
    ])->assertSessionHasNoErrors();

    expect($asset->fresh()->name)->toBe('Gelas kaca')
        ->and($asset->fresh()->quantity)->toBe(8);
});

it('writes off book value of capitalized units that are broken or lost', function () {
    setting('assets.post_journals', true);
    $outlet = (int) Outlet::query()->value('id');
    $manager = userWithRole('manager');
    $asset = qtyAsset([
        'code' => 'AST-Q05',
        'quantity' => 10,
        'purchase_price' => 100_000,
        'purchased_on' => '2025-12-15',
        'category' => 'Mesin kopi',
    ]);

    app(PostAssetDepreciationAction::class)->handle($outlet, 2026, 12, $manager);
    expect($asset->fresh()->capitalized_journal_id)->not->toBeNull();

    $this->actingAs($manager)->post("/assets/{$asset->id}/quantity", [
        'direction' => 'out',
        'reason' => 'broken',
        'qty' => 2,
        'happened_on' => '2026-12-16',
    ])->assertRedirect()->assertSessionHasNoErrors();

    $bal = fn (string $key) => (int) DB::table('journal_lines')
        ->join('accounts', 'accounts.id', '=', 'journal_lines.account_id')
        ->where('accounts.system_key', $key)
        ->selectRaw('coalesce(sum(debit - credit), 0) as b')
        ->value('b');

    // 10 × 100.000 capitalized, then 2 units leave: cost 200.000, accum share 40.000, book 160.000.
    expect($asset->fresh()->quantity)->toBe(8)
        ->and($bal('fixed_assets'))->toBe(800_000)
        ->and($bal('asset_loss'))->toBe(160_000)
        ->and($bal('accumulated_depreciation'))->toBe(-160_000);
});

it('blocks staff from changing asset quantity', function () {
    $asset = qtyAsset(['code' => 'AST-Q06']);

    $this->actingAs(userWithRole('cashier'))->post("/assets/{$asset->id}/quantity", [
        'direction' => 'out', 'reason' => 'lost', 'qty' => 1, 'happened_on' => '2026-12-16',
    ])->assertForbidden();
    expect($asset->fresh()->quantity)->toBe(48);
});
