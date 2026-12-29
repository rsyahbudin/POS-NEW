<?php

namespace App\Domain\Reporting;

use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingPayment;
use App\Domain\Floor\Models\Table;
use App\Domain\Payment\Models\PaymentMethod;
use Illuminate\Database\Eloquent\Collection;

/** Bookings by arrival date: the list, what the kitchen has to prepare, and the down payments received. */
class BookingReports
{
    private const STATUS = ['pending' => 'Menunggu', 'confirmed' => 'Terkonfirmasi', 'cancelled' => 'Batal'];

    /**
     * @return array{summary: array<string, int>, bookings: list<array<string, mixed>>, menu: list<array{date: string, name: string, options: string, qty: int, total: int}>, payments: list<array<string, mixed>>}
     */
    public function build(int $outletId, string $from, string $to, string $kind = 'ramadan'): array
    {
        /** @var Collection<int, Booking> $bookings */
        $bookings = Booking::query()->with(['payments', 'order:id,number'])->where('outlet_id', $outletId)->where('kind', $kind)
            ->whereBetween('date', [$from, $to])->orderBy('date')->orderBy('created_at')->get();
        $methods = PaymentMethod::query()->where('outlet_id', $outletId)->pluck('name', 'id');
        $tables = Table::query()->where('outlet_id', $outletId)->pluck('name', 'id');
        $active = $bookings->where('status', '!=', 'cancelled');

        $menu = [];
        foreach ($active as $b) {
            foreach ($b->lines as $line) {
                $row = $line['row'];
                // package choices are part of what has to be cooked, so they split the line
                $options = implode(', ', [
                    ...array_column($row['modifiers_snapshot'] ?? [], 'name'),
                    ...array_map(fn (array $p) => trim($p['name'].($p['modifiers'] ?? [] ? ' ('.implode(', ', $p['modifiers']).')' : '')), $row['bundle_snapshot'] ?? []),
                ]);
                $key = $b->date->format('Y-m-d').'|'.$row['name_snapshot'].'|'.$options;
                $menu[$key] ??= ['date' => $b->date->format('Y-m-d'), 'name' => $row['name_snapshot'], 'options' => $options, 'qty' => 0, 'total' => 0];
                $menu[$key]['qty'] += (int) $row['qty'];
                $menu[$key]['total'] += (int) $row['line_total'];
            }
        }
        ksort($menu);

        $list = $bookings->map(fn (Booking $b) => [
            'date' => $b->date->format('Y-m-d'), 'code' => $b->code, 'name' => $b->name, 'phone' => $b->phone, 'instagram' => $b->instagram, 'pax' => $b->pax,
            'status' => self::STATUS[$b->status] ?? $b->status, 'cancelled' => $b->status === 'cancelled',
            'source' => $b->source === 'staff' ? 'Tim' : 'Online', 'table' => implode(', ', array_filter(array_map(fn (int $t) => $tables[$t] ?? null, $b->table_ids ?? []))) ?: null,
            'menu' => implode('; ', array_map(fn (array $l) => $l['row']['qty'].'x '.$l['row']['name_snapshot'], $b->lines)),
            'total' => $b->total, 'dp_required' => $b->dp_required, 'paid' => $b->paid(),
            'dp' => match ($b->dp_outcome) {
                'forfeited' => 'Hangus', 'returned' => 'Dikembalikan', default => ''
            },
            'order' => $b->order?->number,
        ])->values()->all();

        $payments = $bookings->flatMap(fn (Booking $b) => $b->payments->where('status', 'paid')->map(fn (BookingPayment $p) => [
            'paid_at' => $p->paid_at?->format('Y-m-d H:i'), 'date' => $b->date->format('Y-m-d'), 'code' => $b->code, 'name' => $b->name,
            'method' => $methods[$p->payment_method_id] ?? '-', 'amount' => $p->amount,
        ]))->sortBy('paid_at')->values()->all();

        return [
            'summary' => [
                'bookings' => $active->count(),
                'cancelled' => $bookings->count() - $active->count(),
                'pax' => (int) $active->sum('pax'),
                'total' => (int) $active->sum('total'),
                'paid' => (int) $active->sum(fn (Booking $b) => $b->paid()),
                'forfeited' => (int) $bookings->where('dp_outcome', 'forfeited')->sum(fn (Booking $b) => $b->paid()),
            ],
            'bookings' => array_values($list),
            'menu' => array_values($menu),
            'payments' => array_values($payments),
        ];
    }
}
