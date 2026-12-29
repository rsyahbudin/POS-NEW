<?php

namespace App\Domain\Booking;

use App\Domain\Accounting\Actions\PostJournalAction;
use App\Domain\Accounting\SystemAccount;
use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingPayment;
use App\Domain\Catalog\Models\Product;
use App\Domain\Floor\Actions\GroupTablesAction;
use App\Domain\Floor\Actions\SyncTableStatusAction;
use App\Domain\Floor\Models\Table;
use App\Domain\Floor\TableParty;
use App\Domain\Notification\Notifier;
use App\Domain\Ordering\DailyCounter;
use App\Domain\Ordering\Enums\OrderStatus;
use App\Domain\Ordering\Enums\OrderType;
use App\Domain\Ordering\Enums\RoundSource;
use App\Domain\Ordering\Enums\RoundStatus;
use App\Domain\Ordering\Events\OrderRoundConfirmed;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\ItemBuilder;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Ordering\StationLabels;
use App\Domain\Ordering\StockService;
use App\Domain\Payment\Actions\RecordPaymentAction;
use App\Domain\Payment\Enums\PaymentMethodType;
use App\Domain\Payment\Models\Bill;
use App\Domain\Payment\Models\Payment;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Pricing\Actions\ApplyPromotionsAction;
use App\Domain\Pricing\Actions\RecalculateOrderAction;
use App\Domain\Pricing\Models\TaxRule;
use App\Domain\Pricing\PriceCalculator;
use App\Domain\Pricing\PriceResult;
use App\Domain\Printing\PrintDispatcher;
use App\Domain\Settings\SettingsRepository;
use App\Domain\Shift\Models\Shift;
use App\Models\User;
use App\Support\Audit;
use App\Support\BusinessDate;
use App\Support\Realtime;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * A booking is a pre-order for a date: the guest chooses the menu and pays a down payment, the team confirms it and
 * picks the table, and on the day it becomes an ordinary order on that table (so it prints, is paid and is reported
 * like any other). The team may override every rule; guests may not.
 */
class BookingService
{
    public function __construct(
        private BookingConfig $config,
        private ItemBuilder $items,
        private PriceCalculator $calculator,
        private DailyCounter $counter,
        private SettingsRepository $settings,
        private PostJournalAction $journal,
    ) {}

    /**
     * Creates or changes a booking. A line that did not change keeps the price it was booked at.
     *
     * @param  array<string, mixed>  $data  name, phone, date, pax, area_choice_1, area_choice_2, note, items
     */
    public function save(int $outletId, array $data, ?User $staff, ?Booking $booking = null): Booking
    {
        $date = (string) $data['date'];
        $guest = $staff === null;
        if ($guest) {
            $reason = $this->config->closedReason($outletId, $date) ?? ($booking ? $this->config->closedReason($outletId, $booking->date->format('Y-m-d')) : null);
            if ($reason !== null) {
                throw new OrderException($reason);
            }
            if ($booking && ($booking->status === 'cancelled' || $booking->sent_at !== null)) {
                throw new OrderException('Booking ini tidak bisa diubah lagi. Hubungi tim kami.');
            }
        }
        if ($booking?->sent_at !== null) {
            throw new OrderException('Pesanan sudah diproses. Ubah lewat kasir.');
        }

        $lines = $this->lines($outletId, $date, array_values($data['items'] ?? []), $booking);
        if ($guest) {
            $this->assertHasPackage($lines, (int) $data['pax']);
        }

        return DB::transaction(function () use ($outletId, $data, $staff, $booking, $date, $lines) {
            $total = $this->total($outletId, array_column($lines, 'row'));
            $pax = (int) $data['pax'];
            $values = [
                'date' => $date, 'name' => trim((string) $data['name']), 'phone' => self::whatsapp((string) $data['phone']), 'pax' => $pax,
                // stored without the @ whichever way it was typed
                'instagram' => filled($data['instagram'] ?? null) ? ltrim(trim((string) $data['instagram']), '@') : null,
                'area_choice_1' => $data['area_choice_1'] ?? null, 'area_choice_2' => $data['area_choice_2'] ?? null,
                'note' => filled($data['note'] ?? null) ? trim((string) $data['note']) : null,
                'lines' => $lines, 'total' => $total, 'dp_required' => $this->minDeposit($outletId, $date, $pax, $total),
            ];
            // tables were picked for one day; on another day they may be somebody else's
            if ($booking && $booking->date->format('Y-m-d') !== $date) {
                $values['table_ids'] = null;
            }
            if ($booking) {
                $booking->update($values);
            } else {
                $booking = Booking::create($values + [
                    'outlet_id' => $outletId, 'code' => $this->code($outletId), 'token' => strtolower(Str::random(32)),
                    'status' => 'pending', 'source' => $staff ? 'staff' : 'public',
                ]);
                Notifier::later(fn (Notifier $n) => $n->notify(
                    $outletId, 'booking.new', "Booking baru {$booking->code}", "{$booking->name} · {$booking->pax} orang · ".$booking->date->format('d M'),
                    '/admin/bookings?date='.$booking->date->format('Y-m-d'), 'info', ['manage-bookings'], null, "booking:{$booking->id}",
                ));
            }
            Audit::log('booking.saved', $booking, ['code' => $booking->code, 'date' => $date, 'pax' => $pax, 'total' => $total], $staff);

            return $booking;
        });
    }

    /**
     * @param  list<array<string, mixed>>  $requests
     * @return list<array{request: array<string, mixed>, row: array<string, mixed>}>
     */
    public function lines(int $outletId, string $date, array $requests, ?Booking $booking): array
    {
        if ($requests === []) {
            throw new OrderException('Pilih minimal satu menu.');
        }
        // unchanged lines keep the price the guest already agreed to
        $old = collect($booking->lines ?? [])->keyBy(fn (array $l) => $this->signature($l['request']));
        $lines = [];
        foreach ($requests as $request) {
            $request = array_intersect_key($request, array_flip(['product_id', 'variant_id', 'modifier_ids', 'parts', 'qty', 'note']));
            $kept = $old->get($this->signature($request));
            $lines[] = $kept ?? ['request' => $request, 'row' => $this->items->build([$request], $outletId, false, $date)[0]];
        }

        return $lines;
    }

    /** @param  array<string, mixed>  $request */
    private function signature(array $request): string
    {
        ksort($request);

        return md5((string) json_encode($request));
    }

    /** @param  list<array{request: array<string, mixed>, row: array<string, mixed>}>  $lines */
    private function assertHasPackage(array $lines, int $pax): void
    {
        $packages = $this->config->all()['package_categories'];
        if ($packages === []) {
            return;
        }
        $ids = array_column(array_column($lines, 'row'), 'product_id');
        if (! Product::query()->whereIn('id', $ids)->whereIn('category_id', $packages)->exists()) {
            throw new OrderException('Booking harus berisi minimal satu paket. Menu tambahan tidak bisa dipesan sendiri.');
        }
        if (! $this->config->all()['strict_package']) {
            return;
        }
        $isPackage = array_flip(Product::query()->whereIn('id', $ids)->whereIn('category_id', $packages)->pluck('id')->all());
        $count = (int) array_sum(array_map(fn (array $l) => isset($isPackage[$l['row']['product_id']]) ? (int) $l['row']['qty'] : 0, $lines));
        if ($count < $pax) {
            throw new OrderException("Satu orang satu paket: baru {$count} paket untuk {$pax} orang.");
        }
    }

    /**
     * Grand total with the outlet's tax and service, as the bill will show it (before any discount).
     *
     * @param  list<array<string, mixed>>  $rows
     */
    public function total(int $outletId, array $rows): int
    {
        return $this->price($outletId, $rows)->grandTotal;
    }

    /** @param  list<array<string, mixed>>  $rows */
    public function price(int $outletId, array $rows): PriceResult
    {
        $rules = TaxRule::query()->where('outlet_id', $outletId)->where('is_active', true)->get()
            ->map(fn (TaxRule $r) => ['key' => $r->id, 'name' => $r->name, 'kind' => $r->kind->value, 'rate_bp' => $r->rate_bp, 'sequence' => $r->sequence, 'base' => $r->base, 'is_inclusive' => $r->is_inclusive])
            ->all();
        $subtotal = (int) array_sum(array_column($rows, 'line_total'));
        $exempt = (int) array_sum(array_map(fn (array $r) => ($r['tax_exempt'] ?? false) ? (int) $r['line_total'] : 0, $rows));

        return $this->calculator->calculate($subtotal, 0, [], $rules, (int) $this->settings->get('pricing.rounding', 0), $exempt, 0);
    }

    /** The cheapest package on sale that day, tax included. */
    public function cheapestPackage(int $outletId, string $date): int
    {
        $price = Product::query()->where('outlet_id', $outletId)->whereIn('category_id', $this->config->all()['package_categories'])
            ->where('is_active', true)->onSale($date)->min('base_price');

        return $price === null ? 0 : $this->total($outletId, [['line_total' => (int) $price]]);
    }

    /**
     * A share of what the table is worth: every seat counts for at least the cheapest package, so a large group cannot
     * hold its seats by ordering a single package.
     */
    public function minDeposit(int $outletId, string $date, int $pax, int $total): int
    {
        $base = max($total, $pax * $this->cheapestPackage($outletId, $date));

        return (int) ceil($base * $this->config->all()['dp_percent'] / 100);
    }

    /** However it was typed (0812…, +62 812…, 812…), stored the way wa.me wants it: 62812… */
    public static function whatsapp(string $number): string
    {
        $digits = (string) preg_replace('/\D/', '', $number);
        $digits = (string) preg_replace('/^(0062|620|0)/', '62', $digits);

        return str_starts_with($digits, '8') ? "62{$digits}" : $digits;
    }

    /** A transfer the guest says they made. It waits, outside the books, until somebody has checked the account. */
    public function attachProof(Booking $booking, UploadedFile $file, int $amount): void
    {
        if ($booking->status === 'cancelled') {
            throw new OrderException('Booking ini sudah dibatalkan.');
        }
        if ($booking->payments()->where('channel', 'transfer')->where('status', 'pending')->count() >= 5) {
            throw new OrderException('Masih ada bukti yang menunggu dicek tim kami.');
        }
        // private disk: a transfer slip shows an account holder's name
        $path = $file->store('booking-proofs', 'local');
        $booking->payments()->create(['public_id' => strtolower((string) Str::ulid()), 'amount' => $amount, 'channel' => 'transfer', 'status' => 'pending', 'proof_path' => $path]);
        Audit::log('booking.proof', $booking, ['code' => $booking->code, 'amount' => $amount]);
    }

    public function confirm(Booking $booking, User $user): void
    {
        if ($booking->status !== 'pending') {
            throw new OrderException('Booking ini sudah diproses.');
        }
        $booking->update(['status' => 'confirmed', 'confirmed_by' => $user->id]);
        Audit::log('booking.confirmed', $booking, ['code' => $booking->code], $user);
        Notifier::later(fn (Notifier $n) => $n->resolve($booking->outlet_id, "booking:{$booking->id}"));
    }

    /** @param  list<int>  $tableIds  several tables are one party sitting together */
    public function assignTables(Booking $booking, array $tableIds, User $user): void
    {
        DB::transaction(function () use ($booking, $tableIds, $user) {
            $booking = Booking::query()->lockForUpdate()->findOrFail($booking->id);
            if ($booking->sent_at !== null) {
                throw new OrderException('Pesanan sudah diproses. Pindah meja lewat kasir.');
            }
            if ($booking->status === 'cancelled') {
                throw new OrderException('Booking sudah dibatalkan.');
            }
            $ids = array_values(array_unique($tableIds));
            // locking the tables makes two people seating at the same moment take turns
            $tables = Table::query()->where('outlet_id', $booking->outlet_id)->whereIn('id', $ids)->lockForUpdate()->get();
            if ($tables->count() !== count($ids)) {
                throw new OrderException('Meja tidak ditemukan.');
            }
            $others = Booking::query()->where('outlet_id', $booking->outlet_id)->whereDate('date', $booking->date->format('Y-m-d'))
                ->where('status', '!=', 'cancelled')->whereKeyNot($booking->id)->get();
            foreach ($others as $other) {
                $clash = $tables->whereIn('id', $other->table_ids ?? [])->first();
                if ($clash) {
                    throw new OrderException("Meja {$clash->name} sudah dipakai booking {$other->code} ({$other->name}).");
                }
            }
            $booking->update(['table_ids' => $ids === [] ? null : $ids]);
            Audit::log('booking.seated', $booking, ['code' => $booking->code, 'tables' => $tables->pluck('name')->values()->all()], $user);
        });
    }

    /** Books money received for a booking: it is owed to the guest until the bill uses it. */
    public function receive(BookingPayment $payment, ?User $verifier, ?string $date = null): void
    {
        DB::transaction(function () use ($payment, $verifier, $date) {
            $date ??= BusinessDate::for();
            $payment = BookingPayment::query()->lockForUpdate()->findOrFail($payment->id);
            if ($payment->status === 'paid') {
                return;
            }
            $booking = $payment->booking;
            $method = PaymentMethod::query()->where('outlet_id', $booking->outlet_id)->find($payment->payment_method_id)
                ?? throw new OrderException('Metode pembayaran tidak valid.');
            $payment->update(['status' => 'paid', 'paid_at' => now(), 'business_date' => $date, 'verified_by' => $verifier?->id]);
            $this->journal->handle($date, "DP booking {$booking->code}", [
                ['account_id' => $method->account_id, 'debit' => $payment->amount, 'credit' => 0],
                ['account_id' => SystemAccount::BookingDeposit->resolve($booking->outlet_id)->id, 'debit' => 0, 'credit' => $payment->amount],
            ], $payment, $verifier?->id, false, $booking->outlet_id);
            if ($method->type === PaymentMethodType::Cash) {
                $this->drawer($booking, 'in', $payment->amount, "DP booking {$booking->code}", $verifier);
            }
            Audit::log('booking.paid', $booking, ['code' => $booking->code, 'amount' => $payment->amount, 'channel' => $payment->channel], $verifier);
        });
    }

    /**
     * Cash for a deposit goes through the drawer, so the open shift has to know about it or its closing count will be
     * off. Only the drawer is recorded here; the journal entry is posted by the caller.
     */
    public function drawer(Booking $booking, string $direction, int $amount, string $reason, ?User $user): void
    {
        $shift = Shift::query()->where('outlet_id', $booking->outlet_id)->whereNull('closed_at')->lockForUpdate()->latest('opened_at')->first();
        if (! $shift || ! $user) {
            throw new OrderException('Uang tunai masuk atau keluar laci kas. Buka shift dulu.');
        }
        $shift->movements()->create([
            'direction' => $direction, 'amount' => $amount, 'reason' => $reason,
            'account_id' => SystemAccount::BookingDeposit->resolve($booking->outlet_id)->id, 'created_by' => $user->id,
        ]);
    }

    /**
     * Cancels a booking. Money already received is either kept (becomes income) or handed back through the method it
     * came in by; the team decides, whatever the clock says.
     */
    public function cancel(Booking $booking, User $user, bool $returnDeposit, ?string $reason): void
    {
        DB::transaction(function () use ($booking, $user, $returnDeposit, $reason) {
            $booking = Booking::query()->lockForUpdate()->findOrFail($booking->id);
            if ($booking->status === 'cancelled') {
                throw new OrderException('Booking sudah dibatalkan.');
            }
            if ($booking->sent_at !== null) {
                throw new OrderException('Pesanan sudah diproses. Batalkan ordernya di kasir dulu.');
            }
            $paid = $booking->payments()->where('status', 'paid')->get();
            foreach ($paid as $payment) {
                $method = PaymentMethod::query()->findOrFail($payment->payment_method_id);
                $credit = $returnDeposit ? $method->account_id : SystemAccount::ForfeitedDeposit->resolve($booking->outlet_id)->id;
                if ($returnDeposit && $method->type === PaymentMethodType::Cash) {
                    $this->drawer($booking, 'out', $payment->amount, "Kembalikan DP {$booking->code}", $user);
                }
                $this->journal->handle(BusinessDate::for(), ($returnDeposit ? 'Kembalikan DP' : 'DP hangus')." {$booking->code}", [
                    ['account_id' => SystemAccount::BookingDeposit->resolve($booking->outlet_id)->id, 'debit' => $payment->amount, 'credit' => 0],
                    ['account_id' => $credit, 'debit' => 0, 'credit' => $payment->amount],
                ], $booking, $user->id, false, $booking->outlet_id);
            }
            $booking->payments()->where('status', 'pending')->update(['status' => 'expired']);
            $booking->update([
                'status' => 'cancelled', 'cancelled_at' => now(), 'cancel_reason' => $reason,
                'dp_outcome' => $paid->isEmpty() ? null : ($returnDeposit ? 'returned' : 'forfeited'),
                'dp_closed_date' => $paid->isEmpty() ? null : BusinessDate::for(), 'dp_closed_amount' => $paid->isEmpty() ? null : (int) $paid->sum('amount'),
            ]);
            Audit::log('booking.cancelled', $booking, ['code' => $booking->code, 'dp' => $booking->dp_outcome, 'reason' => $reason], $user);
        });
    }

    /** Puts the pre-order on its table and prints the kitchen and bar tickets. */
    public function send(Booking $booking, ?User $user): Order
    {
        return DB::transaction(function () use ($booking, $user) {
            $booking = Booking::query()->lockForUpdate()->findOrFail($booking->id);
            if ($booking->status !== 'confirmed') {
                throw new OrderException('Konfirmasi booking dulu.');
            }
            if ($booking->sent_at !== null) {
                throw new OrderException('Booking ini sudah diproses.');
            }
            $tableIds = $booking->table_ids ?? [];
            if ($tableIds === []) {
                throw new OrderException('Pilih meja dulu sebelum memproses pesanan.');
            }
            [$order, $table] = $this->orderForTables($booking, $tableIds, $user);
            $this->addToOrder($booking, $order, $user);
            $booking->update(['order_id' => $order->id, 'sent_at' => now()]);
            Audit::log('booking.sent', $booking, ['code' => $booking->code, 'order' => $order->number, 'table' => $table->name], $user);

            return $order;
        });
    }

    /**
     * The open bill of the chosen tables, or a new one. Call inside a transaction.
     *
     * @param  array<int, int>  $tableIds
     * @return array{Order, Table}
     */
    public function orderForTables(Booking $booking, array $tableIds, ?User $user): array
    {
        $tableIds = array_values($tableIds);
        $table = Table::query()->lockForUpdate()->findOrFail($tableIds[0]);
        // joined tables share one bill, the same as gabung meja on the till
        if (count($tableIds) > 1) {
            app(GroupTablesAction::class)->handle($tableIds, $user, $booking->outlet_id);
            $table->refresh();
        }
        $order = Order::query()->whereIn('table_id', TableParty::memberIds($table))->whereIn('status', ['open', 'partially_paid'])->lockForUpdate()->latest('id')->first();
        if (! $order) {
            $date = BusinessDate::for();
            $order = Order::create([
                'outlet_id' => $booking->outlet_id,
                'number' => sprintf('ORD-%s-%04d', CarbonImmutable::parse($date)->format('ymd'), $this->counter->next($booking->outlet_id, $date, 'order')),
                'type' => OrderType::DineIn, 'table_id' => $table->id, 'status' => OrderStatus::Open,
                'customer_name' => $booking->name, 'customer_phone' => $booking->phone, 'business_date' => $date,
            ]);
        }

        return [$order, $table];
    }

    /** Puts the pre-ordered menu on a bill as one confirmed round, and sends it to the bar and kitchen. */
    public function addToOrder(Booking $booking, Order $order, ?User $user): void
    {
        $round = OrderRound::create([
            'order_id' => $order->id, 'source' => RoundSource::Pos, 'status' => RoundStatus::Confirmed, 'customer_name' => $booking->name,
            'confirmed_by' => $user?->id, 'confirmed_at' => now(), 'created_by' => $user?->id,
        ]);
        foreach ($booking->lines as $line) {
            $item = $round->items()->create($line['row'] + ['order_id' => $order->id, 'status' => 'new']);
            app(StockService::class)->reserve($item);
        }
        app(ApplyPromotionsAction::class)->handle($order);
        app(RecalculateOrderAction::class)->handle($order);
        $table = $order->table_id ? Table::query()->find($order->table_id) : null;
        if ($table) {
            app(SyncTableStatusAction::class)->handle($table->id);
        }

        $stations = $round->items()->pluck('station_id');
        Realtime::dispatch(new OrderRoundConfirmed($booking->outlet_id, $order->id, $round->id, array_map('intval', $stations->filter()->unique()->values()->all()), $table?->public_id, stationNames: StationLabels::names($stations)));
        PrintDispatcher::later(fn (PrintDispatcher $d) => $d->tickets($round));
    }

    /** The down payment behind an order that is still unused. */
    public function unusedDeposit(int $orderId): int
    {
        return array_sum($this->depositsOf($orderId));
    }

    /**
     * What each booking or down payment on this order still has. Money already used on the order is taken from the
     * oldest one first.
     *
     * @return array<int, int> booking id => amount left
     */
    public function depositsOf(int $orderId): array
    {
        $bookings = Booking::query()->with('payments')->where('order_id', $orderId)->orderBy('id')->get();
        if ($bookings->isEmpty()) {
            return [];
        }
        $used = (int) Payment::query()->where('order_id', $orderId)
            ->whereIn('payment_method_id', PaymentMethod::query()->where('type', PaymentMethodType::Deposit->value)->select('id'))->sum('amount');
        $left = [];
        foreach ($bookings as $booking) {
            $take = min($used, $booking->paid());
            $used -= $take;
            $left[$booking->id] = $booking->dp_outcome === null ? $booking->paid() - $take : 0;
        }

        return $left;
    }

    /** Uses the down payment against a bill, like any other payment. */
    public function applyDeposit(Bill $bill, User $user, ?Shift $shift = null): Payment
    {
        return DB::transaction(function () use ($bill, $user, $shift) {
            Booking::query()->where('order_id', $bill->order_id)->lockForUpdate()->first();
            $left = $this->unusedDeposit($bill->order_id);
            $amount = min($left, $bill->remaining());
            if ($amount <= 0) {
                throw new OrderException('Tidak ada DP yang bisa dipotong.');
            }
            $method = PaymentMethod::query()->where('outlet_id', $bill->order->outlet_id)->where('type', PaymentMethodType::Deposit->value)->firstOrFail();

            return app(RecordPaymentAction::class)->handle($bill, $user, $method->id, $amount, "dp-{$bill->id}-{$left}", 'DP booking', $shift);
        });
    }

    /**
     * BK-27-0001: a running number per year, given once and never changed by later edits. Call inside a transaction:
     * the counter row stays locked until the booking is stored, so two guests cannot get the same number.
     */
    private function code(int $outletId): string
    {
        $next = $this->counter->next($outletId, now()->format('Y-01-01'), 'booking');

        return sprintf('BK-%s-%04d', now()->format('y'), $next);
    }
}
