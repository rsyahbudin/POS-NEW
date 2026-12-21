<?php

use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Pricing\Models\DiscountPreset;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Settings\OutletContext;
use App\Support\Branding;
use Illuminate\Support\Facades\Cache;

it('keeps the outlet and branding in the cache and refreshes them when the outlet changes', function () {
    $outlet = userWithRole('owner')->outlet ?? Outlet::query()->orderBy('id')->firstOrFail();

    expect(Branding::profile()['name'])->toBe($outlet->name)
        ->and(Cache::has('branding.profile'))->toBeTrue()
        ->and(app(OutletContext::class)->get()->id)->toBe($outlet->id)
        ->and(Cache::has(Outlet::CACHE_PRIMARY))->toBeTrue();

    $outlet->update(['name' => 'Teras Baru']);

    expect(Cache::has('branding.profile'))->toBeFalse()->and(Cache::has(Outlet::CACHE_PRIMARY))->toBeFalse();
    app(OutletContext::class)->forget();
    expect(Branding::profile()['name'])->toBe('Teras Baru')->and(app(OutletContext::class)->get()->name)->toBe('Teras Baru');
});

it('drops the cashier lists of payment methods and discounts when a row changes', function () {
    $outlet = Outlet::query()->orderBy('id')->firstOrFail();
    Cache::put(PaymentMethod::cacheKey($outlet->id), ['stale'], 600);
    Cache::put(DiscountPreset::cacheKey($outlet->id), ['stale'], 600);

    PaymentMethod::query()->where('outlet_id', $outlet->id)->firstOrFail()->update(['sort' => 99]);
    expect(Cache::has(PaymentMethod::cacheKey($outlet->id)))->toBeFalse();

    DiscountPreset::create(['outlet_id' => $outlet->id, 'name' => 'Promo tes', 'type' => 'percent', 'value' => 10, 'sort' => 1]);
    expect(Cache::has(DiscountPreset::cacheKey($outlet->id)))->toBeFalse();
});

it('reports how long the server took to a signed-in person, and to nobody else', function () {
    $this->actingAs(userWithRole('owner'))->get('/dashboard')->assertHeader('Server-Timing');
    auth()->logout();
    expect($this->get('/login')->headers->has('Server-Timing'))->toBeFalse();
});
