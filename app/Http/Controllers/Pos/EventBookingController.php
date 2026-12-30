<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingRecap;
use App\Domain\Booking\BookingService;
use App\Domain\Booking\Models\EventBooking;
use App\Domain\Booking\Models\EventCategory;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Settings\OutletContext;
use App\Exports\ReportSheet;
use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\ReportFile;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\Response as FileResponse;

/** Writes events down and lists them with the dine-in bookings of a month. */
class EventBookingController extends Controller
{
    public function __construct(private OutletContext $outlet, private BookingRecap $recap) {}

    public function index(Request $request, BookingConfig $config): Response
    {
        $month = $this->monthOf($request);

        return Inertia::render('staffing/events', [
            'month' => $month,
            'today' => now()->toDateString(),
            'ramadan' => $config->inSeason($this->outlet->id()),
            'rows' => $this->recap->month($this->outlet->id(), $month),
            'billing' => EventBooking::BILLING,
            'categories' => EventCategory::query()->orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function export(Request $request): FileResponse
    {
        $month = $this->monthOf($request);
        $rows = $this->recap->month($this->outlet->id(), $month);
        Audit::log('booking.exported', null, ['month' => $month], $request->user());

        return ReportFile::download('xlsx', "Rekap booking {$month}", [
            new ReportSheet('Booking', "Bulan {$month}", ['Tanggal', 'Jam', 'Jenis', 'Kode', 'Kategori', 'Acara', 'Nama', 'Nomor HP', 'Orang', 'Tempat', 'Nilai (Rp)', 'Pembayaran', 'No. invoice', 'Status', 'Catatan'],
                array_map(fn (array $r) => [
                    $r['date'], $r['time'], $r['type'] === 'event' ? 'Acara' : 'Dine-in', $r['code'], $r['category'], $r['title'], $r['name'], $r['phone'], $r['pax'], $r['place'], $r['value'],
                    EventBooking::BILLING[$r['billing'] ?? ''] ?? '', $r['invoice_no'], $r['cancelled'] ? 'Batal' : 'Jalan', $r['note'],
                ], $rows)),
            new ReportSheet('Per kategori', "Bulan {$month} (tanpa yang batal)", ['Kategori', 'Booking', 'Orang', 'Nilai (Rp)'], $this->byCategory($rows)),
        ], 'Rekap Booking');
    }

    public function store(Request $request, DailyCounter $counter): RedirectResponse
    {
        $data = $this->details($request);
        $event = DB::transaction(function () use ($request, $counter, $data) {
            $number = $counter->next($this->outlet->id(), now()->format('Y-01-01'), 'event');

            return EventBooking::create($data + [
                'outlet_id' => $this->outlet->id(), 'code' => sprintf('AC-%s-%04d', now()->format('y'), $number), 'created_by' => $request->user()?->id,
            ]);
        });
        Audit::log('booking.event_saved', $event, ['code' => $event->code], $request->user());

        return back()->with('success', "Acara {$event->code} dicatat.");
    }

    public function update(Request $request, int $event): RedirectResponse
    {
        $booking = $this->find($event);
        $booking->update($this->details($request));
        Audit::log('booking.event_saved', $booking, ['code' => $booking->code], $request->user());

        return back()->with('success', 'Acara diperbarui.');
    }

    public function cancel(Request $request, int $event): RedirectResponse
    {
        $booking = $this->find($event);
        $booking->update(['cancelled_at' => $booking->cancelled_at ?? now()]);
        Audit::log('booking.event_cancelled', $booking, ['code' => $booking->code], $request->user());

        return back()->with('success', 'Acara dibatalkan.');
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array{string, int, int, int}>
     */
    private function byCategory(array $rows): array
    {
        $totals = [];
        foreach ($rows as $r) {
            if ($r['cancelled']) {
                continue;
            }
            $name = $r['type'] === 'dinein' ? 'Dine-in' : (string) ($r['category'] ?? 'Tanpa kategori');
            $totals[$name] ??= [$name, 0, 0, 0];
            $totals[$name][1]++;
            $totals[$name][2] += (int) $r['pax'];
            $totals[$name][3] += (int) $r['value'];
        }

        return array_values($totals);
    }

    /** @return array<string, mixed> */
    private function details(Request $request): array
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:120'], 'name' => ['required', 'string', 'max:80'], 'phone' => ['nullable', 'string', 'max:20'],
            'date' => ['required', 'date_format:Y-m-d'], 'time' => ['nullable', 'date_format:H:i'], 'pax' => ['required', 'integer', 'min:1', 'max:5000'],
            'place' => ['nullable', 'string', 'max:100'], 'value' => ['nullable', 'integer', 'min:0'], 'billing' => ['required', Rule::in(array_keys(EventBooking::BILLING))],
            'invoice_no' => ['nullable', 'string', 'max:60'],
            'event_category_id' => ['nullable', 'integer', Rule::exists('event_categories', 'id')], 'note' => ['nullable', 'string', 'max:1000'],
        ]);
        if (filled($data['phone'] ?? null)) {
            $data['phone'] = BookingService::whatsapp($data['phone']);
        }

        return $data;
    }

    private function monthOf(Request $request): string
    {
        $month = $request->string('month')->toString();

        return preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) ? $month : now()->format('Y-m');
    }

    private function find(int $id): EventBooking
    {
        return EventBooking::query()->where('outlet_id', $this->outlet->id())->findOrFail($id);
    }
}
