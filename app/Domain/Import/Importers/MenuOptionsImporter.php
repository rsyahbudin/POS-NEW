<?php

namespace App\Domain\Import\Importers;

use App\Domain\Catalog\Models\Modifier;
use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Catalog\Models\Product;
use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Support\Audit;
use Illuminate\Support\Collection;

/**
 * Variants and modifier options for existing menu items (e.g. Ayam → Goreng/Bakar + Sambal).
 * Products must already exist (import Daftar menu first).
 */
class MenuOptionsImporter extends Importer
{
    public function key(): string
    {
        return 'menu-options';
    }

    public function title(): string
    {
        return 'Varian & opsi';
    }

    public function permission(): string
    {
        return 'manage-menu';
    }

    public function columns(): array
    {
        return [
            'product' => ['label' => 'Menu', 'aliases' => ['nama menu', 'produk', 'nama'], 'required' => true],
            'variant' => ['label' => 'Varian', 'aliases' => ['ukuran']],
            'variant_price' => ['label' => 'Harga varian', 'aliases' => ['harga jual varian']],
            'group' => ['label' => 'Grup opsi', 'aliases' => ['grup', 'grup modifier']],
            'option' => ['label' => 'Opsi', 'aliases' => ['pilihan']],
            'option_price' => ['label' => 'Harga opsi', 'aliases' => ['harga tambahan', 'tambahan']],
            'required' => ['label' => 'Wajib', 'aliases' => ['required']],
            'min' => ['label' => 'Min', 'aliases' => ['min pilih']],
            'max' => ['label' => 'Max', 'aliases' => ['max pilih', 'maks']],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Menu harus sudah ada (impor Daftar menu dulu). Lihat sheet Contoh untuk pola Ayam + Goreng/Bakar + Sambal.',
            '2. Baris Varian: isi Menu + Varian + Harga varian. Semua baris varian untuk satu menu MENGGANTI daftar varian menu itu.',
            '3. Baris Opsi: isi Menu + Grup opsi + Opsi (+ Harga opsi). Opsi dalam satu grup DIGANTI penuh; grup dilampirkan ke menu di baris itu. Menu yang punya baris opsi di file MENGGANTI seluruh daftar grup-nya dengan grup di file (grup lain yang tadinya terpasang dilepas), jadi file hasil unduhan template adalah gambaran lengkapnya. Menu tanpa baris opsi tidak disentuh. Satu grup boleh dipakai banyak menu (mis. Pilihan Sambal): tulis ulang baris opsinya untuk tiap menu, dengan pengaturan Wajib/Min/Max dan harga yang sama.',
            '3b. Harga varian boleh dikosongkan: varian dijual dengan harga menu.',
            '4. Satu baris boleh berisi varian dan opsi sekaligus, atau terpisah. Baris kosong (hanya nama menu) dilewati.',
            '5. Wajib: ya/tidak (default tidak). Min default 0, Max default 1. Harga: 25000 atau 25.000.',
            '6. Resep per varian/opsi tetap di Impor resep / halaman Resep & HPP.',
        ];
    }

    public function exampleRows(): array
    {
        return [
            ['Ayam', 'Ayam Goreng', 25000, '', '', '', '', '', ''],
            ['Ayam', 'Ayam Bakar', 28000, '', '', '', '', '', ''],
            ['Ayam', '', '', 'Sambal', 'Matah', 0, 'tidak', 0, 1],
            ['Ayam', '', '', 'Sambal', 'Terasi', 2000, 'tidak', 0, 1],
        ];
    }

    public function templateRows(int $outletId): array
    {
        $products = Product::query()->where('outlet_id', $outletId)
            ->with(['variants', 'modifierGroups.modifiers'])
            ->orderBy('category_id')->orderBy('sort')->get();
        $rows = [];
        foreach ($products as $p) {
            $variants = $p->variants;
            $groups = $p->modifierGroups;
            if ($variants->isEmpty() && $groups->isEmpty()) {
                $rows[] = [$p->name, '', '', '', '', '', '', '', ''];

                continue;
            }
            $vList = $variants->values();
            $optRows = [];
            foreach ($groups as $g) {
                foreach ($g->modifiers as $m) {
                    $optRows[] = [
                        $g->name, $m->name, $m->price_delta,
                        $g->is_required ? 'ya' : 'tidak', $g->min_select, $g->max_select,
                    ];
                }
            }
            $n = max($vList->count(), count($optRows), 1);
            for ($i = 0; $i < $n; $i++) {
                $v = $vList->get($i);
                $o = $optRows[$i] ?? null;
                $rows[] = [
                    $p->name,
                    $v?->name ?? '',
                    $v?->price ?? '',
                    $o[0] ?? '',
                    $o[1] ?? '',
                    $o[2] ?? '',
                    $o[3] ?? '',
                    $o[4] ?? '',
                    $o[5] ?? '',
                ];
            }
        }

        return $rows;
    }

    public function lists(int $outletId): array
    {
        return [
            'product' => Product::query()->where('outlet_id', $outletId)->orderBy('name')->pluck('name')->all(),
            'required' => ['ya', 'tidak'],
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        /** @var Collection<string, Product> $products */
        $products = Product::query()->where('outlet_id', $ctx->outletId)
            ->withCount(['variants', 'modifierGroups'])
            ->get()
            ->keyBy(fn (Product $p) => mb_strtolower($p->name));
        $seenVariant = [];
        $seenOption = [];
        $groupConfig = []; // shared group: one setting for every menu that uses it
        $optionPrice = []; // shared option: one price for every menu that uses it
        $out = [];

        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['product'] ?? null;
            $variant = $c['variant'] ?? null;
            $group = $c['group'] ?? null;
            $option = $c['option'] ?? null;
            $hasVariant = $variant !== null;
            $hasGroup = $group !== null;
            $hasOption = $option !== null;

            if (! $hasVariant && ! $hasGroup && ! $hasOption) {
                continue;
            }

            $product = $name === null ? null : $products->get(mb_strtolower($name));
            $vPrice = ImportNumber::money($c['variant_price'] ?? null);
            if (($c['variant_price'] ?? null) === null && $hasVariant && $product !== null) {
                $vPrice = (int) $product->base_price; // no price given: the variant sells at the menu price
            }
            $oPrice = ImportNumber::money($c['option_price'] ?? null);
            $required = $this->bool($c['required'] ?? null);
            $min = ImportNumber::money($c['min'] ?? null);
            $max = ImportNumber::money($c['max'] ?? null);
            $vKey = $product && $hasVariant ? $product->id.'|'.mb_strtolower($variant) : null;
            $oKey = $product && $hasGroup && $hasOption ? $product->id.'|'.mb_strtolower($group).'|'.mb_strtolower($option) : null;
            $gKey = $hasGroup ? mb_strtolower($group) : null;
            $pKey = $hasGroup && $hasOption ? mb_strtolower($group).'|'.mb_strtolower($option) : null;
            $setting = ['required' => $required, 'min' => $min, 'max' => $max];
            $clash = null;
            if ($gKey !== null) {
                foreach ($setting as $k => $v) {
                    $had = $groupConfig[$gKey][$k] ?? null;
                    if ($v !== null && $had !== null && $had !== $v) {
                        $clash = "Grup \"{$group}\" dipakai beberapa menu dan harus punya pengaturan yang sama, tapi {$k} di sini berbeda dari baris sebelumnya. Beri nama grup yang lain untuk menu ini.";

                        break;
                    }
                }
            }

            $error = match (true) {
                $name === null => 'Nama menu kosong.',
                $product === null => "Menu \"{$name}\" tidak ditemukan. Impor daftar menu dulu.",
                $hasVariant && ($vPrice === null || $vPrice < 0) => 'Harga varian harus angka 0 atau lebih.',
                $hasVariant && mb_strlen($variant) > 40 => 'Nama varian terlalu panjang.',
                $hasGroup xor $hasOption => 'Isi Grup opsi dan Opsi berpasangan.',
                $hasGroup && mb_strlen($group) > 60 => 'Nama grup terlalu panjang.',
                $hasOption && mb_strlen($option) > 60 => 'Nama opsi terlalu panjang.',
                $hasOption && ($c['option_price'] ?? null) !== null && $oPrice === null => 'Harga opsi harus angka.',
                ($c['required'] ?? null) !== null && $required === null => 'Wajib diisi "ya" atau "tidak".',
                ($c['min'] ?? null) !== null && ($min === null || $min < 0) => 'Min harus angka 0 atau lebih.',
                ($c['max'] ?? null) !== null && ($max === null || $max < 1) => 'Max harus angka 1 atau lebih.',
                $min !== null && $max !== null && $max < $min => 'Max harus ≥ Min.',
                $vKey !== null && isset($seenVariant[$vKey]) => "Varian \"{$variant}\" muncul dua kali untuk {$name}.",
                $oKey !== null && isset($seenOption[$oKey]) => "Opsi \"{$option}\" muncul dua kali di grup {$group} untuk {$name}.",
                $clash !== null => $clash,
                $pKey !== null && isset($optionPrice[$pKey]) && $optionPrice[$pKey] !== ($oPrice ?? 0) => "Opsi \"{$option}\" di grup {$group} dipakai beberapa menu dan harus berharga sama, tapi harganya berbeda dari baris sebelumnya.",
                ! $hasVariant && ! $hasGroup => 'Isi Varian atau Grup opsi + Opsi.',
                default => null,
            };

            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }

            if ($vKey !== null) {
                $seenVariant[$vKey] = true;
            }
            if ($oKey !== null) {
                $seenOption[$oKey] = true;
                $optionPrice[$pKey] = $oPrice ?? 0;
            }
            if ($gKey !== null) {
                foreach ($setting as $k => $v) {
                    if ($v !== null) {
                        $groupConfig[$gKey][$k] = $v;
                    }
                }
            }

            $hadOptions = (int) $product->variants_count > 0 || (int) $product->modifier_groups_count > 0;
            $status = $hadOptions ? 'update' : 'new';
            $kind = $hasVariant && $hasGroup
                ? 'Varian + opsi'
                : ($hasVariant ? 'Varian' : 'Opsi');
            $msg = $hadOptions
                ? "{$kind} akan diganti."
                : "{$kind} baru.";

            $out[] = $this->result($row['line'], $status, $msg, $c, [
                'product_id' => $product->id,
                'product' => $name,
                'variant' => $hasVariant ? $variant : null,
                'variant_price' => $hasVariant ? $vPrice : null,
                'group' => $hasGroup ? $group : null,
                'option' => $hasOption ? $option : null,
                'option_price' => $hasOption ? ($oPrice ?? 0) : null,
                'required' => $required,
                'min' => $min,
                'max' => $max,
            ]);
        }

        return $this->markUnchanged($out, $ctx);
    }

    /**
     * Rows of a menu whose variants and option groups already match the file exactly become "unchanged".
     * A menu counts only when the file lists variants for it (apply() replaces variants only then) and/or groups
     * (apply() makes the menu's groups exactly the listed ones), and every listed thing already matches.
     *
     * @param  list<array<string, mixed>>  $out
     * @return list<array<string, mixed>>
     */
    private function markUnchanged(array $out, ImportContext $ctx): array
    {
        $fileVariants = [];
        $fileGroups = [];
        $menuGroups = [];
        foreach ($out as $r) {
            if ($r['status'] === 'error') {
                continue;
            }
            $rec = $r['record'];
            $pid = (int) $rec['product_id'];
            if ($rec['variant'] !== null) {
                $fileVariants[$pid][] = [$rec['variant'], (int) $rec['variant_price']];
            }
            if ($rec['group'] === null) {
                continue;
            }
            $key = mb_strtolower($rec['group']);
            $g = $fileGroups[$key] ?? ['required' => false, 'min' => 0, 'max' => 1, 'options' => []];
            $g['required'] = $rec['required'] ?? $g['required'];
            $g['min'] = $rec['min'] !== null ? (int) $rec['min'] : $g['min'];
            $g['max'] = $rec['max'] !== null ? (int) $rec['max'] : $g['max'];
            $g['options'][mb_strtolower((string) $rec['option'])] ??= [(string) $rec['option'], (int) $rec['option_price']];
            $fileGroups[$key] = $g;
            $menuGroups[$pid][$key] = true;
        }

        $dbGroups = ModifierGroup::query()->where('outlet_id', $ctx->outletId)
            ->with(['modifiers' => fn ($q) => $q->orderBy('sort')->orderBy('id')])->get()
            ->keyBy(fn (ModifierGroup $g) => mb_strtolower($g->name));
        $groupSame = [];
        foreach ($fileGroups as $key => $g) {
            $db = $dbGroups->get($key);
            $groupSame[$key] = $db !== null
                && (bool) $db->is_required === $g['required']
                && (int) $db->min_select === $g['min']
                && (int) $db->max_select === max($g['max'], max(1, $g['min']))
                && $db->modifiers->every(fn ($m) => $m->is_available)
                && $db->modifiers->map(fn ($m) => [$m->name, (int) $m->price_delta])->values()->all() === array_values($g['options']);
        }

        $products = Product::query()->where('outlet_id', $ctx->outletId)
            ->whereIn('id', array_unique(array_merge(array_keys($fileVariants), array_keys($menuGroups))))
            ->with(['variants' => fn ($q) => $q->orderBy('sort')->orderBy('id'), 'modifierGroups'])->get()->keyBy('id');
        $same = [];
        foreach ($products as $pid => $product) {
            $ok = true;
            if (isset($fileVariants[$pid])) {
                $ok = $product->variants->every(fn ($v) => $v->is_available)
                    && $product->variants->map(fn ($v) => [$v->name, (int) $v->price])->values()->all() === $fileVariants[$pid];
            }
            if ($ok && isset($menuGroups[$pid])) {
                $wanted = collect(array_keys($menuGroups[$pid]))->map(fn ($k) => $dbGroups->get($k)?->id)->sort()->values()->all();
                $ok = ! in_array(null, $wanted, true)
                    && $wanted === $product->modifierGroups->pluck('id')->sort()->values()->all()
                    && collect(array_keys($menuGroups[$pid]))->every(fn ($k) => $groupSame[$k]);
            }
            $same[$pid] = $ok;
        }

        foreach ($out as $i => $r) {
            if ($r['status'] !== 'error' && ($same[(int) $r['record']['product_id']] ?? false)) {
                $out[$i]['status'] = 'unchanged';
                $out[$i]['message'] = 'Tidak ada perubahan.';
            }
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        if ($results !== [] && collect($results)->every(fn ($r) => $r['status'] === 'unchanged')) {
            return 'Impor selesai: tidak ada perubahan.';
        }

        /** @var array<int, list<array{name: string, price: int}>> $variantsByProduct */
        $variantsByProduct = [];
        /** @var array<string, array{required: bool, min: int, max: int, options: list<array{name: string, price: int}>, product_ids: list<int>}> $groups */
        $groups = [];
        $groupedProducts = [];

        foreach ($results as $r) {
            $rec = $r['record'];
            $pid = (int) $rec['product_id'];

            if ($rec['variant'] !== null) {
                $variantsByProduct[$pid][] = [
                    'name' => $rec['variant'],
                    'price' => (int) $rec['variant_price'],
                ];
            }

            if ($rec['group'] !== null) {
                $key = mb_strtolower($rec['group']);
                if (! isset($groups[$key])) {
                    $groups[$key] = [
                        'name' => $rec['group'],
                        'required' => false,
                        'min' => 0,
                        'max' => 1,
                        'options' => [],
                        'product_ids' => [],
                    ];
                }
                if ($rec['required'] !== null) {
                    $groups[$key]['required'] = $rec['required'];
                }
                if ($rec['min'] !== null) {
                    $groups[$key]['min'] = (int) $rec['min'];
                }
                if ($rec['max'] !== null) {
                    $groups[$key]['max'] = (int) $rec['max'];
                }
                $known = array_map(fn ($o) => mb_strtolower($o['name']), $groups[$key]['options']);
                if (! in_array(mb_strtolower((string) $rec['option']), $known, true)) {
                    $groups[$key]['options'][] = [
                        'name' => $rec['option'],
                        'price' => (int) $rec['option_price'],
                    ];
                }
                $groups[$key]['product_ids'][] = $pid;
                $groupedProducts[$pid] = true;
            }
        }

        $variantMenus = 0;
        foreach ($variantsByProduct as $productId => $variants) {
            $product = Product::query()->where('outlet_id', $ctx->outletId)->findOrFail($productId);
            $product->variants()->delete();
            foreach ($variants as $i => $v) {
                $product->variants()->create([
                    'name' => $v['name'],
                    'price' => $v['price'],
                    'sort' => $i,
                    'is_available' => true,
                ]);
            }
            $variantMenus++;
        }

        $existingGroups = ModifierGroup::query()->where('outlet_id', $ctx->outletId)->get()
            ->keyBy(fn (ModifierGroup $g) => mb_strtolower($g->name));
        $optionGroups = 0;
        /** @var array<int, list<int>> $attach the groups each menu ends up with */
        $attach = [];
        foreach ($groups as $g) {
            $group = $existingGroups->get(mb_strtolower($g['name']));
            if ($group === null) {
                $group = ModifierGroup::create([
                    'outlet_id' => $ctx->outletId,
                    'name' => $g['name'],
                    'min_select' => $g['min'],
                    'max_select' => max($g['max'], max(1, $g['min'])),
                    'is_required' => $g['required'],
                ]);
                $existingGroups->put(mb_strtolower($g['name']), $group);
            } else {
                $group->update([
                    'min_select' => $g['min'],
                    'max_select' => max($g['max'], max(1, $g['min'])),
                    'is_required' => $g['required'],
                ]);
            }
            Modifier::query()->where('modifier_group_id', $group->id)->delete();
            foreach ($g['options'] as $i => $o) {
                $group->modifiers()->create([
                    'name' => $o['name'],
                    'price_delta' => $o['price'],
                    'is_default' => false,
                    'sort' => $i,
                    'is_available' => true,
                ]);
            }
            $productIds = array_values(array_unique($g['product_ids']));
            foreach ($productIds as $productId) {
                $attach[$productId][] = $group->id;
            }
            $optionGroups++;
        }
        // a menu in the file gets exactly the groups the file lists for it
        foreach (array_keys($groupedProducts) as $productId) {
            $product = Product::query()->where('outlet_id', $ctx->outletId)->findOrFail($productId);
            $product->modifierGroups()->sync(array_values(array_unique($attach[$productId] ?? [])));
        }

        Audit::log('import.menu_options', null, [
            'variant_menus' => $variantMenus,
            'option_groups' => $optionGroups,
        ], $ctx->user);

        $parts = [];
        if ($variantMenus > 0) {
            $parts[] = "varian {$variantMenus} menu";
        }
        if ($optionGroups > 0) {
            $parts[] = "{$optionGroups} grup opsi";
        }

        return 'Impor selesai: '.($parts !== [] ? implode(', ', $parts) : 'tidak ada perubahan').'.';
    }

    private function bool(?string $v): ?bool
    {
        if ($v === null) {
            return null;
        }

        return match (mb_strtolower($v)) {
            'ya', 'y', 'yes', 'true', '1' => true,
            'tidak', 't', 'no', 'false', '0' => false,
            default => null,
        };
    }
}
