<?php

namespace App\Domain\Staffing;

use App\Domain\Notification\Notifier;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\LongshiftApproval;
use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Longshift is time after the person's shift has ended. It is not created by clocking out: the person files a request,
 * and the manager on duty approves it. The end is the shift chosen at clock-in. Older records without that choice fall
 * back to the last scheduled shift, or to the first clock-in plus one standard shift. Whole hours only.
 */
class LongshiftService
{
    public function __construct(private SettingsRepository $settings, private Notifier $notifier) {}

    public function standardMinutes(): int
    {
        return max(1, (int) $this->settings->get('schedule.standard_hours', 9)) * 60;
    }

    /** Whole hours worked beyond a baseline (the scheduled minutes, or the standard shift when nothing was scheduled). */
    public function extraHours(int $workedMinutes, ?int $baselineMinutes = null): int
    {
        return max(0, intdiv($workedMinutes - ($baselineMinutes ?: $this->standardMinutes()), 60));
    }

    /**
     * Longshift hours counted the way HR pays them: every full standard shift worth of extra hours (9 by default) is one more shift,
     * the rest stays as hours. 3 h = 3 hours; 9 h = 1 shift; 11 h = 1 shift + 2 hours.
     *
     * @return array{shifts: int, hours: int}
     */
    public function breakdown(int $extraHours): array
    {
        $standard = max(1, intdiv($this->standardMinutes(), 60));

        return ['shifts' => intdiv($extraHours, $standard), 'hours' => $extraHours % $standard];
    }

    /** Minutes of work the schedule covers for one person on one day, overlapping shifts counted once. */
    public function plannedMinutes(int $userId, CarbonInterface $date): int
    {
        return ShiftHours::unionMinutes(WorkSchedule::query()->where('user_id', $userId)->whereDate('work_date', $date)->with('type')->get()->unique('work_shift_type_id')->map(fn (WorkSchedule $s) => $s->type));
    }

    /**
     * What may be requested for one person on one day. Hours are whole hours after the shift end, and only once the day is clocked out.
     *
     * @return array{hours: int, shift_end: string|null, clock_out: string|null, planned_minutes: int, worked_minutes: int, attendance_id: int|null, open: bool}
     */
    public function claim(int $userId, CarbonInterface $date): array
    {
        $records = Attendance::query()->where('user_id', $userId)->whereDate('work_date', $date)->orderBy('clock_in_at')->get();
        $closed = $records->filter(fn (Attendance $a) => $a->clock_out_at !== null);
        $open = $records->contains(fn (Attendance $a) => $a->clock_out_at === null);
        $worked = (int) $closed->sum(fn (Attendance $a) => $a->clock_in_at->diffInMinutes($a->clock_out_at, true));
        $planned = $this->plannedMinutes($userId, $date);
        $last = $closed->last();
        $first = $records->first();
        $end = $this->shiftEnd($userId, $date, $first?->clock_in_at);
        $minutes = ($last !== null && $end !== null && ! $open) ? intdiv($last->clock_out_at->getTimestamp() - $end->getTimestamp(), 60) : 0;

        return [
            'hours' => max(0, intdiv(max(0, $minutes), 60)),
            'shift_end' => $end?->toIso8601String(),
            'clock_out' => $last?->clock_out_at?->toIso8601String(),
            'planned_minutes' => $planned,
            'worked_minutes' => $worked,
            'attendance_id' => $last?->id,
            'open' => $open,
        ];
    }

    /** The person asks for the hours after their shift end. Clocking out alone does not create this request. */
    public function request(int $outletId, User $user, CarbonInterface $date, User $by): LongshiftApproval
    {
        $claim = $this->claim($user->id, $date);
        if ($claim['open']) {
            throw new OrderException('Absen pulang dulu sebelum mengajukan longshift.');
        }
        if ($claim['hours'] < 1) {
            throw new OrderException('Belum ada satu jam penuh setelah jam akhir shift.');
        }
        $row = LongshiftApproval::query()->where('user_id', $user->id)->whereDate('work_date', $date)->where('source', 'attendance')->first();
        if ($row !== null && $row->status !== 'rejected') {
            throw new OrderException($row->status === 'approved' ? 'Longshift hari itu sudah disetujui.' : 'Longshift hari itu sudah diajukan.');
        }

        $row = LongshiftApproval::query()->updateOrCreate(
            ['user_id' => $user->id, 'work_date' => $date->toDateString(), 'source' => 'attendance'],
            [
                'outlet_id' => $outletId, 'hours' => $claim['hours'], 'status' => 'pending', 'approved_hours' => null,
                'requested_by' => $by->id, 'decided_by' => null, 'decided_at' => null, 'note' => null,
                'attendance_id' => $claim['attendance_id'], 'planned_minutes' => $claim['planned_minutes'], 'worked_minutes' => $claim['worked_minutes'],
            ],
        );
        Audit::log('longshift.requested', $row, ['user_id' => $user->id, 'date' => $date->toDateString(), 'hours' => $claim['hours']], $by);
        $this->notifier->notify(
            $outletId, 'longshift.pending', "Longshift {$user->name}: {$claim['hours']} jam menunggu persetujuan",
            'Diajukan setelah jam akhir shift '.$date->translatedFormat('d M Y').'. Bekerja '.round($claim['worked_minutes'] / 60, 1).' jam.',
            '/longshift', 'warning', ['approve-longshift'], null, "longshift:{$row->id}",
        );

        return $row;
    }

    /**
     * After a clock-out, correction, or schedule change: keep an existing request in step with the hours after the shift end.
     * A day that was never requested stays without a longshift.
     */
    public function syncAttendanceDay(int $outletId, int $userId, CarbonInterface $date): void
    {
        $row = LongshiftApproval::query()->where('user_id', $userId)->whereDate('work_date', $date)->where('source', 'attendance')->first();
        if ($row === null) {
            return;
        }
        $claim = $this->claim($userId, $date);
        if ($claim['hours'] === 0) {
            $this->notifier->resolve($outletId, "longshift:{$row->id}");
            $row->delete();

            return;
        }
        if ($row->hours === $claim['hours']) {
            $row->update(['attendance_id' => $claim['attendance_id'] ?? $row->attendance_id, 'planned_minutes' => $claim['planned_minutes'], 'worked_minutes' => $claim['worked_minutes']]);

            return;
        }
        $row->update([
            'hours' => $claim['hours'], 'status' => 'pending', 'approved_hours' => null, 'decided_by' => null, 'decided_at' => null, 'note' => null,
            'attendance_id' => $claim['attendance_id'], 'planned_minutes' => $claim['planned_minutes'], 'worked_minutes' => $claim['worked_minutes'],
        ]);
        $name = User::query()->whereKey($userId)->value('name');
        $this->notifier->notify(
            $outletId, 'longshift.pending', "Longshift {$name}: {$claim['hours']} jam menunggu persetujuan",
            'Jam setelah akhir shift berubah. '.$date->translatedFormat('d M Y').'.', '/longshift', 'warning', ['approve-longshift'], null, "longshift:{$row->id}",
        );
    }

    public function decide(LongshiftApproval $row, User $by, bool $approve, ?int $hours = null, ?string $note = null): void
    {
        $row->update([
            'status' => $approve ? 'approved' : 'rejected', 'approved_hours' => $approve ? min($row->hours, max(0, $hours ?? $row->hours)) : 0,
            'decided_by' => $by->id, 'decided_at' => now(), 'note' => $note,
        ]);
        Audit::log($approve ? 'longshift.approved' : 'longshift.rejected', $row, ['user_id' => $row->user_id, 'date' => $row->work_date->toDateString(), 'hours' => $row->approved_hours, 'source' => $row->source], $by);
        $this->notifier->resolve($row->outlet_id, "longshift:{$row->id}");
    }

    /** End of the shift chosen at clock-in, else the last scheduled shift, else the first clock-in plus one standard shift. */
    private function shiftEnd(int $userId, CarbonInterface $date, mixed $firstIn): ?CarbonImmutable
    {
        $lastClosed = Attendance::query()->where('user_id', $userId)->whereDate('work_date', $date)->whereNotNull('clock_out_at')->orderByDesc('clock_in_at')->first();
        $chosenEnd = $lastClosed?->work_shift_type_id ? WorkShiftType::query()->whereKey($lastClosed->work_shift_type_id)->first()?->endMinute() : null;
        if ($chosenEnd !== null) {
            return CarbonImmutable::parse($date->toDateString())->startOfDay()->addMinutes((int) $chosenEnd);
        }
        $endMinute = WorkSchedule::query()->where('user_id', $userId)->whereDate('work_date', $date)->with('type')->get()
            ->map(fn (WorkSchedule $s) => $s->type?->endMinute())->filter()->max();
        if ($endMinute !== null) {
            return CarbonImmutable::parse($date->toDateString())->startOfDay()->addMinutes((int) $endMinute);
        }
        if ($firstIn === null) {
            return null;
        }

        return CarbonImmutable::parse($firstIn)->addMinutes($this->standardMinutes());
    }
}
