<?php

namespace App\Console\Commands;

use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Ordering\Models\OrderItem;
use App\Domain\Payment\Actions\CorrectSaleAction;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * One-off fix for sales of a day that were keyed in with a wrong price or a doubled option.
 * It is a dry run unless --apply is given, and every order is corrected through CorrectSaleAction
 * (bill, payment, journal and the cash count of a closed shift follow).
 */
class CorrectSales extends Command
{
    protected $signature = 'pos:correct-sales
        {date : Tanggal bisnis penjualan, format YYYY-MM-DD}
        {--list : Tampilkan nama menu, harga, dan opsi dobel di tanggal itu, lalu berhenti}
        {--set=* : Harga benar satu unit menu TANPA opsi, format "Nama menu=harga" (boleh diulang)}
        {--dedupe-options : Hapus opsi yang tercatat dobel di satu item (harga item dikurangi harga opsi itu)}
        {--apply : Simpan perubahan. Tanpa ini hanya pratinjau}
        {--reason= : Alasan koreksi (wajib dengan --apply)}
        {--as= : Email user yang dicatat di jejak aktivitas}';

    protected $description = 'Koreksi harga menu dan opsi dobel pada penjualan lunas di satu tanggal (pratinjau dulu, simpan dengan --apply).';

    public function handle(CorrectSaleAction $correct): int
    {
        $date = $this->argument('date');
        if (! is_string($date) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
            $this->error('Tanggal harus berformat YYYY-MM-DD.');

            return self::FAILURE;
        }

        $orders = Order::query()->where('status', 'paid')->where('business_date', $date)->with('items')->orderBy('id')->get();
        if ($orders->isEmpty()) {
            $this->warn("Tidak ada penjualan lunas pada {$date}.");

            return self::SUCCESS;
        }

        if ($this->option('list')) {
            $this->list($orders);

            return self::SUCCESS;
        }

        $set = $this->parseSet();
        if ($set === null) {
            return self::FAILURE;
        }
        $dedupe = (bool) $this->option('dedupe-options');
        if ($set === [] && ! $dedupe) {
            $this->error('Isi --set="Nama menu=harga" dan/atau --dedupe-options. Lihat isinya dulu dengan --list.');

            return self::FAILURE;
        }
        $apply = (bool) $this->option('apply');
        $reasonOption = $this->option('reason');
        $reason = is_string($reasonOption) ? trim($reasonOption) : '';
        if ($apply && $reason === '') {
            $this->error('--apply butuh --reason="alasan koreksi".');

            return self::FAILURE;
        }
        $email = $this->option('as');
        $actor = is_string($email) && $email !== '' ? User::query()->where('email', $email)->first() : null;
        if (is_string($email) && $email !== '' && $actor === null) {
            $this->error('User dengan email itu tidak ditemukan.');

            return self::FAILURE;
        }

        $matched = [];
        $rows = [];
        $skipped = [];
        $before = 0;
        $after = 0;
        $plans = [];
        foreach ($orders as $order) {
            $lines = [];
            foreach ($order->items->whereNull('voided_at') as $item) {
                $plan = $this->plan($item, $set, $dedupe);
                if ($plan === null) {
                    continue;
                }
                $lines[$item->id] = $plan;
                if (isset($set[mb_strtolower($item->name_snapshot)])) {
                    $matched[mb_strtolower($item->name_snapshot)] = true;
                }
            }
            if ($lines !== []) {
                $plans[] = [$order, $lines];
            }
        }

        foreach (array_diff(array_keys($set), array_keys($matched)) as $name) {
            $this->warn("Menu \"{$name}\" tidak ditemukan di tanggal ini (nama harus persis, lihat --list).");
        }
        if ($plans === []) {
            $this->info('Tidak ada penjualan yang perlu dikoreksi.');

            return self::SUCCESS;
        }

        if ($apply && ! $this->option('no-interaction') && ! $this->confirm(count($plans).' penjualan akan DIUBAH permanen (pembayaran, jurnal, kas shift). Lanjut?')) {
            return self::FAILURE;
        }

        foreach ($plans as [$order, $lines]) {
            try {
                $r = $correct->handle($order, $lines, $actor, $reason, dryRun: ! $apply);
                $before += $r['before']['grand_total'];
                $after += $r['after']['grand_total'];
                $rows[] = [$order->number, number_format($r['before']['grand_total'], 0, ',', '.'), number_format($r['after']['grand_total'], 0, ',', '.'), number_format($r['after']['grand_total'] - $r['before']['grand_total'], 0, ',', '.')];
            } catch (OrderException $e) {
                $skipped[] = [$order->number, $e->getMessage()];
            }
        }

        $this->table(['Order', 'Total lama', 'Total baru', 'Selisih'], $rows);
        $this->line('Jumlah: '.number_format($before, 0, ',', '.').' → '.number_format($after, 0, ',', '.').' (selisih '.number_format($after - $before, 0, ',', '.').')');
        if ($skipped !== []) {
            $this->warn('Dilewati:');
            $this->table(['Order', 'Alasan'], $skipped);
        }
        $this->info($apply ? count($rows).' penjualan dikoreksi.' : 'Pratinjau saja, belum ada yang disimpan. Tambah --apply --reason="..." untuk menyimpan.');

        return self::SUCCESS;
    }

    /** @return array<string, int>|null  lower-cased menu name => price */
    private function parseSet(): ?array
    {
        $set = [];
        foreach ((array) $this->option('set') as $pair) {
            if (! is_string($pair) || ! str_contains($pair, '=')) {
                $this->error("Format --set salah: \"{$pair}\". Pakai \"Nama menu=harga\".");

                return null;
            }
            [$name, $price] = explode('=', $pair, 2);
            $price = preg_replace('/[^\d]/', '', $price) ?? '';
            if (trim($name) === '' || $price === '') {
                $this->error("Format --set salah: \"{$pair}\".");

                return null;
            }
            $set[mb_strtolower(trim($name))] = (int) $price;
        }

        return $set;
    }

    /**
     * @param  array<string, int>  $set
     * @return array{unit_price: int, keep: list<int>}|null null when the line is fine as it is
     */
    private function plan(OrderItem $item, array $set, bool $dedupe): ?array
    {
        $snapshot = is_array($item->modifiers_snapshot) ? array_values($item->modifiers_snapshot) : [];
        $keep = array_keys($snapshot);
        if ($dedupe) {
            $seen = [];
            $keep = [];
            foreach ($snapshot as $i => $row) {
                $key = ($row['group'] ?? '').'|'.($row['name'] ?? '').'|'.($row['price_delta'] ?? 0);
                if (! isset($seen[$key])) {
                    $seen[$key] = true;
                    $keep[] = $i;
                }
            }
        }
        $delta = fn (array $idx) => array_sum(array_map(fn (int $i) => (int) ($snapshot[$i]['price_delta'] ?? 0), $idx));
        $name = mb_strtolower($item->name_snapshot);
        $base = $set[$name] ?? $item->unit_price - $delta(array_keys($snapshot));
        $price = max(0, $base + $delta($keep));

        return $price === $item->unit_price && count($keep) === count($snapshot) ? null : ['unit_price' => $price, 'keep' => $keep];
    }

    /** @param  Collection<int, Order>  $orders */
    private function list(Collection $orders): void
    {
        $rows = $orders->flatMap->items->whereNull('voided_at')->groupBy('name_snapshot')->map(function (Collection $items, string $name) {
            $doubled = $items->filter(function (OrderItem $i) {
                $rows = is_array($i->modifiers_snapshot) ? $i->modifiers_snapshot : [];
                $keys = array_map(fn ($r) => ($r['group'] ?? '').'|'.($r['name'] ?? ''), $rows);

                return count($keys) !== count(array_unique($keys));
            })->count();

            return [
                $name, $items->sum('qty'),
                $items->pluck('unit_price')->unique()->sort()->map(fn (int $p) => number_format($p, 0, ',', '.'))->implode(', '),
                $doubled,
            ];
        })->sortKeys()->values()->all();

        $this->table(['Menu', 'Terjual', 'Harga satuan (termasuk opsi)', 'Item dgn opsi dobel'], $rows);
    }
}
