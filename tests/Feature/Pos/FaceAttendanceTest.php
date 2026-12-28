<?php

use App\Domain\Notification\Models\AppNotification;
use App\Domain\Settings\OutletContext;
use App\Domain\Staffing\AttendanceService;
use App\Domain\Staffing\Models\Attendance;
use App\Domain\Staffing\Models\FaceTemplate;
use App\Domain\Staffing\Models\WorkSchedule;
use App\Domain\Staffing\Models\WorkShiftType;
use App\Models\User;
use App\Support\PermissionCatalog;
use Spatie\Activitylog\Models\Activity;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

function attendanceOn(): void
{
    setting('attendance.enabled', true);
    setting('attendance.shared_kiosk', true);
}

it('stays closed until attendance is switched on', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->get('/attendance/kiosk')->assertRedirect('/');
    attendanceOn();
    $this->actingAs($manager)->get('/attendance/kiosk')->assertOk()->assertInertia(fn ($p) => $p->component('staffing/kiosk'));
});

it('clocks a recognised person in, then out, and ignores a repeat scan', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);
    $this->travelTo(now()->setTime(8, 0));

    $in = kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3, 0.1)])->assertOk()->json();
    expect($in['status'])->toBe('in')->and($in['name'])->toBe($budi->name);
    expect(Attendance::query()->count())->toBe(1);

    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertOk()->assertJsonPath('status', 'repeat');
    expect(Attendance::query()->count())->toBe(1);

    $this->travelTo(now()->setTime(16, 30));
    $out = kioskScan($this, $kiosk, ['action' => 'out', 'user_id' => $budi->id, 'descriptor' => face(3, 0.3)])->assertOk()->json();
    expect($out['status'])->toBe('out');
    $a = Attendance::query()->firstOrFail();
    expect($a->clock_out_at)->not->toBeNull()->and($a->method_in)->toBe('face');
});

it('follows the button chosen first: Masuk twice says already in, Pulang before Masuk says not in', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);
    $this->travelTo(now()->setTime(8, 0));

    kioskScan($this, $kiosk, ['action' => 'out', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'not_in');
    expect(Attendance::query()->count())->toBe(0);

    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'in');
    $this->travelTo(now()->addHours(2));
    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'already_in')->assertJsonPath('name', $budi->name);
    expect(Attendance::query()->count())->toBe(1)->and(Attendance::query()->firstOrFail()->clock_out_at)->toBeNull();

    kioskScan($this, $kiosk, ['action' => 'out', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'out');
    $this->travelTo(now()->addHours(1));
    kioskScan($this, $kiosk, ['action' => 'out', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'not_in');
    kioskScan($this, $kiosk, ['user_id' => $budi->id, 'descriptor' => face(3)])->assertUnprocessable();
});

it('never books anybody for a wrong face: not the person who picked their name, not the owner of the face, not a stranger', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    $siti = userWithRole('kitchen');
    enrolled($budi, 3);
    enrolled($siti, 5);
    $scan = fn (int $user, array $face, string $action = 'in') => kioskScan($this, $kiosk, ['action' => $action, 'user_id' => $user, 'descriptor' => $face])->assertOk()->json();

    // Budi picks his own name but shows Siti's face: refused, and Siti, whose face it is, is not booked either
    expect($scan($budi->id, face(5))['status'])->toBe('mismatch');
    expect($scan($siti->id, face(3))['status'])->toBe('mismatch');
    expect($scan($budi->id, face(9))['status'])->toBe('mismatch');                 // a stranger
    expect(Attendance::query()->count())->toBe(0);
    // the answer names the person who picked, never whose face it looked like
    expect(json_encode($scan($budi->id, face(5))))->not->toContain($siti->name);

    // the right face with the right name works
    $this->travelTo(now()->addMinutes(10));
    expect($scan($budi->id, face(3, 0.1))['status'])->toBe('in');
    expect(Attendance::query()->pluck('user_id')->all())->toBe([$budi->id]);

    // a person nobody has enrolled, and a person who does not exist
    expect($scan(userWithRole('cashier')->id, face(3))['status'])->toBe('not_enrolled');
    expect($scan(99999, face(3))['status'])->toBe('unknown');
    kioskScan($this, $kiosk, ['action' => 'in', 'descriptor' => face(3)])->assertUnprocessable();   // no name picked
    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => [1, 2]])->assertUnprocessable();
});

it('refuses a face that is just as close to somebody else, so look-alikes cannot clock in for each other', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    $twin = userWithRole('kitchen');
    enrolled($budi, 3);
    foreach ([0.0, 0.1] as $n) {
        FaceTemplate::create(['outlet_id' => $twin->outlet_id, 'user_id' => $twin->id, 'descriptor' => face(3, $n + 0.01), 'consented_at' => now()]);
    }

    $r = kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3, 0.05)])->assertOk()->json();
    expect($r['status'])->toBeIn(['ambiguous', 'mismatch']);
    expect(Attendance::query()->count())->toBe(0);
});

it('slows down after five wrong faces for a name but never locks the real person out, warns the managers from the third, and records each', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    $siti = userWithRole('kitchen');
    enrolled($budi, 3);
    enrolled($siti, 5);
    $scan = fn (array $face) => $this->actingAs($kiosk)->postJson('/attendance/kiosk/scan', ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => $face])->assertOk()->json();
    $this->travelTo(now()->setTime(9, 0));

    // a prankster picks Budi's name and shows other faces
    expect($scan(face(5))['status'])->toBe('mismatch');
    $scan(face(5));
    expect(AppNotification::query()->where('kind', 'attendance.face_rejected')->count())->toBe(0);
    $scan(face(5));
    $n = AppNotification::query()->where('kind', 'attendance.face_rejected')->get();
    expect($n)->toHaveCount(1)->and($n[0]->title)->toContain($budi->name)->and($n[0]->permissions)->toContain('manage-attendance');
    $scan(face(5));
    $scan(face(5));
    expect(AppNotification::query()->where('kind', 'attendance.face_rejected')->count())->toBe(1);     // one alert a day, not one per try
    expect(Activity::query()->where('event', 'attendance.face_rejected')->count())->toBe(5);

    // from now on one try every few seconds: trying again at once is told to wait, even with the right face, and nothing is written
    $slow = $scan(face(3));
    expect($slow['status'])->toBe('wait')->and($slow['retry_after'])->toBe(AttendanceService::SLOW_SECONDS);
    expect(Attendance::query()->count())->toBe(0);

    // Budi himself only waits a moment: no lock for minutes, his own face goes through
    $this->travelTo(now()->addSeconds(AttendanceService::SLOW_SECONDS + 1));
    $ok = $scan(face(3));
    expect($ok['status'])->toBe('in');
    expect(Attendance::query()->pluck('user_id')->all())->toBe([$budi->id]);
});

it('keeps a prankster slow: every wrong face after the fifth costs another wait', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);
    enrolled(userWithRole('kitchen'), 5);
    $scan = fn (array $face) => $this->actingAs($kiosk)->postJson('/attendance/kiosk/scan', ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => $face])->assertOk()->json();

    foreach (range(1, 5) as $i) {
        $scan(face(5));
    }
    expect($scan(face(5))['status'])->toBe('wait');
    $this->travelTo(now()->addSeconds(AttendanceService::SLOW_SECONDS + 1));
    expect($scan(face(5))['status'])->toBe('mismatch');                    // allowed to try again, and wrong again
    expect($scan(face(5))['status'])->toBe('wait');                        // and told to wait again at once
    expect(Attendance::query()->count())->toBe(0);
});

it('lets the kiosk take back a scan for a short time only', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);

    $id = kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->json('attendance_id');
    $this->actingAs($kiosk)->postJson('/attendance/kiosk/undo', ['attendance_id' => $id, 'action' => 'in'])->assertJsonPath('undone', true);
    expect(Attendance::query()->count())->toBe(0);

    $id = kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->json('attendance_id');
    $this->travelTo(now()->addSeconds(AttendanceService::UNDO_SECONDS + 5));
    $this->actingAs($kiosk)->postJson('/attendance/kiosk/undo', ['attendance_id' => $id, 'action' => 'in'])->assertJsonPath('undone', false);
    expect(Attendance::query()->count())->toBe(1);
});

it('starts a new day instead of closing a record that was left open since yesterday', function () {
    attendanceOn();
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);
    Attendance::create(['outlet_id' => $budi->outlet_id, 'user_id' => $budi->id, 'work_date' => now()->subDay()->toDateString(), 'clock_in_at' => now()->subHours(30), 'method_in' => 'face']);

    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3)])->assertJsonPath('status', 'in');
    expect(Attendance::query()->count())->toBe(2)->and(Attendance::query()->whereNull('clock_out_at')->count())->toBe(2);
});

it('enrols faces only with consent and enough samples, and refuses a face that already belongs to someone else', function () {
    attendanceOn();
    $manager = userWithRole('manager');
    $budi = userWithRole('waiter');
    $siti = userWithRole('kitchen');
    $samples = [face(3), face(3, 0.2), face(3, 0.4)];

    $this->actingAs($manager)->post("/attendance/faces/{$budi->id}", ['samples' => $samples])->assertSessionHasErrors('consent');
    $this->actingAs($manager)->post("/attendance/faces/{$budi->id}", ['consent' => true, 'samples' => [face(3), face(3, 0.2)]])->assertSessionHasErrors('samples');
    expect(FaceTemplate::query()->count())->toBe(0);

    $this->actingAs($manager)->post("/attendance/faces/{$budi->id}", ['consent' => true, 'samples' => $samples])->assertSessionHasNoErrors()->assertSessionHas('success');
    expect(FaceTemplate::query()->where('user_id', $budi->id)->count())->toBe(3);

    $this->actingAs($manager)->post("/attendance/faces/{$siti->id}", ['consent' => true, 'samples' => $samples])->assertSessionHas('error');
    expect(FaceTemplate::query()->where('user_id', $siti->id)->count())->toBe(0);

    // enrolling again replaces the old samples
    $this->actingAs($manager)->post("/attendance/faces/{$budi->id}", ['consent' => true, 'samples' => $samples])->assertSessionHasNoErrors();
    expect(FaceTemplate::query()->where('user_id', $budi->id)->count())->toBe(3);

    $this->actingAs($manager)->delete("/attendance/faces/{$budi->id}")->assertSessionHas('success');
    expect(FaceTemplate::query()->count())->toBe(0);
});

it('lets only managers see and correct the log, and the kiosk only people with the kiosk permission', function () {
    attendanceOn();
    $manager = userWithRole('manager');
    $waiter = userWithRole('waiter');
    $today = now()->toDateString();

    $this->actingAs($waiter)->get('/attendance')->assertForbidden();
    $this->actingAs($waiter)->get('/attendance/kiosk')->assertForbidden();
    $this->actingAs($waiter)->post('/attendance/kiosk/scan', ['action' => 'in', 'descriptor' => face(1)])->assertForbidden();
    $this->actingAs(userWithRole('cashier'))->get('/attendance/kiosk')->assertOk();

    $this->actingAs($manager)->post('/attendance/records', ['user_id' => $waiter->id, 'date' => $today, 'clock_in' => '08:00', 'clock_out' => '16:00', 'note' => 'lupa absen'])->assertSessionHasNoErrors();
    $this->actingAs($manager)->post('/attendance/records', ['user_id' => $waiter->id, 'date' => $today, 'clock_in' => '08:00'])->assertSessionHasErrors('note');
    $a = Attendance::query()->firstOrFail();
    expect($a->method_in)->toBe('manual')->and($a->edited_by)->toBe($manager->id);

    $this->actingAs($manager)->get("/attendance?from={$today}&to={$today}")->assertInertia(fn ($p) => $p->component('staffing/attendance')->has('records', 1)->where('records.0.hours', 8));
    $this->actingAs($manager)->put("/attendance/records/{$a->id}", ['user_id' => $waiter->id, 'date' => $today, 'clock_in' => '09:00', 'clock_out' => '17:30', 'note' => 'koreksi'])->assertSessionHasNoErrors();
    expect($a->fresh()->clock_in_at->format('H:i'))->toBe('09:00');
    $this->actingAs($manager)->get("/attendance/export?from={$today}&to={$today}&format=xlsx")->assertOk()->assertDownload();
    $this->actingAs($manager)->delete("/attendance/records/{$a->id}")->assertSessionHas('success');
    expect(Attendance::query()->count())->toBe(0);
});

it('counts lateness against the first planned shift, with a grace period', function () {
    attendanceOn();
    setting('attendance.late_grace_minutes', 10);
    $waiter = userWithRole('waiter');
    $type = WorkShiftType::create(['outlet_id' => app(OutletContext::class)->id(), 'name' => 'Pagi', 'starts_at' => '08:00', 'ends_at' => '16:00', 'is_active' => true]);
    WorkSchedule::create(['outlet_id' => $type->outlet_id, 'user_id' => $waiter->id, 'work_date' => now()->toDateString(), 'work_shift_type_id' => $type->id]);
    $service = app(AttendanceService::class);
    $day = now()->toDateString();
    $mk = fn (string $time) => Attendance::create(['outlet_id' => $type->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => "{$day} {$time}", 'method_in' => 'face']);

    expect($service->lateMinutes($mk('07:55'), 10))->toBe(0)->and($service->lateMinutes($mk('08:09'), 10))->toBe(0)->and($service->lateMinutes($mk('08:25'), 10))->toBe(25);
    $other = userWithRole('kitchen');
    expect($service->lateMinutes(Attendance::create(['outlet_id' => $type->outlet_id, 'user_id' => $other->id, 'work_date' => $day, 'clock_in_at' => "{$day} 09:00", 'method_in' => 'face']), 10))->toBeNull();
});

it('shows face enrolment on the users page only to people who manage attendance, and only while attendance is on', function () {
    $owner = userWithRole('owner');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);

    $this->actingAs($owner)->get('/admin/users')->assertInertia(fn ($p) => $p->where('face', false));
    attendanceOn();
    $this->actingAs($owner)->get('/admin/users')->assertInertia(fn ($p) => $p->where('face', true)->where('users', fn ($u) => collect($u)->firstWhere('id', $budi->id)['face_samples'] === 3));
    // a user manager without the attendance permission sees no face column and no counts
    $hr = userWithRole('manager');
    $hr->givePermissionTo('manage-users');
    Role::findByName('manager')->revokePermissionTo('manage-attendance');
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $this->actingAs($hr->fresh())->get('/admin/users')->assertInertia(fn ($p) => $p->where('face', false)->where('users', fn ($u) => collect($u)->firstWhere('id', $budi->id)['face_samples'] === 0));
});

it('lets each person see only their own attendance for a month, with totals', function () {
    attendanceOn();
    $waiter = userWithRole('waiter');
    $cashier = userWithRole('cashier');
    $day = now()->startOfMonth()->addDays(2)->toDateString();
    $mk = fn (User $u, string $date, string $in, string $out) => Attendance::create(['outlet_id' => $u->outlet_id, 'user_id' => $u->id, 'work_date' => $date, 'clock_in_at' => "{$date} {$in}", 'clock_out_at' => "{$date} {$out}", 'method_in' => 'face', 'method_out' => 'face']);
    $mk($waiter, $day, '08:00', '17:00');
    $mk($waiter, now()->startOfMonth()->addDays(3)->toDateString(), '09:00', '15:30');
    $mk($cashier, $day, '08:00', '16:00');
    $mk($waiter, now()->subMonthNoOverflow()->startOfMonth()->addDay()->toDateString(), '08:00', '12:00');

    $this->actingAs($waiter)->get('/attendance/mine')->assertOk()->assertInertia(fn ($p) => $p->component('staffing/mine')->has('records', 2)->where('records.0.user_id', $waiter->id)
        ->where('totals.days', 2)->where('totals.hours', 15.5)->where('can.kiosk', false));
    $last = now()->subMonthNoOverflow()->format('Y-m');
    $this->actingAs($waiter)->get("/attendance/mine?month={$last}")->assertInertia(fn ($p) => $p->has('records', 1)->where('totals.hours', 4));
    $this->actingAs($waiter)->get('/attendance/mine?month=bad')->assertSessionHasErrors('month');
    $this->actingAs(userWithRole('cashier'))->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('can.kiosk', true)->has('records', 1));
});

it('shows management everyone: who is at work, who is missing, a summary per person, and a filter by person', function () {
    attendanceOn();
    $manager = userWithRole('manager');
    $waiter = userWithRole('waiter');
    $cashier = userWithRole('cashier');
    $kitchen = userWithRole('kitchen');
    $this->travelTo(now()->setTime(10, 0));
    $today = now()->toDateString();
    Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $today, 'clock_in_at' => "{$today} 08:00", 'method_in' => 'face']);
    Attendance::create(['outlet_id' => $cashier->outlet_id, 'user_id' => $cashier->id, 'work_date' => now()->subDay()->toDateString(), 'clock_in_at' => now()->subDay()->setTime(8, 0), 'clock_out_at' => now()->subDay()->setTime(16, 0), 'method_in' => 'face', 'method_out' => 'face']);
    $type = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Pagi', 'starts_at' => '08:00', 'ends_at' => '16:00', 'is_active' => true]);
    foreach ([$waiter, $kitchen] as $u) {
        WorkSchedule::create(['outlet_id' => $u->outlet_id, 'user_id' => $u->id, 'work_date' => $today, 'work_shift_type_id' => $type->id, 'position' => 'none']);
    }

    $from = now()->subDays(3)->toDateString();
    $this->actingAs($manager)->get("/attendance?from={$from}&to={$today}")->assertOk()->assertInertia(fn ($p) => $p->component('staffing/attendance')
        ->has('on_duty', 1)->where('on_duty.0.name', $waiter->name)
        ->has('absent', 1)->where('absent.0.name', $kitchen->name)->where('absent.0.late', 120)
        ->has('summary', 2)->has('records', 2));
    $this->actingAs($manager)->get("/attendance?from={$from}&to={$today}&user_id={$cashier->id}")->assertInertia(fn ($p) => $p->has('records', 1)->has('summary', 2)->where('filters.user_id', $cashier->id));
    $this->actingAs($manager)->get("/attendance/export?from={$from}&to={$today}&format=xlsx")->assertOk()->assertDownload();
    $this->actingAs($waiter)->get('/attendance')->assertForbidden();
});

it('gives the calendar the month plan beside the real clock times', function () {
    attendanceOn();
    $waiter = userWithRole('waiter');
    $type = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Pagi', 'starts_at' => '08:00', 'ends_at' => '16:00', 'is_active' => true]);
    $day = now()->startOfMonth()->addDays(4)->toDateString();
    WorkSchedule::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'work_shift_type_id' => $type->id, 'position' => 'waiter']);
    Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => "{$day} 08:10", 'clock_out_at' => "{$day} 16:05", 'method_in' => 'face', 'method_out' => 'face']);

    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where("planned.{$day}.0.name", 'Pagi')->where("planned.{$day}.0.positions.0", 'Waiter')
        ->where('records.0.work_date', $day)->where('standard_hours', 9)->where('today', now()->toDateString()));
});

it('sends each person from the single Absensi and Pengeluaran sidebar entries to the first page they may open', function () {
    $this->actingAs(userWithRole('waiter'))->get('/staff')->assertRedirect('/');   // neither feature is on yet

    attendanceOn();
    setting('schedule.enabled', true);
    $this->actingAs(userWithRole('waiter'))->get('/staff')->assertRedirect('/attendance/mine');
    $this->actingAs(userWithRole('owner'))->get('/staff')->assertRedirect('/attendance/mine');
    setting('attendance.enabled', false);
    $this->actingAs(userWithRole('waiter'))->get('/staff')->assertRedirect('/schedule');

    $this->actingAs(userWithRole('manager'))->get('/admin/spending')->assertRedirect('/admin/expenses');
    $this->actingAs(userWithRole('cashier'))->get('/admin/spending')->assertForbidden();
    $this->actingAs(userWithRole('waiter'))->get('/admin/spending')->assertForbidden();
});

it('counts how many times and how many minutes someone was late', function () {
    attendanceOn();
    $waiter = userWithRole('waiter');
    $type = WorkShiftType::create(['outlet_id' => $waiter->outlet_id, 'name' => 'Pagi', 'starts_at' => '08:00', 'ends_at' => '16:00', 'is_active' => true]);
    $base = now()->startOfMonth();
    foreach ([['08:05', 0], ['08:25', 25], ['09:00', 60], ['07:50', 0]] as $i => [$in, $late]) {
        $day = $base->addDays($i)->toDateString();
        WorkSchedule::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'work_shift_type_id' => $type->id, 'position' => 'waiter']);
        Attendance::create(['outlet_id' => $waiter->outlet_id, 'user_id' => $waiter->id, 'work_date' => $day, 'clock_in_at' => "{$day} {$in}", 'clock_out_at' => "{$day} 16:00", 'method_in' => 'face', 'method_out' => 'face']);
    }

    $this->actingAs($waiter)->get('/attendance/mine')->assertInertia(fn ($p) => $p->where('totals.late', 2)->where('totals.late_minutes', 85));
    $from = $base->toDateString();
    $to = $base->addDays(5)->toDateString();
    $this->actingAs(userWithRole('manager'))->get("/attendance?from={$from}&to={$to}")->assertInertia(fn ($p) => $p->where('summary.0.late', 2)->where('summary.0.late_minutes', 85));
});

it('accepts a scan only within the radius of the cafe when the geofence is on, and keeps where it was made', function () {
    attendanceOn();
    $owner = userWithRole('owner');
    $kiosk = userWithRole('manager');
    $budi = userWithRole('waiter');
    enrolled($budi, 3);
    $scan = fn (array $geo, string $action = 'in') => kioskScan($this, $kiosk, ['action' => $action, 'user_id' => $budi->id, 'descriptor' => face(3)] + $geo + ['accuracy' => 20])->assertOk()->json();

    // off by default: no place needed, nothing refused
    expect($scan([])['status'])->toBe('in');
    Attendance::query()->delete();

    setting('attendance.geofence', true);
    expect($scan(['lat' => -6.2, 'lng' => 106.8])['status'])->toBe('geo_not_set');           // the owner has not set the cafe's spot

    $this->actingAs($owner)->post('/admin/settings/outlet', ['name' => 'Kafe Contoh', 'latitude' => -6.2, 'longitude' => 106.8])->assertSessionHasNoErrors();
    expect($scan([])['status'])->toBe('geo_missing');
    // a place without the device's accuracy is not trusted either
    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3), 'lat' => -6.2, 'lng' => 106.8])->assertJsonPath('status', 'geo_missing');
    $far = $scan(['lat' => -6.21, 'lng' => 106.8]);
    expect($far['status'])->toBe('out_of_area')->and($far['distance'])->toBeGreaterThan(1000)->and($far['radius'])->toBe(500);
    expect($scan(['lat' => -6.2, 'lng' => 106.8, 'accuracy' => 900])['status'])->toBe('geo_weak');
    expect(Attendance::query()->count())->toBe(0);                                          // nothing booked from outside

    $near = $scan(['lat' => -6.202, 'lng' => 106.8, 'accuracy' => 30]);
    expect($near['status'])->toBe('in');
    $a = Attendance::query()->firstOrFail();
    expect($a->geo_distance_m)->toBeBetween(200, 245)->and((float) $a->lat)->toBe(-6.202);

    // the radius is a setting; a stranger is still not recognised even inside it
    setting('attendance.radius_m', 100);
    $this->travelTo(now()->addHours(2));
    expect($scan(['lat' => -6.202, 'lng' => 106.8], 'out')['status'])->toBe('out_of_area');
    setting('attendance.radius_m', 500);
    expect($scan(['lat' => -6.2005, 'lng' => 106.8], 'out')['status'])->toBe('out');
    expect($a->fresh()->out_geo_distance_m)->toBeLessThan(100);
    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(9), 'lat' => -6.2, 'lng' => 106.8, 'accuracy' => 20])->assertJsonPath('status', 'mismatch');
    kioskScan($this, $kiosk, ['action' => 'in', 'user_id' => $budi->id, 'descriptor' => face(3), 'lat' => 99, 'lng' => 0])->assertUnprocessable();
    $this->actingAs($owner)->post('/admin/settings/outlet', ['name' => 'Kafe Contoh', 'latitude' => 120])->assertSessionHasErrors('latitude');
});

it('gives the kiosk page the geofence state', function () {
    attendanceOn();
    $this->actingAs(userWithRole('manager'))->get('/attendance/kiosk')->assertInertia(fn ($p) => $p->where('geofence', false)->where('radius', 500));
    setting('attendance.geofence', true);
    setting('attendance.radius_m', 300);
    $this->actingAs(userWithRole('manager'))->get('/attendance/kiosk')->assertInertia(fn ($p) => $p->where('geofence', true)->where('radius', 300));
});

it('lets floor staff with face enrolment enrol floor staff only, never a back-office account', function () {
    attendanceOn();
    $role = Role::create(['name' => 'Admin absensi', 'guard_name' => 'web']);
    $role->givePermissionTo(['manage-attendance', 'view-own-attendance']);
    $registrar = userWithRole('waiter');
    $registrar->syncRoles([$role]);
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $waiter = userWithRole('cashier');
    $manager = userWithRole('manager');
    $samples = [face(5), face(5, 0.2), face(5, 0.4)];

    // enrolment rights alone keep the plain staff shell, no sidebar
    expect(PermissionCatalog::shellFor($registrar->fresh()))->toBe('floor');

    $names = collect($this->actingAs($registrar)->get('/attendance/faces')->viewData('page')['props']['people'])->pluck('id');
    expect($names->contains($waiter->id))->toBeTrue()->and($names->contains($manager->id))->toBeFalse();

    $this->actingAs($registrar)->post("/attendance/faces/{$waiter->id}", ['consent' => true, 'samples' => $samples])->assertSessionHasNoErrors();
    $this->actingAs($registrar)->post("/attendance/faces/{$manager->id}", ['consent' => true, 'samples' => [face(9), face(9, 0.2), face(9, 0.4)]])->assertForbidden();
    $this->actingAs($registrar)->delete("/attendance/faces/{$manager->id}")->assertForbidden();

    // a manager still enrols anyone
    $this->actingAs($manager)->post("/attendance/faces/{$registrar->id}", ['consent' => true, 'samples' => [face(11), face(11, 0.2), face(11, 0.4)]])->assertSessionHasNoErrors();
});

it('lets a MOD register staff faces with the face-only right, without the team recap, the log, or removing faces', function () {
    attendanceOn();
    $mod = userWithRole('mod');
    $mod->getRoleNames(); // the seeded MOD role carries enroll-faces and not manage-attendance
    expect($mod->can('enroll-faces'))->toBeTrue()->and($mod->can('manage-attendance'))->toBeFalse();
    $cashier = userWithRole('cashier');
    $manager = userWithRole('manager');
    $samples = [face(21), face(21, 0.2), face(21, 0.4)];

    expect(PermissionCatalog::shellFor($mod->fresh()))->toBe('floor');

    $page = $this->actingAs($mod)->get('/attendance/faces')->assertOk()->viewData('page')['props'];
    $ids = collect($page['people'])->pluck('id');
    expect($ids->contains($cashier->id))->toBeTrue()->and($ids->contains($manager->id))->toBeFalse()->and($page['can_forget'])->toBeFalse();

    $this->actingAs($mod)->post("/attendance/faces/{$cashier->id}", ['consent' => true, 'samples' => $samples])->assertSessionHasNoErrors();
    $this->actingAs($mod)->post("/attendance/faces/{$manager->id}", ['consent' => true, 'samples' => [face(22), face(22, 0.2), face(22, 0.4)]])->assertForbidden();

    $this->actingAs($mod)->get('/attendance')->assertForbidden();
    $this->actingAs($mod)->get('/attendance/export')->assertForbidden();
    $this->actingAs($mod)->delete("/attendance/faces/{$cashier->id}")->assertForbidden();
    $this->actingAs($manager)->get('/attendance/faces')->assertOk()->assertInertia(fn ($p) => $p->where('can_forget', true));
});

it('refuses an enrolment whose photos disagree, and one that is somebody already enrolled', function () {
    setting('attendance.enabled', true);
    $owner = userWithRole('owner');
    $budi = userWithRole('waiter');
    $siti = userWithRole('kitchen');
    enrolled($budi, 3);
    $send = fn (array $samples) => $this->actingAs($owner)->post("/attendance/faces/{$siti->id}", ['consent' => true, 'samples' => $samples]);

    $send([face(5), face(5, 0.1), face(11)])->assertSessionHas('error');
    $send([face(3), face(3, 0.1), face(3, 0.2)])->assertSessionHas('error');
    expect(FaceTemplate::query()->where('user_id', $siti->id)->count())->toBe(0);

    $send([face(5), face(5, 0.1), face(5, 0.2)])->assertSessionHas('success');
    expect(FaceTemplate::query()->where('user_id', $siti->id)->count())->toBe(3);
});
