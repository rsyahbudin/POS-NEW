<?php

namespace App\Domain\Import\Importers;

use App\Domain\Asset\Actions\AdjustAssetQuantityAction;
use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Support\Audit;
use Carbon\Carbon;
use Throwable;

/**
 * Equipment register import.
 * Existing codes are updated; new rows leave Kode empty (auto AST-xxxx).
 * Category is required for new assets; unknown categories are registered with default depresiasi.
 */
class AssetsImporter extends Importer
{
    public function key(): string
    {
        return 'assets';
    }

    public function title(): string
    {
        return 'Daftar aset & alat';
    }

    public function permission(): string
    {
        return 'manage-assets';
    }

    public function columns(): array
    {
        return [
            'code' => ['label' => 'Kode', 'aliases' => ['kode aset']],
            'name' => ['label' => 'Nama', 'aliases' => ['nama aset', 'aset', 'alat'], 'required' => true],
            'category' => ['label' => 'Kategori', 'aliases' => [], 'required' => true],
            'brand' => ['label' => 'Merek', 'aliases' => ['brand']],
            'model' => ['label' => 'Model', 'aliases' => ['tipe']],
            'serial' => ['label' => 'No. seri', 'aliases' => ['nomor seri', 'serial']],
            'quantity' => ['label' => 'Jumlah', 'aliases' => ['qty', 'jumlah unit']],
            'purchased_on' => ['label' => 'Tgl beli', 'aliases' => ['tanggal beli']],
            'purchase_price' => ['label' => 'Harga per unit', 'aliases' => ['harga satuan', 'harga']],
            'location' => ['label' => 'Lokasi', 'aliases' => ['tempat']],
            'condition' => ['label' => 'Kondisi', 'aliases' => ['status']],
            'notes' => ['label' => 'Catatan', 'aliases' => ['keterangan']],
        ];
    }

    public function notes(): array
    {
        $cats = implode(', ', array_slice(AssetDepreciation::categoryNames(), 0, 6));

        return [
            '1. Satu baris = satu jenis aset. Aset yang sudah ada sudah terisi; ubah isinya lalu unggah lagi untuk memperbarui. Jumlah yang berubah dari impor tercatat sebagai koreksi hitungan. Pecah atau hilang dicatat di halaman Aset → Detail → Ubah jumlah.',
            '2. Aset BARU: tulis di baris kosong paling bawah. Kolom Kode harus kosong — kode dibuat otomatis (AST-0007, dst).',
            '3. Aset lama dikenali dari Kode yang sudah ada. Kode yang tidak dikenal ditolak (jangan isi kode baru manual).',
            '4. Kategori wajib. Boleh pakai kategori yang sudah ada ('.$cats.', …) atau nama baru (otomatis dapat aturan depresiasi default).',
            '5. Kondisi: Baik, Perlu servis, Rusak, atau Tidak dipakai. Kosong = Baik.',
            '6. Tanggal beli seperti 2026-03-15 atau 15/03/2026 (wajib untuk depresiasi). Harga per unit angka saja.',
            '7. Depresiasi dihitung dari kategori (masa manfaat + persen/nominal). Atur di halaman Aset → Atur depresiasi. Tanpa tgl beli = belum disusutkan.',
        ];
    }

    public function templateRows(int $outletId): array
    {
        return Asset::query()->where('outlet_id', $outletId)->orderBy('code')->get()->map(fn (Asset $a) => [
            $a->code, $a->name, $a->category ?? '', $a->brand ?? '', $a->model ?? '', $a->serial ?? '', $a->quantity, $a->purchased_on?->toDateString() ?? '',
            $a->purchase_price, $a->location ?? '', Asset::CONDITIONS[$a->condition] ?? $a->condition, $a->notes ?? '',
        ])->all();
    }

    public function exampleRows(): array
    {
        return [
            ['', 'Mesin espresso 2 group', 'Mesin kopi', 'La Marzocco', 'Linea Mini', 'SN-001', 1, '2025-01-15', 45000000, 'Bar', 'Baik', ''],
            ['', 'Grinder utama', 'Grinder', 'Mazzer', 'Major', '', 1, '2025-06-01', 12000000, 'Bar', 'Baik', ''],
        ];
    }

    public function lists(int $outletId): array
    {
        return [
            'condition' => array_values(Asset::CONDITIONS),
            'category' => AssetDepreciation::categoryNames(),
        ];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        $byCode = Asset::query()->where('outlet_id', $ctx->outletId)->get()->keyBy(fn (Asset $a) => mb_strtolower($a->code));
        $conditions = [];
        foreach (Asset::CONDITIONS as $key => $label) {
            $conditions[mb_strtolower($key)] = $key;
            $conditions[mb_strtolower($label)] = $key;
        }
        $conditions += ['tidak dipakai' => 'retired', 'dijual' => 'retired'];
        $seen = [];
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $name = $c['name'] ?? null;
            $code = ($c['code'] ?? null) !== null ? trim((string) $c['code']) : null;
            $code = $code === '' ? null : $code;
            $category = ($c['category'] ?? null) !== null ? trim((string) $c['category']) : null;
            $category = $category === '' ? null : $category;
            $qty = ($c['quantity'] ?? null) === null ? 1 : ImportNumber::money($c['quantity']);
            $price = ($c['purchase_price'] ?? null) === null ? 0 : ImportNumber::money($c['purchase_price']);
            $condRaw = $c['condition'] ?? null;
            $condition = $condRaw === null ? 'good' : ($conditions[mb_strtolower($condRaw)] ?? null);
            $date = null;
            $dateBad = false;
            if (($c['purchased_on'] ?? null) !== null) {
                try {
                    $date = Carbon::parse(str_contains($c['purchased_on'], '/') ? (Carbon::createFromFormat('d/m/Y', $c['purchased_on']) ?: throw new \InvalidArgumentException('date'))->toDateString() : $c['purchased_on'])->toDateString();
                } catch (Throwable) {
                    $dateBad = true;
                }
            }
            $found = $code !== null ? $byCode->get(mb_strtolower($code)) : null;
            $brand = $this->clip($c['brand'] ?? null, 60);
            $model = $this->clip($c['model'] ?? null, 60);
            $serial = $this->clip($c['serial'] ?? null, 60);
            $location = $this->clip($c['location'] ?? null, 60);
            $notes = $this->clip($c['notes'] ?? null, 1000);

            $error = match (true) {
                $name === null => 'Nama aset kosong.',
                mb_strlen($name) > 100 => 'Nama terlalu panjang (maks 100).',
                $code !== null && mb_strlen($code) > 20 => 'Kode terlalu panjang (maks 20).',
                $code !== null && $found === null => "Kode \"{$code}\" tidak ditemukan. Kosongkan Kode untuk aset baru (dibuat otomatis).",
                $found === null && $category === null => 'Kategori wajib untuk aset baru.',
                $category !== null && mb_strlen($category) > 40 => 'Kategori terlalu panjang (maks 40).',
                $qty === null || $qty < 1 || $qty > 9999 => 'Jumlah harus angka 1 sampai 9999.',
                $price === null || $price < 0 => 'Harga harus angka ≥ 0.',
                $condition === null => "Kondisi \"{$condRaw}\" tidak dikenal (Baik, Perlu servis, Rusak, Tidak dipakai).",
                $dateBad => 'Tanggal beli tidak terbaca (pakai 2026-03-15 atau 15/03/2026).',
                $code !== null && isset($seen[mb_strtolower($code)]) => "Kode \"{$code}\" muncul dua kali di file.",
                $brand === false => 'Merek terlalu panjang (maks 60).',
                $model === false => 'Model terlalu panjang (maks 60).',
                $serial === false => 'No. seri terlalu panjang (maks 60).',
                $location === false => 'Lokasi terlalu panjang (maks 60).',
                $notes === false => 'Catatan terlalu panjang (maks 1000).',
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            if ($code !== null) {
                $seen[mb_strtolower($code)] = true;
            }
            $out[] = $this->result($row['line'], $found ? 'update' : 'new', null, $c, [
                'id' => $found?->id,
                // New rows never carry a user-supplied code; updates keep the existing code.
                'code' => $found?->code,
                'name' => $name,
                'category' => $category ?? $found?->category,
                'brand' => $brand,
                'model' => $model,
                'serial' => $serial,
                'quantity' => (int) $qty,
                'purchased_on' => $date,
                'purchase_price' => (int) $price,
                'location' => $location,
                'condition' => $condition,
                'notes' => $notes,
            ]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        $new = 0;
        $updated = 0;
        $count = Asset::query()->where('outlet_id', $ctx->outletId)->count();
        foreach ($results as $r) {
            $rec = $r['record'];
            $id = $rec['id'];
            unset($rec['id']);
            if (($rec['category'] ?? null) !== null) {
                AssetDepreciation::ensureCategory((string) $rec['category']);
            }
            if ($id !== null) {
                unset($rec['code']); // code is immutable
                $asset = Asset::query()->whereKey($id)->where('outlet_id', $ctx->outletId)->firstOrFail();
                $before = (int) $asset->quantity;
                $next = (int) ($rec['quantity'] ?? $before);
                unset($rec['quantity']);
                $asset->update($rec);
                if ($next !== $before) {
                    app(AdjustAssetQuantityAction::class)->handle(
                        $asset,
                        $next > $before ? 'in' : 'out',
                        'recount',
                        abs($next - $before),
                        now()->toDateString(),
                        'Impor Excel',
                        $ctx->user,
                    );
                }
                $updated++;

                continue;
            }
            do {
                $code = sprintf('AST-%04d', ++$count);
            } while (Asset::query()->where('outlet_id', $ctx->outletId)->where('code', $code)->exists());
            $rec['code'] = $code;
            Asset::create($rec + ['outlet_id' => $ctx->outletId]);
            $new++;
        }
        Audit::log('import.assets', null, ['new' => $new, 'updated' => $updated], $ctx->user);

        return "Impor selesai: {$new} aset baru, {$updated} diperbarui.";
    }

    /** @return string|null|false null if empty, false if too long, else clipped string */
    private function clip(mixed $value, int $max): string|null|false
    {
        if ($value === null || trim((string) $value) === '') {
            return null;
        }
        $s = trim((string) $value);

        return mb_strlen($s) > $max ? false : $s;
    }
}
