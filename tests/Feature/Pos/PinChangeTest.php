<?php

use App\Domain\Staffing\Models\JobTitle;
use App\Models\User;
use App\Support\PermissionCatalog;
use App\Support\StaffPin;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

beforeEach(fn () => RateLimiter::clear('pin-change:1'));

function addStaff(string $username, array $over = [])
{
    return test()->actingAs(userWithRole('owner'))->post('/admin/users', $over + ['name' => ucfirst($username), 'username' => $username, 'role' => 'waiter']);
}

it('gives a staff account a unique temporary PIN that must be replaced', function () {
    addStaff('budi')->assertSessionHasNoErrors()->assertSessionHas('success');
    addStaff('sari')->assertSessionHasNoErrors();

    $budi = User::query()->where('username', 'budi')->firstOrFail();
    $sari = User::query()->where('username', 'sari')->firstOrFail();
    expect($budi->pin_must_change)->toBeTrue()->and($budi->pin_hash)->not->toBeNull()->and($sari->pin_must_change)->toBeTrue()
        ->and(Crypt::decryptString($budi->pin_encrypted))->not->toBe(Crypt::decryptString($sari->pin_encrypted));
    expect(StaffPin::weak(Crypt::decryptString($budi->pin_encrypted)))->toBeFalse();
});

it('refuses a PIN another person already holds, so one default PIN cannot be shared', function () {
    addStaff('budi', ['pin' => '482913'])->assertSessionHasNoErrors();
    addStaff('sari', ['pin' => '482913'])->assertStatus(422);
    expect(User::query()->where('username', 'sari')->exists())->toBeFalse();
});

it('sends a person with a temporary PIN to choose their own before anything else', function () {
    $staff = userWithRole('waiter');
    $staff->forceFill(['pin_hash' => Hash::make('482913'), 'pin_must_change' => true])->save();

    $this->actingAs($staff)->get('/pos')->assertRedirect(route('pin.change'));
    $this->actingAs($staff)->getJson('/pos/state')->assertStatus(423);
    $this->actingAs($staff)->get('/pin/change')->assertOk();

    $this->actingAs($staff)->put('/pin/change', ['pin' => '123456', 'pin_confirmation' => '123456'])->assertSessionHasErrors('pin');
    $this->actingAs($staff)->put('/pin/change', ['pin' => '777777', 'pin_confirmation' => '777777'])->assertSessionHasErrors('pin');
    $this->actingAs($staff)->put('/pin/change', ['pin' => '531864', 'pin_confirmation' => '999999'])->assertSessionHasErrors('pin');
    expect($staff->fresh()->pin_must_change)->toBeTrue();

    $this->actingAs($staff)->put('/pin/change', ['pin' => '531864', 'pin_confirmation' => '531864'])->assertSessionHasNoErrors()->assertRedirect('/');
    $fresh = $staff->fresh();
    expect($fresh->pin_must_change)->toBeFalse()->and(Crypt::decryptString($fresh->pin_encrypted))->toBe('531864')->and(Hash::check('531864', $fresh->pin_hash))->toBeTrue();
    $this->actingAs($fresh)->get('/pos')->assertOk();
});

it('does not reveal whether a PIN belongs to someone else', function () {
    $other = userWithRole('cashier');
    $other->forceFill(['pin_hash' => Hash::make('482913'), 'pin_encrypted' => Crypt::encryptString('482913')])->save();
    $legacy = userWithRole('kitchen');
    $legacy->forceFill(['pin_hash' => Hash::make('357159'), 'pin_encrypted' => null])->save(); // an older PIN that was never stored readable
    $staff = userWithRole('waiter');
    $staff->forceFill(['pin_hash' => Hash::make('135790'), 'pin_must_change' => true])->save();

    $res = $this->actingAs($staff)->put('/pin/change', ['pin' => '482913', 'pin_confirmation' => '482913']);
    $res->assertSessionHasErrors('pin');
    expect(session('errors')->first('pin'))->not->toContain('staf lain')->and($staff->fresh()->pin_must_change)->toBeTrue();

    // an older PIN that cannot be read back is still protected
    $this->actingAs($staff)->put('/pin/change', ['pin' => '357159', 'pin_confirmation' => '357159'])->assertSessionHasErrors('pin');
});

it('asks for the current PIN on a voluntary change and slows down wrong guesses', function () {
    $staff = userWithRole('waiter');
    $staff->forceFill(['pin_hash' => Hash::make('135790'), 'pin_must_change' => false])->save();
    RateLimiter::clear("pin-change:{$staff->id}");

    $this->actingAs($staff)->put('/pin/change', ['pin' => '246802', 'pin_confirmation' => '246802'])->assertSessionHasErrors('current_pin');
    $this->actingAs($staff)->put('/pin/change', ['current_pin' => '000001', 'pin' => '246802', 'pin_confirmation' => '246802'])->assertSessionHasErrors('current_pin');
    $this->actingAs($staff)->put('/pin/change', ['current_pin' => '135790', 'pin' => '135790', 'pin_confirmation' => '135790'])->assertSessionHasErrors('pin');
    $this->actingAs($staff)->put('/pin/change', ['current_pin' => '135790', 'pin' => '246802', 'pin_confirmation' => '246802'])->assertSessionHasNoErrors();
    expect(Hash::check('246802', $staff->fresh()->pin_hash))->toBeTrue();

    foreach (range(1, 5) as $i) {
        $this->actingAs($staff->fresh())->put('/pin/change', ['current_pin' => '111112', 'pin' => '864209', 'pin_confirmation' => '864209']);
    }
    $this->actingAs($staff->fresh())->put('/pin/change', ['current_pin' => '246802', 'pin' => '864209', 'pin_confirmation' => '864209'])->assertSessionHasErrors('pin');
});

it('makes a PIN set by a manager temporary again', function () {
    $owner = userWithRole('owner');
    $staff = userWithRole('waiter');
    $staff->forceFill(['pin_hash' => Hash::make('135790'), 'pin_must_change' => false])->save();

    $this->actingAs($owner)->post("/admin/users/{$staff->id}/pin", ['pin' => '975310'])->assertSessionHasNoErrors();
    expect($staff->fresh()->pin_must_change)->toBeTrue();
});

it('keeps a full name next to the display name and uses it on the attendance report', function () {
    addStaff('budi', ['full_name' => '  Budi Santoso  '])->assertSessionHasNoErrors();
    $budi = User::query()->where('username', 'budi')->firstOrFail();
    expect($budi->name)->toBe('Budi')->and($budi->full_name)->toBe('Budi Santoso');

    $this->actingAs(userWithRole('owner'))->put("/admin/users/{$budi->id}", ['name' => 'Budi', 'full_name' => '', 'username' => 'budi', 'role' => 'waiter'])->assertSessionHasNoErrors();
    expect($budi->fresh()->full_name)->toBeNull();
});

it('keeps a self-chosen PIN readable for people who may view staff PINs', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Dina', 'username' => 'dina', 'role' => 'cashier'])->assertSessionDoesntHaveErrors();
    $dina = User::query()->where('username', 'dina')->firstOrFail();

    $this->actingAs($dina)->put('/pin/change', ['pin' => '531864', 'pin_confirmation' => '531864'])->assertSessionHasNoErrors();

    expect($this->actingAs($owner)->getJson('/admin/users/pins')->assertOk()->json((string) $dina->id))->toBe('531864');
    $this->actingAs(userWithRole('cashier'))->getJson('/admin/users/pins')->assertForbidden();
});

it('keeps a job title apart from the role, and reports show the title, falling back to the role name', function () {
    addStaff('budi', ['job_title' => '  Barista  '])->assertSessionHasNoErrors();
    $budi = User::query()->where('username', 'budi')->firstOrFail();
    expect($budi->job_title)->toBe('Barista')->and($budi->jobTitle())->toBe('Barista');

    // a new permission through the role never changes the title; clearing it falls back to the role's name
    $this->actingAs(userWithRole('owner'))->put("/admin/users/{$budi->id}", ['name' => 'Budi', 'job_title' => '', 'username' => 'budi', 'role' => 'cashier'])->assertSessionHasNoErrors();
    expect($budi->fresh()->job_title)->toBeNull()->and($budi->fresh()->jobTitle())->toBe(PermissionCatalog::roleLabel('cashier'));
});

it('picks the job title from a list that follows renames and keeps used titles', function () {
    $owner = userWithRole('owner');
    addStaff('budi', ['job_title' => 'Tukang parkir'])->assertSessionHasErrors('job_title');
    addStaff('budi', ['job_title' => 'Barista'])->assertSessionHasNoErrors();
    $bar = JobTitle::query()->where('name', 'Barista')->firstOrFail();

    $this->actingAs($owner)->post('/admin/job-titles', ['name' => 'barista'])->assertSessionHasErrors('name');
    $this->delete("/admin/job-titles/{$bar->id}")->assertSessionHas('error');
    $this->put("/admin/job-titles/{$bar->id}", ['name' => 'Barista Senior'])->assertSessionHasNoErrors();
    expect(User::query()->where('username', 'budi')->value('job_title'))->toBe('Barista Senior');
});
