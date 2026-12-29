<?php

use App\Domain\Settings\ResetTransactionData;
use App\Domain\Settings\SettingsRepository;
use App\Models\User;
use Illuminate\Support\Facades\DB;

function seedTrainingData(): void
{
    $outlet = DB::table('outlets')->value('id');
    DB::table('customers')->insert(['outlet_id' => $outlet, 'name' => 'Uji', 'phone' => '0812000', 'created_at' => now(), 'updated_at' => now()]);
    DB::table('assets')->insert(['outlet_id' => $outlet, 'code' => 'AST-UJI', 'name' => 'Mesin uji', 'quantity' => 2, 'purchase_price' => 1000000, 'created_at' => now(), 'updated_at' => now()]);
    DB::table('ingredients')->insert(['outlet_id' => $outlet, 'name' => 'Gula uji', 'unit' => 'kg', 'stock' => 12, 'avg_cost' => 9000, 'created_at' => now(), 'updated_at' => now()]);
}

function resetPayload(array $over = []): array
{
    return $over + ['groups' => array_keys(ResetTransactionData::GROUPS), 'confirm' => ResetTransactionData::CONFIRM_PHRASE, 'password' => 'password', 'reset_stock' => true, 'lock' => true];
}

it('wipes training data but keeps setup, then locks itself', function () {
    $owner = userWithRole('owner');
    seedTrainingData();
    $users = User::query()->count();
    $products = DB::table('products')->count();

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload())->assertSessionDoesntHaveErrors();

    expect(DB::table('customers')->count())->toBe(0)
        ->and(DB::table('orders')->count())->toBe(0)
        ->and((float) DB::table('ingredients')->where('name', 'Gula uji')->value('stock'))->toBe(0.0)
        ->and(DB::table('assets')->where('code', 'AST-UJI')->value('quantity'))->toBe(2)
        ->and(User::query()->count())->toBe($users)
        ->and(DB::table('products')->count())->toBe($products)
        ->and(app(SettingsRepository::class)->get('security.reset_locked', false))->toBeTrue()
        ->and(DB::table('activity_log')->where('event', 'data.reset')->exists())->toBeTrue();

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload())->assertSessionHasErrors('confirm');
});

it('keeps stock when asked and refuses a wrong phrase or password', function () {
    $owner = userWithRole('owner');
    seedTrainingData();

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['confirm' => 'hapus']))->assertSessionHasErrors('confirm');
    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['password' => 'salah-total']))->assertSessionHasErrors('password');
    expect(DB::table('customers')->count())->toBe(1);

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['reset_stock' => false, 'lock' => false]))->assertSessionDoesntHaveErrors();
    expect((float) DB::table('ingredients')->where('name', 'Gula uji')->value('stock'))->toBe(12.0)
        ->and(app(SettingsRepository::class)->get('security.reset_locked', false))->toBeFalse();
});

it('is for the owner only', function () {
    $this->actingAs(userWithRole('manager'))->get('/admin/reset-data')->assertForbidden();
    $this->actingAs(userWithRole('manager'))->post('/admin/reset-data', resetPayload())->assertForbidden();
    $this->actingAs(userWithRole('owner'))->get('/admin/reset-data')->assertOk();
});

it('wipes only the chosen groups and pulls in the ones they depend on', function () {
    $owner = userWithRole('owner');
    seedTrainingData();
    DB::table('activity_log')->insert(['log_name' => 'audit', 'description' => 'x', 'event' => 'x', 'created_at' => now(), 'updated_at' => now()]);

    // Members need the sales gone too, but logs, stock and the rest stay.
    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['groups' => ['members'], 'lock' => false]))->assertSessionDoesntHaveErrors();

    expect(DB::table('customers')->count())->toBe(0)
        ->and(DB::table('activity_log')->where('description', 'x')->exists())->toBeTrue()
        ->and((float) DB::table('ingredients')->where('name', 'Gula uji')->value('stock'))->toBe(12.0)
        ->and(DB::table('assets')->where('code', 'AST-UJI')->exists())->toBeTrue();

    expect(app(ResetTransactionData::class)->expand(['shifts']))->toEqualCanonicalizing(['shifts', 'sales', 'expenses', 'purchasing', 'bookings']);
});

it('zeroes member points when sales are wiped but members are kept', function () {
    $owner = userWithRole('owner');
    seedTrainingData();
    DB::table('customers')->update(['points' => 40, 'visits' => 3, 'total_spent' => 90000]);

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['groups' => ['sales'], 'lock' => false]))->assertSessionDoesntHaveErrors();

    expect(DB::table('customers')->count())->toBe(1)
        ->and((int) DB::table('customers')->value('points'))->toBe(0)
        ->and((int) DB::table('customers')->value('visits'))->toBe(0);
});

it('rejects an empty or unknown selection', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['groups' => []]))->assertSessionHasErrors('groups');
    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['groups' => ['menu']]))->assertSessionHasErrors('groups.0');
});

it('can wipe every group on its own without hitting a foreign key', function (string $group) {
    $owner = userWithRole('owner');
    seedTrainingData();

    $this->actingAs($owner)->post('/admin/reset-data', resetPayload(['groups' => [$group], 'lock' => false]))->assertSessionDoesntHaveErrors();

    expect(DB::table('activity_log')->where('event', 'data.reset')->exists())->toBeTrue();
})->with(array_keys(ResetTransactionData::GROUPS));
