<?php

use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Domain\Staffing\ScheduleGenerator;

$week = ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10', '2030-01-11', '2030-01-12', '2030-01-13'];
$demand = [
    'cashier' => ['weekday' => 1, 'weekend' => 1, 'middle' => 1],
    'waiter' => ['weekday' => 1, 'weekend' => 2, 'middle' => 1],
    'kitchen' => ['weekday' => 1, 'weekend' => 2, 'middle' => 1],
];
$team = function (): array {
    $people = [];
    $id = 1;
    foreach (['cashier' => [6, 6, 6], 'waiter' => [6, 6, 6, 6], 'kitchen' => [5, 5, 5, 4]] as $station => $contracts) {
        foreach ($contracts as $days) {
            $people[$id++] = ['station' => $station, 'days' => $days];
        }
    }

    return $people;
};

it('fills the week by the rules: everyone works the weekend, contracts are kept and no shift is short', function () use ($week, $demand, $team) {
    foreach ([1, 2, 3, 4, 5] as $rotate) {
        $people = $team();
        $out = ScheduleGenerator::make($week, [], $people, [1, 2], 3, $demand, rotate: $rotate);

        expect($out['short'])->toBe([]);
        foreach ($people as $id => $person) {
            $worked = array_filter($out['plan'][$id], fn ($shift) => $shift !== null);
            expect($worked)->toHaveCount($person['days'])
                ->and($out['plan'][$id][$week[5]])->not->toBeNull()
                ->and($out['plan'][$id][$week[6]])->not->toBeNull()
                ->and(in_array(3, $worked, true))->toBeFalse();
        }
    }
});

it('uses the middle shift on a weekday holiday only, and reports the gaps when there are too few people', function () use ($week, $demand, $team) {
    $out = ScheduleGenerator::make($week, [$week[2], $week[5]], $team(), [1, 2], 3, $demand);
    $middle = fn (string $date) => collect($out['plan'])->filter(fn ($days) => $days[$date] === 3)->count();
    expect($middle($week[2]))->toBe(3)->and($middle($week[5]))->toBe(0)->and($middle($week[1]))->toBe(0);

    $alone = ScheduleGenerator::make($week, [], [1 => ['station' => 'cashier', 'days' => 6]], [1, 2], null, $demand);
    expect(collect($alone['short'])->where('station', 'cashier')->sum('missing'))->toBe(14 - 6);
});

it('writes the generated week, keeps days already planned unless told to replace them, and needs the permission', function () {
    setting('schedule.enabled', true);
    setting('attendance.enabled', true);
    $mod = userWithRole('mod');
    $cashier = userWithRole('cashier');
    $outletId = $mod->outlet_id;
    [$first, $second] = [
        WorkShiftType::create(['outlet_id' => $outletId, 'name' => 'Shift 1', 'starts_at' => '09:00', 'ends_at' => '18:00', 'is_active' => true]),
        WorkShiftType::create(['outlet_id' => $outletId, 'name' => 'Shift 2', 'starts_at' => '14:00', 'ends_at' => '23:00', 'is_active' => true]),
    ];
    $monday = now()->startOfWeek()->addWeek();
    WorkSchedule::create(['outlet_id' => $outletId, 'user_id' => $cashier->id, 'work_date' => $monday->toDateString(), 'work_shift_type_id' => $second->id, 'position' => 'cashier']);
    $body = ['week' => $monday->toDateString(), 'holidays' => [], 'replace' => false, 'rules' => [
        'middle_type_id' => null, 'people' => [],
        'stations' => ['cashier' => ['weekday' => 1, 'weekend' => 1, 'middle' => 1]],
    ]];

    $this->actingAs($cashier)->post('/schedule/generate', $body)->assertForbidden();
    $this->actingAs($mod)->post('/schedule/generate', $body)->assertSessionHasNoErrors();

    $mine = WorkSchedule::query()->where('user_id', $cashier->id);
    expect($mine->clone()->distinct()->count('work_date'))->toBe(6)
        ->and($mine->clone()->whereDate('work_date', $monday)->value('work_shift_type_id'))->toBe($second->id);
});

it('leaves a pattern marked manual out of the automatic schedule', function () {
    $owner = userWithRole('owner');
    userWithRole('cashier');
    setting('schedule.enabled', true);
    setting('attendance.enabled', true);
    $this->actingAs($owner)->post('/schedule/types', ['name' => 'Shift 1', 'starts_at' => '08:00', 'ends_at' => '16:00']);
    $this->post('/schedule/types', ['name' => 'GA', 'starts_at' => '07:00', 'ends_at' => '15:00', 'in_auto' => false])->assertSessionHasNoErrors();
    $ga = WorkShiftType::query()->where('name', 'GA')->firstOrFail();

    $this->post('/schedule/generate', [
        'week' => now()->startOfWeek()->addWeek()->toDateString(), 'replace' => false, 'holidays' => [],
        'rules' => ['middle_type_id' => null, 'people' => [], 'stations' => ['cashier' => ['weekday' => 1, 'weekend' => 1, 'middle' => 0]]],
    ]);

    expect($ga->in_auto)->toBeFalse()
        ->and(WorkSchedule::query()->count())->toBeGreaterThan(0)
        ->and(WorkSchedule::query()->where('work_shift_type_id', $ga->id)->exists())->toBeFalse();
});

it('keeps a typed shift mark and refuses the same one twice', function () {
    setting('schedule.enabled', true);
    setting('attendance.enabled', true);
    $this->actingAs(userWithRole('owner'))->post('/schedule/types', ['name' => 'Middle', 'code' => 'M', 'starts_at' => '11:00', 'ends_at' => '20:00'])->assertSessionHasNoErrors();
    $this->post('/schedule/types', ['name' => 'Malam', 'code' => 'm', 'starts_at' => '15:00', 'ends_at' => '23:00'])->assertSessionHasErrors('code');
    $type = WorkShiftType::query()->where('code', 'M')->firstOrFail();
    $this->put("/schedule/types/{$type->id}", ['name' => 'Middle', 'code' => 'M', 'starts_at' => '11:00', 'ends_at' => '20:00'])->assertSessionHasNoErrors();
});
