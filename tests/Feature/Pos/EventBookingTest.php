<?php

use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Booking\Models\EventBooking;
use App\Domain\Booking\Models\EventCategory;
use App\Domain\Catalog\Models\Product;
use App\Domain\Ordering\Models\Order;
use App\Domain\Printing\Models\Printer;
use App\Domain\Printing\Models\PrintJob;
use App\Http\Presenters\MenuPresenter;

function eventData(array $extra = []): array
{
    return $extra + [
        'title' => 'Arisan RT', 'name' => 'Bu Sari', 'phone' => '081234567890', 'date' => now()->toDateString(), 'time' => '12:00', 'pax' => 40,
        'place' => 'Pendopo', 'value' => 3000000, 'billing' => 'dp', 'invoice_no' => 'INV-7', 'note' => 'Prasmanan',
    ];
}

it('records an event without touching the till and lists it with the month recap', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/acara', eventData())->assertSessionHasNoErrors();
    $event = EventBooking::query()->firstOrFail();

    expect($event->code)->toStartWith('AC-')->and($event->phone)->toBe('6281234567890')->and(JournalEntry::query()->count())->toBe(0);
    $this->get('/bookings')->assertInertia(fn ($p) => $p->component('staffing/booking-hub')->has('events', 1)->where('events.0.value', 3000000));
    $this->get('/acara/export')->assertOk()->assertDownload();

    $this->put("/acara/{$event->id}", eventData(['billing' => 'paid', 'phone' => null]))->assertSessionHasNoErrors();
    expect($event->fresh()?->billing)->toBe('paid');
    $this->post("/acara/{$event->id}/cancel")->assertSessionHasNoErrors();
    expect($event->fresh()?->cancelled_at)->not->toBeNull();
});

it('shows the event of the day to the floor without its value, and keeps the recap from them', function () {
    $this->actingAs(userWithRole('manager'))->post('/acara', eventData())->assertSessionHasNoErrors();

    $waiter = userWithRole('waiter');
    $this->actingAs($waiter)->get('/booking-list?type=dinein')->assertInertia(fn ($p) => $p->has('events', 1)->where('events.0.title', 'Arisan RT')->missing('events.0.value')
        ->where('days.0.pax', 40));
    $this->get('/bookings')->assertForbidden();
    $this->post('/acara', eventData())->assertForbidden();
});

it('keeps the event categories and leaves events in place when one is removed', function () {
    $this->actingAs(userWithRole('manager'))->post('/acara-kategori', ['name' => 'Reuni'])->assertSessionHasNoErrors();
    $category = EventCategory::query()->where('name', 'Reuni')->firstOrFail();
    $this->post('/acara', eventData(['event_category_id' => $category->id]))->assertSessionHasNoErrors();

    $this->put("/acara-kategori/{$category->id}", ['name' => 'Reuni sekolah'])->assertSessionHasNoErrors();
    $this->get('/bookings')->assertInertia(fn ($p) => $p->where('events.0.category', 'Reuni sekolah'));
    $this->get('/acara/export')->assertOk()->assertDownload();
    $this->post('/acara-kategori', ['name' => 'Reuni sekolah'])->assertSessionHasErrors('name');
    $this->delete("/acara-kategori/{$category->id}")->assertSessionHasNoErrors();
    expect(EventBooking::query()->firstOrFail()->event_category_id)->toBeNull();

    $this->actingAs(userWithRole('waiter'))->post('/acara-kategori', ['name' => 'X'])->assertForbidden();
});

it('keeps a booking-only package off the till menu and prints an invoiced event to the kitchen', function () {
    $product = Product::query()->where('is_bundle', false)->whereDoesntHave('variants')->whereDoesntHave('modifierGroups')->firstOrFail();
    $product->category->update(['booking_only' => true]);
    Printer::create(['outlet_id' => $product->outlet_id, 'name' => 'Dapur', 'kind' => 'ticket', 'paper_width' => 58, 'copies' => 1]);
    $manager = userWithRole('manager');
    $names = fn (array $menu) => collect($menu)->flatMap(fn ($c) => $c['products'])->pluck('name')->all();
    expect($names(MenuPresenter::categories($product->outlet_id)))->not->toContain($product->name)
        ->and($names(MenuPresenter::categories($product->outlet_id, true)))->not->toContain($product->name)
        ->and($names(MenuPresenter::categories($product->outlet_id, withBookingOnly: true)))->toContain($product->name);

    $this->actingAs($manager)->post('/acara', eventData(['value' => null, 'items' => [['product_id' => $product->id, 'qty' => 30]]]))->assertSessionHasNoErrors();
    $event = EventBooking::query()->firstOrFail();
    expect($event->total)->toBeGreaterThan(0)->and($event->lines)->toHaveCount(1);
    $this->get('/bookings')->assertInertia(fn ($p) => $p->where('events.0.value', $event->total)->where('events.0.lines.0.qty', 30));

    $this->actingAs(userWithRole('waiter'))->post("/acara/{$event->id}/print")->assertSessionHas('success');
    $job = PrintJob::query()->sole();
    expect($job->payload['type'])->toBe('ACARA')->and($job->payload['items'][0]['qty'])->toBe(30)
        ->and($event->fresh()?->printed_at)->not->toBeNull()->and(Order::query()->count())->toBe(0);
});

it('writes down an event paid at the till as a dine-in booking with its name and category', function () {
    $cashier = userWithRole('cashier');
    $category = EventCategory::query()->where('name', 'Arisan')->firstOrFail();
    $this->actingAs($cashier)->post('/dp', [
        'name' => 'Sari', 'phone' => '081234567890', 'date' => now()->toDateString(), 'pax' => 20,
        'title' => 'Arisan bulanan', 'event_category_id' => $category->id,
    ])->assertSessionHasNoErrors();

    $this->actingAs(userWithRole('manager'))->get('/bookings')->assertInertia(fn ($p) => $p->has('dineIn', 1)
        ->where('dineIn.0.category', 'Arisan')->where('dineIn.0.title', 'Arisan bulanan'));
});

it('lists every kind of booking on one page, each kind only for those who may manage it', function () {
    $manager = userWithRole('manager');
    $this->actingAs($manager)->post('/acara', eventData(['date' => now()->addDay()->toDateString()]))->assertSessionHasNoErrors();
    $this->post('/acara', eventData(['title' => 'Lewat', 'date' => now()->subMonth()->toDateString()]))->assertSessionHasNoErrors();

    $this->get('/bookings')->assertInertia(fn ($p) => $p->has('events', 1)->where('events.0.title', 'Arisan RT'));
    $this->get('/bookings?when='.now()->subMonth()->format('Y-m'))->assertInertia(fn ($p) => $p->has('events', 1)->where('events.0.title', 'Lewat'));
    $this->actingAs(userWithRole('cashier'))->get('/bookings')->assertInertia(fn ($p) => $p->has('events', 0)->has('ramadan', 0));
    $this->get('/dp')->assertRedirect('/bookings');
});

it('keeps a start and an optional end time on events and dine-in bookings', function () {
    $this->actingAs(userWithRole('manager'))->post('/acara', eventData(['end_time' => '15:00']))->assertSessionHasNoErrors();
    $this->post('/acara', eventData(['end_time' => '12:00']))->assertSessionHasErrors('end_time');
    $this->post('/dp', ['name' => 'Andi', 'phone' => '081200000000', 'date' => now()->toDateString(), 'pax' => 4, 'time' => '19:00'])->assertSessionHasNoErrors();

    $this->get('/bookings')->assertInertia(fn ($p) => $p->where('events.0.end_time', '15:00')->where('dineIn.0.time', '19:00')->where('dineIn.0.end_time', null));
});
