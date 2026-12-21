<?php

namespace App\Domain\Staffing;

use App\Domain\Notification\Notifier;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** A person who names themselves and shows their own face is clocked in, or out when they are already clocked in. */
class AttendanceService
{
    /** The same person scanning again within this many seconds is ignored (they are still standing at the camera). */
    public const REPEAT_SECONDS = 60;

    /** "Bukan saya" may undo a scan for this many seconds. */
    public const UNDO_SECONDS = 120;

    /** An open record older than this was a forgotten clock-out: a new scan starts a new day instead of closing it. */
    public const STALE_HOURS = 18;

    /**
     * Wrong faces for one name before the kiosk slows down for it, and how long failures are remembered. Slowing down, not
     * locking: anybody at the kiosk can pick anybody's name, so a lock would let a prankster keep a colleague out.
     */
    public const SLOW_AFTER = 5;

    public const WINDOW_MINUTES = 10;

    /** Once slowed down, one try per this many seconds: the real person waits a moment, a prankster cannot keep trying. */
    public const SLOW_SECONDS = 10;

    /** From this many wrong faces on, the managers are told. */
    public const ALERT_AFTER = 3;

    public function __construct(private FaceMatcher $matcher, private LongshiftService $longshift, private Notifier $notifier, private AttendanceRules $rules) {}

    /** A reason given at the kiosk may be answered within this many minutes of the face check. */
    public const TICKET_MINUTES = 3;

    /**
     * The person says who they are (picks their name) and chooses Masuk or Pulang, then shows their face. The face must be
     * THAT person's: someone else's face, or a photo of it, books nobody, not even the person it belongs to.
     *
     * @param  'in'|'out'  $action
     * @param  list<float>  $descriptor
     * @param  array{lat: float|null, lng: float|null, distance: int|null}|null  $geo  where the kiosk was, kept with the record
     * @return array{status: 'unknown'}|array{status: 'wait', user: User, retry_after: int}|array{status: 'mismatch'|'ambiguous'|'not_enrolled', user: User}|array{status: 'in'|'out'|'repeat'|'already_in'|'not_in', attendance: Attendance|null, user: User}
     */
    public function scan(int $outletId, int $userId, array $descriptor, string $action, ?CarbonInterface $now = null, ?array $geo = null, ?int $shiftId = null): array
    {
        $now ??= now();
        $user = User::query()->where('outlet_id', $outletId)->where('is_active', true)->find($userId);
        if ($user === null) {
            return ['status' => 'unknown'];
        }
        $key = "attendance.face_fail.{$outletId}.{$userId}";
        $lastKey = "attendance.face_last.{$outletId}.{$userId}";
        $fails = (int) Cache::get($key, 0);
        if ($fails >= self::SLOW_AFTER) {
            $wait = self::SLOW_SECONDS - ($now->getTimestamp() - (int) Cache::get($lastKey, 0));
            if ($wait > 0) {
                return ['status' => 'wait', 'user' => $user, 'retry_after' => $wait];
            }
        }

        $hit = $this->matcher->verify($outletId, $userId, $descriptor);
        if (! $hit['ok']) {
            if ($hit['reason'] === 'not_enrolled') {
                return ['status' => 'not_enrolled', 'user' => $user];
            }
            $fails++;
            Cache::put($key, $fails, now()->addMinutes(self::WINDOW_MINUTES));
            Cache::put($lastKey, $now->getTimestamp(), now()->addMinutes(self::WINDOW_MINUTES));
            Audit::log('attendance.face_rejected', $user, ['user' => $user->name, 'action' => $action, 'reason' => $hit['reason'], 'distance' => $hit['distance'], 'attempt' => $fails]);
            if ($fails >= self::ALERT_AFTER) {
                $this->notifier->notify(
                    $outletId, 'attendance.face_rejected', "Absen atas nama {$user->name} ditolak ({$fails}x)", 'Wajah di kamera tidak cocok dengan wajah yang terdaftar. Bisa salah orang atau percobaan memakai wajah lain.',
                    '/attendance', 'warning', ['manage-attendance', 'approve-longshift'], null, "attendance.face_rejected:{$userId}:".$now->toDateString(),
                );
            }

            return ['status' => $hit['reason'] ?? 'mismatch', 'user' => $user];
        }
        Cache::forget($key);
        Cache::forget($lastKey);

        $r = $this->book($outletId, $user, $action, $now, $geo, $hit['distance'], null, $shiftId);
        if ($r['status'] === 'need_reason') {
            $ticket = Str::random(40);
            Cache::put("attendance.ticket.{$ticket}", ['outlet' => $outletId, 'user' => $user->id, 'action' => $action, 'geo' => $geo, 'distance' => $hit['distance'], 'shift' => $r['shift_id'] ?? $shiftId], now()->addMinutes(self::TICKET_MINUTES));
            $r['ticket'] = $ticket;
        }

        return $r;
    }

    /**
     * The second step of a clock-in or clock-out that did not match the schedule: the reason. The face was checked a moment
     * ago and is not asked for again.
     *
     * @return array{status: 'expired'}|array<string, mixed>
     */
    public function confirm(int $outletId, string $ticket, string $reason, ?CarbonInterface $now = null, ?int $onlyUser = null): array
    {
        $now ??= now();
        $data = Cache::pull("attendance.ticket.{$ticket}");
        if (! is_array($data) || ($data['outlet'] ?? null) !== $outletId || ($onlyUser !== null && (int) $data['user'] !== $onlyUser)) {
            return ['status' => 'expired'];
        }
        $user = User::query()->where('outlet_id', $outletId)->where('is_active', true)->whereKey((int) $data['user'])->first();
        if ($user === null) {
            return ['status' => 'expired'];
        }

        return $this->book($outletId, $user, $data['action'] === 'out' ? 'out' : 'in', $now, is_array($data['geo']) ? ['lat' => isset($data['geo']['lat']) ? (float) $data['geo']['lat'] : null, 'lng' => isset($data['geo']['lng']) ? (float) $data['geo']['lng'] : null, 'distance' => isset($data['geo']['distance']) ? (int) $data['geo']['distance'] : null] : null, isset($data['distance']) ? (float) $data['distance'] : null, trim($reason), isset($data['shift']) ? (int) $data['shift'] : null);
    }

    /**
     * Writes the clock-in or clock-out. A deviation from the schedule needs a reason: without one nothing is written and the
     * kiosk is told to ask for it.
     *
     * @param  array{lat: float|null, lng: float|null, distance: int|null}|null  $geo
     * @return array<string, mixed>
     */
    private function book(int $outletId, User $user, string $action, CarbonInterface $now, ?array $geo, ?float $distance, ?string $reason, ?int $shiftId): array
    {
        return DB::transaction(function () use ($outletId, $user, $action, $now, $geo, $distance, $reason, $shiftId) {
            $latest = Attendance::query()->where('outlet_id', $outletId)->where('user_id', $user->id)->lockForUpdate()->latest('clock_in_at')->first();
            $recentOpen = $latest !== null && $latest->clock_out_at === null && $latest->clock_in_at->diffInHours($now, true) < self::STALE_HOURS ? $latest : null;
            // A previous day whose shift has ended is a forgotten clock-out. Clock-in starts today and leaves that record open for a correction request.
            $open = $recentOpen !== null && ! $this->forgottenClockOut($recentOpen, $now) ? $recentOpen : null;

            if ($latest !== null) {
                $last = $latest->clock_out_at ?? $latest->clock_in_at;
                $sameAction = $action === 'out' ? $latest->clock_out_at !== null : $open !== null;
                if ($sameAction && $last->diffInSeconds($now, true) < self::REPEAT_SECONDS) {
                    return ['status' => 'repeat', 'attendance' => $latest, 'user' => $user];
                }
            }
            if ($action === 'out' && $recentOpen === null) {
                return ['status' => 'not_in', 'attendance' => $latest, 'user' => $user];
            }
            if ($action === 'in' && $open !== null) {
                return ['status' => 'already_in', 'attendance' => $open, 'user' => $user];
            }

            $shift = $this->shiftFor($outletId, $user, $action, $action === 'out' ? $recentOpen : $open, $shiftId, $now);
            $dev = $this->rules->deviation($user, $action === 'out' ? 'out' : 'in', $now, $open, $shift);
            if ($dev !== null && ($reason === null || mb_strlen($reason) < 5)) {
                return ['status' => 'need_reason', 'user' => $user, 'flag' => $dev['flag'], 'text' => $dev['text'], 'shift_id' => $shift?->id];
            }
            $note = $dev === null ? [] : [$action === 'in' ? 'in_flag' : 'out_flag' => $dev['flag'], $action === 'in' ? 'in_reason' : 'out_reason' => mb_substr((string) $reason, 0, 200)];
            $review = $dev !== null && $dev['review'];

            if ($action === 'out') {
                $recentOpen->update($note + ['clock_out_at' => $now, 'method_out' => 'face', 'out_geo_distance_m' => $geo['distance'] ?? null] + ($review && $recentOpen->review_status === null ? ['review_status' => 'pending'] : []));
                $this->longshift->syncAttendanceDay($outletId, $user->id, $recentOpen->work_date);
                $record = $recentOpen;
            } else {
                // a forgotten clock-out stays open so the person can file the real leaving time, and a new day starts
                $record = Attendance::create($note + [
                    'outlet_id' => $outletId, 'user_id' => $user->id, 'work_date' => $now->toDateString(), 'work_shift_type_id' => $shift?->id, 'clock_in_at' => $now, 'method_in' => 'face', 'distance' => $distance,
                    'lat' => $geo['lat'] ?? null, 'lng' => $geo['lng'] ?? null, 'geo_distance_m' => $geo['distance'] ?? null, 'review_status' => $review ? 'pending' : null,
                ]);
            }
            if ($review) {
                $this->notifier->notify(
                    $outletId, 'attendance.review', "{$user->name}: absen di luar jadwal", $dev['text'].' Alasan: '.$reason, '/longshift', 'warning', ['approve-attendance'], null, "attrev:{$record->id}",
                );
            }

            return ['status' => $action, 'attendance' => $record, 'user' => $user, 'flag' => $dev['flag'] ?? null];
        });
    }

    /** Takes back the scan that was just made (the wrong person was recognised). Returns false when it is too late. */
    public function undo(int $outletId, int $attendanceId, string $action, ?CarbonInterface $now = null): bool
    {
        $now ??= now();

        return DB::transaction(function () use ($outletId, $attendanceId, $action, $now) {
            $a = Attendance::query()->where('outlet_id', $outletId)->lockForUpdate()->find($attendanceId);
            if ($a === null || $a->method_in !== 'face') {
                return false;
            }
            if ($action === 'in' && $a->clock_out_at === null && $a->clock_in_at->diffInSeconds($now, true) <= self::UNDO_SECONDS) {
                Audit::log('attendance.undone', $a, ['user_id' => $a->user_id, 'action' => 'in']);
                $a->delete();
                $this->longshift->syncAttendanceDay($outletId, $a->user_id, $a->work_date);

                return true;
            }
            if ($action === 'out' && $a->clock_out_at !== null && $a->method_out === 'face' && $a->clock_out_at->diffInSeconds($now, true) <= self::UNDO_SECONDS) {
                Audit::log('attendance.undone', $a, ['user_id' => $a->user_id, 'action' => 'out']);
                $a->update(['clock_out_at' => null, 'method_out' => null]);
                $this->longshift->syncAttendanceDay($outletId, $a->user_id, $a->work_date);

                return true;
            }

            return false;
        });
    }

    /**
     * An open record the person can no longer be treated as still working: older than the stale window, or from a previous
     * work date whose shift has already ended. The person files the real clock-out; a new clock-in may start.
     */
    public function forgottenClockOut(Attendance $a, ?CarbonInterface $now = null): bool
    {
        $now ??= now();
        if ($a->clock_out_at !== null) {
            return false;
        }
        if ($a->clock_in_at->diffInHours($now, true) >= self::STALE_HOURS) {
            return true;
        }
        if ($a->work_date->toDateString() >= $now->toDateString()) {
            return false;
        }
        $end = $this->shiftEndAt($a);

        return $end !== null && $now->greaterThan($end);
    }

    /** The open record that still means the person is at work. A forgotten previous day is left out. */
    public function currentOpen(int $userId, ?CarbonInterface $now = null): ?Attendance
    {
        $now ??= now();
        $open = Attendance::query()->where('user_id', $userId)->whereNull('clock_out_at')->latest('clock_in_at')->first();
        if ($open === null || $this->forgottenClockOut($open, $now) || $open->clock_in_at->diffInHours($now, true) >= self::STALE_HOURS) {
            return null;
        }

        return $open;
    }

    private function shiftEndAt(Attendance $a): ?CarbonImmutable
    {
        $day = CarbonImmutable::parse($a->work_date->toDateString())->startOfDay();
        $chosen = $a->type ?? ($a->work_shift_type_id ? WorkShiftType::query()->find($a->work_shift_type_id) : null);
        if ($chosen !== null) {
            return $day->addMinutes($chosen->endMinute());
        }
        $scheduled = WorkSchedule::query()->where('user_id', $a->user_id)->whereDate('work_date', $a->work_date)->with('type')->get()
            ->map(fn (WorkSchedule $s) => $s->type?->endMinute())->filter()->max();
        if ($scheduled !== null) {
            return $day->addMinutes((int) $scheduled);
        }

        return CarbonImmutable::parse($a->clock_in_at)->addMinutes($this->longshift->standardMinutes());
    }

    /**
     * Minutes late against the first shift planned that day (0 when on time or within the grace, null when nothing was planned).
     */
    public function lateMinutes(Attendance $a, int $graceMinutes): ?int
    {
        $first = $a->type?->startMinute() ?? WorkSchedule::query()->where('user_id', $a->user_id)->whereDate('work_date', $a->work_date)->with('type')->get()
            ->map(fn (WorkSchedule $s) => $s->type?->startMinute())->filter()->min();
        if ($first === null) {
            return null;
        }
        $in = (int) $a->clock_in_at->format('G') * 60 + (int) $a->clock_in_at->format('i');
        $late = $in - $first;

        return $late > $graceMinutes ? $late : 0;
    }

    /** Clock-in uses the shift the person picked, or the scheduled default. Clock-out keeps the shift stored at clock-in. */
    private function shiftFor(int $outletId, User $user, string $action, ?Attendance $open, ?int $shiftId, CarbonInterface $now): ?WorkShiftType
    {
        if ($action === 'out') {
            return $open?->type ?? ($open?->work_shift_type_id ? WorkShiftType::query()->find($open->work_shift_type_id) : null);
        }
        if ($shiftId !== null) {
            return WorkShiftType::query()->where('outlet_id', $outletId)->where('is_active', true)->whereKey($shiftId)->first();
        }

        return $this->rules->defaultShift($user, $now);
    }
}
