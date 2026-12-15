<?php

namespace App\Http\Presenters;

use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\ServiceCall;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Ordering\Models\OrderRound;
use App\Support\MediaUrl;

class MenuPresenter
{
    /**
     * Sold-out products, variants and options stay in the list, flagged, for the cashier and the QR menu alike.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function categories(int $outletId): array
    {
        return Category::query()->where('outlet_id', $outletId)->orderBy('sort')
            ->with(['products' => fn ($q) => $q->where('is_active', true)->orderBy('sort')->with(['variants', 'modifierGroups.modifiers', 'bundleItems.product.variants', 'bundleItems.product.modifierGroups.modifiers', 'bundleItems.variant'])])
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
                    'bundle' => $p->is_bundle ? $p->bundleItems->map(fn ($b) => [
                        'product_id' => $b->product_id, 'name' => $b->product->name, 'qty' => $b->qty,
                        'fixed_variant' => $b->variant?->name,
                        'variants' => $b->variant === null ? $b->product->variants->map(fn ($v) => ['id' => $v->id, 'name' => $v->name, 'price' => $v->price, 'is_available' => $v->is_available])->all() : [],
                        'modifier_groups' => $b->ask_modifiers ? self::groups($b->product->modifierGroups) : [],
                    ])->all() : null,
                ])->values()->all(),
            ])->filter(fn ($c) => $c['products'] !== [])->values()->all();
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
        $open = Order::query()->where('outlet_id', $outletId)->whereIn('status', ['open', 'partially_paid'])->whereNotNull('table_id')->get()->keyBy('table_id');
        $calling = ServiceCall::query()->where('outlet_id', $outletId)->where('status', 'pending')->pluck('table_id')->flip();
        // what the floor view shows on a busy table: how many items, how many are ready to serve, how many QR rounds wait for the cashier
        $orderIds = $open->pluck('id');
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

        return Area::query()->where('outlet_id', $outletId)->orderBy('sort')->with('tables')->get()->map(fn ($a) => [
            'id' => $a->id,
            'name' => $a->name,
            'tables' => $a->tables->map(function ($t) use ($open, $calling, $lines, $waiting, $guests) {
                $o = $open->get($t->id);
                $names = $o ? array_values($guests[$o->id] ?? []) : [];
                if ($o && $o->customer_name) {
                    $key = mb_strtolower(trim($o->customer_name));
                    if ($key !== '' && ! isset($guests[$o->id][$key])) {
                        array_unshift($names, trim($o->customer_name));
                    }
                }

                return [
                    'id' => $t->id, 'public_id' => $t->public_id, 'name' => $t->name, 'capacity' => $t->capacity,
                    'status' => $t->status->value, 'qr_enabled' => $t->qr_enabled, 'calling' => $calling->has($t->id),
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
