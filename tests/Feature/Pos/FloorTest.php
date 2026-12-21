<?php

use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Settings\Models\Outlet;
use App\Http\Presenters\MenuPresenter;

it('lists tables in counting order: Kiri-2 comes before Kiri-10', function () {
    $outletId = (int) Outlet::query()->value('id');
    $area = Area::create(['outlet_id' => $outletId, 'name' => 'Sayap', 'sort' => 99]);
    foreach (['Kiri-10', 'Kiri-2', 'Kiri-1', 'kiri-11', 'Kiri-3'] as $name) {
        Table::create(['outlet_id' => $outletId, 'area_id' => $area->id, 'name' => $name, 'capacity' => 4]);
    }

    $floor = collect(MenuPresenter::floor($outletId))->firstWhere('name', 'Sayap');
    expect(collect($floor['tables'])->pluck('name')->all())->toBe(['Kiri-1', 'Kiri-2', 'Kiri-3', 'Kiri-10', 'kiri-11']);

    $admin = $this->actingAs(userWithRole('owner'))->get('/admin/tables')->assertOk()->viewData('page')['props']['areas'];
    expect(collect(collect($admin)->firstWhere('name', 'Sayap')['tables'])->pluck('name')->all())->toBe(['Kiri-1', 'Kiri-2', 'Kiri-3', 'Kiri-10', 'kiri-11']);
});
