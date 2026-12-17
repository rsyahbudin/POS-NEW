<?php

namespace App\Domain\Staffing;

use App\Domain\Settings\SettingsRepository;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Models\User;
use App\Support\PermissionCatalog;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Clock-in and clock-out are written as they happen. The only clock-in that asks for a reason is one later than the
 * late grace of the chosen shift. The back office is exempt. Early arrival, early leaving, leaving after the shift,
 * and a day with no schedule do not add a flag.
 */
class AttendanceRules
{
    public function __construct(private SettingsRepository $settings) {}

    public function lateGrace(): int
    {
        return max(0, (int) $this->settings->get('attendance.late_grace_minutes', 10));
    }

    public function earlyGrace(): int
    {
        return max(0, (int) $this->settings->get('attendance.early_grace_minutes', 30));
    }

    public function outGrace(): int
    {
        return max(0, (int) $this->settings->get('attendance.out_grace_minutes', 15));
    }

    /**
     * Shift to preselect at clock-in: the scheduled shift that fits this moment, otherwise the next one still ahead.
     */
    public function defaultShift(User $user, CarbonInterface $now): ?WorkShiftType
    {
        $shifts = WorkSchedule::query()->where('user_id', $user->id)->whereDate('work_date', $now->toDateString())->with('type')->get()
            ->map(fn (WorkSchedule $w) => $w->type)->filter()->unique('id')->sortBy(fn (WorkShiftType $t) => $t->startMinute())->values();
        if ($shifts->isEmpty()) {
            return null;
        }
        $minutes = (int) $now->format('G') * 60 + (int) $now->format('i');
        $covering = $shifts->first(fn (WorkShiftType $t) => $minutes >= $t->startMinute() - $this->earlyGrace() && $minutes <= $t->endMinute());

        return $covering
            ?? $shifts->first(fn (WorkShiftType $t) => $t->startMinute() >= $minutes)
            ?? $shifts->first();
    }

    /**
     * Shift ids on this person's schedule for a day. Clock-in may still pick another shift.
     *
     * @return list<int>
     */
    public function scheduledShiftIds(User $user, CarbonInterface $day): array
    {
        return WorkSchedule::query()->where('user_id', $user->id)->whereDate('work_date', $day->toDateString())
            ->pluck('work_shift_type_id')->unique()->map(fn ($id) => (int) $id)->values()->all();
    }

    /**
     * The only deviation kept is a late clock-in. Minutes are counted from the start of the chosen shift.
     *
     * @param  'in'|'out'  $action
     * @return array{flag: string, text: string, review: bool}|null
     */
    public function deviation(User $user, string $action, CarbonInterface $now, ?Attendance $open, ?WorkShiftType $chosen = null): ?array
    {
        if ($action !== 'in' || PermissionCatalog::shellFor($user) === 'office') {
            return null;
        }
        $day = CarbonImmutable::parse($now->toDateString());
        $shift = $chosen;
        if ($shift === null) {
            $shift = WorkSchedule::query()->where('user_id', $user->id)->whereDate('work_date', $day)->with('type')->get()
                ->map(fn (WorkSchedule $w) => $w->type)->filter()->sortBy(fn (WorkShiftType $t) => $t->startMinute())->first();
        }
        if ($shift === null) {
            return null;
        }
        $minutes = intdiv($now->getTimestamp() - $day->startOfDay()->getTimestamp(), 60);
        $start = $shift->startMinute();
        $delta = $minutes - $start;
        if ($delta > $this->lateGrace()) {
            return ['flag' => 'late', 'text' => "Masuk {$delta} menit setelah jam mulai {$shift->name} (".self::clock($start).').', 'review' => false];
        }

        return null;
    }

    private static function clock(int $minutes): string
    {
        $m = $minutes % 1440;

        return sprintf('%02d:%02d', intdiv($m, 60), $m % 60);
    }
}
