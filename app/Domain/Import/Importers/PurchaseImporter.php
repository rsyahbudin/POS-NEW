<?php

namespace App\Domain\Import\Importers;

use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Domain\Inventory\InventoryService;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Inventory\Models\Supplier;
use App\Domain\Inventory\Units;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Models\User;
use App\Support\Audit;
use App\Support\BusinessDate;
use Carbon\CarbonImmutable;
use Throwable;

/**
 * Purchase list: quantity in the typed unit + total paid. Unit cost is derived as total ÷ base qty.
 * Pemasok is per Excel row (different shops → separate purchase notes). Stock updates immediately.
 */
class PurchaseImporter extends Importer
{
    private const MAX_QTY = 1_000_000.0;

    private const MAX_TOTAL = 500_000_000.0;

    private const MAX_UNIT_COST = 50_000_000.0;

    public function key(): string
    {
        return 'purchase';
    }

    /** Managers (with import permission) and shopping staff. */
    public function allows(User $user): bool
    {
        return ($user->can('manage-inventory') && $user->can('import-data')) || $user->can('record-purchase');
    }

    public function title(): string
    {
        return 'Pembelian stok';
    }

    public function permission(): string
    {
        return 'manage-inventory';
    }

    public function columns(): array
    {
        return [
            'name' => ['label' => 'Bahan', 'aliases' => ['nama bahan', 'nama', 'item'], 'required' => true],
            'unit' => ['label' => 'Satuan', 'aliases' => ['unit']],
            'qty' => ['label' => 'Jumlah', 'aliases' => ['qty', 'kuantitas'], 'required' => true],
            'total' => ['label' => 'Total harga', 'aliases' => ['total', 'jumlah harga', 'bayar', 'harga total'], 'required' => true],
            'supplier' => ['label' => 'Pemasok', 'aliases' => ['supplier', 'toko', 'nama pemasok', 'vendor']],
        ];
    }

    public function extraFields(): array
    {
        return [
            ['key' => 'purchased_on', 'label' => 'Tanggal pembelian', 'type' => 'date', 'default' => now()->toDateString()],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Isi Jumlah (sesuai Satuan) dan Total harga yang dibayar untuk baris itu. Harga per satuan dihitung sistem (total ÷ jumlah dasar). Lihat sheet Contoh.',
            '2. Satuan = satuan angka Jumlah: dasar bahan (g/ml/pcs), kg/liter, atau kemasan terdaftar (botol, dus). Di luar daftar ditolak.',
            '3. Contoh: beli 2 botol sirup (1 botol = 750 ml) seharga Rp90.000 → Satuan "botol", Jumlah 2, Total 90000. Sistem catat 1.500 ml dengan harga per ml = 60.',
            '4. Pemasok diisi per baris (boleh beda toko). Baris dengan pemasok sama digabung jadi satu nota; beda pemasok = nota terpisah. Kosong = tanpa pemasok.',
            '5. Baris kosong (hanya nama bahan) dilewati. Angka: 15000 atau 15.000.',
            '6. Bahan BARU hanya manager: nama + satuan dasar g/ml/pcs. Bahan nonaktif ditolak. Kemasan diatur di Stok & Bahan.',
            '7. Tanggal di layar impor. Stok langsung bertambah (hanya user berizin catat belanja / kelola stok).',
        ];
    }

    public function exampleRows(): array
    {
        return [
            ['Biji kopi', 'g', 1000, 70000, 'Toko Kopi Jaya'],
            ['Sirup vanila', 'botol', 2, 90000, 'Grosir Sirup'],
            ['Susu', 'l', 5, 90000, 'Toko Kopi Jaya'],
        ];
    }

    public function templateRows(int $outletId): array
    {
        return $this->ingredients($outletId)->where('is_active', true)->sortBy('name')->map(fn (Ingredient $i) => [$i->name, $i->unit, '', '', ''])->values()->all();
    }

    public function lists(int $outletId): array
    {
        $units = [];
        foreach ($this->ingredients($outletId)->where('is_active', true) as $i) {
            foreach (Units::choices($i) as $choice) {
                $units[$choice['name']] = true;
            }
        }

        $suppliers = Supplier::query()->where('outlet_id', $outletId)->orderBy('name')->pluck('name')->all();

        return [
            'name' => $this->ingredients($outletId)->pluck('name')->sort()->values()->all(),
            'unit' => array_keys($units),
            'supplier' => $suppliers,
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        $existing = $this->ingredients($ctx->outletId);
        $canCreate = $ctx->user->can('manage-inventory');
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['name'] ?? null;
            if ($name !== null && ($c['qty'] ?? null) === null && ($c['total'] ?? null) === null) {
                continue; // template row left empty
            }
            $qty = ImportNumber::parse($c['qty'] ?? null);
            $total = ImportNumber::parse($c['total'] ?? null);
            $unit = $c['unit'] ?? null;
            $supplier = trim((string) ($c['supplier'] ?? ''));
            $supplier = $supplier === '' ? null : $supplier;
            $ing = $name === null ? null : $existing->get(mb_strtolower($name));
            $baseUnit = $ing === null ? Units::base($unit) : $ing->unit;
            $baseQty = null;
            $unitError = null;
            if ($ing !== null && $qty !== null && $qty > 0) {
                [$baseQty, $unitError] = $this->toBase($ing, $unit, $qty);
            } elseif ($ing === null && $qty !== null) {
                $baseQty = $qty;
            }

            $error = match (true) {
                $name === null => 'Nama bahan kosong.',
                $qty === null || $qty <= 0 => 'Jumlah harus angka lebih dari 0.',
                $qty > self::MAX_QTY => 'Jumlah terlalu besar (maks '.number_format(self::MAX_QTY, 0, ',', '.').').',
                $total === null || $total < 0 => 'Total harga wajib diisi (angka ≥ 0).',
                $total > self::MAX_TOTAL => 'Total harga terlalu besar — periksa angka.',
                $supplier !== null && mb_strlen($supplier) > 80 => 'Nama pemasok terlalu panjang (maks 80 huruf).',
                $ing !== null && ! $ing->is_active => "Bahan \"{$name}\" nonaktif. Aktifkan dulu di Stok & Bahan.",
                $ing === null && ! $canCreate => "Bahan \"{$name}\" belum terdaftar. Minta manager menambahkannya.",
                $ing === null && $unit === null => "Bahan \"{$name}\" belum terdaftar: isi Satuan dasar (g, ml, atau pcs).",
                $ing === null && $baseUnit === null => "Satuan \"{$unit}\" tidak dikenal untuk bahan baru. Pakai g, ml, atau pcs.",
                $unitError !== null => $unitError,
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            $baseQty ??= $qty;
            if ($baseQty <= 0) {
                $out[] = $this->result($row['line'], 'error', 'Jumlah setelah konversi satuan harus lebih dari 0.', $c);

                continue;
            }
            $unitCost = (float) $total / $baseQty;
            if ($unitCost > self::MAX_UNIT_COST) {
                $out[] = $this->result($row['line'], 'error', 'Harga per satuan dasar tidak wajar — periksa jumlah dan total.', $c);

                continue;
            }
            $factor = $baseQty / $qty;
            $hint = $ing === null
                ? 'Bahan baru akan dibuat.'
                : ($factor !== 1.0
                    ? "= {$baseQty} {$ing->unit} · ≈ ".rtrim(rtrim(number_format($unitCost, 4, ',', ''), '0'), ',')." /{$ing->unit}"
                    : '≈ '.rtrim(rtrim(number_format($unitCost, 4, ',', ''), '0'), ',')." /{$ing->unit}");
            if ($supplier !== null) {
                $hint .= " · {$supplier}";
            }
            $out[] = $this->result($row['line'], $ing === null ? 'new' : 'ok', $hint, $c, [
                'name' => $name, 'base_unit' => $baseUnit, 'qty' => $baseQty,
                'unit_cost' => $unitCost, 'supplier' => $supplier,
            ]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        if (! $ctx->user->can('manage-inventory') && ! $ctx->user->can('record-purchase')) {
            throw new OrderException('Tidak punya izin mencatat belanja.');
        }

        $existing = $this->ingredients($ctx->outletId);
        $groups = [];
        $created = 0;
        foreach ($results as $r) {
            $rec = $r['record'];
            $ing = $existing->get(mb_strtolower($rec['name']));
            if ($ing === null) {
                if (! $ctx->user->can('manage-inventory')) {
                    throw new OrderException("Bahan \"{$rec['name']}\" belum terdaftar.");
                }
                $ing = Ingredient::create(['outlet_id' => $ctx->outletId, 'name' => $rec['name'], 'unit' => $rec['base_unit']]);
                $existing->put(mb_strtolower($rec['name']), $ing);
                $created++;
            } elseif (! $ing->is_active) {
                throw new OrderException("Bahan \"{$rec['name']}\" nonaktif.");
            }
            $supplierName = isset($rec['supplier']) ? trim((string) $rec['supplier']) : '';
            if (mb_strlen($supplierName) > 80) {
                throw new OrderException('Nama pemasok terlalu panjang.');
            }
            $key = $supplierName === '' ? '' : mb_strtolower($supplierName);
            $groups[$key] ??= ['supplier' => $supplierName === '' ? null : $supplierName, 'items' => []];
            $groups[$key]['items'][] = ['ingredient_id' => $ing->id, 'qty' => $rec['qty'], 'unit_cost' => $rec['unit_cost']];
        }

        $date = $this->purchasedOn($ctx);
        $itemCount = 0;
        $grandTotal = 0;
        $notes = 0;
        foreach ($groups as $group) {
            $supplierName = $group['supplier'];
            $supplier = null;
            if ($supplierName !== null) {
                $supplier = Supplier::query()->where('outlet_id', $ctx->outletId)->whereRaw('lower(name) = ?', [mb_strtolower($supplierName)])->first();
                if ($supplier === null && $ctx->user->can('manage-suppliers')) {
                    $supplier = Supplier::create(['outlet_id' => $ctx->outletId, 'name' => $supplierName]);
                }
            }
            $purchase = app(InventoryService::class)->submitPurchase($ctx->outletId, [
                'supplier' => $supplierName, 'supplier_id' => $supplier?->id, 'purchased_on' => $date, 'note' => 'Impor Excel', 'items' => $group['items'],
            ], $ctx->user);
            Audit::log('import.purchase', $purchase, [
                'items' => count($group['items']), 'new_ingredients' => $created, 'status' => $purchase->status, 'supplier' => $supplierName,
            ], $ctx->user);
            $itemCount += count($group['items']);
            $grandTotal += (int) $purchase->total;
            $notes++;
        }

        $msg = $notes > 1
            ? "Pembelian dicatat: {$notes} nota, {$itemCount} bahan"
            : 'Pembelian dicatat: '.$itemCount.' bahan';

        return $msg.($created > 0 ? " ({$created} bahan baru dibuat)" : '').', total Rp '.number_format($grandTotal, 0, ',', '.').'.';
    }

    private function purchasedOn(ImportContext $ctx): string
    {
        $raw = trim((string) ($ctx->extra['purchased_on'] ?? ''));
        if ($raw === '') {
            return BusinessDate::for();
        }

        try {
            $d = CarbonImmutable::parse($raw)->startOfDay();
        } catch (Throwable) {
            throw new OrderException('Tanggal pembelian tidak valid.');
        }

        if ($d->gt(now()->addDay()->startOfDay())) {
            throw new OrderException('Tanggal pembelian tidak boleh di masa depan.');
        }
        if ($d->lt(now()->subYears(5)->startOfDay())) {
            throw new OrderException('Tanggal pembelian terlalu lama (maks 5 tahun).');
        }

        return $d->toDateString();
    }
}
