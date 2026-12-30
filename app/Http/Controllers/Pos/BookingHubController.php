<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Booking\BookingConfig;
use App\Domain\Booking\BookingRecap;
use App\Domain\Booking\BookingSeating;
use App\Domain\Booking\CounterDeposits;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingDay;
use App\Domain\Booking\Models\EventBooking;
use App\Domain\Booking\Models\EventCategory;
use App\Domain\Floor\Models\Area;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Admin\BookingAdminController;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Models\User;
use App\Support\BusinessDate;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Every kind of booking on one page, for the people who take and follow them up: dine-in with a down payment,
 * events billed by invoice, and Ramadan bookings. Each kind is only sent to those allowed to manage it.
 */
class BookingHubController extends Controller
{
    public function __construct(private OutletContext $outlet, private BookingConfig $config, private CounterDeposits $deposits, private BookingRecap $recap) {}

    public function __invoke(Request $request, BookingSeating $seating): Response
    {
        /** @var User $user */
        $user = $request->user();
        $id = $this->outlet->id();
        $today = BusinessDate::for();
        $month = $request->string('when')->toString();
        $month = preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) ? $month : null;
        $from = $month ? "{$month}-01" : now()->toDateString();
        $to = $month ? now()->parse($from)->endOfMonth()->toDateString() : null;
        $seatDate = (string) $request->query('seat_date', now()->toDateString());
        $seatDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $seatDate) ? $seatDate : now()->toDateString();

        $dineIn = $events = $ramadan = [];
        if ($user->can('record-dp') || $user->can('manage-event-bookings')) {
            $dineIn = Booking::query()->with(['payments', 'order:id,number,status,grand_total', 'eventCategory:id,name'])->where('outlet_id', $id)->where('kind', 'dp')
                // coming up also keeps the ones whose day passed without being settled
                ->when($month, fn ($q) => $q->whereBetween('date', [$from, $to]))->orderBy('date')->orderBy('id')->get()
                ->map(fn (Booking $b) => $this->deposits->present($b))
                ->when(! $month, fn ($rows) => $rows->where('active', true))->values();
        }
        if ($user->can('manage-event-bookings')) {
            $events = $this->recap->events($id, $from, $to);
        }
        $mayRamadan = $user->can('manage-bookings');
        if ($mayRamadan) {
            $areaNames = Area::query()->where('outlet_id', $id)->pluck('name', 'id')->all();
            $ramadan = Booking::query()->with(['payments', 'order:id,number'])->where('outlet_id', $id)->where('kind', 'ramadan')
                ->whereDate('date', '>=', $from)->when($to, fn ($q) => $q->whereDate('date', '<=', $to))
                ->when(! $month, fn ($q) => $q->where('status', '!=', 'cancelled'))->orderBy('date')->orderBy('created_at')->get()
                ->map(fn (Booking $b) => BookingAdminController::present($b, $areaNames));
        }
        $packages = fn () => [...$this->config->all()['package_categories'], ...$this->config->all()['addon_categories']];

        return Inertia::render('staffing/booking-hub', [
            'today' => $today,
            'visitDay' => now()->toDateString(),
            'when' => $month,
            'dineIn' => $dineIn,
            'events' => $events,
            'ramadan' => $ramadan,
            'season' => $mayRamadan && $this->config->inSeason($id),
            'billing' => EventBooking::BILLING,
            'categories' => EventCategory::query()->orderBy('name')->get(['id', 'name']),
            'tables' => $seating->floor($id),
            'areas' => Area::query()->where('outlet_id', $id)->orderBy('id')->get(['id', 'name']),
            'methods' => PaymentMethod::query()->where('outlet_id', $id)->where('is_active', true)
                ->whereIn('type', [PaymentMethodType::Cash->value, PaymentMethodType::Transfer->value, PaymentMethodType::Qris->value, PaymentMethodType::Card->value])
                ->orderBy('sort')->get(['id', 'name', 'type']),
            // the free tables of one day, asked for again when a Ramadan booking of another day is seated
            'seating' => $mayRamadan ? $seating->board($id, $seatDate) : [],
            // loaded only when a form is opened: the whole menu is heavy
            'menu' => Inertia::optional(fn () => MenuPresenter::categories($id, withBookingOnly: true)),
            'ramadanMenu' => Inertia::optional(fn () => $packages() === [] ? [] : MenuPresenter::categories($id, false, $seatDate, $packages())),
            'closed' => (bool) BookingDay::query()->where('outlet_id', $id)->whereDate('date', $seatDate)->value('closed'),
        ]);
    }
}
