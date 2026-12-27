<?php

namespace App\Domain\Reporting;

use App\Domain\Member\MemberService;
use App\Domain\Settings\OutletContext;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use stdClass;

/**
 * Sales are counted per parent order (split bills never inflate the count).
 *
 * The money words, so that tax never inflates the sales figure:
 *  - Gross sales: the whole value of the sales before anything is taken off: menu, service charge, tax and rounding,
 *    before discount and refund (total billed + discount).
 *  - Net sales: menu minus discount, without tax and service charge (also the ones INSIDE inclusive prices). A refund
 *    takes its share out of it.
 *  - Tax and service charge: what was collected for the state and for the staff, shown apart.
 *  - Total received: what the guests paid after refunds (net sales + tax + service charge + rounding).
 */
class SalesReports
{
    public const DIMENSIONS = ['day', 'hour', 'product', 'menu_all', 'variant', 'modifier', 'category', 'method', 'cashier', 'receiver', 'type'];

    /** Item dimensions that can be narrowed to one menu item ("which sambal sells with the fried chicken"). */
    public const MENU_FILTER_DIMENSIONS = ['variant', 'modifier'];

    /** Dimensions counted per order, which can show the full money breakdown (menu, discount, tax, refund). */
    public const ORDER_DIMENSIONS = ['day', 'hour', 'cashier', 'type'];

    private const TYPE_LABELS = ['dine_in' => 'Dine-in', 'takeaway' => 'Takeaway', 'online' => 'Online / Ojol'];

    public function __construct(private OutletContext $outlet) {}

    /** Tax and service charge that are already inside the prices of an order. */
    private const INCLUSIVE = '(COALESCE((SELECT SUM(oc.amount) FROM order_charges oc WHERE oc.order_id = orders.id AND oc.is_inclusive), 0))';

    /** What is left of an order after refunds, as a share (1 = nothing refunded). */
    private const KEEP = '(1 - COALESCE(orders.refunded_total::numeric / NULLIF(orders.grand_total, 0), 0))';

    /**
     * @param  'tax'|'service'  $kind
     * @return literal-string
     */
    private static function chargeOf(string $kind): string
    {
        return "(COALESCE((SELECT SUM(oc.amount) FROM order_charges oc WHERE oc.order_id = orders.id AND oc.kind = '{$kind}'), 0))";
    }

    /**
     * Net sales of the orders in a group: menu minus discount minus inclusive tax and service, after the refunded share.
     *
     * @return literal-string
     */
    private static function netSalesExpr(): string
    {
        return 'SUM(ROUND((orders.subtotal - orders.discount_total - '.self::INCLUSIVE.') * '.self::KEEP.'))';
    }

    /** @return literal-string */
    private static function netSalesSql(): string
    {
        return self::netSalesExpr().' net_sales';
    }

    private function paidOrders(string $from, string $to): Builder
    {
        return DB::table('orders')->where('orders.outlet_id', $this->outlet->id())
            ->whereIn('orders.status', ['paid', 'refunded'])->whereBetween('orders.business_date', [$from, $to]);
    }

    /**
     * The headline numbers of one business day against the same weekday a week earlier. `revenue` is net sales (no tax, no
     * service charge); `total` is what guests paid.
     *
     * @return array{revenue: int, total: int, orders: int, average: int, last_week_revenue: int, change_percent: float|null}
     */
    public function dashboard(string $date): array
    {
        $today = $this->summary($date, $date);
        $lastWeek = $this->summary(CarbonImmutable::parse($date)->subDays(7)->toDateString(), CarbonImmutable::parse($date)->subDays(7)->toDateString());

        return [
            'revenue' => $today['net_sales'], 'total' => $today['net'], 'orders' => $today['orders'],
            'average' => $today['orders'] > 0 ? intdiv($today['net_sales'], $today['orders']) : 0,
            'last_week_revenue' => $lastWeek['net_sales'],
            'change_percent' => $lastWeek['net_sales'] > 0 ? round(($today['net_sales'] - $lastWeek['net_sales']) / $lastWeek['net_sales'] * 100, 1) : null,
        ];
    }

    /**
     * A period against the period of the same length right before it, with growth in percent for the numbers an owner watches.
     *
     * @return array{now: array<string, int>, previous: array<string, int>, growth: array<string, float|null>, previous_from: string, previous_to: string}
     */
    public function overview(string $from, string $to): array
    {
        $days = CarbonImmutable::parse($from)->diffInDays(CarbonImmutable::parse($to)) + 1;
        $previousTo = CarbonImmutable::parse($from)->subDay();
        $previousFrom = $previousTo->subDays($days - 1);
        $now = $this->summary($from, $to);
        $previous = $this->summary($previousFrom->toDateString(), $previousTo->toDateString());
        $growth = [];
        foreach (['net_sales', 'gross_sales', 'orders', 'average', 'items', 'net'] as $key) {
            $growth[$key] = $previous[$key] > 0 ? round(($now[$key] - $previous[$key]) / $previous[$key] * 100, 1) : null;
        }

        return ['now' => $now, 'previous' => $previous, 'growth' => $growth, 'previous_from' => $previousFrom->toDateString(), 'previous_to' => $previousTo->toDateString()];
    }

    /**
     * Tax and service charge collected per business day, the numbers behind the monthly tax payment (PB1).
     *
     * @return list<array{date: string, orders: int, net_sales: int, tax: int, service: int}>
     */
    public function taxByDay(string $from, string $to): array
    {
        $rows = $this->paidOrders($from, $to)->selectRaw(
            "to_char(orders.business_date,'YYYY-MM-DD') date, COUNT(*) orders, COALESCE(".self::netSalesExpr().',0) net_sales, '
            .'COALESCE(SUM(ROUND('.self::chargeOf('tax').' * '.self::KEEP.')),0) tax, COALESCE(SUM(ROUND('.self::chargeOf('service').' * '.self::KEEP.')),0) service'
        )->groupByRaw('1')->orderByRaw('1')->get()->map(fn (stdClass $r) => [
            'date' => (string) $r->date, 'orders' => (int) $r->orders, 'net_sales' => (int) $r->net_sales, 'tax' => (int) $r->tax, 'service' => (int) $r->service,
        ]);

        return array_values($rows->all());
    }

    /**
     * `net` is what guests paid after refunds (total received); `net_sales` is the sales figure without tax and service charge.
     *
     * @return array{orders: int, subtotal: int, gross_sales: int, discounts: int, charges: int, tax: int, service: int, rounding: int, gross: int, refunds: int, net: int, net_sales: int, items: int, average: int}
     */
    public function summary(string $from, string $to): array
    {
        $r = $this->paidOrders($from, $to)->selectRaw(
            'COUNT(*) orders, COALESCE(SUM(grand_total),0) gross, COALESCE(SUM(refunded_total),0) refunds, COALESCE(SUM(discount_total),0) discounts, COALESCE(SUM(subtotal),0) subtotal, '
            .'COALESCE(SUM(charge_total),0) charges, COALESCE(SUM(rounding),0) rounding, COALESCE('.self::netSalesExpr().',0) net_sales, '
            .'COALESCE(SUM(ROUND('.self::chargeOf('tax').' * '.self::KEEP.')),0) tax, COALESCE(SUM(ROUND('.self::chargeOf('service').' * '.self::KEEP.')),0) service, '
            ."COALESCE(SUM((SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi WHERE oi.order_id = orders.id AND oi.status IN ('new','preparing','ready') AND oi.voided_at IS NULL)),0) items"
        )->sole();
        $orders = (int) $r->orders;

        return [
            'orders' => $orders, 'gross' => (int) $r->gross, 'refunds' => (int) $r->refunds, 'net' => (int) $r->gross - (int) $r->refunds, 'discounts' => (int) $r->discounts,
            'subtotal' => (int) $r->subtotal, 'gross_sales' => (int) $r->gross + (int) $r->discounts, 'charges' => (int) $r->charges, 'tax' => (int) $r->tax, 'service' => (int) $r->service, 'rounding' => (int) $r->rounding,
            'net_sales' => (int) $r->net_sales, 'items' => (int) $r->items,
            'average' => $orders > 0 ? intdiv((int) $r->net_sales, $orders) : 0,
        ];
    }

    /**
     * Member activity of the period: how much members spent, and the points handed out and paid back as a discount.
     *
     * @return array{orders: int, spent: int, share: float, new_members: int, points_earned: int, points_redeemed: int, redeemed_amount: int}
     */
    public function memberSummary(string $from, string $to): array
    {
        $oid = $this->outlet->id();
        $m = $this->paidOrders($from, $to)->whereNotNull('orders.customer_id')->selectRaw('COUNT(*) orders, COALESCE(SUM(orders.grand_total - orders.refunded_total),0) spent')->first();
        $all = (int) $this->paidOrders($from, $to)->count();
        $orders = (int) ($m->orders ?? 0);
        $earned = (int) DB::table('customer_points')->join('orders', 'orders.id', '=', 'customer_points.order_id')
            ->where('orders.outlet_id', $oid)->whereIn('orders.status', ['paid', 'refunded'])->whereBetween('orders.business_date', [$from, $to])
            ->where('customer_points.type', 'earn')->sum('customer_points.points');
        $redeem = $this->paidOrders($from, $to)->join('discounts', 'discounts.order_id', '=', 'orders.id')
            ->whereNull('discounts.removed_at')->where('discounts.reason', 'like', MemberService::REDEEM_LIKE)
            ->selectRaw('COALESCE(SUM(discounts.amount),0) amount, COALESCE(SUM(orders.points_redeemed),0) points')->first();
        $new = (int) DB::table('customers')->where('outlet_id', $oid)->whereBetween(DB::raw('customers.created_at::date'), [$from, $to])->count();

        return [
            'orders' => $orders, 'spent' => (int) ($m->spent ?? 0), 'share' => $all > 0 ? round($orders / $all * 100, 1) : 0.0, 'new_members' => $new,
            'points_earned' => $earned, 'points_redeemed' => (int) ($redeem->points ?? 0), 'redeemed_amount' => (int) ($redeem->amount ?? 0),
        ];
    }

    /** @return Collection<int, stdClass> rows with `label`, `display`, `orders`, `total`, and for order dimensions `gross_sales`, `subtotal`, `discount`, `charges`, `rounding`, `refunds`, `average` */
    public function by(string $dimension, string $from, string $to, ?int $cashierId = null, ?int $productId = null): Collection
    {
        $q = match ($dimension) {
            'day' => $this->paidOrders($from, $to)->selectRaw("to_char(orders.business_date,'YYYY-MM-DD') label, COUNT(*) orders, SUM(grand_total - refunded_total) total, SUM(orders.subtotal) subtotal, SUM(orders.discount_total) discount, SUM(orders.charge_total) charges, SUM(orders.rounding) rounding, SUM(orders.refunded_total) refunds, ".self::netSalesSql())->groupByRaw('1')->orderByRaw('1'),
            'hour' => $this->paidOrders($from, $to)->selectRaw("to_char(orders.closed_at,'HH24') || ':00' label, COUNT(*) orders, SUM(grand_total - refunded_total) total, SUM(orders.subtotal) subtotal, SUM(orders.discount_total) discount, SUM(orders.charge_total) charges, SUM(orders.rounding) rounding, SUM(orders.refunded_total) refunds, ".self::netSalesSql())->groupByRaw('1')->orderByRaw('1'),
            'type' => $this->paidOrders($from, $to)->selectRaw('orders.type label, COUNT(*) orders, SUM(grand_total - refunded_total) total, SUM(orders.subtotal) subtotal, SUM(orders.discount_total) discount, SUM(orders.charge_total) charges, SUM(orders.rounding) rounding, SUM(orders.refunded_total) refunds, '.self::netSalesSql())->groupByRaw('1')->orderByRaw('3 desc'),
            'cashier' => $this->paidOrders($from, $to)->join('users', 'users.id', '=', 'orders.opened_by')->selectRaw('users.name label, COUNT(*) orders, SUM(grand_total - refunded_total) total, SUM(orders.subtotal) subtotal, SUM(orders.discount_total) discount, SUM(orders.charge_total) charges, SUM(orders.rounding) rounding, SUM(orders.refunded_total) refunds, '.self::netSalesSql())->groupByRaw('1')->orderByRaw('3 desc'),
            'product' => $this->itemQuery($from, $to)->selectRaw('order_items.name_snapshot label, SUM(order_items.qty) orders, SUM(order_items.line_total) total')->groupByRaw('1')->orderByRaw('3 desc'),
            // every menu item with what sold on its own and what sold inside bundles, as one number per item
            'menu_all' => $this->menuWithBundles($from, $to),
            // sold variants, one row per menu item and variant ("Americano (Large)"); items without a variant are left out
            'variant' => $this->variants($from, $to, $productId),
            // chosen options (sugar level, topping...) and the picks inside bundles: how often, and the extra money they brought in
            'modifier' => $this->options($from, $to, $productId),
            'category' => $this->itemQuery($from, $to)->join('products', 'products.id', '=', 'order_items.product_id')->join('categories', 'categories.id', '=', 'products.category_id')
                ->selectRaw('categories.name label, SUM(order_items.qty) orders, SUM(order_items.line_total) total')->groupByRaw('1')->orderByRaw('3 desc'),
            'method' => DB::table('payments')->join('orders', 'orders.id', '=', 'payments.order_id')->join('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
                ->where('orders.outlet_id', $this->outlet->id())->whereBetween('orders.business_date', [$from, $to])
                ->selectRaw('payment_methods.name label, COUNT(*) orders, SUM(payments.amount - payments.refunded_total) total')->groupByRaw('1')->orderByRaw('3 desc'),
            'receiver' => DB::table('payments')->join('orders', 'orders.id', '=', 'payments.order_id')->join('users', 'users.id', '=', 'payments.received_by')
                ->where('orders.outlet_id', $this->outlet->id())->whereBetween('orders.business_date', [$from, $to])
                ->selectRaw('users.name label, COUNT(DISTINCT payments.order_id) orders, SUM(payments.amount - payments.refunded_total) total')->groupByRaw('1')->orderByRaw('3 desc'),
            default => throw new \InvalidArgumentException('Dimensi laporan tidak dikenal.'),
        };

        return $q->get()->map(function (stdClass $r) use ($dimension): stdClass {
            $row = new stdClass;
            $row->label = (string) $r->label;
            $row->orders = (int) $r->orders;
            $row->total = (int) $r->total;
            $row->subtotal = (int) ($r->subtotal ?? 0);
            $row->discount = (int) ($r->discount ?? 0);
            $row->charges = (int) ($r->charges ?? 0);
            $row->rounding = (int) ($r->rounding ?? 0);
            $row->refunds = (int) ($r->refunds ?? 0);
            $row->net_sales = (int) ($r->net_sales ?? 0);
            $row->direct = (int) ($r->direct_qty ?? 0);
            $row->bundle = (int) ($r->bundle_qty ?? 0);
            $row->gross_sales = $row->total + $row->refunds + $row->discount;
            $row->average = $row->orders > 0 ? intdiv($row->net_sales ?: $row->total, $row->orders) : 0;
            $row->display = $this->display($dimension, $row->label);

            return $row;
        });
    }

    /** Human label for a group: dates and order types are shown the way people read them. */
    private function display(string $dimension, string $label): string
    {
        return match ($dimension) {
            'day' => CarbonImmutable::parse($label)->translatedFormat('D, d M Y'),
            'type' => self::TYPE_LABELS[$label] ?? $label,
            default => $label,
        };
    }

    /**
     * One row per paid or refunded order: when, who, how it was paid and the full money breakdown.
     *
     * @return Collection<int, stdClass>
     */
    public function transactions(string $from, string $to): Collection
    {
        $methods = "(SELECT string_agg(DISTINCT pm.name, ', ') FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id WHERE p.order_id = orders.id)";
        $items = "(SELECT string_agg(oi.qty || 'x ' || oi.name_snapshot, '; ' ORDER BY oi.id) FROM order_items oi WHERE oi.order_id = orders.id AND oi.status IN ('new','preparing','ready'))";
        $like = MemberService::REDEEM_LIKE;
        $receivers = "(SELECT string_agg(DISTINCT ru.name, ', ') FROM payments p JOIN users ru ON ru.id = p.received_by WHERE p.order_id = orders.id)";

        return $this->paidOrders($from, $to)
            ->leftJoin('users as opener', 'opener.id', '=', 'orders.opened_by')->leftJoin('tables', 'tables.id', '=', 'orders.table_id')
            ->selectRaw("orders.number, orders.business_date, orders.closed_at, orders.type, orders.status, tables.name as table_name, orders.customer_name, (SELECT c.name FROM customers c WHERE c.id = orders.customer_id) as member_name, (SELECT COALESCE(SUM(d.amount),0) FROM discounts d WHERE d.order_id = orders.id AND d.removed_at IS NULL AND d.reason LIKE '{$like}') as points_amount, opener.name as recorder, {$receivers} as receiver, {$methods} as methods, {$items} as items, orders.subtotal, orders.discount_total, orders.charge_total, orders.rounding, orders.grand_total, orders.refunded_total")
            ->orderBy('orders.business_date')->orderBy('orders.closed_at')->orderBy('orders.id')->get();
    }

    /** Last business date a menu item was sold, on its own or inside a bundle; null when never. */
    public function lastSoldOn(int $productId): ?string
    {
        $direct = DB::table('order_items')->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->where('orders.outlet_id', $this->outlet->id())->whereIn('orders.status', ['paid', 'refunded'])
            ->where('order_items.status', '!=', 'voided')->whereNull('order_items.comp_type');
        $own = (clone $direct)->where('order_items.product_id', $productId)->max('orders.business_date');
        $inBundle = (clone $direct)->whereNotNull('order_items.bundle_snapshot')
            ->whereRaw('EXISTS (SELECT 1 FROM jsonb_array_elements(order_items.bundle_snapshot::jsonb) p WHERE (p->>\'product_id\')::bigint = ?)', [$productId])->max('orders.business_date');
        $latest = collect([$own, $inBundle])->filter()->max();

        return $latest === null ? null : substr((string) $latest, 0, 10);
    }

    /** One row per menu item: portions sold on their own plus portions inside bundles. Bundles themselves are not rows. */
    private function menuWithBundles(string $from, string $to): Builder
    {
        $direct = $this->itemQuery($from, $to)->whereNull('order_items.bundle_snapshot')
            ->join('products as dp', 'dp.id', '=', 'order_items.product_id')
            ->selectRaw('dp.name label, order_items.qty orders, order_items.line_total total, order_items.qty direct_qty, 0 bundle_qty');
        $inBundle = $this->bundleParts($from, $to)
            ->join('products as pp', fn ($j) => $j->whereRaw("pp.id = (bp.part->>'product_id')::bigint"))
            ->selectRaw("pp.name label, order_items.qty * (bp.part->>'qty')::int orders, 0 total, 0 direct_qty, order_items.qty * (bp.part->>'qty')::int bundle_qty");

        return DB::query()->fromSub($direct->unionAll($inBundle), 'u')
            ->selectRaw('label, SUM(orders) orders, SUM(total) total, SUM(direct_qty) direct_qty, SUM(bundle_qty) bundle_qty')->groupByRaw('1')->orderByRaw('2 desc, 3 desc');
    }

    /** Sold variants; narrowed to one menu item it also counts the variants picked inside bundles. */
    private function variants(string $from, string $to, ?int $productId): Builder
    {
        $direct = $this->itemQuery($from, $to)->whereNotNull('order_items.variant_id')->when($productId, fn (Builder $q) => $q->where('order_items.product_id', $productId))
            ->selectRaw('order_items.name_snapshot label, order_items.qty orders, order_items.line_total total');
        if ($productId !== null) {
            $direct->unionAll($this->bundleParts($from, $to)->whereRaw("(bp.part->>'product_id')::bigint = ?", [$productId])->whereRaw("bp.part->>'variant_id' IS NOT NULL")
                ->selectRaw("bp.part->>'name' label, order_items.qty * (bp.part->>'qty')::int orders, 0 total"));
        }

        return DB::query()->fromSub($direct, 'u')->selectRaw('label, SUM(orders) orders, SUM(total) total')->groupByRaw('1')->orderByRaw('2 desc, 3 desc');
    }

    /** Chosen options; narrowed to one menu item it also counts the options picked for it inside bundles. */
    private function options(string $from, string $to, ?int $productId): Builder
    {
        $direct = $this->itemQuery($from, $to)->when($productId, fn (Builder $q) => $q->where('order_items.product_id', $productId))
            ->whereRaw("jsonb_typeof(order_items.modifiers_snapshot) = 'array'")
            ->crossJoin(DB::raw('lateral jsonb_array_elements(order_items.modifiers_snapshot) as m(opt)'))
            ->selectRaw("CASE WHEN COALESCE(m.opt->>'group', '') = '' THEN m.opt->>'name' ELSE (m.opt->>'group') || ': ' || (m.opt->>'name') END label, order_items.qty orders, order_items.qty * COALESCE((m.opt->>'price_delta')::int, 0) total");
        if ($productId !== null) {
            $direct->unionAll($this->bundleParts($from, $to)->whereRaw("(bp.part->>'product_id')::bigint = ?", [$productId])
                ->crossJoin(DB::raw("lateral jsonb_array_elements_text(COALESCE(bp.part->'modifier_ids', '[]'::jsonb)) as mid(id)"))
                ->join('modifiers', fn ($j) => $j->whereRaw('modifiers.id = mid.id::bigint'))
                ->join('modifier_groups', 'modifier_groups.id', '=', 'modifiers.modifier_group_id')
                ->selectRaw("modifier_groups.name || ': ' || modifiers.name label, order_items.qty * (bp.part->>'qty')::int orders, order_items.qty * (bp.part->>'qty')::int * modifiers.price_delta total"));
        }

        return DB::query()->fromSub($direct, 'u')->selectRaw('label, SUM(orders) orders, SUM(total) total')->groupByRaw('1')->orderByRaw('2 desc, 3 desc');
    }

    /** Sold bundle lines, one row per menu item inside (alias bp.part holds that item's snapshot). */
    private function bundleParts(string $from, string $to): Builder
    {
        return $this->itemQuery($from, $to)->whereNotNull('order_items.bundle_snapshot')
            ->crossJoin(DB::raw('lateral jsonb_array_elements(order_items.bundle_snapshot::jsonb) as bp(part)'));
    }

    private function itemQuery(string $from, string $to): Builder
    {
        return DB::table('order_items')->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->where('orders.outlet_id', $this->outlet->id())->whereIn('orders.status', ['paid', 'refunded'])
            ->whereBetween('orders.business_date', [$from, $to])->whereIn('order_items.status', ['new', 'preparing', 'ready'])->whereNull('order_items.comp_type');
    }

    /**
     * Discounts, voids, refunds and comps with who did it and who approved.
     *
     * @return array{discounts: Collection<int, stdClass>, voids: Collection<int, stdClass>, refunds: Collection<int, stdClass>, comps: Collection<int, stdClass>}
     */
    public function adjustments(string $from, string $to): array
    {
        $oid = $this->outlet->id();
        $discounts = DB::table('discounts')->join('orders', 'orders.id', '=', 'discounts.order_id')
            ->leftJoin('users as cu', 'cu.id', '=', 'discounts.created_by')->leftJoin('users as au', 'au.id', '=', 'discounts.approved_by')
            ->where('orders.outlet_id', $oid)->whereBetween('orders.business_date', [$from, $to])->whereNull('discounts.removed_at')
            ->select('orders.number', 'orders.business_date as date', 'discounts.created_at as at', 'discounts.type', 'discounts.value', 'discounts.amount', 'discounts.reason', 'cu.name as actor', 'au.name as approver')->get();

        $voids = DB::table('order_items')->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->leftJoin('users as vu', 'vu.id', '=', 'order_items.voided_by')->leftJoin('users as au', 'au.id', '=', 'order_items.void_approved_by')
            ->where('orders.outlet_id', $oid)->whereBetween('orders.business_date', [$from, $to])->whereNotNull('order_items.voided_at')
            ->select('orders.number', 'orders.business_date as date', 'order_items.voided_at as at', 'order_items.name_snapshot as item', 'order_items.qty', 'order_items.line_total as amount', 'order_items.void_reason as reason', 'vu.name as actor', 'au.name as approver')->get();

        $refunds = DB::table('refunds')->join('orders', 'orders.id', '=', 'refunds.order_id')->leftJoin('users as au', 'au.id', '=', 'refunds.approved_by')
            ->where('orders.outlet_id', $oid)->whereBetween('orders.business_date', [$from, $to])
            ->select('orders.number', 'orders.business_date as date', 'refunds.created_at as at', 'refunds.amount', 'refunds.reason', 'au.name as approver')->get();

        $comps = DB::table('order_items')->join('orders', 'orders.id', '=', 'order_items.order_id')->leftJoin('users as au', 'au.id', '=', 'order_items.comp_approved_by')
            ->where('orders.outlet_id', $oid)->whereBetween('orders.business_date', [$from, $to])->whereNotNull('order_items.comp_type')
            ->select('orders.number', 'orders.business_date as date', 'order_items.name_snapshot as item', 'order_items.qty', 'order_items.line_total as amount', 'order_items.comp_type as type', 'order_items.comp_reason as reason', 'au.name as approver')->get();

        return compact('discounts', 'voids', 'refunds', 'comps');
    }
}
