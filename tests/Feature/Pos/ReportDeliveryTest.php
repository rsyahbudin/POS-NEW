<?php

use App\Domain\Accounting\Models\Account;
use App\Domain\Expense\Models\Expense;
use App\Domain\Expense\Models\ExpenseCategory;
use App\Domain\Notification\DailyReportSender;
use App\Domain\Notification\Jobs\DeliverMessageJob;
use App\Domain\Notification\Notifier;
use App\Domain\Notification\ReportDelivery;
use App\Domain\Ordering\Actions\VoidItemAction;
use App\Domain\Ordering\Actions\VoidOrderAction;
use App\Domain\Reporting\SalesReports;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\Actions\AddCashMovementAction;
use App\Domain\Shift\Actions\CloseShiftAction;
use App\Domain\Shift\Models\Shift;
use App\Domain\Shift\ZReport;
use App\Domain\Shift\ZReportSummary;
use App\Support\BusinessDate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

function telegramMessages(): int
{
    return Http::recorded(fn ($r) => str_contains($r->url(), 'sendMessage'))->count();
}

function setUpChannels(bool $telegram = true, bool $email = true, bool $wa = true): void
{
    if ($telegram) {
        setting('telegram.bot_token', 'T0KEN');
        setting('telegram.chat_id', '123');
    }
    if ($email) {
        setting('notify.email_to', 'owner@toko.test, manager@toko.test; salah-alamat');
    }
    if ($wa) {
        setting('whatsapp.token', 'WA-TOKEN');
        setting('whatsapp.targets', '0812-3456-7890, 6281200000000');
    }
}

it('knows which channels are filled in and cleans the recipients', function () {
    $d = app(ReportDelivery::class);
    expect($d->configured())->toBe([]);

    setUpChannels();
    expect($d->configured())->toBe(['telegram', 'email', 'whatsapp'])->and($d->emails())->toBe(['owner@toko.test', 'manager@toko.test'])
        ->and($d->whatsappTargets())->toBe(['6281234567890', '6281200000000']);
});

it('sends one message to every configured channel', function () {
    setUpChannels();
    Http::fake(['api.telegram.org/*' => Http::response(['ok' => true]), 'api.fonnte.com/*' => Http::response(['status' => true])]);
    Mail::fake();

    expect(app(ReportDelivery::class)->deliver('Laporan harian', 'Omzet Rp100.000'))->toBe(['telegram', 'email', 'whatsapp']);

    Http::assertSent(fn ($r) => str_contains($r->url(), 'botT0KEN/sendMessage') && str_contains($r['text'], 'Omzet Rp100.000'));
    Http::assertSent(fn ($r) => str_contains($r->url(), 'fonnte.com/send') && $r['target'] === '6281234567890,6281200000000' && str_contains($r['message'], 'Omzet Rp100.000') && $r->hasHeader('Authorization', 'WA-TOKEN'));
    Mail::assertSentCount(0); // raw mail is not a Mailable: check the message through the log transport below
});

it('delivers email through the mail transport to the cleaned recipients', function () {
    setUpChannels(false, true, false);
    config(['mail.default' => 'array']);

    app(ReportDelivery::class)->deliver('Laporan harian 21 Okt', 'Omzet Rp100.000');
    $sent = app('mailer')->getSymfonyTransport()->messages();

    expect($sent)->toHaveCount(1);
    $message = $sent[0]->getOriginalMessage();
    expect($message->getFrom()[0]->getName())->toBe(Outlet::query()->value('name'));
    expect($message->getSubject())->toBe('Laporan harian 21 Okt')->and(collect($message->getTo())->map->getAddress()->all())->toBe(['owner@toko.test', 'manager@toko.test']);
});

it('only uses the channels that are filled in', function () {
    setUpChannels(true, false, false);
    Queue::fake();
    expect(app(ReportDelivery::class)->deliver('x', 'y'))->toBe(['telegram']);
    Queue::assertPushed(DeliverMessageJob::class, 1);
    expect(app(ReportDelivery::class)->deliver('x', 'y', ['email']))->toBe([]);
});

it('reports a gateway refusal so the job retries instead of pretending success', function () {
    setUpChannels(false, false, true);
    Http::fake(['api.fonnte.com/*' => Http::response(['status' => false, 'reason' => 'token invalid'])]);

    expect(fn () => (new DeliverMessageJob('whatsapp', 'Tes', 'isi'))->handle(app(SettingsRepository::class), app(ReportDelivery::class)))
        ->toThrow(RuntimeException::class, 'token invalid');
});

it('lets the owner test each channel from Settings and explains what is wrong', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->postJson('/admin/settings/test-notification', ['channel' => 'telegram'])->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'belum diisi'));

    setUpChannels();
    Http::fake(['api.telegram.org/*' => Http::response(['ok' => true]), 'api.fonnte.com/*' => Http::response(['status' => false, 'reason' => 'device disconnected'])]);
    $this->actingAs($owner)->postJson('/admin/settings/test-notification', ['channel' => 'telegram'])->assertOk()->assertJsonPath('message', fn ($m) => str_contains($m, 'Terkirim'));
    $this->actingAs($owner)->postJson('/admin/settings/test-notification', ['channel' => 'whatsapp'])->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'device disconnected'));
    $this->actingAs($owner)->postJson('/admin/settings/test-notification', ['channel' => 'sms'])->assertStatus(422);
    $this->actingAs(userWithRole('cashier'))->postJson('/admin/settings/test-notification', ['channel' => 'telegram'])->assertForbidden();
});

it('sends the daily report to all channels unless it is switched off', function () {
    setUpChannels(true, false, true);
    Http::fake(['*' => Http::response(['ok' => true, 'status' => true])]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    $this->actingAs($cashier)->post('/shift/close', ['counted_cash' => 44000, 'cash_left' => 0, 'close_key' => 'z1']);

    Http::assertSent(fn ($r) => str_contains($r->url(), 'sendMessage') && str_contains($r['text'], 'Laporan harian') && str_contains($r['text'], 'Rp44.000'));
    Http::assertSent(fn ($r) => str_contains($r->url(), 'fonnte.com'));
});

it('does not send the daily report when it is switched off', function () {
    setUpChannels(true, false, false);
    setting('report.send_daily', false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    $this->actingAs($cashier)->post('/shift/close', ['counted_cash' => 44000, 'cash_left' => 0, 'close_key' => 'z2']);

    Http::assertNothingSent();
});

it('sends nothing of its own when a shift closes: the shift recap travels with the daily report', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 100000);
    pay(placeOrder($cashier), $cashier);

    $this->actingAs($cashier)->post('/shift/close', ['counted_cash' => 140000, 'cash_left' => 0, 'close_key' => 'z3', 'difference_reason' => 'salah kembalian'])->assertSessionHasNoErrors();
    Http::assertNotSent(fn ($r) => isset($r['text']) && str_contains($r['text'], 'Laporan shift '));
});

it('forwards only important alerts, and only when asked to', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $outlet = (int) Outlet::query()->value('id');
    $n = app(Notifier::class);

    $n->notify($outlet, 'stock.low', 'Gula habis', 'Sisa 0 g', '/stock', 'danger', ['manage-inventory']);
    Http::assertNothingSent(); // switched off

    setting('notify.forward_alerts', true);
    $n->notify($outlet, 'stock.low', 'Susu hampir habis', 'Sisa 100 ml', '/stock', 'warning', ['manage-inventory']);
    $n->notify($outlet, 'count.approved', 'Hitungan disetujui', null, null, 'info', null, userWithRole('cashier')->id); // personal, info: stays in the bell
    $n->notify($outlet, 'order.x', 'Bukan peringatan', null, null, 'warning', ['manage-inventory']);
    expect(telegramMessages())->toBe(1);
    Http::assertSent(fn ($r) => str_contains($r['text'], 'Peringatan: Susu hampir habis') && str_contains($r['text'], 'Sisa 100 ml'));
});

it('shows the report of any day, lists its shifts, and sends it on request', function () {
    $manager = userWithRole('manager');
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    $d = BusinessDate::for();

    $this->actingAs($manager)->get("/admin/day-close?date={$d}")->assertOk()->assertInertia(fn ($p) => $p->component('admin/day-close')->where('date', $d)->where('preview.net', 44000)->has('shifts', 1)->where('shifts.0.user', $cashier->name)->where('channels', []));
    $this->actingAs($manager)->get('/admin/day-close?date=2020-01-01')->assertOk()->assertInertia(fn ($p) => $p->where('preview.orders', 0)->has('shifts', 0));

    $this->actingAs($manager)->post('/admin/day-close/send', ['date' => $d])->assertSessionHas('error'); // no channel yet
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $this->actingAs($manager)->post('/admin/day-close/send', ['date' => $d])->assertSessionHas('success');
    Http::assertSent(fn ($r) => isset($r['text']) && str_contains($r['text'], 'Net Sales: Rp44.000'));
    $this->actingAs($cashier)->post('/admin/day-close/send', ['date' => $d])->assertForbidden();
});

it('emails the daily report as a short note with the designed report attached as PDF', function () {
    $this->travelTo(now()->next('Tuesday')->setTime(12, 0));
    setUpChannels(false, true, false);
    config(['mail.default' => 'array']);
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    $date = BusinessDate::for();
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));
    $delivery = app(ReportDelivery::class);

    $delivery->deliver('Laporan harian', $delivery->dailyTextFor($date, $summary, $date), null, $delivery->dailyHtml($date, $summary));
    $message = app('mailer')->getSymfonyTransport()->messages()[0]->getOriginalMessage();

    expect($message->getHtmlBody())->toContain('Net Sales')->toContain('Rp44.000')->toContain('PDF terlampir')->not->toContain('Menu terlaris')->not->toContain('<table')
        ->and($message->getTextBody())->toContain('Net Sales')->toContain('Total diterima')->toContain('Penjualan per jam:')->toContain('1 order');

    // the designed report (charts and all) is what the PDF is made from
    $full = view('emails.daily-report', $delivery->dailyData($date, $summary))->render();
    expect($full)->toContain('Menu terlaris')->toContain('Penjualan per jam')->toContain('7 hari terakhir')->toContain('hari ini')->not->toContain('Hr 1')->toContain('Dilayani oleh');
});

it('sends the daily report as soon as the last shift closes, once, and again only when the numbers change', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    $this->actingAs($cashier)->post('/shift/close', ['counted_cash' => 44000, 'cash_left' => 0, 'close_key' => 'l1'])->assertRedirect();

    Http::assertSent(fn ($r) => str_contains($r->url(), 'sendMessage') && str_contains($r['text'], 'Laporan harian') && str_contains($r['text'], 'Rp44.000'));
    expect(telegramMessages())->toBe(1);

    // sending the same day again adds nothing: same numbers
    app(DailyReportSender::class)->send(BusinessDate::for());
    expect(telegramMessages())->toBe(1);
});

it('sends an updated report when the shift is reopened and sells more', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    app(CloseShiftAction::class)->handle($shift, $cashier, 44000, 0, null, null, 'l2');
    expect(telegramMessages())->toBe(1);

    $this->actingAs($cashier)->post("/shift/{$shift->id}/reopen")->assertSessionHas('success');
    pay(placeOrder($cashier), $cashier);
    app(CloseShiftAction::class)->handle($shift->fresh(), $cashier, 88000, 0, null, null, 'l3');

    expect(telegramMessages())->toBe(2);
    Http::assertSent(fn ($r) => str_contains($r->url(), 'sendMessage') && str_contains($r['text'], '(diperbarui)') && str_contains($r['text'], 'Rp88.000'));
});

it('shows two staff lists in the report only when more than one person worked', function () {
    setUpChannels(false, true, false);
    config(['mail.default' => 'array']);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 0);
    pay(placeOrder(userWithRole('waiter')), $cashier);                // the waiter wrote it, the cashier took the money
    $date = BusinessDate::for();
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));
    $delivery = app(ReportDelivery::class);

    $html = view('emails.daily-report', $delivery->dailyData($date, $summary))->render();

    expect($html)->toContain('Order dicatat oleh')->toContain('Pembayaran diterima oleh')->not->toContain('Dilayani oleh')
        ->and(app(SalesReports::class)->by('receiver', $date, $date)->first()->label)->toBe($cashier->name);
});

it('leaves cash spending out of the daily email', function () {
    setUpChannels(false, true, false);
    config(['mail.default' => 'array']);
    $manager = userWithRole('manager');
    $shift = openShiftFor($manager, 0);
    pay(placeOrder($manager), $manager);
    app(AddCashMovementAction::class)->handle($shift, $manager, 'out', 15000, 'beli es batu', Account::query()->where('code', '5-5000')->value('id'));
    $category = ExpenseCategory::query()->firstOrFail();
    Expense::query()->create([
        'outlet_id' => $shift->outlet_id, 'date' => BusinessDate::for(), 'category_id' => $category->id, 'amount' => 30000, 'source_account_id' => Account::query()->where('type', 'asset')->value('id'),
        'note' => 'gas', 'created_by' => $manager->id,
    ]);
    $date = BusinessDate::for();
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));
    $delivery = app(ReportDelivery::class);

    expect($delivery->expenses($date)['total'])->toBe(45000);
    $delivery->deliver('Laporan harian', $delivery->dailyTextFor($date, $summary, $date), null, $delivery->dailyHtml($date, $summary), $delivery->dailyPdfFile($date, $summary));
    $message = app('mailer')->getSymfonyTransport()->messages()[0]->getOriginalMessage();

    $full = view('emails.daily-report', $delivery->dailyData($date, $summary))->render();
    expect($message->getHtmlBody())->not->toContain('Pengeluaran kas')
        ->and($full)->not->toContain('Pengeluaran kas')->not->toContain('beli es batu')->toContain('Order dihitung pada jam')
        ->and($message->getTextBody())->not->toContain('Pengeluaran kas')
        ->and(collect($message->getAttachments())->map->getFilename()->all())->toBe(['laporan-harian-'.$date.'.pdf']);
});

it('sends the daily PDF to Telegram as a file', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 0);
    pay(placeOrder($cashier), $cashier);
    app(CloseShiftAction::class)->handle($shift, $cashier, 44000, 0, null, null, 'tg1');

    Http::assertSent(fn ($r) => str_contains($r->url(), 'sendMessage'));
    Http::assertSent(fn ($r) => str_contains($r->url(), 'sendDocument'));
});

it('lists every shift of the day in the daily report', function () {
    setUpChannels(true, false, false);
    Http::fake(['*' => Http::response(['ok' => true])]);
    $cashier = userWithRole('cashier');
    openShiftFor($cashier, 100000);
    pay(placeOrder($cashier), $cashier);

    $this->actingAs($cashier)->post('/shift/close', ['counted_cash' => 144000, 'cash_left' => 0, 'close_key' => 'z9'])->assertSessionHasNoErrors();

    Http::assertSent(fn ($r) => isset($r['text']) && str_contains($r['text'], 'Laporan harian') && str_contains($r['text'], 'Shift:') && str_contains($r['text'], $cashier->name));
});

it('puts a recap of every closed shift in the daily report note and email body', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 100000);
    pay(placeOrder());
    app(CloseShiftAction::class)->handle($shift, $cashier, 140000, 0, null, 'uang kembalian kurang');
    $date = BusinessDate::for();
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));
    $delivery = app(ReportDelivery::class);

    $rows = $delivery->shiftRows($date);
    expect($rows)->toHaveCount(1)->and($rows[0]['who'])->toBe($cashier->name)->and($rows[0]['total'])->toBe(44000)
        ->and($rows[0]['difference'])->toBe(-4000)->and($rows[0]['reason'])->toBe('uang kembalian kurang');

    expect($delivery->dailyHtml($date, $summary))->toContain('Rekap per shift')->toContain($cashier->name)->toContain('uang kembalian kurang');
    // the PDF names the single shift under the date without repeating the methods, and leaves the drawer count to the email body
    expect(view('emails.daily-report', $delivery->dailyData($date, $summary))->render())->toContain('Shift '.$cashier->name)->not->toContain('Rekap per shift')->not->toContain('Total penjualan')->toContain($cashier->name)
        ->not->toContain('uang kembalian kurang')->not->toContain('Kas dihitung')->not->toContain('Selisih kas');
});

it('lists cancelled orders, voided items and the cash that moved in the daily PDF', function () {
    openShiftFor($cashier = userWithRole('cashier'), 0);
    pay(placeOrder($cashier), $cashier);
    $kept = placeOrder($cashier);
    app(VoidItemAction::class)->handle($kept->items->first()->fresh(), userWithRole('manager'), 'salah pesan');
    app(VoidOrderAction::class)->handle(placeOrder($cashier)->refresh(), userWithRole('manager'), 'tamu pulang');
    app(AddCashMovementAction::class)->handle(Shift::query()->latest('id')->firstOrFail(), $cashier, 'in', 20000, 'tambah receh', Account::query()->where('is_active', true)->firstOrFail()->id);

    $delivery = app(ReportDelivery::class);
    $date = BusinessDate::for();
    $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));
    $html = view('emails.daily-report', $delivery->dailyData($date, $summary))->render();

    expect($html)->toContain('Order dibatalkan')->toContain('tamu pulang')->toContain('Item dibatalkan')->toContain('salah pesan')
        ->toContain('Kas masuk ke laci')->toContain('tambah receh')
        ->and($delivery->dailyPdf($date, $summary))->toStartWith('%PDF');
    if ($out = getenv('PDF_OUT')) {
        file_put_contents($out, $delivery->dailyPdf($date, $summary));
    }
});

it('compares the week with the one before, on a Sunday only', function () {
    $this->travelTo(now()->next('Sunday')->setTime(12, 0));
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    $delivery = app(ReportDelivery::class);
    $render = function (string $date) use ($delivery) {
        $summary = ZReportSummary::fromArray(app(ZReport::class)->build($date));

        return view('emails.daily-report', $delivery->dailyData($date, $summary))->render()
            .$delivery->dailyHtml($date, $summary).$delivery->dailyTextFor('x', $summary, $date);
    };

    expect($render(BusinessDate::for()))->toContain('Perbandingan mingguan')->toContain('Minggu lalu')->not->toContain('7 hari terakhir')->not->toContain('Komplimen:')
        ->and($render(now()->subDay()->toDateString()))->not->toContain('Perbandingan mingguan')->toContain('7 hari terakhir');
});

it('compares the month on its last day and the year on 31 December', function () {
    $this->travelTo(now()->endOfYear()->setTime(12, 0));
    openShiftFor(userWithRole('cashier'), 0);
    pay(placeOrder());
    $delivery = app(ReportDelivery::class);
    $date = BusinessDate::for();
    $data = $delivery->dailyData($date, ZReportSummary::fromArray(app(ZReport::class)->build($date)));
    $byTitle = collect($data['comparisons'])->keyBy('title');

    expect($byTitle['Perbandingan bulanan']['parts'][3]['now'])->toBe(44000)
        ->and($byTitle['Perbandingan tahunan']['parts'][11]['now'])->toBe(44000)
        ->and($byTitle['Perbandingan tahunan']['rows'][0])->toMatchArray(['now' => 44000, 'previous' => 0, 'change' => null])
        ->and(view('emails.daily-report', $data)->render())->toContain('Perbandingan bulanan')->toContain('Perbandingan tahunan');

    $ordinary = now()->setDate((int) now()->year, 12, 15)->toDateString();
    $titles = array_column($delivery->dailyData($ordinary, ZReportSummary::fromArray(null))['comparisons'], 'title');
    expect($titles)->not->toContain('Perbandingan bulanan')->not->toContain('Perbandingan tahunan');
});

it('names the category of a drawer cost once', function () {
    $cashier = userWithRole('cashier');
    $shift = openShiftFor($cashier, 100000);
    $category = ExpenseCategory::query()->where('allow_drawer', true)->firstOrFail();
    $action = app(AddCashMovementAction::class);
    $action->handle($shift, $cashier, 'out', 20000, 'Gas', null, $category->id);
    $action->handle($shift, $cashier, 'out', 5000, '', null, $category->id);

    expect(array_column(app(ReportDelivery::class)->expenses(BusinessDate::for())['items'], 'label'))
        ->toEqualCanonicalizing(["{$category->name} · Gas", $category->name]);
});
