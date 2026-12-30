<?php

use App\Domain\Notification\ReportDelivery;
use App\Domain\Settings\OutletContext;
use App\Domain\Shift\Models\ShiftNote;
use App\Domain\Shift\ZReport;
use App\Domain\Shift\ZReportSummary;

it('keeps one evaluation per person, offers the previous one and puts it in the email body', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/shift/open', ['opening_cash' => 0])->assertSessionHasNoErrors();
    $outlet = app(OutletContext::class)->id();
    // a row from when notes were kept per station
    ShiftNote::create(['outlet_id' => $outlet, 'business_date' => now()->subDays(3)->toDateString(), 'station' => 'bar', 'body' => 'Susu menipis']);

    $this->postJson('/shift/notes', ['body' => 'Gas habis'])->assertOk();
    $kitchen = userWithRole('kitchen');
    $this->actingAs($kitchen)->postJson('/shift/notes', ['body' => 'Freezer bocor'])->assertOk();

    $notes = $this->actingAs($owner)->get('/shift')->viewData('page')['props']['notes'];
    expect($notes['body'])->toBe('Gas habis')->and($notes['others'])->toBe([['by' => $kitchen->name, 'body' => 'Freezer bocor']])
        ->and($notes['previous']['body'])->toBe('Susu menipis');

    $today = ShiftNote::query()->where('station', ShiftNote::keyFor($owner->id))->firstOrFail()->business_date->toDateString();
    $report = app(ReportDelivery::class);
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($today));
    expect(view('emails.daily-report', $report->dailyData($today, $summary))->render())->not->toContain('Eval hari ini')->not->toContain('Gas habis');
    expect($report->dailyHtml($today, $summary))->toContain('Eval hari ini')->toContain('Gas habis')->toContain('Freezer bocor')
        ->and($report->dailyTextFor('x', $summary, $today))->toContain("Gas habis ({$owner->name})");

    $this->postJson('/shift/notes', ['body' => ''])->assertOk();
    expect(ShiftNote::query()->where('station', ShiftNote::keyFor($owner->id))->exists())->toBeFalse();
});
