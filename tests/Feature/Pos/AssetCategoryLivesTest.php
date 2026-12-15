<?php

use App\Domain\Asset\AssetDepreciation;
use App\Domain\Settings\SettingsRepository;

it('saves masa manfaat plus persen or nominal per category', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->put('/assets/category-lives', [
        'default_life_amount' => 5,
        'default_life_unit' => 'year',
        'default_rate_mode' => 'percent',
        'default_rate_amount' => 20,
        'categories' => [
            ['name' => 'Mesin kopi', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
            ['name' => 'Grinder', 'life_amount' => 4, 'life_unit' => 'year', 'rate_mode' => 'nominal', 'rate_amount' => 500_000],
        ],
    ])->assertRedirect()->assertSessionHasNoErrors();

    $stored = app(SettingsRepository::class)->get(AssetDepreciation::SETTING_KEY);
    expect($stored['categories'][0])->toMatchArray([
        'name' => 'Mesin kopi',
        'life_amount' => 5,
        'rate_mode' => 'percent',
        'rate_amount' => 20,
    ]);

    expect(AssetDepreciation::lifeFor('Mesin kopi')['label'])->toBe('5 tahun · 20%/tahun')
        ->and(AssetDepreciation::lifeFor('Grinder')['label'])->toBe('4 tahun · Rp 500.000/tahun');
});
