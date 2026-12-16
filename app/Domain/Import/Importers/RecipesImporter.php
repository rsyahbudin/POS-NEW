<?php

namespace App\Domain\Import\Importers;

use App\Domain\Catalog\Models\Product;
use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Inventory\Models\RecipeLine;
use App\Domain\Inventory\Units;
use App\Support\Audit;
use Illuminate\Support\Collection;

/** Recipes: one row per ingredient of a menu item. Menu items listed in the file get their whole recipe replaced. */
class RecipesImporter extends Importer
{
    public function key(): string
    {
        return 'recipes';
    }

    public function title(): string
    {
        return 'Resep menu';
    }

    public function permission(): string
    {
        return 'manage-inventory';
    }

    public function columns(): array
    {
        return [
            'product' => ['label' => 'Menu', 'aliases' => ['nama menu', 'produk', 'nama'], 'required' => true],
            'variant' => ['label' => 'Varian', 'aliases' => ['ukuran']],
            'ingredient' => ['label' => 'Bahan', 'aliases' => ['nama bahan'], 'required' => true],
            'unit' => ['label' => 'Satuan', 'aliases' => ['unit']],
            'qty' => ['label' => 'Jumlah', 'aliases' => ['qty', 'takaran'], 'required' => true],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Satu baris = satu bahan untuk SATU porsi. Menu dengan 3 bahan = 3 baris nama menu sama. Lihat sheet Contoh.',
            '2. Sheet Data: menu beresep sudah terisi. Menu tanpa resep = 1 baris kosong di kolom Bahan/Jumlah — isi saja baris itu.',
            '3. Hanya menu yang punya baris Bahan+Jumlah di file yang diganti resepnya (penuh). Baris kosong dilewati. Menu yang tidak ada di file tidak berubah. Cukup sertakan menu yang mau diubah.',
            '4. Varian: isi nama varian (mis. Large) bila bahan hanya untuk varian itu. Kosong = semua varian / tanpa varian.',
            '5. Jumlah dalam satuan dasar (sirup = ml, kopi = g). Satuan boleh kosong (pakai satuan bahan). Boleh tulis l / kg — diubah ke ml / g. Satuan lain harus kemasan yang sudah ada di bahan itu.',
            '6. Bahan BARU: tulis nama + satuan dasar g / ml / pcs — dibuat otomatis (stok 0). Menu harus sudah ada di Daftar menu (impor menu dulu bila belum).',
        ];
    }

    public function exampleRows(): array
    {
        return [
            ['Es Kopi Susu', '', 'Biji kopi', 'g', 18],
            ['Es Kopi Susu', '', 'Susu', 'ml', 150],
            ['Es Kopi Susu', '', 'Sirup vanila', 'ml', 10],
            ['Americano', 'Large', 'Biji kopi', 'g', 22],
            ['Americano', 'Large', 'Air', 'ml', 250],
        ];
    }

    public function templateRows(int $outletId): array
    {
        $products = Product::query()->where('outlet_id', $outletId)->with('variants')->orderBy('category_id')->orderBy('sort')->get();
        $names = Ingredient::query()->where('outlet_id', $outletId)->get()->keyBy('id');
        $lines = RecipeLine::query()->whereIn('product_id', $products->pluck('id'))->get()->groupBy('product_id');
        $rows = [];
        foreach ($products as $p) {
            $own = $lines->get($p->id, collect());
            if ($own->isEmpty()) {
                $rows[] = [$p->name, '', '', '', ''];

                continue;
            }
            foreach ($own as $l) {
                $rows[] = [$p->name, $l->variant_id ? ($p->variants->firstWhere('id', $l->variant_id)->name ?? '') : '', $names[$l->ingredient_id]->name ?? '', $names[$l->ingredient_id]->unit ?? '', $l->qty];
            }
        }

        return $rows;
    }

    public function lists(int $outletId): array
    {
        $units = collect(Units::suggestions($outletId))->pluck('key')->all();

        return [
            'product' => Product::query()->where('outlet_id', $outletId)->orderBy('name')->pluck('name')->all(),
            'ingredient' => $this->ingredients($outletId)->pluck('name')->sort()->values()->all(),
            'unit' => array_values(array_unique([...$units, 'kg', 'l'])),
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        /** @var Collection<string, Product> $products */
        $products = Product::query()->where('outlet_id', $ctx->outletId)->with('variants')->get()->keyBy(fn (Product $p) => mb_strtolower($p->name));
        $existing = $this->ingredients($ctx->outletId);
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['product'] ?? null;
            if ($name !== null && ($c['ingredient'] ?? null) === null && ($c['qty'] ?? null) === null) {
                continue; // menu without a recipe yet, left blank
            }
            $product = $name === null ? null : $products->get(mb_strtolower($name));
            $variantName = $c['variant'] ?? null;
            $variant = $variantName && $product ? $product->variants->first(fn ($v) => mb_strtolower($v->name) === mb_strtolower($variantName)) : null;
            $ingName = $c['ingredient'] ?? null;
            $ing = $ingName === null ? null : $existing->get(mb_strtolower($ingName));
            $qty = ImportNumber::parse($c['qty'] ?? null);
            $unit = $c['unit'] ?? null;
            $baseUnit = $ing === null ? Units::base($unit) : $ing->unit;
            $base = null;
            $unitError = null;
            if ($ing !== null && $qty !== null && $qty > 0) {
                [$base, $unitError] = $this->toBase($ing, $unit, $qty);
            }

            $error = match (true) {
                $name === null => 'Nama menu kosong.',
                $product === null => "Menu \"{$name}\" tidak ditemukan.",
                $variantName !== null && $variant === null => "Varian \"{$variantName}\" tidak ada di menu {$name}.",
                $ingName === null => 'Nama bahan kosong.',
                $qty === null || $qty <= 0 => 'Jumlah harus angka lebih dari 0.',
                $ing === null && $unit === null => "Bahan \"{$ingName}\" belum terdaftar: isi Satuan dasar (g, ml, atau pcs).",
                $ing === null && $baseUnit === null => "Satuan \"{$unit}\" tidak dikenal untuk bahan baru. Pakai g, ml, atau pcs.",
                $unitError !== null => $unitError,
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            $out[] = $this->result($row['line'], $ing === null ? 'new' : 'ok', $ing === null ? 'Bahan baru akan dibuat.' : null, $c, [
                'product_id' => $product?->id, 'variant_id' => $variant?->id, 'ingredient' => $ingName, 'unit' => $baseUnit, 'qty' => $base ?? $qty,
            ]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        $existing = $this->ingredients($ctx->outletId);
        $byProduct = [];
        $created = 0;
        foreach ($results as $r) {
            $rec = $r['record'];
            $ing = $existing->get(mb_strtolower($rec['ingredient']));
            if ($ing === null) {
                $ing = Ingredient::create(['outlet_id' => $ctx->outletId, 'name' => $rec['ingredient'], 'unit' => $rec['unit']]);
                $existing->put(mb_strtolower($rec['ingredient']), $ing);
                $created++;
            }
            $byProduct[$rec['product_id']][] = ['variant_id' => $rec['variant_id'], 'ingredient_id' => $ing->id, 'qty' => $rec['qty']];
        }
        foreach ($byProduct as $productId => $lines) {
            RecipeLine::query()->where('product_id', $productId)->delete();
            foreach ($lines as $l) {
                RecipeLine::create(['product_id' => $productId] + $l);
            }
        }
        Audit::log('import.recipes', null, ['products' => count($byProduct), 'new_ingredients' => $created], $ctx->user);

        return 'Resep disimpan untuk '.count($byProduct).' menu'.($created > 0 ? " ({$created} bahan baru dibuat)" : '').'.';
    }
}
