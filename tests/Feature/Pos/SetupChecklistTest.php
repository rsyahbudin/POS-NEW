<?php

it('shows the setup guide to the owner until it is hidden', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->get('/dashboard')->assertInertia(fn ($p) => $p->has('setup.steps', 8)->where('setup.total', 8));

    $this->actingAs($owner)->post('/dashboard/dismiss-setup')->assertRedirect();
    $this->actingAs($owner)->get('/dashboard')->assertInertia(fn ($p) => $p->where('setup', null));
});

it('keeps the setup guide away from staff who cannot change settings', function () {
    $this->actingAs(userWithRole('cashier'))->post('/dashboard/dismiss-setup')->assertForbidden();
});
