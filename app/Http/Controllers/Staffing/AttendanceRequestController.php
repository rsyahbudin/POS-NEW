<?php

namespace App\Http\Controllers\Staffing;

use App\Domain\Notification\Notifier;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Settings\OutletContext;
use App\Domain\Staffing\AttendanceService;
use App\Domain\Staffing\LongshiftService;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\AttendanceRequest;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * "I forgot to clock in / out": the person files a request with a reason, the manager on duty decides. Also the manager on
 * duty's decision on a clock-in that had no schedule behind it.
 */
class AttendanceRequestController extends Controller
{
    /** A request may reach back this many days. Older gaps are for the manager's own correction. */
    public const REACH_DAYS = 14;

    public function __construct(private OutletContext $outlet, private LongshiftService $longshift, private Notifier $notifier, private AttendanceService $attendance) {}

    /**
     * One form for every mistake: the person states how the day really was (date, shift, in, out) and the kind of
     * correction is worked out from what differs from the record of that day.
     */
    public function store(Request $request): RedirectResponse
    {
        $id = $this->outlet->id();
        $user = $this->actor($request);
        $data = $request->validate([
            'work_date' => 'required|date|before_or_equal:today|after_or_equal:'.now()->subDays(self::REACH_DAYS)->toDateString(),
            'work_shift_type_id' => ['required', 'integer', Rule::exists('work_shift_types', 'id')->where('outlet_id', $id)->where('is_active', true)],
            'clock_in' => ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'clock_out' => ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'clear_out' => 'nullable|boolean',
            'reason' => 'required|string|min:5|max:200',
        ]);
        $date = CarbonImmutable::parse($data['work_date']);
        if (AttendanceRequest::query()->where('user_id', $user->id)->whereDate('work_date', $date)->where('status', 'pending')->exists()) {
            throw new OrderException('Sudah ada pengajuan yang menunggu untuk tanggal itu.');
        }

        $record = self::targetRecord($user->id, $date);
        $shiftId = (int) $data['work_shift_type_id'];
        $in = $data['clock_in'] ?? null;
        $out = $data['clock_out'] ?? null;

        if ($record === null) {
            if ($in === null) {
                throw ValidationException::withMessages(['clock_in' => 'Isi jam masuk.']);
            }
            if ($out === null && ! $date->isToday()) {
                throw ValidationException::withMessages(['clock_out' => 'Isi jam pulang.']);
            }
            $kind = 'both';
        } else {
            $open = $record->clock_out_at === null;
            // Still at work: today's record, or the open one the clock still counts as running. Only then may the clock-out stay empty.
            $stillWorking = $date->isToday() || $this->attendance->currentOpen($user->id)?->id === $record->id;
            if ($open && $out === null && ! $stillWorking) {
                throw ValidationException::withMessages(['clock_out' => 'Isi jam pulang.']);
            }
            // A clock-out that was filled by mistake can be emptied again, but only while the person may still be at work.
            $clear = ! $open && $out === null && $request->boolean('clear_out');
            if ($clear && ! $stillWorking && $record->clock_in_at->diffInHours(now(), true) >= AttendanceService::STALE_HOURS) {
                throw ValidationException::withMessages(['clock_out' => 'Jam pulang hanya bisa dikosongkan untuk absen yang masih berjalan. Isi jam pulang yang benar.']);
            }
            $in = $in === $record->clock_in_at->format('H:i') ? null : $in;
            $out = $out === $record->clock_out_at?->format('H:i') ? null : $out;
            if ($in === null && $out === null && ! $clear && $shiftId === $record->work_shift_type_id) {
                throw new OrderException('Belum ada yang berubah dari catatan absen tanggal itu.');
            }
            $kind = match (true) {
                $clear => 'clear_out',
                $in === null && $out === null => 'shift',
                $in === null && $open => 'missing_out',
                default => 'edit',
            };
        }
        [$inAt, $outAt] = self::times($date, $in, $out, $record);
        if (($in !== null && $inAt?->isFuture()) || ($out !== null && $outAt?->isFuture())) {
            throw new OrderException('Jam yang diisi belum terjadi. Periksa lagi jam masuk dan jam pulang.');
        }

        $shift = WorkShiftType::query()->whereKey($shiftId)->firstOrFail();
        $req = AttendanceRequest::create([
            'outlet_id' => $id, 'user_id' => $user->id, 'work_date' => $date->toDateString(), 'kind' => $kind, 'work_shift_type_id' => $shift->id,
            'attendance_id' => $record?->id, 'clock_in' => $in, 'clock_out' => $out, 'reason' => trim($data['reason']),
        ]);
        Audit::log('attendance.request_filed', $req, ['date' => $date->toDateString(), 'kind' => $kind, 'shift' => $shift->name], $user);
        $what = match ($kind) {
            'both' => 'lupa masuk dan pulang',
            'shift' => 'salah pilih shift',
            'missing_out' => 'lupa pulang',
            'clear_out' => 'kosongkan jam pulang',
            default => 'ubah jam absen',
        };
        $this->notifier->notify(
            $id, 'attendance.request', "{$user->name} mengajukan koreksi absen", $date->translatedFormat('d M Y').' · '.$what.' · '.$shift->name.'. Alasan: '.trim($data['reason']),
            '/longshift', 'info', ['approve-attendance'], null, "attreq:{$req->id}",
        );

        return back()->with('success', 'Pengajuan dikirim. MOD akan memutuskan.');
    }

    /** The record a correction for that day applies to: the one still open, otherwise the last one. */
    public static function targetRecord(int $userId, CarbonInterface $date): ?Attendance
    {
        return Attendance::query()->where('user_id', $userId)->whereDate('work_date', $date)->orderByRaw('clock_out_at is null desc')->latest('clock_in_at')->first();
    }

    /**
     * Turns the HH:MM of a correction into moments, taking what is not being changed from the record. A clock-out at or
     * before the clock-in belongs to the next day.
     *
     * @return array{0: CarbonImmutable|null, 1: CarbonImmutable|null}
     */
    private static function times(CarbonImmutable $date, ?string $in, ?string $out, ?Attendance $record): array
    {
        $inAt = $in !== null ? CarbonImmutable::parse($date->toDateString().' '.substr($in, 0, 5)) : ($record === null ? null : CarbonImmutable::parse($record->clock_in_at));
        if ($out === null) {
            return [$inAt, $record?->clock_out_at === null ? null : CarbonImmutable::parse($record->clock_out_at)];
        }
        $outAt = CarbonImmutable::parse($date->toDateString().' '.substr($out, 0, 5));

        return [$inAt, $inAt !== null && $outAt->lte($inAt) ? $outAt->addDay() : $outAt];
    }

    public function decide(Request $request, AttendanceRequest $attendanceRequest): RedirectResponse
    {
        abort_unless($attendanceRequest->outlet_id === $this->outlet->id(), 404);
        $data = $request->validate(['approve' => 'required|boolean', 'note' => ['nullable', 'string', 'max:200', Rule::requiredIf(fn () => ! $request->boolean('approve'))]]);
        if ($attendanceRequest->status !== 'pending') {
            throw new OrderException('Pengajuan ini sudah diputuskan.');
        }
        $by = $this->actor($request);
        $approve = (bool) $data['approve'];

        DB::transaction(function () use ($attendanceRequest, $by, $approve, $data) {
            $record = $approve ? $this->apply($attendanceRequest, $by) : null;
            $attendanceRequest->update([
                'status' => $approve ? 'approved' : 'rejected', 'attendance_id' => $record?->id, 'decided_by' => $by->id, 'decided_at' => now(), 'decision_note' => $data['note'] ?? null,
            ]);
            Audit::log($approve ? 'attendance.request_approved' : 'attendance.request_rejected', $attendanceRequest, ['user_id' => $attendanceRequest->user_id, 'date' => $attendanceRequest->work_date->toDateString()], $by);
            $this->notifier->resolve($attendanceRequest->outlet_id, "attreq:{$attendanceRequest->id}");
            $this->notifier->notify(
                $attendanceRequest->outlet_id, 'attendance.request_decided', 'Pengajuan koreksi absen '.($approve ? 'disetujui' : 'ditolak'), $attendanceRequest->work_date->translatedFormat('d M Y').(! empty($data['note']) ? ' · '.$data['note'] : ''),
                '/attendance/mine', $approve ? 'info' : 'warning', null, $attendanceRequest->user_id,
            );
        });

        return back()->with('success', $approve ? 'Pengajuan disetujui dan absen diperbaiki.' : 'Pengajuan ditolak.');
    }

    /** The manager on duty looks at a clock-in that had no schedule: accept it, or throw it out with a reason. */
    public function review(Request $request, Attendance $attendance): RedirectResponse
    {
        abort_unless($attendance->outlet_id === $this->outlet->id(), 404);
        $data = $request->validate(['approve' => 'required|boolean', 'note' => ['nullable', 'string', 'max:200', Rule::requiredIf(fn () => ! $request->boolean('approve'))]]);
        if ($attendance->review_status !== 'pending') {
            throw new OrderException('Absen ini sudah ditinjau.');
        }
        $by = $this->actor($request);
        $approve = (bool) $data['approve'];

        DB::transaction(function () use ($attendance, $by, $approve, $data) {
            $this->notifier->resolve($attendance->outlet_id, "attrev:{$attendance->id}");
            if ($approve) {
                $attendance->update(['review_status' => 'approved', 'reviewed_by' => $by->id, 'reviewed_at' => now(), 'review_note' => $data['note'] ?? null]);
                Audit::log('attendance.review_approved', $attendance, ['user_id' => $attendance->user_id], $by);

                return;
            }
            Audit::log('attendance.review_rejected', $attendance, ['user_id' => $attendance->user_id, 'date' => $attendance->work_date->toDateString(), 'in' => $attendance->clock_in_at->toIso8601String(), 'out' => $attendance->clock_out_at?->toIso8601String(), 'note' => $data['note'] ?? null], $by);
            $this->notifier->notify($attendance->outlet_id, 'attendance.review_rejected', 'Absen di luar jadwal tidak diterima', $attendance->work_date->translatedFormat('d M Y').' · '.($data['note'] ?? ''), '/attendance/mine', 'warning', null, $attendance->user_id);
            $attendance->delete();
            $this->longshift->syncAttendanceDay($attendance->outlet_id, $attendance->user_id, $attendance->work_date);
        });

        return back()->with('success', $approve ? 'Absen diterima.' : 'Absen ditolak dan dihapus dari catatan.');
    }

    /** Puts the record right as asked. */
    private function apply(AttendanceRequest $r, User $by): Attendance
    {
        $date = CarbonImmutable::parse($r->work_date->toDateString());
        $note = 'Pengajuan disetujui: '.$r->reason;

        if ($r->kind === 'missing_out') {
            $open = Attendance::query()->where('user_id', $r->user_id)->whereDate('work_date', $date)->whereNull('clock_out_at')->lockForUpdate()->latest('clock_in_at')->first()
                ?? throw new OrderException('Catatan masuk tanpa pulang pada tanggal itu sudah tidak ada.');
            $out = CarbonImmutable::parse($date->toDateString().' '.substr((string) $r->clock_out, 0, 5));
            $out = $out->lte($open->clock_in_at) ? $out->addDay() : $out;
            $open->update(['clock_out_at' => $out, 'method_out' => 'manual', 'note' => $note, 'edited_by' => $by->id, 'work_shift_type_id' => $r->work_shift_type_id ?? $open->work_shift_type_id]);
            $record = $open;
        } elseif ($r->kind === 'clear_out') {
            $record = Attendance::query()->where('user_id', $r->user_id)->whereKey($r->attendance_id)->lockForUpdate()->first()
                ?? throw new OrderException('Catatan absen pada tanggal itu sudah tidak ada.');
            [$in] = self::times($date, $r->clock_in, null, $record);
            $record->update(['clock_in_at' => $in, 'clock_out_at' => null, 'method_out' => null, 'work_shift_type_id' => $r->work_shift_type_id ?? $record->work_shift_type_id, 'note' => $note, 'edited_by' => $by->id]);
        } elseif ($r->kind === 'edit') {
            $record = Attendance::query()->where('user_id', $r->user_id)->whereKey($r->attendance_id)->lockForUpdate()->first()
                ?? throw new OrderException('Catatan absen pada tanggal itu sudah tidak ada.');
            [$in, $out] = self::times($date, $r->clock_in, $r->clock_out, $record);
            if ($out !== null && $in !== null && $out->lte($in)) {
                throw new OrderException('Jam pulang harus sesudah jam masuk.');
            }
            $record->update(['clock_in_at' => $in, 'clock_out_at' => $out, 'work_shift_type_id' => $r->work_shift_type_id ?? $record->work_shift_type_id, 'note' => $note, 'edited_by' => $by->id] + ($r->clock_out !== null ? ['method_out' => 'manual'] : []));
        } elseif ($r->kind === 'shift') {
            $record = Attendance::query()->where('user_id', $r->user_id)->whereDate('work_date', $date)->lockForUpdate()->latest('clock_in_at')->first()
                ?? throw new OrderException('Catatan absen pada tanggal itu sudah tidak ada.');
            $record->update(['work_shift_type_id' => $r->work_shift_type_id, 'note' => $note, 'edited_by' => $by->id]);
        } else {
            if (Attendance::query()->where('user_id', $r->user_id)->whereDate('work_date', $date)->exists()) {
                throw new OrderException('Sudah ada catatan absen pada tanggal itu.');
            }
            $in = CarbonImmutable::parse($date->toDateString().' '.substr((string) $r->clock_in, 0, 5));
            [, $out] = self::times($date, $r->clock_in, $r->clock_out, null);
            $record = Attendance::create([
                'outlet_id' => $r->outlet_id, 'user_id' => $r->user_id, 'work_date' => $date->toDateString(), 'work_shift_type_id' => $r->work_shift_type_id, 'clock_in_at' => $in, 'clock_out_at' => $out,
                'method_in' => 'manual', 'method_out' => $out === null ? null : 'manual', 'note' => $note, 'edited_by' => $by->id,
            ]);
        }
        $this->longshift->syncAttendanceDay($r->outlet_id, $r->user_id, $date);

        return $record;
    }
}
