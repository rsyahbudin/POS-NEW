<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Spatie\Activitylog\Models\Activity;

it('shows the setup guide to the owner until it is hidden', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->get('/dashboard')->assertInertia(fn ($p) => $p->has('setup.steps', 8)->where('setup.total', 8));

    $this->actingAs($owner)->post('/dashboard/dismiss-setup')->assertRedirect();
    $this->actingAs($owner)->get('/dashboard')->assertInertia(fn ($p) => $p->where('setup', null));
});

it('keeps the setup guide away from staff who cannot change settings', function () {
    $this->actingAs(userWithRole('cashier'))->post('/dashboard/dismiss-setup')->assertForbidden();
});

it('lets a PIN-login role be created without a password but still demands one otherwise', function () {
    $owner = userWithRole('owner');

    // a role that signs in with a PIN needs no password: without a typed PIN it gets a temporary one
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Dina', 'username' => 'dina', 'role' => 'cashier'])->assertSessionDoesntHaveErrors();
    expect(User::query()->where('username', 'dina')->firstOrFail()->pin_must_change)->toBeTrue();
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Rani', 'username' => 'rani', 'role' => 'cashier', 'pin' => '482913'])->assertSessionDoesntHaveErrors();
    expect(User::query()->where('username', 'rani')->exists())->toBeTrue();

    // a role that signs in with username and password still needs a password
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Joko', 'username' => 'joko', 'role' => 'manager'])->assertSessionHasErrors('password');
});

it('lets only a permitted user read staff PINs, audits it, and only for PINs saved readable', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Eko', 'username' => 'eko', 'role' => 'cashier', 'pin' => '135790'])->assertSessionDoesntHaveErrors();
    $eko = User::query()->where('username', 'eko')->firstOrFail();
    $old = userWithRole('waiter');
    $old->forceFill(['pin_hash' => Hash::make('246802'), 'pin_encrypted' => null])->save();

    $this->actingAs($owner)->getJson('/admin/users/pins')->assertOk()->assertJson([$eko->id => '135790', $old->id => null]);
    expect(Activity::query()->where('event', 'user.pins_viewed')->exists())->toBeTrue();

    $this->actingAs(userWithRole('manager'))->getJson('/admin/users/pins')->assertForbidden();
});
