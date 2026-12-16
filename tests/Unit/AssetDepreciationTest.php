<?php

use App\Domain\Asset\AssetDepreciation;
use Illuminate\Support\Carbon;

it('labels masa manfaat plus persen or nominal', function () {
    expect(AssetDepreciation::lifeFor('Mesin kopi')['label'])->toBe('5 tahun · 20%/tahun')
        ->and(AssetDepreciation::usefulLifeYears('Mesin kopi'))->toBe(5)
        ->and(AssetDepreciation::formatRate('percent', 20, 'year'))->toBe('20%/tahun')
        ->and(AssetDepreciation::formatRate('nominal', 50000, 'month'))->toBe('Rp 50.000/bulan')
        ->and(AssetDepreciation::usefulLifeYears(null))->toBe(AssetDepreciation::DEFAULT_LIFE_AMOUNT);
});

it('computes book value from masa manfaat and rate, then writes off at end of life', function () {
    $d = AssetDepreciation::compute(
        1,
        12_000_000,
        'Mesin kopi',
        Carbon::parse('2025-12-15'),
        Carbon::parse('2026-12-15'),
    );
    // 20%/tahun × 12 bulan → 20% of cost
    expect($d['useful_life_months'])->toBe(60)
        ->and($d['useful_life_label'])->toBe('5 tahun · 20%/tahun')
        ->and($d['months_elapsed'])->toBe(12)
        ->and($d['accumulated'])->toBe(2_400_000)
        ->and($d['book_value'])->toBe(9_600_000);

    $done = AssetDepreciation::compute(
        1,
        12_000_000,
        'Mesin kopi',
        Carbon::parse('2020-12-15'),
        Carbon::parse('2026-12-15'),
    );
    expect($done['accumulated'])->toBe(12_000_000)->and($done['book_value'])->toBe(0);
});

it('does not depreciate without a purchase date', function () {
    $d = AssetDepreciation::compute(2, 1_000_000, 'Grinder', null);
    expect($d['acquisition'])->toBe(2_000_000)
        ->and($d['accumulated'])->toBe(0)
        ->and($d['book_value'])->toBe(2_000_000);
});
