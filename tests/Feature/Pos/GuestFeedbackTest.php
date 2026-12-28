<?php

use App\Domain\Floor\Models\GuestFeedback;
use App\Domain\Floor\Models\Table;
use App\Domain\Notification\ReportDelivery;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\ZReport;
use App\Domain\Shift\ZReportSummary;
use App\Support\BusinessDate;

it('keeps guest feedback only while the form is switched on', function () {
    $table = Table::query()->first();
    $url = "/m/{$table->qr_token}/feedback";

    $this->postJson($url, ['rating' => 4])->assertNotFound();

    app(SettingsRepository::class)->set('qr.feedback', true);
    $this->postJson($url, ['rating' => 5])->assertStatus(422);
    $this->postJson($url, ['rating' => 1, 'message' => 'Sambal kurang', 'name' => 'Budi'])->assertOk();

    expect(GuestFeedback::query()->sole())
        ->rating->toBe(1)
        ->table_id->toBe($table->id)
        ->business_date->toDateString()->toBe(BusinessDate::for());

    $date = BusinessDate::for();
    $delivery = app(ReportDelivery::class);
    $html = $delivery->dailyHtml($date, ZReportSummary::fromArray(app(ZReport::class)->build($date)));
    expect($html)->toContain('Sambal kurang')->toContain('Meja '.$table->name);
});

it('shows the feedback page only with the permission', function () {
    $this->actingAs(userWithRole('manager'))->get('/admin/feedback')->assertOk();
    $this->actingAs(userWithRole('waiter'))->get('/admin/feedback')->assertForbidden();
});
