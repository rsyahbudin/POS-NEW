<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingSeating;
use App\Domain\Booking\BookingService;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingDay;
use App\Domain\Catalog\Models\Category;
use App\Domain\Floor\Models\Area;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Payment\Online\OnlinePaymentService;
use App\Domain\Reporting\BookingReports;
use App\Domain\Settings\OutletContext;
use App\Exports\ReportSheet;
use App\Http\Controllers\BookingController;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Models\User;
use App\Support\Audit;
use App\Support\ImageOptimizer;
use App\Support\MediaUrl;
use App\Support\ReportFile;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** The booking team's page: the day's list, confirm, move, cancel, type in a booking, record money, settings. */
class BookingAdminController extends Controller
{
    private const PDF_LIMIT = 300;

    public function __construct(private BookingConfig $config, private BookingService $bookings, private OutletContext $outlet) {}

    public function index(Request $request): Response
    {
        $id = $this->outlet->id();
        $config = $this->config->all();
        $date = (string) $request->query('date', max(now()->toDateString(), $config['start_date'] ?? now()->toDateString()));
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : now()->toDateString();
        $day = BookingDay::query()->where('outlet_id', $id)->whereDate('date', $date)->first();
        $areas = Area::query()->where('outlet_id', $id)->pluck('name', 'id');
        $categories = [...$config['package_categories'], ...$config['addon_categories']];

        return Inertia::render('admin/bookings', [
            'date' => $date,
            'photos' => array_map(fn (string $path) => ['path' => $path, 'url' => MediaUrl::public($path)], $this->config->all()['photos']),
            'config' => $config,
            'link' => url('/booking'),
            'day' => ['cutoff_time' => $day?->cutoff_time, 'closed' => (bool) ($day->closed ?? false)],
            'bookings' => Booking::query()->with(['payments', 'order:id,number'])->where('outlet_id', $id)->where('kind', 'ramadan')->whereDate('date', $date)
                ->orderByRaw("status = 'cancelled'")->orderBy('created_at')->get()->map(fn (Booking $b) => self::present($b, $areas->all())),
            'areas' => Area::query()->where('outlet_id', $id)->orderBy('id')->get(['id', 'name']),
            'seating' => app(BookingSeating::class)->board($id, $date),
            'categories' => Category::query()->where('outlet_id', $id)->where('is_active', true)->orderBy('sort')->get(['id', 'name']),
            'menu' => $categories === [] ? [] : MenuPresenter::categories($id, false, $date, $categories),
            'methods' => PaymentMethod::query()->where('outlet_id', $id)->where('is_active', true)
                ->whereIn('type', [PaymentMethodType::Cash->value, PaymentMethodType::Transfer->value, PaymentMethodType::Qris->value, PaymentMethodType::Card->value])->orderBy('sort')->get(['id', 'name', 'type']),
        ]);
    }

    /**
     * One Ramadan booking as the booking pages show it.
     *
     * @param  array<int, string>  $areas  area names by id
     * @return array<string, mixed>
     */
    public static function present(Booking $b, array $areas): array
    {
        return [
            'id' => $b->id, 'date' => $b->date->format('Y-m-d'), 'code' => $b->code, 'token' => $b->token, 'status' => $b->status, 'source' => $b->source, 'name' => $b->name, 'phone' => $b->phone, 'instagram' => $b->instagram,
            'pax' => $b->pax, 'note' => $b->note, 'area_choice_1' => $b->area_choice_1, 'area_choice_2' => $b->area_choice_2,
            'areas' => array_values(array_filter([$areas[$b->area_choice_1] ?? null, $areas[$b->area_choice_2] ?? null])),
            'table_ids' => $b->table_ids ?? [], 'total' => $b->total, 'dp_required' => $b->dp_required, 'paid' => $b->paid(),
            'sent' => $b->sent_at !== null,
            'proofs' => $b->payments->where('channel', 'transfer')->where('status', 'pending')->whereNotNull('proof_path')
                ->map(fn ($p) => ['id' => $p->id, 'amount' => $p->amount])->values()->all(), 'order' => $b->order?->number, 'dp_outcome' => $b->dp_outcome, 'cancel_reason' => $b->cancel_reason,
            'lines' => array_map(fn (array $l) => [
                'request' => $l['request'], 'name' => $l['row']['name_snapshot'], 'qty' => $l['row']['qty'], 'total' => $l['row']['line_total'],
                'options' => array_column($l['row']['modifiers_snapshot'] ?? [], 'name'), 'note' => $l['row']['note'],
            ], $b->lines),
        ];
    }

    public function report(Request $request, BookingReports $reports): Response
    {
        [$from, $to] = $this->range($request);

        return Inertia::render('admin/booking-report', ['from' => $from, 'to' => $to] + $reports->build($this->outlet->id(), $from, $to));
    }

    public function export(Request $request, BookingReports $reports): \Symfony\Component\HttpFoundation\Response
    {
        [$from, $to] = $this->range($request);
        $data = $reports->build($this->outlet->id(), $from, $to);
        $range = "Tanggal datang {$from} sampai {$to}";
        if ($request->input('format') === 'pdf') {
            // the PDF renderer holds the whole document in memory and dies somewhere past this
            if (count($data['bookings']) > self::PDF_LIMIT) {
                return back()->with('error', 'PDF paling banyak '.self::PDF_LIMIT.' booking. Persempit tanggalnya atau unduh Excel.');
            }
            ini_set('memory_limit', '512M');
        }
        Audit::log('booking.exported', null, ['from' => $from, 'to' => $to], $this->user($request));

        return ReportFile::download((string) $request->input('format', 'xlsx'), "Booking {$from} {$to}", [
            new ReportSheet('Booking', $range, ['Tanggal', 'Kode', 'Nama', 'Nomor HP', 'Instagram', 'Orang', 'Status', 'Sumber', 'Meja', 'Menu', 'Total (Rp)', 'DP minimal (Rp)', 'Dibayar (Rp)', 'DP batal', 'Order'],
                array_map(fn (array $b) => [$b['date'], $b['code'], $b['name'], $b['phone'], $b['instagram'], $b['pax'], $b['status'], $b['source'], $b['table'], $b['menu'], $b['total'], $b['dp_required'], $b['paid'], $b['dp'], $b['order']], $data['bookings'])),
            new ReportSheet('Rekap menu', "{$range} (tanpa yang batal)", ['Tanggal', 'Menu', 'Pilihan', 'Jumlah', 'Nilai sebelum pajak (Rp)'],
                array_map(fn (array $m) => [$m['date'], $m['name'], $m['options'], $m['qty'], $m['total']], $data['menu'])),
            new ReportSheet('Pembayaran DP', $range, ['Dibayar pada', 'Tanggal datang', 'Kode', 'Nama', 'Lewat', 'Jumlah (Rp)'],
                array_map(fn (array $p) => [$p['paid_at'], $p['date'], $p['code'], $p['name'], $p['method'], $p['amount']], $data['payments'])),
        ], 'Laporan Booking');
    }

    public function save(Request $request, ?Booking $booking = null): RedirectResponse
    {
        $data = $request->validate(BookingController::rules());
        $this->bookings->save($this->outlet->id(), $data, $this->user($request), $booking ? $this->own($booking) : null);

        return back()->with('success', 'Booking disimpan.');
    }

    public function confirm(Request $request, Booking $booking): RedirectResponse
    {
        $this->bookings->confirm($this->own($booking), $this->user($request));

        return back()->with('success', 'Booking dikonfirmasi.');
    }

    public function tables(Request $request, Booking $booking): RedirectResponse
    {
        $data = $request->validate(['table_ids' => ['present', 'array', 'max:200'], 'table_ids.*' => ['integer']]);
        $this->bookings->assignTables($this->own($booking), array_map('intval', array_values($data['table_ids'])), $this->user($request));

        return back()->with('success', 'Meja disimpan.');
    }

    public function cancel(Request $request, Booking $booking): RedirectResponse
    {
        $data = $request->validate(['return_deposit' => ['required', 'boolean'], 'reason' => ['nullable', 'string', 'max:200']]);
        $this->bookings->cancel($this->own($booking), $this->user($request), (bool) $data['return_deposit'], $data['reason'] ?? null);

        return back()->with('success', 'Booking dibatalkan.');
    }

    public function send(Request $request, Booking $booking): RedirectResponse
    {
        $order = $this->bookings->send($this->own($booking), $this->user($request));

        return back()->with('success', "Pesanan diproses sebagai {$order->number}.");
    }

    public function payment(Request $request, Booking $booking): RedirectResponse
    {
        $booking = $this->own($booking);
        if ($booking->status === 'cancelled') {
            throw new OrderException('Booking sudah dibatalkan.');
        }
        $data = $request->validate(['amount' => ['required', 'integer', 'min:1'], 'payment_method_id' => ['required', 'integer']]);
        DB::transaction(function () use ($request, $booking, $data) {
            $payment = $booking->payments()->create([
                'public_id' => strtolower((string) Str::ulid()), 'amount' => (int) $data['amount'], 'channel' => 'transfer',
                'status' => 'pending', 'payment_method_id' => (int) $data['payment_method_id'],
            ]);
            $this->bookings->receive($payment, $this->user($request));
        });

        return back()->with('success', 'Pembayaran dicatat.');
    }

    public function proof(Booking $booking, int $payment): StreamedResponse
    {
        $payment = $this->own($booking)->payments()->whereNotNull('proof_path')->findOrFail($payment);

        return Storage::disk('local')->response((string) $payment->proof_path);
    }

    /** The team checked the account: take the money into the books, or turn the slip down. */
    public function reviewProof(Request $request, Booking $booking, int $payment): RedirectResponse
    {
        $booking = $this->own($booking);
        $payment = $booking->payments()->where('channel', 'transfer')->where('status', 'pending')->findOrFail($payment);
        $data = $request->validate([
            'accept' => ['required', 'boolean'],
            'amount' => ['required_if_accepted:accept', 'integer', 'min:1'],
            'payment_method_id' => ['required_if_accepted:accept', 'integer'],
        ]);
        if (! $data['accept']) {
            $payment->update(['status' => 'failed', 'verified_by' => $this->user($request)->id]);
            Audit::log('booking.proof_rejected', $booking, ['code' => $booking->code, 'amount' => $payment->amount], $this->user($request));

            return back()->with('success', 'Bukti ditolak. Kabari customer lewat WhatsApp.');
        }
        DB::transaction(function () use ($request, $payment, $data) {
            // the amount is what really arrived, which may not be what the guest typed
            $payment->update(['amount' => (int) $data['amount'], 'payment_method_id' => (int) $data['payment_method_id']]);
            $this->bookings->receive($payment, $this->user($request));
        });

        return back()->with('success', 'Pembayaran diterima.');
    }

    public function day(Request $request): RedirectResponse
    {
        $data = $request->validate(['date' => ['required', 'date_format:Y-m-d'], 'cutoff_time' => ['nullable', 'date_format:H:i'], 'closed' => ['required', 'boolean']]);
        BookingDay::query()->where('outlet_id', $this->outlet->id())->whereDate('date', $data['date'])->delete();
        if ($data['closed'] || filled($data['cutoff_time'] ?? null)) {
            BookingDay::create(['outlet_id' => $this->outlet->id(), 'date' => $data['date'], 'cutoff_time' => $data['cutoff_time'] ?? null, 'closed' => $data['closed']]);
        }
        Audit::log('booking.day', null, $data, $this->user($request));

        return back()->with('success', 'Jadwal tanggal ini disimpan.');
    }

    public function settings(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'start_date' => ['nullable', 'date_format:Y-m-d'],
            'end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:start_date'],
            'cutoff_time' => ['required', 'date_format:H:i'],
            'print_time' => ['required', 'date_format:H:i'],
            'dp_percent' => ['required', 'integer', 'min:0', 'max:100'],
            'package_categories' => ['array'],
            'package_categories.*' => ['integer'],
            'addon_categories' => ['array'],
            'addon_categories.*' => ['integer'],
            'rules' => ['required', 'string', 'max:2000'],
            'transfer_info' => ['nullable', 'string', 'max:500'],
            'headline' => ['nullable', 'string', 'max:80'],
            'strict_package' => ['required', 'boolean'],
        ]);
        if ($data['enabled'] && ($data['package_categories'] ?? []) === []) {
            throw new OrderException('Pilih dulu kategori paket sebelum menyalakan booking.');
        }
        // without an account number a guest would be asked for a slip with nowhere to send the money
        if ($data['enabled'] && $data['dp_percent'] > 0 && blank($data['transfer_info'] ?? null) && ! app(OnlinePaymentService::class)->enabled()) {
            throw new OrderException('Isi "Info rekening transfer" dulu. Tanpa Midtrans, customer harus transfer dan unggah bukti.');
        }
        $data['package_categories'] = array_map('intval', $data['package_categories'] ?? []);
        $data['addon_categories'] = array_map('intval', $data['addon_categories'] ?? []);
        $data['transfer_info'] ??= '';
        $data['headline'] ??= '';
        $this->config->save($data);
        Audit::log('booking.settings', null, ['enabled' => $data['enabled']], $this->user($request));

        return back()->with('success', 'Pengaturan booking disimpan.');
    }

    public function addPhotos(Request $request, ImageOptimizer $images): RedirectResponse
    {
        $request->validate(['photos' => ['required', 'array', 'max:8'], 'photos.*' => ['image', 'max:15360']]);
        $paths = $this->config->all()['photos'];
        if (count($paths) + count($request->file('photos')) > 8) {
            throw new OrderException('Paling banyak 8 foto suasana.');
        }
        foreach ($request->file('photos') as $file) {
            $paths[] = $images->store($file, 'booking', 1280, 250 * 1024);
        }
        $this->config->save(['photos' => $paths]);

        return back()->with('success', 'Foto ditambahkan.');
    }

    public function removePhoto(Request $request): RedirectResponse
    {
        $data = $request->validate(['path' => ['required', 'string']]);
        $this->config->save(['photos' => array_values(array_diff($this->config->all()['photos'], [$data['path']]))]);

        return back()->with('success', 'Foto dihapus.');
    }

    /** @return array{string, string} arrival dates, the current month when not given */
    private function range(Request $request): array
    {
        $pick = fn (string $key, string $default) => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $request->query($key)) ? (string) $request->query($key) : $default;
        $from = $pick('from', now()->startOfMonth()->toDateString());
        $to = $pick('to', now()->endOfMonth()->toDateString());

        return $from <= $to ? [$from, $to] : [$to, $from];
    }

    private function own(Booking $booking): Booking
    {
        abort_unless($booking->outlet_id === $this->outlet->id() && $booking->kind !== 'dp', 404);

        return $booking;
    }

    private function user(Request $request): User
    {
        /** @var User $user */
        $user = $request->user();

        return $user;
    }
}
