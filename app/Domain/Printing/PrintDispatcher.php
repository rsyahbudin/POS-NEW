<?php

namespace App\Domain\Printing;

use App\Domain\Catalog\Models\Product;
use App\Domain\Ordering\Enums\RoundSource;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Ordering\Models\OrderRound;
use App\Domain\Payment\Enums\BillStatus;
use App\Domain\Payment\Models\Bill;
use App\Domain\Printing\Events\PrintJobCreated;
use App\Domain\Printing\Models\Printer;
use App\Domain\Printing\Models\PrintJob;
use App\Http\Presenters\ReceiptPresenter;
use App\Support\BusinessDate;
use Closure;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Turns receipts, bills and kitchen/bar tickets into print jobs for the printers set up in
 * Admin > Printer. A device running the print station page picks the jobs up and prints them.
 * With no printer configured for a kind nothing is queued and the cashier's own device prints, as before.
 */
class PrintDispatcher
{
    private const TYPES = ['dine_in' => 'DINE IN', 'takeaway' => 'TAKE AWAY', 'online' => 'ONLINE'];

    /** Runs after the surrounding transaction commits and never breaks the order or payment. */
    public static function later(Closure $fn): void
    {
        DB::afterCommit(function () use ($fn) {
            try {
                $fn(app(self::class));
            } catch (Throwable $e) {
                report($e);
            }
        });
    }

    /** @return array{receipt: bool, bill: bool, ticket: bool} */
    public static function routing(int $outletId): array
    {
        return Cache::remember("print.routing.{$outletId}", 300, fn () => [
            'receipt' => Printer::query()->where('outlet_id', $outletId)->where('is_active', true)->forRole('receipt')->exists(),
            'bill' => Printer::query()->where('outlet_id', $outletId)->where('is_active', true)->forRole('bill')->exists(),
            'ticket' => Printer::query()->where('outlet_id', $outletId)->where('is_active', true)->forRole('ticket')->exists(),
        ]);
    }

    public static function forgetRouting(int $outletId): void
    {
        Cache::forget("print.routing.{$outletId}");
    }

    public function receipt(Bill $bill, bool $copy = false): int
    {
        $payload = ReceiptPresenter::forBill($bill, $copy);

        return $this->queue($bill->order->outlet_id, 'receipt', $bill->order->number, $payload, $this->printers($bill->order->outlet_id, 'receipt'));
    }

    /** Bill for the guest (pre-bill), usually printed by the waiter's printer. After a split, one bill can be printed on its own. */
    public function bill(Order $order, ?int $billId = null): int
    {
        $count = 0;
        $bills = $order->bills()->where('status', BillStatus::Unpaid->value)->where('is_unallocated', false)
            ->when($billId !== null, fn ($q) => $q->whereKey($billId))->get();
        foreach ($bills as $bill) {
            $payload = ReceiptPresenter::forBill($bill) + ['title' => 'TAGIHAN'];
            $count += $this->queue($order->outlet_id, 'bill', $order->number, $payload, $this->printers($order->outlet_id, 'bill'));
        }

        return $count;
    }

    /**
     * Tickets for a confirmed round. An item prints on the printers chosen for the item itself, else on those
     * chosen for its category, else on the ticket printers of its station (or of every station).
     * Each printer gets one ticket with all the items routed to it.
     */
    public function tickets(OrderRound $round, bool $reprint = false): int
    {
        $round->loadMissing('order.table', 'items', 'creator');
        $order = $round->order;
        $items = $this->liveItems($round, $reprint);
        $ticketPrinters = $this->printers($order->outlet_id, 'ticket')->keyBy('id');
        if ($items->isEmpty() || $ticketPrinters->isEmpty()) {
            return 0;
        }

        return $this->route($order->outlet_id, $order->number, $this->lines($items), $ticketPrinters, fn (array $group) => $this->payload($round, $group, $reprint));
    }

    /**
     * Tickets for food that is made without an order, such as an invoiced event.
     *
     * @param  array{label: string, number: string, type: string, customer: string, by: string|null, reprint: bool}  $head
     * @param  list<array<string, mixed>>  $rows  order item rows as the item builder makes them
     */
    public function advance(int $outletId, array $head, array $rows): int
    {
        $printers = $this->printers($outletId, 'ticket')->keyBy('id');
        if ($rows === [] || $printers->isEmpty()) {
            return 0;
        }
        $items = collect($rows)->map(fn (array $row) => (new OrderItem)->forceFill($row));

        return $this->route($outletId, $head['number'], $this->lines($items), $printers, fn (array $group) => $head + [
            'time' => now()->setTimezone('Asia/Jakarta')->format('H:i'), 'source' => 'POS', 'batch' => 1, 'items' => $this->printed($group),
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  Collection<int, Printer>  $ticketPrinters  keyed by id
     * @param  Closure(list<array<string, mixed>>): array<string, mixed>  $payload
     */
    private function route(int $outletId, string $reference, array $lines, Collection $ticketPrinters, Closure $payload): int
    {
        $products = Product::withTrashed()->whereIn('id', array_column($lines, 'product_id'))->with(['printers:id', 'category.printers:id'])->get()->keyBy('id');
        // checker printers get the whole round, whatever the items' own printers say; the others are routed
        $checkers = $ticketPrinters->filter(fn (Printer $p) => (bool) $p->is_checker);
        $routed = $ticketPrinters->reject(fn (Printer $p) => (bool) $p->is_checker);
        $byPrinter = [];
        foreach ($lines as $line) {
            $product = $products->get($line['product_id']);
            $ids = $this->activeIds($product?->printers, $routed)
                ?: $this->activeIds($product?->category?->printers, $routed)
                ?: $routed->filter(fn (Printer $p) => $p->station_id === null || $p->station_id === $line['station_id'])->keys()->all();
            foreach ($ids as $id) {
                $byPrinter[$id][] = $line;
            }
        }

        $count = 0;
        foreach ($byPrinter as $printerId => $group) {
            $count += $this->queue($outletId, 'ticket', $reference, $payload($group), $routed->only([$printerId])->values());
        }
        if ($checkers->isNotEmpty()) {
            $count += $this->queue($outletId, 'ticket', $reference, $payload($lines) + ['checker' => true], $checkers->values());
        }

        return $count;
    }

    /**
     * One ticket with everything of the round, for the device in the waiter's hand to print when no ticket printer is set up on the server.
     *
     * @return array<string, mixed>|null
     */
    public function ticketForDevice(OrderRound $round): ?array
    {
        $round->loadMissing('order.table', 'items', 'creator');
        $items = $this->liveItems($round, true);

        return $items->isEmpty() ? null : $this->payload($round, $this->lines($items), true);
    }

    /** @return Collection<int, OrderItem> */
    private function liveItems(OrderRound $round, bool $reprint): Collection
    {
        $status = $reprint ? ['new', 'preparing', 'ready'] : ['new', 'preparing'];

        return $round->items->filter(fn ($i) => in_array($i->status->value, $status, true));
    }

    /**
     * A bundle prints as the menu items it is made of, each on the printers of that item; the bundle name rides along as a note.
     *
     * @param  Collection<int, OrderItem>  $items
     * @return list<array<string, mixed>>
     */
    private function lines(Collection $items): array
    {
        $lines = [];
        foreach ($items as $item) {
            $modifiers = collect($item->modifiers_snapshot ?? [])->map(fn ($m) => (string) $m['name'])->all();
            if ($item->bundle_snapshot) {
                foreach ($item->bundle_snapshot as $part) {
                    $lines[] = [
                        'product_id' => $part['product_id'], 'station_id' => $part['station_id'], 'qty' => $part['qty'] * $item->qty,
                        'name' => $part['name'], 'note' => $item->note, 'modifiers' => $part['modifiers'], 'bundle' => $item->name_snapshot,
                    ];
                }

                continue;
            }
            $lines[] = ['product_id' => $item->product_id, 'station_id' => $item->station_id, 'qty' => $item->qty, 'name' => $item->name_snapshot, 'note' => $item->note, 'modifiers' => $modifiers, 'bundle' => null];
        }

        return $lines;
    }

    /**
     * @param  list<array<string, mixed>>  $group
     * @return array<string, mixed>
     */
    private function payload(OrderRound $round, array $group, bool $reprint): array
    {
        $order = $round->order;
        $label = $order->table->name ?? ($order->call_number ? ($order->type->value === 'dine_in' ? "Dine-in {$order->call_number}" : "Takeaway {$order->call_number}") : ($order->platform ? "Online {$order->platform}" : $order->number));
        // who ordered and how, so the bar and the kitchen know whom to call and which batch of an open table this is
        $isQr = $round->source === RoundSource::Qr;
        $batch = OrderRound::query()->where('order_id', $order->id)->where('id', '<=', $round->id)->count();

        return [
            'label' => $label, 'number' => $order->number, 'time' => now()->setTimezone('Asia/Jakarta')->format('H:i'),
            'type' => self::TYPES[$order->type->value],
            'customer' => $order->customer_name ?: $round->customer_name,
            'source' => $isQr ? 'QR' : 'POS',
            'by' => $isQr ? null : $round->creator?->name,
            'batch' => $batch,
            'reprint' => $reprint,
            'items' => $this->printed($group),
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $group
     * @return list<array<string, mixed>>
     */
    private function printed(array $group): array
    {
        return array_map(fn (array $l) => [
            'qty' => $l['qty'], 'name' => $l['name'], 'note' => $l['note'], 'modifiers' => $l['modifiers'], 'bundle' => $l['bundle'],
        ], $group);
    }

    /**
     * @param  Collection<int, Printer>|null  $chosen
     * @param  Collection<int, Printer>  $active
     * @return array<int, int>
     */
    private function activeIds(?Collection $chosen, Collection $active): array
    {
        return $chosen === null ? [] : $chosen->pluck('id')->filter(fn ($id) => $active->has($id))->values()->all();
    }

    /** @return Collection<int, Printer> */
    private function printers(int $outletId, string $kind): Collection
    {
        return Printer::query()->where('outlet_id', $outletId)->where('is_active', true)->forRole($kind)->get();
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  Collection<int, Printer>  $printers
     */
    private function queue(int $outletId, string $kind, string $reference, array $payload, Collection $printers): int
    {
        foreach ($printers as $printer) {
            PrintJob::create([
                'outlet_id' => $outletId, 'printer_id' => $printer->id, 'kind' => $kind, 'reference' => $reference,
                'payload' => $payload + ['copies' => $printer->copies, 'business_date' => BusinessDate::for()],
            ]);
            try {
                event(new PrintJobCreated($outletId, $printer->id));
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $printers->count();
    }
}
