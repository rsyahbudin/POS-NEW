<?php

namespace App\Http\Presenters;

use App\Domain\Booking\Models\Booking;
use App\Domain\Catalog\Models\BundleItem;
use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Catalog\Models\Product;
use App\Domain\Catalog\Models\ProductVariant;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\ServiceCall;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Ordering\Models\OrderRound;
use App\Support\BusinessDate;
use App\Support\MediaUrl;

class MenuPresenter
{
    /**
     * @param  list<int>|null  $only  limit to these category ids (booking menu)
     * @param  bool  $withBookingOnly  also the categories kept for bookings, such as event packages
     * @return array<int, mixed>
     */
    public static function categories(int $outletId, bool $forQr = false, ?string $date = null, ?array $only = null, bool $withBookingOnly = false): array
    {
        $today = $date ?? BusinessDate::for();

        return Category::query()->where('outlet_id', $outletId)->where('is_active', true)->onSale($today)->when($forQr, fn ($q) => $q->where('show_in_qr', true))->when($only !== null, fn ($q) => $q->whereIn('id', $only ?? []))->when($only === null && ! $withBookingOnly, fn ($q) => $q->where('booking_only', false))->orderBy('sort')->orderBy('id')
            ->with(['products' => fn ($q) => $q->where('is_active', true)->onSale($today)->when($forQr, fn ($q) => $q->where('show_in_qr', true))->orderByDesc('is_favorite')->orderBy('sort')->orderBy('name')->with(['variants', 'modifierGroups.modifiers', 'bundleItems.product.variants', 'bundleItems.product.modifierGroups.modifiers', 'bundleItems.variant', 'bundleItems.category.products' => fn ($pq) => $pq->where('is_active', true)->where('is_bundle', false)->onSale($today)->orderBy('sort')->orderBy('name')->with(['variants', 'modifierGroups.modifiers'])])])
            ->get()
            ->map(fn (Category $c) => [
                'id' => $c->id,
                'name' => $c->name,
                'products' => $c->products->map(fn ($p) => [
                    'id' => $p->id, 'name' => $p->name, 'sku' => $p->sku, 'description' => $p->description,
                    'price' => $p->base_price, 'image' => MediaUrl::public($p->image_path),
                    'is_available' => $p->is_available, 'is_favorite' => (bool) $p->is_favorite, 'stock_qty' => $p->stock_qty,
                    'variants' => $p->variants->map(fn ($v) => ['id' => $v->id, 'name' => $v->name, 'price' => $v->price, 'is_available' => $v->is_available])->all(),
                    'modifier_groups' => $p->is_bundle ? [] : self::groups($p->modifierGroups),
                    'bundle' => $p->is_bundle ? $p->bundleItems->map(fn ($b) => $b->isOpen() ? self::choiceLine($b, $today, $forQr) : [
                        'key' => $b->product_id, 'line_id' => $b->id, 'product_id' => $b->product_id, 'name' => $b->product->name ?? '-', 'qty' => $b->qty,
                        'fixed_variant' => $b->variant?->name,
                        'variants' => $b->variant === null && $b->product ? self::variants($b->product->variants) : [],
                        'modifier_groups' => $b->ask_modifiers && $b->product ? self::groups($b->product->modifierGroups) : [],
                        'category' => null,
                    ])->all() : null,
                ])->values()->all(),
            ])->filter(fn ($c) => $c['products'] !== [])->values()->all();
    }

    /**
     * A bundle line the guest picks for: every menu item of its category or list that is on sale, each with what the
     * guest still picks.
     *
     * @return array<string, mixed>
     */
    private static function choiceLine(BundleItem $b, string $today, bool $forQr): array
    {
        $found = $b->category_id !== null
            ? ($b->category->products ?? collect())
            : Product::query()->whereIn('id', $b->choice_ids ?? [])->where('is_active', true)->where('is_bundle', false)
                ->onSale($today)->orderBy('sort')->orderBy('name')->with(['variants', 'modifierGroups.modifiers'])->get();
        $items = $found->map(fn ($item) => [
            'product_id' => $item->id, 'name' => $item->name, 'is_available' => $item->is_available,
            'variants' => self::variants($item->variants),
            'modifier_groups' => $b->ask_modifiers ? self::groups($item->modifierGroups) : [],
        ])->values()->all();
        $label = $b->category_id !== null ? ($b->category->name ?? '-') : $found->pluck('name')->implode(' / ');

        return [
            'key' => -$b->id, 'line_id' => $b->id, 'product_id' => null, 'name' => $label, 'qty' => $b->qty,
            'fixed_variant' => null, 'variants' => [], 'modifier_groups' => [],
            'category' => ['name' => $label, 'items' => $items],
        ];
    }

    /**
     * @param  iterable<ProductVariant>  $variants
     * @return array<int, array<string, mixed>>
     */
    private static function variants(iterable $variants): array
    {
        $out = [];
        foreach ($variants as $v) {
            $out[] = ['id' => $v->id, 'name' => $v->name, 'price' => $v->price, 'is_available' => $v->is_available];
        }

        return $out;
    }

    /**
     * @param  iterable<ModifierGroup>  $groups
     * @return array<int, array<string, mixed>>
     */
    private static function groups(iterable $groups): array
    {
        $out = [];
        foreach ($groups as $g) {
            $out[] = [
                'id' => $g->id, 'name' => $g->name, 'min' => $g->is_required ? max(1, $g->min_select) : $g->min_select,
                'max' => $g->max_select, 'required' => $g->is_required,
                'modifiers' => $g->modifiers->map(fn ($m) => ['id' => $m->id, 'name' => $m->name, 'price_delta' => $m->price_delta, 'is_default' => (bool) $m->is_default, 'is_available' => $m->is_available])->all(),
            ];
        }

        return $out;
    }

    /** @return array<int, array<string, mixed>> */
    public static function floor(int $outletId): array
    {
        $openOrders = Order::query()->where('outlet_id', $outletId)->whereIn('status', ['open', 'partially_paid'])->whereNotNull('table_id')->get();
        $openByTable = $openOrders->keyBy('table_id');
        $grouped = Table::query()->where('outlet_id', $outletId)->whereNotNull('group_id')->get(['id', 'name', 'group_id']);
        $groupOf = $grouped->pluck('group_id', 'id');
        $matesByGroup = [];
        foreach ($grouped as $row) {
            $matesByGroup[$row->group_id][] = ['id' => (int) $row->id, 'name' => $row->name];
        }
        $openByGroup = [];
        foreach ($openOrders as $o) {
            $gid = $groupOf[$o->table_id] ?? null;
            if ($gid) {
                $openByGroup[$gid] = $o;
            }
        }
        $calling = ServiceCall::query()->where('outlet_id', $outletId)->where('status', 'pending')->pluck('table_id')->flip();
        // what the floor view shows on a busy table: how many items, how many are ready to serve, how many QR rounds wait for the cashier
        $orderIds = $openOrders->pluck('id');
        $lines = OrderItem::query()->whereIn('order_id', $orderIds)->whereIn('status', ['new', 'preparing', 'ready'])
            ->selectRaw("order_id, SUM(qty) AS qty, SUM(CASE WHEN status = 'ready' THEN qty ELSE 0 END) AS ready")->groupBy('order_id')->get()->keyBy('order_id');
        $waiting = OrderRound::query()->whereIn('order_id', $orderIds)->where('status', 'pending')->selectRaw('order_id, COUNT(*) AS n')->groupBy('order_id')->pluck('n', 'order_id');
        // Several QR guests at one table each leave a name on their round; keep them for floor search/display.
        $guestRows = OrderRound::query()->whereIn('order_id', $orderIds)->whereIn('status', ['pending', 'confirmed'])
            ->whereNotNull('customer_name')->where('customer_name', '!=', '')->orderBy('id')->get(['order_id', 'customer_name']);
        $guests = [];
        foreach ($guestRows as $row) {
            $name = trim((string) $row->customer_name);
            if ($name === '') {
                continue;
            }
            $guests[$row->order_id][mb_strtolower($name)] = $name;
        }

        // tables spoken for by today's bookings that have not reached the till yet: they look empty but are not free
        $booked = [];
        foreach (Booking::query()->where('outlet_id', $outletId)->whereDate('date', now()->toDateString())->where('status', '!=', 'cancelled')->whereNull('sent_at')->orderBy('id')->get(['name', 'pax', 'table_ids']) as $b) {
            foreach ($b->table_ids ?? [] as $tableId) {
                $booked[$tableId] = ['name' => $b->name, 'pax' => $b->pax];
            }
        }

        return Area::query()->where('outlet_id', $outletId)->orderBy('sort')->with('tables')->get()->map(fn ($a) => [
            'id' => $a->id,
            'name' => $a->name,
            'tables' => Table::naturalOrder($a->tables)->map(function ($t) use ($openByTable, $openByGroup, $calling, $lines, $waiting, $guests, $groupOf, $matesByGroup, $booked) {
                $gid = $t->group_id ?: ($groupOf[$t->id] ?? null);
                $o = $openByTable->get($t->id) ?? ($gid ? ($openByGroup[$gid] ?? null) : null);
                $names = $o ? array_values($guests[$o->id] ?? []) : [];
                if ($o && $o->customer_name) {
                    $key = mb_strtolower(trim($o->customer_name));
                    if ($key !== '' && ! isset($guests[$o->id][$key])) {
                        array_unshift($names, trim($o->customer_name));
                    }
                }
                $mates = collect($matesByGroup[$gid] ?? [])
                    ->filter(fn ($m) => $m['id'] !== (int) $t->id)
                    ->pluck('name')
                    ->values()
                    ->all();

                return [
                    'id' => $t->id, 'public_id' => $t->public_id, 'name' => $t->name, 'capacity' => $t->capacity,
                    'status' => $t->status->value, 'qr_enabled' => $t->qr_enabled, 'calling' => $calling->has($t->id),
                    'group_id' => $gid, 'grouped_with' => $mates,
                    'booking' => $booked[$t->id] ?? null,
                    'order' => $o ? [
                        'id' => $o->id, 'number' => $o->number, 'grand_total' => $o->grand_total, 'bill_requested' => $o->bill_requested_at !== null, 'opened_at' => $o->created_at?->toIso8601String(),
                        'customer_name' => $o->customer_name, 'guest_names' => $names,
                        'items' => (int) ($lines->get($o->id)->qty ?? 0), 'ready' => (int) ($lines->get($o->id)->ready ?? 0), 'pending_qr' => (int) ($waiting[$o->id] ?? 0),
                    ] : null,
                ];
            })->all(),
        ])->all();
    }
}
