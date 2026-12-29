<?php

namespace App\Domain\Notification;

use App\Domain\Expense\Models\Expense;
use App\Domain\Floor\Models\GuestFeedback;
use App\Domain\Member\MemberService;
use App\Domain\Notification\Jobs\DeliverMessageJob;
use App\Domain\Payment\Models\Payment;
use App\Domain\Reporting\SalesReports;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Settings\OutletContext;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\Models\CashMovement;
use App\Domain\Shift\Models\Shift;
use App\Domain\Shift\Models\ShiftNote;
use App\Domain\Shift\ShiftCash;
use App\Domain\Shift\ZReportSummary;
use App\Models\User;
use App\Support\Accent;
use App\Support\Money;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;

/**
 * Sends reports and important alerts to the owner's phone or inbox: Telegram, email and WhatsApp (through a
 * gateway). A channel is used when it is filled in under Pengaturan > Notifikasi.
 */
class ReportDelivery
{
    public const CHANNELS = ['telegram' => 'Telegram', 'email' => 'Email', 'whatsapp' => 'WhatsApp'];

    public function __construct(private SettingsRepository $settings) {}

    /** @return list<string> */
    public function emails(): array
    {
        return array_values(array_filter(array_map('trim', preg_split('/[,;\s]+/', (string) $this->settings->get('notify.email_to', '')) ?: []), fn ($e) => filter_var($e, FILTER_VALIDATE_EMAIL) !== false));
    }

    /** @return list<string> digits only, country code 62 */
    public function whatsappTargets(): array
    {
        return array_values(array_filter(array_map(function (string $n) {
            $d = preg_replace('/\D/', '', $n) ?? '';

            return str_starts_with($d, '0') ? '62'.substr($d, 1) : $d;
        }, preg_split('/[,;\s]+/', (string) $this->settings->get('whatsapp.targets', '')) ?: []), fn ($d) => strlen($d) >= 9));
    }

    /**
     * Channels that are filled in.
     *
     * @return list<string>
     */
    public function configured(): array
    {
        $out = [];
        if ($this->settings->get('telegram.bot_token') && $this->settings->get('telegram.chat_id')) {
            $out[] = 'telegram';
        }
        if ($this->emails() !== []) {
            $out[] = 'email';
        }
        if ($this->settings->get('whatsapp.token') && $this->whatsappTargets() !== []) {
            $out[] = 'whatsapp';
        }

        return $out;
    }

    /**
     * Queues the message on every configured channel (or only the given ones).
     *
     * @param  list<string>|null  $only
     * @param  string|null  $html  a designed version of the message, used by email (the plain text is its fallback)
     * @param  string|null  $pdfPath  a PDF of the report, attached to email and sent as a file on Telegram
     * @return list<string> channels used
     */
    public function deliver(string $subject, string $text, ?array $only = null, ?string $html = null, ?string $pdfPath = null): array
    {
        $channels = array_values(array_filter($this->configured(), fn ($c) => $only === null || in_array($c, $only, true)));
        foreach ($channels as $channel) {
            DeliverMessageJob::dispatch($channel, $subject, $text, $channel === 'email' ? $html : null, in_array($channel, ['email', 'telegram'], true) ? $pdfPath : null);
        }

        return $channels;
    }

    /** @return array<string, mixed> everything the daily report shows, shared by the email, the PDF and the text */
    public function dailyData(string $date, ZReportSummary $s): array
    {
        $sales = app(SalesReports::class);
        $day = CarbonImmutable::parse($date);
        $people = fn (string $dimension) => $sales->by($dimension, $date, $date)->map(fn ($r) => ['name' => $r->label, 'orders' => $r->orders, 'total' => $r->total])->values()->all();

        return [
            'outlet' => (string) Outlet::query()->find(app(OutletContext::class)->id())?->name,
            'dateLabel' => $day->translatedFormat('l, d F Y'),
            'reportDate' => $date,
            's' => $s,
            'average' => $s->orders > 0 ? intdiv($s->netSales, $s->orders) : 0,
            'compare' => $sales->dashboard($date),
            'top' => $sales->by('product', $date, $date)->map(fn ($r) => ['name' => $r->label, 'qty' => $r->orders, 'total' => $r->total])->values()->all(),
            'hours' => $this->hourly($sales->by('hour', $date, $date)),
            'week' => $this->week($sales, $day),
            'types' => $sales->by('type', $date, $date)->map(fn ($r) => ['name' => $r->display, 'orders' => $r->orders, 'total' => $r->total])->values()->all(),
            'recorders' => $people('cashier'),
            'receivers' => $people('receiver'),
            'expenses' => $this->expenses($date),
            'shifts' => $this->shiftRows($date),
            'notes' => ShiftNote::forDay((int) app(OutletContext::class)->id(), $date),
            'feedback' => GuestFeedback::query()->where('outlet_id', app(OutletContext::class)->id())->whereDate('business_date', $date)->with('table:id,name')->oldest('id')->get()->map(fn (GuestFeedback $f) => $f->present())->all(),
            'weekLabel' => $day->translatedFormat('l, d M'),
            'weekly' => $this->weekly($sales, $day),
            'accent' => ['blue' => '#2563eb', 'green' => '#059669', 'orange' => '#ea580c', 'violet' => '#7c3aed'][Accent::key()],
            'url' => url("/admin/reports/sales?from={$date}&to={$date}"),
        ] + app(DailyReportDetails::class)->for($date);
    }

    /** The email body: a short note with the headline numbers. The full designed report travels as the attached PDF. */
    public function dailyHtml(string $date, ZReportSummary $s): string
    {
        return view('emails.daily-report-brief', $this->dailyData($date, $s))->render();
    }

    /**
     * Cash that left the business that day: taken out of the drawer during a shift, and expenses booked for the date.
     *
     * @return array{items: list<array{date: string, source: string, label: string, by: string|null, amount: int}>, total: int}
     */
    public function expenses(string $date, ?string $to = null): array
    {
        $to ??= $date;
        $outletId = app(OutletContext::class)->id();
        $items = [];
        CashMovement::query()->where('direction', 'out')->whereDoesntHave('expense')->whereHas('shift', fn ($q) => $q->where('outlet_id', $outletId)->whereBetween('business_date', [$date, $to]))->with(['creator:id,name', 'shift:id,business_date'])->oldest()->get()
            ->each(function (CashMovement $m) use (&$items, $date) {
                $items[] = ['date' => $m->shift?->business_date?->toDateString() ?? $date, 'source' => 'Kas laci', 'label' => $m->reason, 'by' => $m->creator?->name, 'amount' => $m->amount];
            });
        Expense::query()->where('outlet_id', $outletId)->whereBetween('date', [$date, $to])->with(['category:id,name', 'creator:id,name'])->oldest('date')->oldest('id')->get()
            ->each(function (Expense $e) use (&$items) {
                $items[] = ['date' => CarbonImmutable::parse($e->date)->toDateString(), 'source' => $e->cash_movement_id ? 'Kas laci' : 'Pengeluaran', 'label' => trim($e->category->name.($e->note ? " · {$e->note}" : '')), 'by' => $e->creator?->name, 'amount' => $e->amount];
            });
        usort($items, fn ($x, $y) => $x['date'] <=> $y['date']);

        return ['items' => $items, 'total' => (int) array_sum(array_column($items, 'amount'))];
    }

    /** Writes the daily PDF to disk (the queued jobs read it from there) and returns its path. */
    public function dailyPdfFile(string $date, ZReportSummary $s): string
    {
        $name = 'daily-reports/laporan-harian-'.$date.'.pdf';
        Storage::disk('local')->put($name, $this->dailyPdf($date, $s));

        return Storage::disk('local')->path($name);
    }

    /** The same designed report as a PDF (attached to the email and sent as a file on Telegram). */
    public function dailyPdf(string $date, ZReportSummary $s): string
    {
        $html = view('emails.daily-report', $this->dailyData($date, $s))->render();

        return Pdf::loadHTML($html)->setPaper('a4', 'portrait')->setOption(['isRemoteEnabled' => false, 'defaultFont' => 'DejaVu Sans'])->output();
    }

    /**
     * Every hour from the first to the last sale, so quiet hours in between show as gaps in the chart.
     *
     * @param  Collection<int, \stdClass>  $rows
     * @return list<array{hour: string, orders: int, total: int}>
     */
    private function hourly($rows): array
    {
        $by = $rows->keyBy(fn ($r) => (int) substr($r->label, 0, 2));
        if ($by->isEmpty()) {
            return [];
        }
        $out = [];
        for ($h = (int) $by->keys()->min(); $h <= (int) $by->keys()->max(); $h++) {
            $row = $by->get($h);
            $out[] = ['hour' => sprintf('%02d', $h), 'orders' => $row->orders ?? 0, 'total' => $row->total ?? 0];
        }

        return $out;
    }

    /**
     * Monday to Sunday against the week before; only the report of a Sunday carries it.
     *
     * @return array{label: string, previousLabel: string, rows: list<array{name: string, money: bool, now: int, previous: int, change: float|null}>, days: list<array{name: string, now: int, previous: int}>}|null
     */
    private function weekly(SalesReports $sales, CarbonImmutable $day): ?array
    {
        if (! $day->isSunday()) {
            return null;
        }
        $from = $day->subDays(6);
        $o = $sales->overview($from->toDateString(), $day->toDateString());
        $rows = [];
        foreach (['net_sales' => ['Net Sales', true], 'net' => ['Total diterima', true], 'orders' => ['Jumlah order', false], 'average' => ['Rata-rata per order', true], 'items' => ['Item terjual', false]] as $key => [$name, $money]) {
            $rows[] = ['name' => $name, 'money' => $money, 'now' => $o['now'][$key], 'previous' => $o['previous'][$key], 'change' => $o['growth'][$key]];
        }
        $before = $this->week($sales, $day->subDays(7));
        $days = [];
        foreach ($this->week($sales, $day) as $i => $d) {
            $days[] = ['name' => $from->addDays($i)->translatedFormat('l'), 'now' => $d['total'], 'previous' => $before[$i]['total']];
        }
        $range = fn (CarbonImmutable $a, CarbonImmutable $b) => $a->translatedFormat('d M').' – '.$b->translatedFormat('d M');

        return ['label' => $range($from, $day), 'previousLabel' => $range($from->subDays(7), $day->subDays(7)), 'rows' => $rows, 'days' => $days];
    }

    /**
     * The 7 days up to and including the report day; days without sales count as zero.
     *
     * @return list<array{name: string, tag: string|null, orders: int, total: int, today: bool}>
     */
    private function week(SalesReports $sales, CarbonImmutable $day): array
    {
        $by = $sales->by('day', $day->subDays(6)->toDateString(), $day->toDateString())->keyBy('label');
        $out = [];
        for ($i = 6; $i >= 0; $i--) {
            $d = $day->subDays($i);
            $row = $by->get($d->toDateString());
            $out[] = ['name' => $d->translatedFormat('D, d M'), 'tag' => $i === 0 && $d->isToday() ? 'hari ini' : null, 'orders' => (int) ($row->orders ?? 0), 'total' => (int) ($row->total ?? 0), 'today' => $i === 0];
        }

        return $out;
    }

    public function dailyTextFor(string $label, ZReportSummary $s, ?string $date = null): string
    {
        $m = fn (int $v) => Money::formatRupiah($v);
        $lines = ["Laporan harian {$label}", "Order: {$s->orders}", "Net Sales: {$m($s->netSales)}", "Pajak: {$m($s->tax)}", "Service: {$m($s->service)}", "Diskon: {$m($s->discounts)}", "Refund: {$m($s->refunds)}", "Total diterima: {$m($s->net)}"];
        foreach ($s->byMethod as $name => $total) {
            $lines[] = "  {$name}: {$m($total)}";
        }
        $lines[] = "Pembatalan: {$s->voidItems} item ({$m($s->voidValue)})";
        if ($s->compItems > 0) {
            $lines[] = "Komplimen: {$s->compItems} item ({$m($s->compValue)})";
        }
        $lines[] = "Selisih kas: {$m($s->cashDifference)}";
        if ($date !== null && app(MemberService::class)->enabled()) {
            $mb = app(SalesReports::class)->memberSummary($date, $date);
            if ($mb['orders'] > 0 || $mb['new_members'] > 0) {
                $lines[] = "Member: {$mb['orders']} order ({$m($mb['spent'])}), {$mb['new_members']} member baru";
                $lines[] = "  Poin diberikan {$mb['points_earned']}, ditukar {$mb['points_redeemed']} ({$m($mb['redeemed_amount'])})";
            }
        }
        $weekly = $date === null ? null : $this->weekly(app(SalesReports::class), CarbonImmutable::parse($date));
        if ($weekly !== null) {
            $lines[] = '';
            $lines[] = "Minggu {$weekly['label']}:";
            foreach ($weekly['rows'] as $row) {
                $value = fn (int $v) => $row['money'] ? $m($v) : (string) $v;
                $lines[] = "  {$row['name']}: {$value($row['now'])} (minggu lalu {$value($row['previous'])})";
            }
        }
        if ($date !== null) {
            $out = $this->expenses($date);
            if ($out['items'] !== []) {
                $lines[] = '';
                $lines[] = "Pengeluaran kas: {$m($out['total'])}";
                foreach ($out['items'] as $e) {
                    $lines[] = "  {$e['label']}: {$m($e['amount'])}".($e['by'] ? " ({$e['by']})" : '');
                }
            }
        }
        if ($date !== null) {
            $at = fn ($t) => $t?->setTimezone('Asia/Jakarta')->format('H:i');
            $shifts = Shift::query()->where('outlet_id', app(OutletContext::class)->id())->where('business_date', $date)->orderBy('opened_at')->get();
            if ($shifts->isNotEmpty()) {
                $names = User::query()->whereIn('id', $shifts->pluck('user_id')->merge($shifts->pluck('closed_by'))->filter()->unique())->pluck('name', 'id');
                $lines[] = '';
                $lines[] = 'Shift:';
                foreach ($shifts as $sh) {
                    $closer = $sh->closed_by && $sh->closed_by !== $sh->user_id ? ' (ditutup '.($names[$sh->closed_by] ?? '-').')' : '';
                    $diff = $sh->closed_at ? ' · selisih '.$m((int) $sh->difference).($sh->difference_reason ? " ({$sh->difference_reason})" : '') : ' · belum ditutup';
                    $lines[] = '  '.($names[$sh->user_id] ?? '-').' '.$at($sh->opened_at).'-'.($at($sh->closed_at) ?? '...').$closer.$diff;
                }
            }
        }
        $notes = $date === null ? [] : ShiftNote::forDay((int) app(OutletContext::class)->id(), $date);
        if ($notes !== []) {
            $lines[] = '';
            $lines[] = 'Catatan station:';
            foreach ($notes as $note) {
                $lines[] = "  {$note['station']}: {$note['body']}".($note['by'] ? " ({$note['by']})" : '');
            }
        }
        $hours = $date === null ? [] : $this->hourly(app(SalesReports::class)->by('hour', $date, $date));
        if ($hours !== []) {
            $lines[] = '';
            $lines[] = 'Penjualan per jam:';
            foreach ($hours as $h) {
                if ($h['orders'] > 0) {
                    $lines[] = "  {$h['hour']}:00  {$h['orders']} order  {$m($h['total'])}";
                }
            }
        }

        return implode("\n", $lines);
    }

    /**
     * Every closed shift of a business day, as the daily report shows it: who, when, what came in by method, and the cash count.
     *
     * @return list<array{who: string|null, closer: string|null, opened: string|null, closed: string|null, opening: int, methods: array<string, int>, total: int, expected: int, counted: int, difference: int, reason: string|null}>
     */
    public function shiftRows(string $date): array
    {
        $shifts = Shift::query()->where('outlet_id', app(OutletContext::class)->id())->where('business_date', $date)->whereNotNull('closed_at')
            ->orderBy('opened_at')->get();

        return array_values($shifts->map(fn (Shift $s) => $this->shiftRecap($s))->all());
    }

    /** @return array{who: string|null, closer: string|null, opened: string|null, closed: string|null, opening: int, methods: array<string, int>, total: int, expected: int, counted: int, difference: int, reason: string|null} */
    public function shiftRecap(Shift $shift): array
    {
        $by = Payment::query()->where('payments.shift_id', $shift->id)->join('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
            ->selectRaw('payment_methods.name as name, SUM(payments.amount) as total')->groupBy('payment_methods.name')->pluck('total', 'name')
            ->map(fn ($v) => (int) $v)->all();
        $who = User::query()->whereKey($shift->user_id)->value('name');
        $closer = $shift->closed_by ? User::query()->whereKey($shift->closed_by)->value('name') : null;
        $at = fn ($t) => $t?->setTimezone('Asia/Jakarta')->translatedFormat('d M H:i');

        return [
            'who' => $who, 'closer' => $closer && $closer !== $who ? $closer : null,
            'opened' => $at($shift->opened_at), 'closed' => $at($shift->closed_at),
            'opening' => $shift->opening_cash, 'methods' => $by, 'total' => array_sum($by),
            'expected' => app(ShiftCash::class)->summarize($shift)['expected'], 'counted' => (int) $shift->counted_cash,
            'difference' => (int) $shift->difference, 'reason' => $shift->difference_reason ?: null,
        ];
    }
}
