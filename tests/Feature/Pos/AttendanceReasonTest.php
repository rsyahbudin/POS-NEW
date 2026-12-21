<?php

use App\Domain\Notification\Models\AppNotification;
use App\Domain\Staffing\LongshiftService;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\AttendanceRequest;
use App\Domain\Staffing\Models\FaceTemplate;
use App\Domain\Staffing\Models\LongshiftApproval;
use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Models\User;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

function reasonSetup(bool $schedule = true): array
{
    setting('attendance.enabled', true);
    setting('attendance.shared_kiosk', true);
    $waiter = userWithRole('waiter');
    foreach ([0.0, 0.2, 0.4] as $n) {
        FaceTemplate::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'descriptor' => face(3, $n), 'consented_at' => now()]);
    }
    if ($schedule) {
        $type = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Shift 1', 'starts_at' => '09:00', 'ends_at' => '18:00', 'is_active' => true]);
        WorkSchedule::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => now()->toDateString(), 'work_shift_type_id' => $type->id, 'position' => 'waiter']);
    }

    return [$waiter, userWithRole('manager')];
}

function rawScan($test, User $kiosk, User $who, string $action, array $extra = [])
{
    return $test->actingAs($kiosk)->postJson('/attendance/kiosk/scan', ['action' => $action, 'user_id' => $who->id, 'descriptor' => face(3)] + $extra);
}

function requestShift(User $user, string $name = 'Shift 1', string $start = '09:00', string $end = '18:00'): WorkShiftType
{
    return WorkShiftType::query()->where('outlet_id', $user->outlet_id)->where('name', $name)->first()
        ?? WorkShiftType::create(['outlet_id' => $user->outlet_id, 'name' => $name, 'starts_at' => $start, 'ends_at' => $end, 'is_active' => true]);
}

it('lets a clock-in that fits the schedule through without a reason', function () {
    [$waiter, $kiosk] = reasonSetup();
    $this->travelTo(now()->setTime(8, 55));

    rawScan($this, $kiosk, $waiter, 'in')->assertOk()->assertJsonPath('status', 'in');
    expect(Attendance::query()->firstOrFail())->in_flag->toBeNull()->in_reason->toBeNull()->review_status->toBeNull();
});

it('asks for a reason before a clock-in that does not fit, and writes nothing until it has one', function () {
    [$waiter, $kiosk] = reasonSetup();
    $this->travelTo(now()->setTime(10, 20));          // 80 minutes after the shift began

    $first = rawScan($this, $kiosk, $waiter, 'in')->assertOk()->json();
    expect($first['status'])->toBe('need_reason')->and($first['flag'])->toBe('late')->and($first['text'])->toContain('80 menit')->and($first['ticket'])->toBeString();
    expect(Attendance::query()->count())->toBe(0);

    $this->actingAs($kiosk)->postJson('/attendance/kiosk/reason', ['ticket' => $first['ticket'], 'reason' => 'abc'])->assertUnprocessable();
    $done = $this->actingAs($kiosk)->postJson('/attendance/kiosk/reason', ['ticket' => $first['ticket'], 'reason' => 'Macet parah di jalan raya'])->assertOk()->json();
    expect($done['status'])->toBe('in')->and($done['name'])->toBe($waiter->name);
    $a = Attendance::query()->firstOrFail();
    expect($a->in_flag)->toBe('late')->and($a->in_reason)->toBe('Macet parah di jalan raya')->and($a->review_status)->toBeNull();    // late needs a reason, not a review

    // the ticket works once
    $this->actingAs($kiosk)->postJson('/attendance/kiosk/reason', ['ticket' => $first['ticket'], 'reason' => 'sekali lagi ya'])->assertOk()->assertJsonPath('status', 'expired');
    expect(Attendance::query()->count())->toBe(1);
});

it('lets a ticket run out, and never lets one person use the ticket of another outlet or a made-up one', function () {
    [$waiter, $kiosk] = reasonSetup();
    $this->travelTo(now()->setTime(10, 20));
    $first = rawScan($this, $kiosk, $waiter, 'in')->json();

    $this->travelTo(now()->addMinutes(4));
    $this->actingAs($kiosk)->postJson('/attendance/kiosk/reason', ['ticket' => $first['ticket'], 'reason' => 'terlambat bangun'])->assertJsonPath('status', 'expired');
    $this->actingAs($kiosk)->postJson('/attendance/kiosk/reason', ['ticket' => 'dibuat-buat', 'reason' => 'terlambat bangun'])->assertJsonPath('status', 'expired');
    expect(Attendance::query()->count())->toBe(0);
});

it('lets early arrival and early leaving through with no flag, and records only late minutes', function () {
    [$waiter, $kiosk] = reasonSetup();

    $this->travelTo(now()->setTime(7, 50));
    rawScan($this, $kiosk, $waiter, 'in')->assertOk()->assertJsonPath('status', 'in');
    $this->travelTo(now()->setTime(16, 30));
    rawScan($this, $kiosk, $waiter, 'out')->assertOk()->assertJsonPath('status', 'out');
    $a = Attendance::query()->firstOrFail();
    expect($a->in_flag)->toBeNull()->and($a->out_flag)->toBeNull()->and($a->in_reason)->toBeNull()->and($a->out_reason)->toBeNull();

    $b = Attendance::query()->create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => now()->toDateString(), 'clock_in_at' => now()->setTime(17, 0), 'method_in' => 'face', 'work_shift_type_id' => $a->work_shift_type_id]);
    $a->delete();
    $this->travelTo(now()->setTime(19, 20));
    $r = rawScan($this, $kiosk, $waiter, 'out')->assertOk()->json();
    expect($r['status'])->toBe('out')->and(Attendance::query()->find($b->id)->out_flag)->toBeNull()->and($r['longshift_hours'])->toBe(1);
});

it('turns staying on for hours into a longshift for the MOD, with the reason beside it, and counts those hours only when approved', function () {
    [$waiter, $kiosk] = reasonSetup();
    $mod = userWithRole('mod');
    $this->travelTo(now()->setTime(9, 0));
    rawScan($this, $kiosk, $waiter, 'in')->assertJsonPath('status', 'in');

    $this->travelTo(now()->setTime(20, 10));          // two hours after 18:00
    $out = rawScan($this, $kiosk, $waiter, 'out')->assertOk()->json();
    expect($out['status'])->toBe('out')->and($out['longshift_hours'])->toBe(2)->and(Attendance::query()->firstOrFail()->out_flag)->toBeNull()->and(LongshiftApproval::query()->count())->toBe(0);

    $this->actingAs($waiter)->post('/attendance/longshift', ['work_date' => now()->toDateString()])->assertSessionHas('success');
    $row = LongshiftApproval::query()->firstOrFail();
    expect($row->hours)->toBe(2)->and($row->status)->toBe('pending');
    $this->actingAs($mod)->get('/longshift')->assertInertia(fn ($p) => $p->has('pending', 1));

    // not recognised until approved: 11 h 10 min on the clock, 2 h after the shift end
    $today = now()->toDateString();
    $recognised = fn () => $this->actingAs(userWithRole('manager'))->get("/attendance?from={$today}&to={$today}")->viewData('page')['props']['records'][0]['recognized_hours'];
    expect($recognised())->toBe(9.2);
    $this->actingAs($mod)->post("/longshift/{$row->id}/decide", ['approve' => true, 'hours' => 1])->assertSessionHas('success');
    expect($recognised())->toBe(10.2);
});

it('does not ask the owner or the back office for a reason: they have no schedule', function () {
    [, $kiosk] = reasonSetup(false);
    foreach ([0.0, 0.2, 0.4] as $n) {
        FaceTemplate::create(['outlet_id' => $kiosk->outlet_id, 'user_id' => $kiosk->id, 'descriptor' => face(7, $n), 'consented_at' => now()]);
    }
    $this->travelTo(now()->setTime(13, 0));

    $this->actingAs($kiosk)->postJson('/attendance/kiosk/scan', ['action' => 'in', 'user_id' => $kiosk->id, 'descriptor' => face(7)])->assertOk()->assertJsonPath('status', 'in');
    expect(Attendance::query()->firstOrFail()->in_flag)->toBeNull();
});

it('lets a clock-in with no schedule through without a flag or a MOD review', function () {
    [$waiter, $kiosk] = reasonSetup(false);
    $this->travelTo(now()->setTime(11, 0));

    rawScan($this, $kiosk, $waiter, 'in')->assertOk()->assertJsonPath('status', 'in');
    $a = Attendance::query()->firstOrFail();
    expect($a->in_flag)->toBeNull()->and($a->review_status)->toBeNull()->and(AppNotification::query()->where('kind', 'attendance.review')->count())->toBe(0);

    $this->travelTo(now()->setTime(19, 0));
    rawScan($this, $kiosk, $waiter, 'out')->assertJsonPath('status', 'out');
});

it('still lets the MOD close an older pending review', function () {
    [$waiter] = reasonSetup(false);
    $mod = userWithRole('mod');
    $a = Attendance::query()->create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => now()->toDateString(), 'clock_in_at' => now()->setTime(8, 0), 'method_in' => 'face', 'in_flag' => 'unscheduled', 'in_reason' => 'catatan lama', 'review_status' => 'pending']);

    $this->actingAs($waiter)->post("/attendance/records/{$a->id}/review", ['approve' => true])->assertForbidden();
    $this->actingAs($mod)->post("/attendance/records/{$a->id}/review", ['approve' => false])->assertSessionHasErrors('note');
    $this->actingAs($mod)->post("/attendance/records/{$a->id}/review", ['approve' => true, 'note' => 'oke'])->assertSessionHas('success');
    expect($a->fresh()->review_status)->toBe('approved')->and($a->fresh()->reviewed_by)->toBe($mod->id);
    $this->actingAs($mod)->post("/attendance/records/{$a->id}/review", ['approve' => true])->assertSessionHas('error');
});

it('lets a person who forgot to clock out ask for a correction, and the MOD put it right', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $mod = userWithRole('mod');
    $day = now()->subDays(2)->toDateString();
    $open = Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => "{$day} 09:00", 'method_in' => 'face']);

    $shift = requestShift($waiter);
    $ask = fn (array $over = []) => $this->actingAs($waiter)->post('/attendance/requests', $over + ['work_date' => $day, 'kind' => 'missing_out', 'work_shift_type_id' => $shift->id, 'clock_out' => '18:05', 'reason' => 'Lupa karena ramai pelanggan']);
    $ask(['reason' => 'ya'])->assertSessionHasErrors('reason');
    $ask(['work_date' => now()->addDay()->toDateString()])->assertSessionHasErrors('work_date');
    $ask(['work_date' => now()->subDays(40)->toDateString()])->assertSessionHasErrors('work_date');
    $ask(['clock_out' => null])->assertSessionHasErrors('clock_out');
    $ask(['work_shift_type_id' => null])->assertSessionHasErrors('work_shift_type_id');

    $ask()->assertSessionHasNoErrors()->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    expect($req->status)->toBe('pending')->and(AppNotification::query()->where('kind', 'attendance.request')->count())->toBe(1);
    $ask()->assertSessionHas('error');                                                          // one pending request per day

    $this->actingAs($waiter)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertForbidden();
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => false])->assertSessionHasErrors('note');
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');

    $open->refresh();
    expect($open->clock_out_at->format('H:i'))->toBe('18:05')->and($open->method_out)->toBe('manual')->and($open->edited_by)->toBe($mod->id)->and($open->work_shift_type_id)->toBe($shift->id)->and($open->note)->toContain('Lupa karena ramai pelanggan');
    expect($req->fresh())->status->toBe('approved')->attendance_id->toBe($open->id);
    expect(AppNotification::query()->where('user_id', $waiter->id)->where('kind', 'attendance.request_decided')->count())->toBe(1);
    expect(AppNotification::query()->where('kind', 'attendance.request')->whereNull('resolved_at')->count())->toBe(0);
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('error');
});

it('creates the whole day when someone forgot both, rejects with a note, and shows the person where their request stands', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $mod = userWithRole('mod');
    $day = now()->subDay()->toDateString();
    $shift = requestShift($waiter);

    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day, 'kind' => 'both', 'work_shift_type_id' => $shift->id, 'clock_in' => '09:00', 'clock_out' => '17:30', 'reason' => 'HP mati, kiosk sepi'])->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');
    $a = Attendance::query()->firstOrFail();
    expect($a->clock_in_at->format('H:i'))->toBe('09:00')->and($a->clock_out_at->format('H:i'))->toBe('17:30')->and($a->work_shift_type_id)->toBe($shift->id)->and($a->method_in)->toBe('manual');

    $day2 = now()->subDays(3)->toDateString();
    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day2, 'kind' => 'both', 'work_shift_type_id' => $shift->id, 'clock_in' => '09:00', 'clock_out' => '17:00', 'reason' => 'Katanya ada tapi lupa'])->assertSessionHas('success');
    $second = AttendanceRequest::query()->where('work_date', $day2)->firstOrFail();
    $this->actingAs($mod)->post("/attendance/requests/{$second->id}/decide", ['approve' => false, 'note' => 'Tidak ada di CCTV'])->assertSessionHas('success');
    expect(Attendance::query()->count())->toBe(1);

    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->has('requests', 2)->where('requests.0.status', 'rejected')->where('requests.0.decision_note', 'Tidak ada di CCTV')->where('requests.1.status', 'approved')->where('reach_days', 14));
});

it('tells a person who left a record open since yesterday, so they can ask for the correction', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $old = now()->subDays(2)->toDateString();
    Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $old, 'clock_in_at' => "{$old} 09:00", 'method_in' => 'face']);

    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('forgot', [$old]));
});

it('lets the person file a forgotten clock-out the next morning and clock in, before eighteen hours have passed', function () {
    [$waiter, $kiosk] = reasonSetup(false);
    $mod = userWithRole('mod');
    $shift = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Shift 2', 'starts_at' => '14:00', 'ends_at' => '23:00', 'is_active' => true]);
    $yesterday = now()->subDay()->toDateString();
    WorkSchedule::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $yesterday, 'work_shift_type_id' => $shift->id, 'position' => 'waiter']);
    $open = Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $yesterday, 'work_shift_type_id' => $shift->id, 'clock_in_at' => "{$yesterday} 14:00", 'method_in' => 'face']);

    $this->travelTo(now()->setTime(7, 0));
    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('forgot', [$yesterday])->where('open_since', null));

    rawScan($this, $kiosk, $waiter, 'in')->assertOk()->assertJsonPath('status', 'in');
    expect($open->fresh()->clock_out_at)->toBeNull()->and(Attendance::query()->whereDate('work_date', now()->toDateString())->whereNull('clock_out_at')->count())->toBe(1);

    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $yesterday, 'kind' => 'missing_out', 'work_shift_type_id' => $shift->id, 'clock_out' => '23:10', 'reason' => 'Lupa absen pulang, baru ingat pagi'])->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');

    expect($open->fresh()->clock_out_at->format('H:i'))->toBe('23:10')->and(Attendance::query()->whereDate('work_date', now()->toDateString())->firstOrFail()->clock_out_at)->toBeNull();
});

it('lets a person ask to put a wrongly chosen shift right, and the MOD write the chosen shift', function () {
    setting('attendance.enabled', true);
    setting('attendance.late_grace_minutes', 10);
    $waiter = userWithRole('waiter');
    $mod = userWithRole('mod');
    $manager = userWithRole('manager');
    $one = requestShift($waiter);
    $two = requestShift($waiter, 'Shift 2', '14:00', '23:00');
    $day = now()->subDay()->toDateString();
    $record = Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'work_shift_type_id' => $two->id, 'clock_in_at' => "{$day} 09:25", 'clock_out_at' => "{$day} 18:00", 'method_in' => 'face', 'method_out' => 'face']);

    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day, 'kind' => 'shift', 'work_shift_type_id' => $one->id, 'reason' => 'Salah pilih shift 2, padahal shift 1'])->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    expect($req->kind)->toBe('shift')->and($req->work_shift_type_id)->toBe($one->id)->and($req->clock_out)->toBeNull();

    $this->actingAs($mod)->get('/longshift')->assertInertia(fn ($p) => $p->where('requests.0.kind', 'shift')->where('requests.0.shift', 'Shift 1'));
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');

    $record->refresh();
    expect($record->work_shift_type_id)->toBe($one->id)->and($record->clock_in_at->format('H:i'))->toBe('09:25')->and($record->clock_out_at->format('H:i'))->toBe('18:00');
    $this->actingAs($manager)->get('/attendance?from='.$day.'&to='.$day)->assertInertia(fn ($p) => $p->where('records.0.shift', 'Shift 1')->where('records.0.late', 25));

    $this->actingAs($manager)->put("/attendance/records/{$record->id}", ['user_id' => $waiter->id, 'date' => $day, 'clock_in' => '09:25', 'clock_out' => '18:00', 'work_shift_type_id' => $two->id, 'note' => 'koreksi shift'])->assertSessionHasNoErrors();
    expect($record->fresh()->work_shift_type_id)->toBe($two->id);
});

it('works out a correction of both times from what differs, and refuses one that changes nothing', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $mod = userWithRole('mod');
    $shift = requestShift($waiter);
    $day = now()->subDay()->toDateString();
    $record = Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'work_shift_type_id' => $shift->id, 'clock_in_at' => "{$day} 09:25", 'clock_out_at' => "{$day} 18:00", 'method_in' => 'face', 'method_out' => 'face']);
    $ask = fn (string $in, string $out) => $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day, 'work_shift_type_id' => $shift->id, 'clock_in' => $in, 'clock_out' => $out, 'reason' => 'Jam di tablet keliru']);

    $ask('09:25', '18:00')->assertSessionHas('error');
    expect(AttendanceRequest::query()->count())->toBe(0);

    $ask('09:00', '18:00')->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    expect($req->kind)->toBe('edit')->and($req->attendance_id)->toBe($record->id)->and($req->clock_out)->toBeNull();

    $this->actingAs($mod)->get('/longshift')->assertInertia(fn ($p) => $p->where('requests.0.current.clock_in', '09:25'));
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');
    $record->refresh();
    expect($record->clock_in_at->format('H:i'))->toBe('09:00')->and($record->clock_out_at->format('H:i'))->toBe('18:00')->and($record->method_out)->toBe('face');
});

it('keeps an overnight shift open until that shift has ended', function () {
    [$waiter, $kiosk] = reasonSetup(false);
    $night = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Malam', 'starts_at' => '22:00', 'ends_at' => '06:00', 'is_active' => true]);
    $yesterday = now()->subDay()->toDateString();
    Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $yesterday, 'work_shift_type_id' => $night->id, 'clock_in_at' => "{$yesterday} 22:00", 'method_in' => 'face']);

    $this->travelTo(now()->setTime(1, 0));
    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('forgot', [])->where('open_since', fn ($v) => is_string($v) && $v !== ''));
    rawScan($this, $kiosk, $waiter, 'in')->assertOk()->assertJsonPath('status', 'already_in');
    rawScan($this, $kiosk, $waiter, 'out')->assertOk()->assertJsonPath('status', 'out');
    expect(Attendance::query()->firstOrFail()->clock_out_at)->not->toBeNull();
});

it('clocks the signed-in account by its own face, with no name to pick: another face books nobody', function () {
    setting('attendance.enabled', true);
    $anto = userWithRole('cashier');
    $budi = userWithRole('waiter');
    foreach ([[$anto, 5], [$budi, 3]] as [$u, $seed]) {
        foreach ([0.0, 0.2, 0.4] as $n) {
            FaceTemplate::create(['outlet_id' => $u->outlet_id, 'user_id' => $u->id, 'descriptor' => face($seed, $n), 'consented_at' => now()]);
        }
    }
    $mine = fn (User $who, array $face, array $extra = []) => test()->actingAs($who)->postJson('/attendance/me/scan', ['action' => 'in', 'descriptor' => $face] + $extra)->assertOk()->json();

    // Anto is signed in and shows Budi's face; even claiming to be Budi in the request changes nothing
    expect($mine($anto, face(3))['status'])->toBe('mismatch');
    expect($mine($anto, face(3), ['user_id' => $budi->id])['status'])->toBe('mismatch');
    expect(Attendance::query()->count())->toBe(0);

    // Anto's own face works, and the record is Anto's
    $this->travelTo(now()->addMinutes(11));
    expect($mine($anto, face(5, 0.1))['status'])->toBe('in');
    expect(Attendance::query()->pluck('user_id')->all())->toBe([$anto->id]);

    // a late ticket made for Budi is no use to Anto
    $shift = WorkShiftType::create(['outlet_id' => $budi->outlet_id, 'name' => 'Shift 1', 'starts_at' => '09:00', 'ends_at' => '18:00', 'is_active' => true]);
    WorkSchedule::create(['outlet_id' => $budi->outlet_id, 'user_id' => $budi->id, 'work_date' => now()->toDateString(), 'work_shift_type_id' => $shift->id, 'position' => 'waiter']);
    $this->travelTo(now()->setTime(10, 20));
    $late = $mine($budi, face(3, 0.1));
    expect($late['status'])->toBe('need_reason');
    $this->actingAs($anto)->postJson('/attendance/me/reason', ['ticket' => $late['ticket'], 'reason' => 'Mencoba pakai tiket orang'])->assertJsonPath('status', 'expired');
    expect(Attendance::query()->where('user_id', $budi->id)->count())->toBe(0);
});

it('needs the permission to clock with an account, and keeps the shared kiosk shut unless it is switched on', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $body = ['action' => 'in', 'descriptor' => face(3)];

    $this->postJson('/attendance/me/scan', $body)->assertUnauthorized();
    Role::findByName('waiter')->revokePermissionTo('clock-own-attendance');
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $this->actingAs(userWithRole('waiter')->fresh())->postJson('/attendance/me/scan', $body)->assertForbidden();

    // the shared kiosk (pick a name) is off until the owner turns it on
    $manager = userWithRole('manager');
    $this->actingAs($manager)->get('/attendance/kiosk')->assertNotFound();
    $this->actingAs($manager)->postJson('/attendance/kiosk/scan', $body + ['user_id' => $waiter->id])->assertNotFound();
    setting('attendance.shared_kiosk', true);
    $this->actingAs($manager)->get('/attendance/kiosk')->assertOk();
});

it('stores the shift picked at clock-in, defaults it from the schedule, and counts longshift from that shift end', function () {
    [$waiter, $kiosk] = reasonSetup();
    $shift1 = WorkShiftType::query()->where('name', 'Shift 1')->firstOrFail();
    $shift2 = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Shift 2', 'starts_at' => '14:00', 'ends_at' => '23:00', 'is_active' => true]);
    WorkSchedule::query()->where('user_id', $waiter->id)->update(['work_shift_type_id' => $shift2->id]);
    $this->travelTo(now()->setTime(9, 0));

    $this->actingAs($kiosk)->get('/attendance/kiosk')->assertInertia(fn ($p) => $p->where('people.0.default_shift_id', $shift2->id)->where('people.0.scheduled_shift_ids', [$shift2->id])->has('shifts', 2));
    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('clock.scheduled_shift_ids', [$shift2->id])->where('scheduled.'.now()->toDateString(), [$shift2->id]));
    rawScan($this, $kiosk, $waiter, 'in', ['work_shift_type_id' => $shift1->id])->assertOk()->assertJsonPath('status', 'in')->assertJsonPath('shift', 'Shift 1');
    $a = Attendance::query()->firstOrFail();
    expect($a->work_shift_type_id)->toBe($shift1->id)->and($a->in_flag)->toBeNull();
    $today = now()->toDateString();
    $row = $this->actingAs(userWithRole('manager'))->get("/attendance?from={$today}&to={$today}")->viewData('page')['props']['records'][0];
    expect($row['shift'])->toBe('Shift 1')->and($row['late'])->toBe(0);
    expect(WorkSchedule::query()->where('user_id', $waiter->id)->value('work_shift_type_id'))->toBe($shift2->id);

    $this->travelTo(now()->setTime(21, 0));
    $out = rawScan($this, $kiosk, $waiter, 'out')->assertOk()->json();
    expect($out['status'])->toBe('out')->and($out['longshift_hours'])->toBe(3)->and($a->fresh()->out_flag)->toBeNull();
    expect(app(LongshiftService::class)->claim($waiter->id, now())['shift_end'])->toContain('18:00');
});

it('shows the Absen button only to someone with a face on file, and hides the kiosk button unless the shared kiosk is on', function () {
    setting('attendance.enabled', true);
    $cashier = userWithRole('cashier');

    $this->actingAs($cashier)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('clock.allowed', true)->where('clock.enrolled', false)->where('can.kiosk', false));
    FaceTemplate::create(['outlet_id' => $cashier->outlet_id, 'user_id' => $cashier->id, 'descriptor' => face(5), 'consented_at' => now()]);
    setting('attendance.shared_kiosk', true);
    $this->actingAs($cashier)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('clock.enrolled', true)->where('can.kiosk', true));
});

it('lets someone still at work leave the clock-out empty and empty a clock-out filled by mistake', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $mod = userWithRole('mod');
    $day = now()->toDateString();
    $shift = requestShift($waiter);
    $a = Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => now()->subHours(3), 'method_in' => 'face']);
    $ask = fn (array $over = []) => $this->actingAs($waiter)->post('/attendance/requests', $over + ['work_date' => $day, 'work_shift_type_id' => $shift->id, 'clock_in' => now()->subHours(4)->format('H:i'), 'clock_out' => null, 'reason' => 'Salah jam masuk tadi']);

    // still working: only the clock-in is wrong, clock-out stays empty
    $ask()->assertSessionHasNoErrors()->assertSessionHas('success');
    $req = AttendanceRequest::query()->firstOrFail();
    expect($req->kind)->toBe('edit')->and($req->clock_out)->toBeNull();
    $this->actingAs($mod)->post("/attendance/requests/{$req->id}/decide", ['approve' => true])->assertSessionHas('success');
    expect($a->fresh()->clock_out_at)->toBeNull();

    // clock-out filled by mistake, then emptied again
    $a->update(['clock_out_at' => now()->subMinutes(5), 'method_out' => 'manual']);
    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day, 'work_shift_type_id' => $shift->id, 'clock_in' => $a->clock_in_at->format('H:i'), 'clock_out' => null, 'clear_out' => true, 'reason' => 'Tidak sengaja keisi jam pulang'])->assertSessionHasNoErrors()->assertSessionHas('success');
    $clear = AttendanceRequest::query()->where('status', 'pending')->firstOrFail();
    expect($clear->kind)->toBe('clear_out');
    $this->actingAs($mod)->post("/attendance/requests/{$clear->id}/decide", ['approve' => true])->assertSessionHas('success');
    expect($a->fresh()->clock_out_at)->toBeNull()->and($a->fresh()->method_out)->toBeNull()->and($a->fresh()->note)->toContain('Tidak sengaja keisi');
});

it('does not let an old finished day be emptied of its clock-out', function () {
    setting('attendance.enabled', true);
    $waiter = userWithRole('waiter');
    $day = now()->subDays(3)->toDateString();
    $shift = requestShift($waiter);
    Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => "{$day} 09:00", 'clock_out_at' => "{$day} 17:00", 'method_in' => 'face', 'method_out' => 'face']);

    $this->actingAs($waiter)->post('/attendance/requests', ['work_date' => $day, 'work_shift_type_id' => $shift->id, 'clock_in' => '09:00', 'clock_out' => null, 'clear_out' => true, 'reason' => 'Mau kosongkan pulang'])->assertSessionHasErrors('clock_out');
    expect(AttendanceRequest::query()->count())->toBe(0);
});
