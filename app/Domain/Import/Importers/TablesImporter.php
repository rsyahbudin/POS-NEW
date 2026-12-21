<?php

namespace App\Domain\Import\Importers;

use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportNumber;
use App\Support\Audit;

/** Floor plan: areas and tables. A table is recognised by its name; an existing one is moved to the area and capacity in the file. */
class TablesImporter extends Importer
{
    public function key(): string
    {
        return 'tables';
    }

    public function title(): string
    {
        return 'Daftar meja';
    }

    public function permission(): string
    {
        return 'manage-tables';
    }

    public function columns(): array
    {
        return [
            'area' => ['label' => 'Area', 'aliases' => ['lantai', 'zona', 'ruangan'], 'required' => true],
            'name' => ['label' => 'Meja', 'aliases' => ['nama meja', 'nomor meja', 'no meja', 'nama'], 'required' => true],
            'capacity' => ['label' => 'Kapasitas', 'aliases' => ['kursi', 'jumlah kursi', 'orang']],
        ];
    }

    public function notes(): array
    {
        return [
            '1. Satu baris = satu meja. Meja yang sudah ada sudah terisi; ubah area atau kapasitasnya lalu unggah lagi untuk memperbarui.',
            '2. Meja dikenali dari nama (tanpa membedakan huruf besar-kecil), jadi nama meja harus unik di satu outlet. Nama baru membuat meja baru.',
            '3. Area yang belum ada dibuat otomatis. Meja yang tidak ada di file tidak dihapus.',
            '4. Kapasitas 1 sampai 50. Kosong berarti 4 untuk meja baru, dan tidak diubah untuk meja lama.',
            '5. Setiap meja baru langsung punya QR sendiri. Cetak atau salin link-nya di halaman Meja & QR.',
        ];
    }

    public function templateRows(int $outletId): array
    {
        return Table::query()->where('outlet_id', $outletId)->with('area')->orderBy('area_id')->orderBy('id')->get()
            ->map(fn (Table $t) => [$t->area->name, $t->name, $t->capacity])->all();
    }

    public function exampleRows(): array
    {
        return [
            ['Indoor', '1', 4],
            ['Indoor', '2', 4],
            ['Outdoor', 'T1', 6],
            ['VIP', 'VIP 1', 10],
        ];
    }

    public function lists(int $outletId): array
    {
        return ['area' => Area::query()->where('outlet_id', $outletId)->orderBy('sort')->pluck('name')->all()];
    }

    public function check(array $rows, ImportContext $ctx): array
    {
        $existing = Table::query()->where('outlet_id', $ctx->outletId)->get()->keyBy(fn (Table $t) => mb_strtolower($t->name));
        $seen = [];
        $out = [];
        foreach ($rows as $row) {
            $c = $row['cells'];
            $area = $c['area'] ?? null;
            $name = $c['name'] ?? null;
            $key = mb_strtolower((string) $name);
            $capacity = ($c['capacity'] ?? null) === null ? null : ImportNumber::money($c['capacity']);
            $error = match (true) {
                $area === null => 'Area kosong.',
                $name === null => 'Nama meja kosong.',
                mb_strlen($area) > 60 => 'Nama area terlalu panjang.',
                mb_strlen($name) > 40 => 'Nama meja terlalu panjang.',
                ($c['capacity'] ?? null) !== null && ($capacity === null || $capacity < 1 || $capacity > 50) => 'Kapasitas harus angka 1 sampai 50.',
                isset($seen[$key]) => "Meja \"{$name}\" muncul dua kali.",
                default => null,
            };
            if ($error) {
                $out[] = $this->result($row['line'], 'error', $error, $c);

                continue;
            }
            $seen[$key] = true;
            $out[] = $this->result($row['line'], $existing->has($key) ? 'update' : 'new', null, $c, ['area' => $area, 'name' => $name, 'capacity' => $capacity]);
        }

        return $out;
    }

    public function apply(array $results, ImportContext $ctx): string
    {
        $areas = Area::query()->where('outlet_id', $ctx->outletId)->get()->keyBy(fn (Area $a) => mb_strtolower($a->name));
        $existing = Table::query()->where('outlet_id', $ctx->outletId)->get()->keyBy(fn (Table $t) => mb_strtolower($t->name));
        $sort = (int) $areas->max('sort');
        $newAreas = 0;
        $new = 0;
        $updated = 0;
        foreach ($results as $r) {
            $rec = $r['record'];
            $area = $areas->get(mb_strtolower($rec['area']));
            if (! $area) {
                $area = Area::create(['outlet_id' => $ctx->outletId, 'name' => $rec['area'], 'sort' => ++$sort]);
                $areas->put(mb_strtolower($rec['area']), $area);
                $newAreas++;
            }
            $found = $existing->get(mb_strtolower($rec['name']));
            if ($found) {
                $found->update(['area_id' => $area->id] + ($rec['capacity'] !== null ? ['capacity' => $rec['capacity']] : []));
                $updated++;
            } else {
                Table::create(['outlet_id' => $ctx->outletId, 'area_id' => $area->id, 'name' => $rec['name'], 'capacity' => $rec['capacity'] ?? 4]);
                $new++;
            }
        }
        Audit::log('import.tables', null, ['tables_new' => $new, 'tables_updated' => $updated, 'areas_new' => $newAreas], $ctx->user);

        return "Impor selesai: {$new} meja baru, {$updated} diperbarui".($newAreas > 0 ? ", {$newAreas} area baru." : '.');
    }
}
