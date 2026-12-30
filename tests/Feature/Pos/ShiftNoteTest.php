<?php

use App\Domain\Notification\ReportDelivery;
use App\Domain\Settings\OutletContext;
use App\Domain\Shift\Models\ShiftNote;
use App\Domain\Shift\ZReport;
use App\Domain\Shift\ZReportSummary;

it('saves a note per station, offers the previous one and puts it in the email body', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/shift/open', ['opening_cash' => 0])->assertSessionHasNoErrors();
    $outlet = app(OutletContext::class)->id();
    ShiftNote::create(['outlet_id' => $outlet, 'business_date' => now()->subDays(3)->toDateString(), 'station' => 'bar', 'body' => 'Susu menipis']);

    $this->postJson('/shift/notes', ['station' => 'kitchen', 'body' => 'Gas habis'])->assertOk();
    $notes = collect($this->get('/shift')->viewData('page')['props']['notes'])->keyBy('station');
    expect($notes['kitchen']['body'])->toBe('Gas habis')->and($notes['bar']['previous']['body'])->toBe('Susu menipis');

    $today = ShiftNote::query()->where('station', 'kitchen')->firstOrFail()->business_date->toDateString();
    $report = app(ReportDelivery::class);
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($today));
    expect(view('emails.daily-report', $report->dailyData($today, $summary))->render())->not->toContain('Catatan station')->not->toContain('Gas habis');
    expect($report->dailyHtml($today, $summary))->toContain('Gas habis')
        ->and($report->dailyTextFor('x', $summary, $today))->toContain('Kitchen: Gas habis');

    $this->postJson('/shift/notes', ['station' => 'kitchen', 'body' => ''])->assertOk();
    expect(ShiftNote::query()->where('station', 'kitchen')->exists())->toBeFalse();
});
