<?php

namespace App\Domain\Booking;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Booking\Models\Booking;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\PaymentMethod;
use App\Models\User;
use App\Support\Audit;
use App\Support\BusinessDate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Dine-in bookings for any date, with or without a down payment. The money is owed to the guest until a bill uses it, or
 * until it is handed back or kept.
 */
class CounterDeposits
{
    public function __construct(private BookingService $bookings, private DailyCounter $counter, private PostJournalAction $journal) {}

    /** @param  array{name: string, phone: string, date: string, pax: int, title?: string|null, event_category_id?: int|null, amount?: int, payment_method_id?: int, paid_on?: string, note?: string|null, items?: list<array<string, mixed>>}  $data */
    public function record(int $outletId, array $data, User $user): Booking
    {
        return DB::transaction(function () use ($outletId, $data, $user) {
            $number = $this->counter->next($outletId, now()->format('Y-01-01'), 'dp');
            $booking = Booking::create($this->details($data) + $this->menu($outletId, $data, null) + [
                'outlet_id' => $outletId, 'kind' => 'dp', 'code' => sprintf('DI-%s-%04d', now()->format('y'), $number), 'token' => strtolower(Str::random(32)),
                'status' => 'confirmed', 'confirmed_by' => $user->id, 'source' => 'staff', 'dp_required' => $data['amount'] ?? 0,
            ]);
            if (($data['amount'] ?? 0) > 0) {
                $this->pay($booking, $data, $user);
            }

            return $booking;
        });
    }

    /** @param  array{name: string, phone: string, date: string, pax: int, note?: string|null, title?: string|null, event_category_id?: int|null, items?: list<array<string, mixed>>}  $data */
    public function update(Booking $booking, array $data, User $user): void
    {
        DB::transaction(function () use ($booking, $data, $user) {
            $booking = $this->lock($booking);
            if ($booking->status === 'cancelled') {
                throw new OrderException('Booking ini sudah dibatalkan.');
            }
            $before = ['date' => $booking->date->format('Y-m-d'), 'pax' => $booking->pax];
            $menu = $this->menu($booking->outlet_id, $data, $booking);
            if ($this->menuSent($booking) && array_column($menu['lines'], 'request') != array_column($booking->lines, 'request')) {
                throw new OrderException('Menu sudah masuk tagihan. Ubah pesanannya lewat kasir.');
            }
            $booking->update($this->details($data) + $menu);
            Audit::log('booking.updated', $booking, ['code' => $booking->code, 'before' => $before], $user);
        });
    }

    /**
     * Money that arrives after the booking was made.
     *
     * @param  array{amount: int, payment_method_id: int, paid_on: string}  $data
     */
    public function addPayment(Booking $booking, array $data, User $user): void
    {
        DB::transaction(function () use ($booking, $data, $user) {
            $booking = $this->lock($booking);
            if ($booking->status === 'cancelled' || $booking->dp_outcome !== null) {
                throw new OrderException('Booking ini sudah ditutup.');
            }
            $this->pay($booking, $data, $user);
        });
    }

    /** Ends a booking that never had money on it. */
    public function cancel(Booking $booking, User $user): void
    {
        DB::transaction(function () use ($booking, $user) {
            $booking = $this->lock($booking);
            if ($booking->paid() > 0 || $this->onOpenOrder($booking)) {
                throw new OrderException('Booking ini sudah ada DP atau sedang dipakai di tagihan.');
            }
            $booking->update(['status' => 'cancelled', 'cancelled_at' => now(), 'order_id' => null, 'sent_at' => null]);
            Audit::log('booking.cancelled', $booking, ['code' => $booking->code], $user);
        });
    }

    /** Puts the booking on an order: its down payment comes off the bill, and its menu goes on it when asked. */
    public function attach(Booking $booking, Order $order, User $user, bool $withMenu = false): void
    {
        DB::transaction(function () use ($booking, $order, $user, $withMenu) {
            $booking = $this->lock($booking);
            if (! in_array($order->status, [OrderStatus::Open, OrderStatus::PartiallyPaid], true)) {
                throw new OrderException('Order ini sudah selesai.');
            }
            if ($reason = $this->blocked($booking, $order->id)) {
                throw new OrderException($reason);
            }
            // sent_at marks that the menu is already on a bill, so it is never cooked twice
            $sentAt = $this->menuSent($booking) ? $booking->sent_at : null;
            if ($withMenu && $booking->lines !== []) {
                if ($sentAt) {
                    throw new OrderException('Menu booking ini sudah masuk tagihan.');
                }
                $this->bookings->addToOrder($booking, $order, $user);
                $sentAt = now();
            }
            $booking->update(['order_id' => $order->id, 'sent_at' => $sentAt]);
            Audit::log('booking.dp_attached', $booking, ['code' => $booking->code, 'order' => $order->number], $user);
        });
    }

    /**
     * The guests have arrived: the booking goes on their table's bill, and a pre-ordered menu is made right away.
     *
     * @param  array<int, int>  $tableIds
     */
    public function seat(Booking $booking, array $tableIds, User $user): Order
    {
        return DB::transaction(function () use ($booking, $tableIds, $user) {
            $booking = $this->lock($booking);
            if ($booking->date->format('Y-m-d') !== now()->toDateString()) {
                throw new OrderException('Booking ini bukan untuk hari ini. Ubah tanggalnya dulu.');
            }
            if ($this->onOpenOrder($booking)) {
                throw new OrderException('Tamu ini sudah punya meja. Pindah meja lewat kasir.');
            }
            $ids = array_values(array_unique($tableIds));
            if (Table::query()->where('outlet_id', $booking->outlet_id)->whereIn('id', $ids)->count() !== count($ids)) {
                throw new OrderException('Meja tidak ditemukan.');
            }
            [$order] = $this->bookings->orderForTables($booking, $ids, $user);
            $this->attach($booking, $order, $user, ! $this->menuSent($booking));

            return $order;
        });
    }

    /** Takes a wrongly picked down payment off an order again, as long as no money of it was used there. */
    public function detach(Booking $booking, Order $order, User $user): void
    {
        DB::transaction(function () use ($booking, $order, $user) {
            $booking = $this->lock($booking);
            if ($booking->order_id !== $order->id) {
                throw new OrderException('DP ini tidak ada di order tersebut.');
            }
            if ($this->left($booking) < $booking->paid()) {
                throw new OrderException('DP sudah dipotong dari tagihan, tidak bisa dilepas.');
            }
            $booking->update(['order_id' => null, 'sent_at' => null]);
            Audit::log('booking.dp_detached', $booking, ['code' => $booking->code, 'order' => $order->number], $user);
        });
    }

    /** Ends what is left of a down payment: handed back the way it came in, or kept as income. */
    public function settle(Booking $booking, bool $return, User $user): void
    {
        DB::transaction(function () use ($booking, $return, $user) {
            $booking = $this->lock($booking);
            $left = $this->left($booking);
            if ($left <= 0) {
                throw new OrderException('Tidak ada sisa DP.');
            }
            if ($this->onOpenOrder($booking)) {
                throw new OrderException('DP ini masih ada di tagihan yang belum lunas. Lepas atau selesaikan dulu.');
            }
            $untouched = $left === $booking->paid();
            $credits = [];
            $rest = $left;
            foreach ($return ? $booking->payments()->where('status', 'paid')->orderByDesc('id')->get() : [] as $payment) {
                $take = min($rest, $payment->amount);
                if ($take <= 0) {
                    break;
                }
                $rest -= $take;
                $method = PaymentMethod::query()->findOrFail($payment->payment_method_id);
                if ($method->type === PaymentMethodType::Cash) {
                    $this->bookings->drawer($booking, 'out', $take, "Kembalikan DP {$booking->code}", $user);
                }
                $credits[] = ['account_id' => $method->account_id, 'debit' => 0, 'credit' => $take];
            }
            if (! $return) {
                $credits[] = ['account_id' => SystemAccount::ForfeitedDeposit->resolve($booking->outlet_id)->id, 'debit' => 0, 'credit' => $left];
            }
            $this->journal->handle(BusinessDate::for(), ($return ? 'Kembalikan DP' : 'DP hangus')." {$booking->code}", [
                ['account_id' => SystemAccount::BookingDeposit->resolve($booking->outlet_id)->id, 'debit' => $left, 'credit' => 0],
                ...$credits,
            ], $booking, $user->id, false, $booking->outlet_id);
            $booking->update([
                'dp_outcome' => $return ? 'returned' : 'forfeited', 'dp_closed_date' => BusinessDate::for(), 'dp_closed_amount' => $left,
            ] + ($untouched ? ['status' => 'cancelled', 'cancelled_at' => now(), 'order_id' => null, 'sent_at' => null] : []));
            Audit::log('booking.dp_settled', $booking, ['code' => $booking->code, 'dp' => $return ? 'returned' : 'forfeited', 'amount' => $left], $user);
        });
    }

    /** What the guest is still owed from this down payment. */
    public function left(Booking $booking): int
    {
        $booking->load('payments');
        if ($booking->order_id === null) {
            return $booking->dp_outcome === null ? $booking->paid() : 0;
        }

        return $this->bookings->depositsOf($booking->order_id)[$booking->id] ?? 0;
    }

    public function onOpenOrder(Booking $booking): bool
    {
        return $booking->order_id !== null
            && Order::query()->whereKey($booking->order_id)->whereIn('status', [OrderStatus::Open, OrderStatus::PartiallyPaid])->exists();
    }

    /** Why this booking cannot be put on the order, or null when it can. */
    public function blocked(Booking $booking, int $orderId): ?string
    {
        if ($booking->status === 'cancelled' || $booking->dp_outcome !== null) {
            return 'Booking ini sudah ditutup.';
        }
        if ($booking->order_id === null || $booking->order_id === $orderId) {
            return null;
        }
        if ($this->onOpenOrder($booking)) {
            return 'Booking ini sedang dipakai di order lain. Lepas dulu dari sana.';
        }
        // money already taken off one bill would count again in full on a second one
        if ($this->left($booking) < $booking->paid()) {
            return 'DP ini sudah dipakai. Sisanya hanya bisa dikembalikan atau hangus.';
        }
        $previous = Order::query()->whereKey($booking->order_id)->first(['id', 'status']);

        return $booking->paid() === 0 && $previous && $previous->status !== OrderStatus::Cancelled ? 'Booking ini sudah selesai.' : null;
    }

    /** @return array<string, mixed> */
    public function present(Booking $booking): array
    {
        $booking->loadMissing(['payments', 'order:id,number,status,grand_total', 'eventCategory:id,name']);
        $paid = $booking->payments->where('status', 'paid');
        $order = $booking->order && $booking->order->status !== OrderStatus::Cancelled ? $booking->order : null;
        $left = $this->left($booking);
        $open = $this->onOpenOrder($booking);

        return [
            'id' => $booking->id, 'code' => $booking->code, 'name' => $booking->name, 'phone' => $booking->phone, 'date' => $booking->date->format('Y-m-d'),
            'time' => $booking->time, 'end_time' => $booking->end_time, 'pax' => $booking->pax, 'note' => $booking->note, 'title' => $booking->title, 'category_id' => $booking->event_category_id,
            'category' => $booking->eventCategory?->name, 'amount' => $booking->paid(), 'left' => $left,
            'method' => PaymentMethod::query()->whereKey($paid->pluck('payment_method_id'))->pluck('name')->join(', '),
            'paid_on' => $paid->max('business_date')?->format('Y-m-d'), 'order' => $order?->number, 'order_id' => $booking->order_id,
            'total' => $booking->total, 'menu_sent' => $this->menuSent($booking),
            'lines' => array_map(fn (array $l) => [
                'request' => $l['request'], 'name' => $l['row']['name_snapshot'], 'qty' => $l['row']['qty'], 'note' => $l['row']['note'],
                'options' => array_column($l['row']['modifiers_snapshot'] ?? [], 'name'),
            ], $booking->lines),
            'bill_total' => $order?->grand_total, 'open' => $open, 'outcome' => $booking->dp_outcome, 'cancelled' => $booking->status === 'cancelled',
            // still needs something: a visit to come, a bill to finish or money to settle
            'active' => $booking->status !== 'cancelled' && ($left > 0 || $open || ($order === null && $booking->dp_outcome === null)),
        ];
    }

    private function menuSent(Booking $booking): bool
    {
        return $booking->sent_at !== null && ! Order::query()->whereKey($booking->order_id)->where('status', OrderStatus::Cancelled)->exists();
    }

    /**
     * The pre-ordered menu, which may be empty. An update that says nothing about it leaves it alone.
     *
     * @param  array{date: string, items?: list<array<string, mixed>>}  $data
     * @return array{lines: list<array<string, mixed>>, total: int}
     */
    private function menu(int $outletId, array $data, ?Booking $booking): array
    {
        if ($booking && ! array_key_exists('items', $data)) {
            return ['lines' => $booking->lines, 'total' => $booking->total];
        }
        $lines = ($data['items'] ?? []) === [] ? [] : $this->bookings->lines($outletId, $data['date'], $data['items'], $booking);

        return ['lines' => $lines, 'total' => $lines === [] ? 0 : $this->bookings->total($outletId, array_column($lines, 'row'))];
    }

    /**
     * @param  array{name: string, phone: string, date: string, pax: int, note?: string|null, title?: string|null, event_category_id?: int|null}  $data
     * @return array<string, mixed>
     */
    private function details(array $data): array
    {
        return [
            'name' => trim($data['name']), 'phone' => BookingService::whatsapp($data['phone']), 'date' => $data['date'], 'pax' => $data['pax'],
            'time' => $data['time'] ?? null, 'end_time' => $data['end_time'] ?? null,
            'note' => filled($data['note'] ?? null) ? trim((string) $data['note']) : null,
            'title' => filled($data['title'] ?? null) ? trim((string) $data['title']) : null,
            'event_category_id' => $data['event_category_id'] ?? null,
        ];
    }

    /** @param  array{amount?: int, payment_method_id?: int, paid_on?: string}  $data */
    private function pay(Booking $booking, array $data, User $user): void
    {
        $method = PaymentMethod::query()->where('outlet_id', $booking->outlet_id)->where('is_active', true)
            ->where('type', '!=', PaymentMethodType::Deposit->value)->find($data['payment_method_id'] ?? 0)
            ?? throw new OrderException('Cara bayar tidak valid.');
        $paidOn = $data['paid_on'] ?? BusinessDate::for();
        if ($method->type === PaymentMethodType::Cash && $paidOn !== BusinessDate::for()) {
            throw new OrderException('Uang tunai masuk laci hari ini. Untuk tanggal lain pilih transfer.');
        }
        $payment = $booking->payments()->create([
            'public_id' => strtolower((string) Str::ulid()), 'amount' => $data['amount'] ?? 0, 'channel' => 'transfer', 'status' => 'pending', 'payment_method_id' => $method->id,
        ]);
        $this->bookings->receive($payment, $user, $paidOn);
    }

    private function lock(Booking $booking): Booking
    {
        return Booking::query()->where('kind', 'dp')->lockForUpdate()->findOrFail($booking->id);
    }
}
