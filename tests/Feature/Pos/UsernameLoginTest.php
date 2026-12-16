<?php

use App\Models\User;
use Database\Seeders\DatabaseSeeder;

beforeEach(fn () => $this->seed(DatabaseSeeder::class));

it('lets an office account sign in with its username and rejects the email', function () {
    $this->post('/login', ['username' => 'manager', 'password' => 'password'])->assertRedirect('/');
    $this->assertAuthenticated();
    $this->get('/')->assertRedirect('/dashboard');

    $this->post('/logout');

    $this->post('/login', ['username' => 'manager@pos.test', 'password' => 'password'])->assertSessionHasErrors('username');
    $this->assertGuest();
});

it('creates a backoffice user without an email and keeps the username unique', function () {
    $owner = userWithRole('owner');

    $this->actingAs($owner)->post('/admin/users', [
        'name' => 'Kasir Pagi', 'username' => 'Kasir.Pagi', 'email' => '', 'password' => 'password1', 'role' => 'manager',
    ])->assertSessionHasNoErrors();

    $user = User::query()->where('username', 'kasir.pagi')->firstOrFail();
    expect($user->email)->toBeNull();

    $this->post('/logout');
    $this->post('/login', ['username' => 'kasir.pagi', 'password' => 'password1'])->assertRedirect('/');
    $this->assertAuthenticatedAs($user);

    $this->post('/logout');

    $this->actingAs($owner)->post('/admin/users', [
        'name' => 'Lain', 'username' => 'kasir.pagi', 'password' => 'password1', 'role' => 'manager',
    ])->assertSessionHasErrors('username');
});

it('still sends a password reset when the account has an email', function () {
    $this->post('/forgot-password', ['email' => 'manager@pos.test'])->assertSessionHasNoErrors();
});
