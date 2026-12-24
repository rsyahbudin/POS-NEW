<?php

namespace App\Domain\Import\Importers;

use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\Product;
use App\Domain\Catalog\ProductSku;
use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Support\Audit;
use App\Support\ImageOptimizer;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Menu items: add new ones (and new categories) or update price, stock and details of existing ones.
 * Photos come from an optional ZIP. Variants, modifiers and kitchen station stay as they are.
 */
class ProductsImporter extends Importer
{
    public function key(): string
    {
        return 'products';
    }

    public function title(): string
    {
        return 'Daftar menu';
    }

    public function permission(): string
    {
        return 'manage-menu';
    }

    public function columns(): array
    {
        return [
            'name' => ['label' => 'Menu', 'aliases' => ['nama menu', 'produk', 'nama'], 'required' => true],
            'category' => ['label' => 'Kategori', 'aliases' => [], 'required' => true],
            'price' => ['label' => 'Harga', 'aliases' => ['harga dasar', 'harga jual'], 'required' => true],
            'stock' => ['label' => 'Stok porsi', 'aliases' => ['stok']],
            'description' => ['label' => 'Deskripsi', 'aliases' => ['keterangan']],
            'available' => ['label' => 'Tersedia', 'aliases' => ['aktif', 'ada']],
            'photo' => ['label' => 'Foto', 'aliases' => ['gambar', 'image', 'foto menu']],
            'show_in_qr' => ['label' => 'Tampil di QR', 'aliases' => ['qr', 'tampil qr', 'tampil di qr meja']],
            'tax_exempt' => ['label' => 'Bebas pajak', 'aliases' => ['tanpa pajak', 'bebas pajak dan service']],
            'sell_from' => ['label' => 'Dijual dari', 'aliases' => ['mulai', 'dari tanggal', 'mulai dijual']],
            'sell_until' => ['label' => 'Sampai tanggal', 'aliases' => ['berakhir', 'sampai', 'hingga']],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Sheet Data sudah terisi menu yang ada. Ubah Harga / Stok porsi / Deskripsi / Tersedia, lalu unggah lagi. Lihat sheet Contoh untuk pola baris baru.',
            '2. Menu BARU: tambah di baris kosong paling bawah. Kategori yang belum ada dibuat otomatis. SKU juga dibuat otomatis.',
            '3. Menu dikenali dari nama. Nama yang sama = menu yang sama. Ganti nama di Excel akan menambah menu baru, bukan mengubah nama menu lama.',
            '4. Harga: tulis 25000 atau 25.000 (tanpa "Rp"). Stok porsi kosong = tidak terbatas (menu baru) / tidak diubah (menu lama). Angka 0 = habis.',
            '5. Tersedia: "ya" atau "tidak". Kosong = tidak diubah (menu baru otomatis tersedia).',
            '6. Foto: unggah ZIP berisi JPG/PNG/WEBP bersama file Excel. Isi kolom Foto dengan nama file, misalnya caffe-latte.jpg. Kalau kolom Foto kosong, dicari file yang namanya sama dengan SKU menu atau nama menu. Foto kosong dan tidak ketemu: foto lama tidak diubah.',
            '7. Tampil di QR: "ya" atau "tidak". "tidak" = hanya dijual lewat kasir (menu event). Kosong = tidak diubah (menu baru otomatis tampil).',
            '8. Dijual dari / Sampai tanggal: tulis 2027-01-01 atau 01/01/2027. Di luar tanggal itu menu hilang dari kasir dan QR. Kosong = tidak diubah (menu baru tanpa batas). Tulis tanda minus "-" untuk menghapus batas yang sudah ada.',
            '9. Bebas pajak: "ya" atau "tidak". "ya" = tanpa pajak dan service (menu event). Kosong = tidak diubah (menu baru kena pajak). Kategori yang bebas pajak tetap berlaku untuk semua menunya.',
            '10. Stasiun dapur tidak lewat file ini. Varian & opsi (goreng/bakar, sambal): pakai Impor varian & opsi. Resep/HPP: impor terpisah di Resep & HPP.',
        ];
    }

    public function exampleRows(): array
    {
        return [
            ['Es Kopi Susu', 'Minuman', 28000, '', 'Susu oat', 'ya', 'es-kopi-susu.jpg', 'ya', '', '', 'tidak'],
            ['Nasi Goreng Spesial', 'Makanan', 35000, 20, '', 'ya', 'nasi-goreng-spesial.png', 'ya', '', '', 'tidak'],
            ['Paket Prasmanan Event', 'Event', 75000, '', 'Per orang', 'ya', '', 'tidak', '2027-01-01', '2027-01-31', 'ya'],
        ];
    }

    public function templateRows(int $outletId): array
    {
        $categories = Category::query()->where('outlet_id', $outletId)->pluck('name', 'id');

        return Product::query()->where('outlet_id', $outletId)->orderBy('category_id')->orderBy('sort')->get()->map(fn (Product $p) => [
            $p->name, $categories[$p->category_id] ?? '', $p->base_price, $p->stock_qty ?? '', $p->description ?? '', $p->is_available ? 'ya' : 'tidak', '',
            $p->show_in_qr ? 'ya' : 'tidak', $p->sell_from?->toDateString() ?? '', $p->sell_until?->toDateString() ?? '', $p->tax_exempt ? 'ya' : 'tidak',
        ])->all();
    }

    public function lists(int $outletId): array
    {
        return [
            'category' => Category::query()->where('outlet_id', $outletId)->orderBy('sort')->pluck('name')->all(),
            'available' => ['ya', 'tidak'],
            'show_in_qr' => ['ya', 'tidak'],
            'tax_exempt' => ['ya', 'tidak'],
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        $products = Product::query()->where('outlet_id', $ctx->outletId)->with('category')->get();
        $byName = $products->keyBy(fn (Product $p) => mb_strtolower($p->name));
        $seen = [];
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['name'] ?? null;
            $category = $c['category'] ?? null;
            $price = ImportNumber::money($c['price'] ?? null);
            $stockRaw = $c['stock'] ?? null;
            $stock = ImportNumber::money($stockRaw);
            $avail = $this->bool($c['available'] ?? null);
            $inQr = $this->bool($c['show_in_qr'] ?? null);
            $exempt = $this->bool($c['tax_exempt'] ?? null);
            [$fromSet, $from, $fromBad] = $this->date($c['sell_from'] ?? null);
            [$untilSet, $until, $untilBad] = $this->date($c['sell_until'] ?? null);
            $found = $name !== null ? $byName->get(mb_strtolower($name)) : null;
            $sku = $found?->sku;
            $photoName = $c['photo'] ?? null;
            $photoError = $this->photoError($photoName, $sku, $name, $ctx);
            $photo = $photoError === null ? $this->photo($photoName, $sku, $name, $ctx) : null;
            $key = $found ? 'p'.$found->id : 'n'.mb_strtolower((string) $name);
            $effFrom = $fromSet ? $from : $found?->sell_from?->toDateString();
            $effUntil = $untilSet ? $until : $found?->sell_until?->toDateString();

            $error = match (true) {
                $name === null => 'Nama menu kosong.',
                mb_strlen($name) > 80 => 'Nama menu terlalu panjang.',
                $category === null => 'Kategori kosong.',
                $price === null || $price < 0 => 'Harga harus angka 0 atau lebih.',
                $stockRaw !== null && ($stock === null || $stock < 0) => 'Stok porsi harus angka 0 atau lebih.',
                ($c['available'] ?? null) !== null && $avail === null => 'Tersedia diisi "ya" atau "tidak".',
                ($c['show_in_qr'] ?? null) !== null && $inQr === null => 'Tampil di QR diisi "ya" atau "tidak".',
                ($c['tax_exempt'] ?? null) !== null && $exempt === null => 'Bebas pajak diisi "ya" atau "tidak".',
                $fromBad || $untilBad => 'Tanggal tidak terbaca (pakai 2027-01-31 atau 31/01/2027).',
                $effFrom !== null && $effUntil !== null && $effUntil < $effFrom => 'Sampai tanggal tidak boleh lebih awal dari Dijual dari.',
                $photoError !== null => $photoError,
                isset($seen[$key]) => "Menu \"{$name}\" muncul dua kali di file.",
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            $seen[$key] = true;
            $shown = $c;
            if ($photo !== null && ($shown['photo'] ?? null) === null) {
                $shown['photo'] = $photo['name'];
            }
            $same = $found !== null && $photo === null && $this->same($found, [
                'name' => $name, 'category' => $category, 'price' => $price, 'description' => $c['description'] ?? null,
                'stock_set' => $stockRaw !== null, 'stock' => $stock, 'available' => $avail, 'show_in_qr' => $inQr, 'tax_exempt' => $exempt,
                'sell_from_set' => $fromSet, 'sell_from' => $from, 'sell_until_set' => $untilSet, 'sell_until' => $until,
            ]);
            $status = $found === null ? 'new' : ($same ? 'unchanged' : 'update');
            $out[] = $this->result($row['line'], $status, $photo !== null ? 'Foto: '.$photo['name'] : null, $shown, [
                'id' => $found?->id, 'name' => $name, 'category' => $category, 'price' => $price,
                'stock_set' => $stockRaw !== null, 'stock' => $stock, 'description' => $c['description'] ?? null, 'available' => $avail,
                'photo' => $photo['path'] ?? null,
                'show_in_qr' => $inQr, 'tax_exempt' => $exempt, 'sell_from_set' => $fromSet, 'sell_from' => $from, 'sell_until_set' => $untilSet, 'sell_until' => $until,
            ]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        $categories = Category::query()->where('outlet_id', $ctx->outletId)->get()->keyBy(fn (Category $c) => mb_strtolower($c->name));
        $new = 0;
        $updated = 0;
        $unchanged = 0;
        $newCategories = 0;
        foreach ($results as $r) {
            if ($r['status'] === 'unchanged') {
                $unchanged++;

                continue;
            }
            $rec = $r['record'];
            $cat = $categories->get(mb_strtolower($rec['category']));
            if ($cat === null) {
                $cat = Category::create(['outlet_id' => $ctx->outletId, 'name' => $rec['category'], 'sort' => $categories->count()]);
                $categories->put(mb_strtolower($rec['category']), $cat);
                $newCategories++;
            }
            $fields = ['name' => $rec['name'], 'category_id' => $cat->id, 'base_price' => $rec['price'], 'description' => $rec['description']];
            if (! empty($rec['photo'])) {
                $fields['image_path'] = app(ImageOptimizer::class)->store(new UploadedFile($rec['photo'], basename((string) $rec['photo']), null, null, true));
            }
            if ($rec['id'] === null) {
                Product::create($fields + ['outlet_id' => $ctx->outletId, 'sku' => ProductSku::next($ctx->outletId), 'stock_qty' => $rec['stock'], 'is_available' => $rec['available'] ?? true, 'show_in_qr' => $rec['show_in_qr'] ?? true, 'tax_exempt' => $rec['tax_exempt'] ?? false, 'sell_from' => $rec['sell_from'], 'sell_until' => $rec['sell_until']]);
                $new++;

                continue;
            }
            $product = Product::query()->findOrFail((int) $rec['id']);
            if ($product->sku === null || $product->sku === '') {
                $fields['sku'] = ProductSku::next($ctx->outletId);
            }
            if ($rec['stock_set']) {
                $fields['stock_qty'] = $rec['stock'];
            }
            if ($rec['available'] !== null) {
                $fields['is_available'] = $rec['available'];
            }
            if ($rec['show_in_qr'] !== null) {
                $fields['show_in_qr'] = $rec['show_in_qr'];
            }
            if ($rec['tax_exempt'] !== null) {
                $fields['tax_exempt'] = $rec['tax_exempt'];
            }
            if ($rec['sell_from_set']) {
                $fields['sell_from'] = $rec['sell_from'];
            }
            if ($rec['sell_until_set']) {
                $fields['sell_until'] = $rec['sell_until'];
            }
            if ($product->base_price !== $rec['price']) {
                Audit::log('product.price_changed', $product, ['from' => $product->base_price, 'to' => $rec['price'], 'via' => 'import'], $ctx->user);
            }
            $product->update($fields);
            $updated++;
        }
        Audit::log('import.products', null, ['new' => $new, 'updated' => $updated], $ctx->user);

        return "Impor selesai: {$new} menu baru, {$updated} diperbarui".($unchanged > 0 ? ", {$unchanged} tidak berubah" : '').($newCategories > 0 ? ", {$newCategories} kategori baru" : '').'.';
    }

    /**
     * True when writing this row would leave the menu exactly as it is: every field the file sets already matches.
     * Fields the file leaves blank are not touched by apply(), so they are not compared (description is the exception:
     * apply() always writes it).
     *
     * @param  array<string, mixed>  $rec
     */
    private function same(Product $p, array $rec): bool
    {
        if ($p->sku === null || $p->sku === '' || $p->name !== $rec['name']) {
            return false;
        }
        if (mb_strtolower((string) $p->category?->name) !== mb_strtolower((string) $rec['category'])) {
            return false;
        }
        if ((int) $p->base_price !== (int) $rec['price'] || ($p->description ?: null) !== ($rec['description'] ?: null)) {
            return false;
        }
        if ($rec['stock_set'] && ($p->stock_qty === null ? null : (int) $p->stock_qty) !== $rec['stock']) {
            return false;
        }
        foreach (['available' => 'is_available', 'show_in_qr' => 'show_in_qr', 'tax_exempt' => 'tax_exempt'] as $key => $column) {
            if ($rec[$key] !== null && (bool) $p->{$column} !== $rec[$key]) {
                return false;
            }
        }
        if ($rec['sell_from_set'] && $p->sell_from?->toDateString() !== $rec['sell_from']) {
            return false;
        }

        return ! ($rec['sell_until_set'] && $p->sell_until?->toDateString() !== $rec['sell_until']);
    }

    /** @return array{path: string, name: string}|null */
    private function photo(?string $wanted, ?string $sku, ?string $name, ImportContext $ctx): ?array
    {
        if ($ctx->photos === null || $name === null) {
            return null;
        }

        return $ctx->photos->find($wanted, $sku, $name);
    }

    private function photoError(?string $wanted, ?string $sku, ?string $name, ImportContext $ctx): ?string
    {
        if ($wanted === null) {
            return null;
        }
        if (mb_strlen($wanted) > 120) {
            return 'Nama file foto terlalu panjang.';
        }
        if ($ctx->photos === null) {
            return "Foto \"{$wanted}\" butuh ZIP foto diunggah bersama file Excel.";
        }

        return $ctx->photos->missing($wanted);
    }

    /**
     * "-" clears a date, an empty cell leaves it alone.
     *
     * @return array{0: bool, 1: string|null, 2: bool} set, value (Y-m-d), unreadable
     */
    private function date(?string $v): array
    {
        if ($v === null) {
            return [false, null, false];
        }
        if (in_array(mb_strtolower(trim($v)), ['-', 'hapus', 'kosong'], true)) {
            return [true, null, false];
        }
        try {
            $day = str_contains($v, '/') ? Carbon::createFromFormat('d/m/Y', trim($v)) : Carbon::parse($v);

            return $day ? [true, $day->toDateString(), false] : [true, null, true];
        } catch (Throwable) {
            return [true, null, true];
        }
    }

    private function bool(?string $v): ?bool
    {
        if ($v === null) {
            return null;
        }

        return match (mb_strtolower($v)) {
            'ya', 'y', 'yes', 'true', '1', 'ada', 'tersedia' => true,
            'tidak', 't', 'no', 'false', '0', 'habis' => false,
            default => null,
        };
    }
}
