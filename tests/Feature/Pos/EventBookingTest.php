<?php

use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Booking\Models\EventBooking;
use App\Domain\Booking\Models\EventCategory;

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
    $this->get('/acara')->assertInertia(fn ($p) => $p->component('staffing/events')->has('rows', 1)->where('rows.0.value', 3000000));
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
    $this->get('/acara')->assertForbidden();
    $this->post('/acara', eventData())->assertForbidden();
});

it('keeps the event categories and leaves events in place when one is removed', function () {
    $this->actingAs(userWithRole('manager'))->post('/acara-kategori', ['name' => 'Reuni'])->assertSessionHasNoErrors();
    $category = EventCategory::query()->where('name', 'Reuni')->firstOrFail();
    $this->post('/acara', eventData(['event_category_id' => $category->id]))->assertSessionHasNoErrors();

    $this->put("/acara-kategori/{$category->id}", ['name' => 'Reuni sekolah'])->assertSessionHasNoErrors();
    $this->get('/acara')->assertInertia(fn ($p) => $p->where('rows.0.category', 'Reuni sekolah'));
    $this->get('/acara/export')->assertOk()->assertDownload();
    $this->post('/acara-kategori', ['name' => 'Reuni sekolah'])->assertSessionHasErrors('name');
    $this->delete("/acara-kategori/{$category->id}")->assertSessionHasNoErrors();
    expect(EventBooking::query()->firstOrFail()->event_category_id)->toBeNull();

    $this->actingAs(userWithRole('waiter'))->post('/acara-kategori', ['name' => 'X'])->assertForbidden();
});
