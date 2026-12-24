<?php

use App\Domain\Asset\AssetDepreciation;
use App\Domain\Asset\Models\Asset;
use App\Domain\Catalog\Models\Category;
use App\Domain\Catalog\Models\ModifierGroup;
use App\Domain\Catalog\Models\Product;
use App\Domain\Catalog\Models\ProductVariant;
use App\Domain\Floor\Models\Area;
use App\Domain\Floor\Models\Table;
use App\Domain\Import\ImportNumber;
use App\Domain\Inventory\InventoryService;
use App\Domain\Inventory\Models\Ingredient;
use App\Domain\Inventory\Models\IngredientUnit;
use App\Domain\Inventory\Models\Purchase;
use App\Domain\Inventory\Models\RecipeLine;
use App\Domain\Inventory\Models\StockCount;
use App\Domain\Inventory\Models\Supplier;
use App\Domain\Settings\Models\Outlet;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use ZipArchive;

function sheetFile(array $matrix): UploadedFile
{
    $book = new Spreadsheet;
    $sheet = $book->getActiveSheet()->setTitle('Data');
    foreach ($matrix as $r => $row) {
        foreach (array_values($row) as $c => $value) {
            $sheet->setCellValueExplicit([$c + 1, $r + 1], (string) $value, DataType::TYPE_STRING); // typed text, like a person would
        }
    }
    $path = tempnam(sys_get_temp_dir(), 'imp').'.xlsx';
    (new Xlsx($book))->save($path);

    return new UploadedFile($path, 'impor.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', null, true);
}

function ing(string $name, string $unit = 'g', float $stock = 0, float $cost = 0): Ingredient
{
    return Ingredient::create(['outlet_id' => (int) Outlet::query()->value('id'), 'name' => $name, 'unit' => $unit, 'stock' => $stock, 'avg_cost' => $cost]);
}

function previewOf($test, string $type, UploadedFile $file, $user)
{
    return $test->actingAs($user)->postJson("/import/{$type}/preview", ['file' => $file]);
}

function jpegBytes(): string
{
    $img = imagecreatetruecolor(48, 32);
    ob_start();
    imagejpeg($img, null, 80);

    return (string) ob_get_clean();
}

/** @param  array<string, string>  $files  filename => image bytes */
function photoZip(array $files): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'foto').'.zip';
    $zip = new ZipArchive;
    $zip->open($path, ZipArchive::CREATE);
    foreach ($files as $name => $bytes) {
        $zip->addFromString($name, $bytes);
    }
    $zip->close();

    return new UploadedFile($path, 'foto.zip', 'application/zip', null, true);
}

// ---------------------------------------------------------------- reading numbers

it('reads numbers the way people type them', function () {
    expect(ImportNumber::parse('1.500'))->toBe(1500.0)->and(ImportNumber::parse('1,5'))->toBe(1.5)->and(ImportNumber::parse('Rp 15.000'))->toBe(15000.0)
        ->and(ImportNumber::parse('1.234,56'))->toBe(1234.56)->and(ImportNumber::parse('1,234.56'))->toBe(1234.56)->and(ImportNumber::parse('2.5'))->toBe(2.5)
        ->and(ImportNumber::parse('1.500.000'))->toBe(1500000.0)->and(ImportNumber::parse(12))->toBe(12.0)->and(ImportNumber::parse('abc'))->toBeNull()->and(ImportNumber::parse(''))->toBeNull();
});

// ---------------------------------------------------------------- templates

it('serves templates prefilled with what exists, with a drop-down list and instructions', function () {
    ing('Biji kopi', 'g', 100, 200);
    $manager = userWithRole('manager');

    foreach (['ingredients', 'purchase', 'count', 'recipes', 'products', 'menu-options', 'assets', 'suppliers', 'tables'] as $type) {
        $res = $this->actingAs($manager)->get("/import/{$type}/template");
        $res->assertOk();
        $path = tempnam(sys_get_temp_dir(), 'tpl').'.xlsx';
        file_put_contents($path, $res->streamedContent());
        $book = IOFactory::load($path);
        expect($book->getSheetNames())->toContain('Data', 'Petunjuk');
        expect($book->getSheetByName('Data')->getCell('A1')->getValue())->toBeString();
    }

    $path = tempnam(sys_get_temp_dir(), 'tpl').'.xlsx';
    file_put_contents($path, $this->actingAs($manager)->get('/import/purchase/template')->streamedContent());
    $data = IOFactory::load($path)->getSheetByName('Data');
    expect($data->getCell('A2')->getValue())->toBe('Biji kopi')->and($data->getCell('B2')->getValue())->toBe('g');
    expect(IOFactory::load($path)->getSheetNames())->toContain('Daftar');

    foreach (['ingredients', 'products', 'recipes', 'menu-options', 'purchase', 'count', 'assets', 'suppliers', 'tables'] as $type) {
        $path = tempnam(sys_get_temp_dir(), 'tpl').'.xlsx';
        file_put_contents($path, $this->actingAs($manager)->get("/import/{$type}/template")->streamedContent());
        $book = IOFactory::load($path);
        expect($book->getSheetNames())->toContain('Contoh');
        $sample = $book->getSheetByName('Contoh');
        $filled = '';
        for ($c = 1; $c <= 8; $c++) {
            $filled .= (string) $sample->getCell([$c, 2])->getValue();
        }
        expect($filled)->not->toBe('');
    }
});

// ---------------------------------------------------------------- ingredients

it('imports ingredients: adds new ones with opening stock, updates existing ones, and flags bad rows', function () {
    ing('Gula', 'g', 50, 10);
    $manager = userWithRole('manager');
    $file = sheetFile([
        ['Bahan *', 'Satuan *', 'Kemasan beli', 'Isi kemasan', 'Batas menipis', 'Stok awal', 'Harga per satuan'],
        ['Gula', 'g', 'karung', '25.000', '200', '', ''],       // update minimum + add packaging
        ['Sirup', 'ml', 'botol', '750', '500', '8.000', '20'],  // new, with packaging
        ['Kopi', '', '', '', '10', '', ''],                      // error: no unit
        ['Sirup', 'ml', '', '', '', '', ''],                     // error: twice
        ['Teh', 'kg', '', '', '', '', ''],                       // error: not a base unit
        ['Susu', 'liter', '', '', '', '', ''],                   // error: not a base unit
    ]);

    $preview = previewOf($this, 'ingredients', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 6, 'new' => 1, 'update' => 1, 'error' => 4]);

    $this->actingAs($manager)->postJson('/import/ingredients/apply', ['rows' => $preview['payload']])->assertOk()->assertJsonPath('message', 'Impor selesai: 1 bahan baru, 1 diperbarui.');
    expect(Ingredient::query()->where('name', 'Sirup')->first())->toMatchArray(['unit' => 'ml', 'stock' => 8000.0, 'avg_cost' => 20.0]);
    expect(IngredientUnit::query()->where('name', 'botol')->value('factor'))->toBe(750.0);
    expect(Ingredient::query()->where('name', 'Gula')->first())->toMatchArray(['unit' => 'g', 'min_stock' => 200.0, 'stock' => 50.0]);
    expect(IngredientUnit::query()->where('name', 'karung')->value('factor'))->toBe(25000.0);
    expect(Ingredient::query()->where('name', 'Kopi')->exists())->toBeFalse();
});

// ---------------------------------------------------------------- purchases

it('imports a purchase from qty + total price; unit cost is derived by the system', function () {
    $beans = ing('Biji kopi', 'g', 1000, 50);
    $manager = userWithRole('manager');
    $file = sheetFile([
        ['Bahan *', 'Satuan', 'Jumlah *', 'Total harga *', 'Pemasok'],
        ['Biji kopi', 'g', '1.000', '70.000', 'Toko Maju'], // unit cost 70
        ['Susu', 'ml', '5000', '100.000', 'Pasar Induk'],   // new, unit cost 20 — different shop
        ['Gula', '', '', '', ''],                            // template row left empty
        ['Teh', '', '10', '5', ''],                          // error: unknown, no unit
    ]);

    $preview = previewOf($this, 'purchase', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 3, 'ok' => 1, 'new' => 1, 'error' => 1]);

    $this->actingAs($manager)->postJson('/import/purchase/apply', ['rows' => $preview['payload'], 'extra' => ['purchased_on' => '2026-10-20', 'hack' => 'x']])->assertOk();
    expect($beans->fresh()->stock)->toBe(2000.0)->and($beans->fresh()->avg_cost)->toBe(60.0);
    expect(Ingredient::query()->where('name', 'Susu')->first()->stock)->toBe(5000.0);
    $purchases = Purchase::query()->orderBy('id')->get();
    expect($purchases)->toHaveCount(2);
    expect($purchases[0]->supplier)->toBe('Toko Maju')->and($purchases[0]->purchased_on->toDateString())->toBe('2026-10-20')->and($purchases[0]->total)->toBe(70000);
    expect($purchases[1]->supplier)->toBe('Pasar Induk')->and($purchases[1]->total)->toBe(100000);
});

it('rejects inactive ingredients and future purchase dates on import', function () {
    $off = ing('Gula lama', 'g', 10, 5);
    $off->update(['is_active' => false]);
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Bahan *', 'Satuan', 'Jumlah *', 'Total harga *', 'Pemasok'],
        ['Gula lama', 'g', '100', '1000', ''],
    ]);
    $preview = previewOf($this, 'purchase', $file, $manager)->assertOk()->json();
    expect($preview['summary']['error'])->toBe(1)->and($preview['rows'][0]['message'])->toContain('nonaktif');

    $ok = sheetFile([
        ['Bahan *', 'Satuan', 'Jumlah *', 'Total harga *', 'Pemasok'],
        ['Biji kopi', 'g', '10', '500', ''],
    ]);
    ing('Biji kopi', 'g', 0, 0);
    $preview = previewOf($this, 'purchase', $ok, $manager)->assertOk()->json();
    $this->actingAs($manager)->postJson('/import/purchase/apply', [
        'rows' => $preview['payload'],
        'extra' => ['purchased_on' => now()->addDays(7)->toDateString()],
    ])->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'masa depan'));
});

// ---------------------------------------------------------------- stock count

it('fills the staff count draft from a sheet, and only managers may add new ingredients that way', function () {
    $sugar = ing('Gula', 'g', 100);
    $file = fn () => sheetFile([['Bahan *', 'Satuan', 'Hitungan *'], ['Gula', 'g', '90'], ['Kopi', 'g', '5'], ['Susu', 'ml', '']]);

    $cashier = userWithRole('cashier');
    $preview = previewOf($this, 'count', $file(), $cashier)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 2, 'ok' => 1, 'error' => 1]);
    $this->actingAs($cashier)->postJson('/import/count/apply', ['rows' => $preview['payload']])->assertOk();
    $draft = StockCount::query()->where('user_id', $cashier->id)->where('status', 'draft')->first();
    expect($draft->lines()->pluck('counted', 'ingredient_id')->all())->toBe([$sugar->id => 90.0]);
    expect($sugar->fresh()->stock)->toBe(100.0); // nothing applied until the count is sent and approved

    $manager = userWithRole('manager');
    $preview = previewOf($this, 'count', $file(), $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['ok' => 1, 'new' => 1, 'error' => 0]);
    $this->actingAs($manager)->postJson('/import/count/apply', ['rows' => $preview['payload']])->assertOk();
    expect(Ingredient::query()->where('name', 'Kopi')->exists())->toBeTrue();
});

// ---------------------------------------------------------------- recipes

it('replaces the recipe of every menu item listed in the file', function () {
    $beans = ing('Biji kopi');
    $milk = ing('Susu', 'ml');
    $americano = product('Americano');
    RecipeLine::create(['product_id' => $americano->id, 'ingredient_id' => $milk->id, 'qty' => 1]);
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Menu *', 'Varian', 'Bahan *', 'Satuan', 'Jumlah *'],
        ['Americano', '', 'Biji kopi', 'g', '18'],
        ['Americano', '', 'Air', 'ml', '200'],        // new ingredient
        ['Croissant', '', '', '', ''],                  // blank template row
        ['Es teh', '', 'Teh', 'g', '5'],                // error: unknown menu
        ['Americano', 'XXL', 'Biji kopi', '', '1'],     // error: unknown variant
    ]);
    $preview = previewOf($this, 'recipes', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 4, 'ok' => 1, 'new' => 1, 'error' => 2]);

    $this->actingAs($manager)->postJson('/import/recipes/apply', ['rows' => $preview['payload']])->assertOk();
    $lines = RecipeLine::query()->where('product_id', $americano->id)->get();
    expect($lines)->toHaveCount(2)->and($lines->pluck('ingredient_id')->contains($milk->id))->toBeFalse()->and(Ingredient::query()->where('name', 'Air')->exists())->toBeTrue();
    expect(app(InventoryService::class)->portionCost($americano->id))->toBe(0.0); // costs are still 0 until purchases
});

// ---------------------------------------------------------------- menu options (variants + modifiers)

it('imports variants and sambal options for an existing menu, replacing variants and linking the group', function () {
    $outletId = (int) Outlet::query()->value('id');
    $cat = Category::query()->where('outlet_id', $outletId)->first()
        ?? Category::create(['outlet_id' => $outletId, 'name' => 'Makanan', 'sort' => 0]);
    $ayam = Product::create([
        'outlet_id' => $outletId, 'category_id' => $cat->id, 'name' => 'Ayam', 'base_price' => 20000, 'sort' => 0,
    ]);
    ProductVariant::create(['product_id' => $ayam->id, 'name' => 'Lama', 'price' => 20000, 'sort' => 0]);
    $old = ModifierGroup::create(['outlet_id' => $outletId, 'name' => 'Grup Lama', 'min_select' => 0, 'max_select' => 1, 'is_required' => false]);
    $ayam->modifierGroups()->attach($old->id);
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Menu *', 'Varian', 'Harga varian', 'Grup opsi', 'Opsi', 'Harga opsi', 'Wajib', 'Min', 'Max'],
        ['Ayam', 'Ayam Goreng', '25.000', '', '', '', '', '', ''],
        ['Ayam', 'Ayam Bakar', '28000', '', '', '', '', '', ''],
        ['Ayam', '', '', 'Sambal', 'Matah', '0', 'tidak', '0', '1'],
        ['Ayam', '', '', 'Sambal', 'Terasi', '2.000', 'tidak', '0', '1'],
        ['Tidak Ada', 'X', '1000', '', '', '', '', '', ''], // error: unknown menu
        ['Ayam', 'Ayam Goreng', '1000', '', '', '', '', '', ''], // error: duplicate variant
    ]);
    $preview = previewOf($this, 'menu-options', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 6, 'update' => 4, 'error' => 2]);

    $this->actingAs($manager)->postJson('/import/menu-options/apply', ['rows' => $preview['payload']])->assertOk();
    $ayam->refresh()->load(['variants', 'modifierGroups.modifiers']);
    expect($ayam->variants)->toHaveCount(2)
        ->and($ayam->variants->pluck('name')->all())->toBe(['Ayam Goreng', 'Ayam Bakar'])
        ->and($ayam->variants->firstWhere('name', 'Ayam Goreng')->price)->toBe(25000)
        ->and($ayam->variants->pluck('name')->contains('Lama'))->toBeFalse();
    $sambal = ModifierGroup::query()->where('outlet_id', $outletId)->where('name', 'Sambal')->first();
    expect($sambal)->not->toBeNull()
        ->and($sambal->modifiers)->toHaveCount(2)
        ->and($sambal->modifiers->firstWhere('name', 'Terasi')->price_delta)->toBe(2000)
        ->and($ayam->modifierGroups->pluck('id')->contains($sambal->id))->toBeTrue()
        // the file lists the groups of this menu in full, so the one that was attached before is let go
        ->and($ayam->modifierGroups->pluck('id')->contains($old->id))->toBeFalse();
});

it('links one shared option group to many menus, defaults a blank variant price to the menu price, and rejects conflicting shared settings', function () {
    $outletId = (int) Outlet::query()->value('id');
    $cat = Category::query()->where('outlet_id', $outletId)->first()
        ?? Category::create(['outlet_id' => $outletId, 'name' => 'Makanan', 'sort' => 0]);
    $make = fn (string $name, int $price) => Product::create(['outlet_id' => $outletId, 'category_id' => $cat->id, 'name' => $name, 'base_price' => $price, 'sort' => 0]);
    [$goreng, $bakar, $soto] = [$make('Ayam Goreng', 25000), $make('Ayam Bakar', 28000), $make('Soto', 20000)];
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Menu *', 'Varian', 'Harga varian', 'Grup opsi', 'Opsi', 'Harga opsi', 'Wajib', 'Min', 'Max'],
        ['Ayam Goreng', '', '', 'Sambal', 'Bawang', '0', 'ya', '1', '1'],
        ['Ayam Goreng', '', '', 'Sambal', 'Ijo', '0', 'ya', '1', '1'],
        ['Ayam Bakar', '', '', 'Sambal', 'Bawang', '0', 'ya', '1', '1'],   // same group + option for another menu: fine
        ['Ayam Bakar', '', '', 'Sambal', 'Ijo', '0', 'ya', '1', '1'],
        ['Soto', 'Soto Betawi', '', '', '', '', '', '', ''],               // blank price = menu price
        ['Soto', '', '', 'Sambal', 'Bawang', '0', 'ya', '1', '2'],         // same group, different max: rejected
        ['Soto', '', '', 'Sambal', 'Ijo', '500', 'ya', '1', '1'],          // same option, different price: rejected
        ['Ayam Goreng', '', '', 'Sambal', 'Ijo', '0', 'ya', '1', '1'],     // twice for the same menu: rejected
    ]);
    $preview = previewOf($this, 'menu-options', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 8, 'error' => 3]);

    $this->actingAs($manager)->postJson('/import/menu-options/apply', ['rows' => $preview['payload']])->assertOk();
    $sambal = ModifierGroup::query()->where('outlet_id', $outletId)->where('name', 'Sambal')->with('modifiers')->first();
    expect($sambal->modifiers->pluck('name')->all())->toBe(['Bawang', 'Ijo']);  // no duplicated options
    foreach ([$goreng, $bakar] as $p) {
        expect($p->refresh()->modifierGroups->pluck('id')->contains($sambal->id))->toBeTrue();
    }
    expect($soto->refresh()->variants->firstWhere('name', 'Soto Betawi')->price)->toBe(20000);
});

// ---------------------------------------------------------------- products

it('updates prices in bulk, adds new menu items and categories, and assigns automatic SKUs', function () {
    $americano = product('Americano');
    $oldSku = $americano->sku;
    $nasi = product('Nasi Goreng');
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Menu *', 'Kategori *', 'Harga *', 'Stok porsi', 'Deskripsi', 'Tersedia'],
        ['Americano', 'Kopi', '25.000', '', '', ''],            // price update by name
        ['Mie Goreng', 'Makanan Baru', '30000', '10', 'Pedas', 'ya'],  // new item + new category
        ['Kentang', 'Makanan', '15000', '', '', ''],           // new name = new menu
        ['Roti', 'Makanan', 'abc', '', '', ''],                // error
    ]);
    $preview = previewOf($this, 'products', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 4, 'new' => 2, 'update' => 1, 'error' => 1]);
    expect(collect($preview['columns'])->pluck('key')->all())->not->toContain('sku');

    $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $preview['payload']])->assertOk();
    expect($americano->fresh()->base_price)->toBe(25000)->and($americano->fresh()->sku)->toBe($oldSku);
    $mie = Product::query()->where('name', 'Mie Goreng')->first();
    expect($mie->base_price)->toBe(30000)->and($mie->stock_qty)->toBe(10)->and($mie->sku)->toStartWith('MN-')
        ->and(Category::query()->whereKey($mie->category_id)->value('name'))->toBe('Makanan Baru');
    expect($nasi->fresh()->name)->toBe('Nasi Goreng')->and(Product::query()->where('name', 'Kentang')->value('sku'))->toStartWith('MN-');
});

it('imports menu photos from a ZIP, by file name or by SKU, and leaves unmatched photos alone', function () {
    Storage::fake('public');
    $americano = product('Americano');
    $americano->update(['sku' => 'KP-002', 'image_path' => 'products/lama.webp']);
    $nasi = product('Nasi Goreng');
    $manager = userWithRole('manager');

    $file = sheetFile([
        ['Menu *', 'Kategori *', 'Harga *', 'Foto'],
        ['Americano', 'Kopi', '22000', 'latte.jpg'],
        ['Nasi Goreng', 'Makanan', '38000', ''],
        ['Es Teh', 'Minuman', '12000', 'tidak-ada.jpg'],
    ]);
    $zip = photoZip(['latte.jpg' => jpegBytes(), 'MK-002.png' => jpegBytes()]);

    $preview = $this->actingAs($manager)->post('/import/products/preview', ['file' => $file, 'photos' => $zip], ['Accept' => 'application/json'])->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 3, 'update' => 2, 'new' => 0, 'error' => 1]);
    expect($preview['rows'][0]['message'])->toBe('Foto: latte.jpg');
    expect($preview['rows'][1]['cells']['photo'])->toBe('MK-002.png');

    $nasiImage = $nasi->fresh()->image_path;
    $this->actingAs($manager)->post('/import/products/apply', [
        'rows' => json_encode($preview['payload']),
        'photos' => photoZip(['latte.jpg' => jpegBytes(), 'MK-002.png' => jpegBytes()]),
    ], ['Accept' => 'application/json'])->assertOk();

    expect($americano->fresh()->image_path)->toEndWith('.webp')->not->toBe('products/lama.webp');
    Storage::disk('public')->assertExists($americano->fresh()->image_path);
    expect($nasi->fresh()->image_path)->toEndWith('.webp')->not->toBe($nasiImage);
    expect(Product::query()->where('name', 'Es Teh')->exists())->toBeFalse();

    $kept = $americano->fresh()->image_path;
    $again = sheetFile([['Menu *', 'Kategori *', 'Harga *'], ['Americano', 'Kopi', '23000']]);
    $payload = previewOf($this, 'products', $again, $manager)->assertOk()->json('payload');
    $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $payload])->assertOk();
    expect($americano->fresh()->image_path)->toBe($kept);
});

it('rejects a photo name when the ZIP was not uploaded', function () {
    $file = sheetFile([['Menu *', 'Kategori *', 'Harga *', 'Foto'], ['Americano', 'Kopi', '22000', 'kopi.jpg']]);
    $preview = previewOf($this, 'products', $file, userWithRole('manager'))->assertOk()->json();
    expect($preview['summary']['error'])->toBe(1)->and($preview['rows'][0]['message'])->toContain('ZIP foto');
});

it('keeps an existing SKU when a menu item is imported again', function () {
    $americano = product('Americano');
    $sku = $americano->sku;
    $file = sheetFile([['Menu *', 'Kategori *', 'Harga *'], ['Americano', 'Kopi', '22000']]);
    $payload = previewOf($this, 'products', $file, userWithRole('manager'))->assertOk()->json('payload');
    $this->actingAs(userWithRole('manager'))->postJson('/import/products/apply', ['rows' => $payload])->assertOk();
    expect($americano->fresh()->sku)->toBe($sku);
});

it('marks menu rows that already match the file as unchanged, and only the edited one as updated', function () {
    $manager = userWithRole('manager');
    $categoryId = product('Americano')->category_id;
    foreach (['Americano' => 22000, 'Latte' => 30000] as $name => $price) {
        Product::query()->where('name', $name)->exists()
            ?: Product::create(['outlet_id' => (int) Outlet::query()->value('id'), 'category_id' => $categoryId, 'name' => $name, 'base_price' => $price, 'sort' => 0]);
    }
    $rows = fn (string $latte) => [['Menu *', 'Kategori *', 'Harga *'], ['Americano', 'Kopi', '22000'], ['Latte', 'Kopi', $latte]];

    $first = previewOf($this, 'products', sheetFile($rows('30000')), $manager)->assertOk()->json();
    $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $first['payload']])->assertOk();

    $again = previewOf($this, 'products', sheetFile($rows('30000')), $manager)->assertOk()->json();
    expect($again['summary'])->toMatchArray(['total' => 2, 'update' => 0, 'unchanged' => 2]);

    $edited = previewOf($this, 'products', sheetFile($rows('32000')), $manager)->assertOk()->json();
    expect($edited['summary'])->toMatchArray(['update' => 1, 'unchanged' => 1])
        ->and(collect($edited['rows'])->firstWhere('status', 'update')['cells']['name'])->toBe('Latte');
    $apply = $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $edited['payload']])->assertOk()->json();
    expect(json_encode($apply))->toContain('1 diperbarui')->toContain('1 tidak berubah');
});

it('marks a menu whose variants and groups already match the file as unchanged, and flags it when one price differs', function () {
    $manager = userWithRole('manager');
    Product::create(['outlet_id' => (int) Outlet::query()->value('id'), 'category_id' => product('Americano')->category_id, 'name' => 'Ayam', 'base_price' => 20000, 'sort' => 0]);
    $rows = fn (string $price) => [
        ['Menu *', 'Varian', 'Harga varian', 'Grup opsi', 'Opsi', 'Harga opsi', 'Wajib', 'Min', 'Max'],
        ['Ayam', 'Goreng', '25000', 'Sambal', 'Matah', '0', 'tidak', '0', '1'],
        ['Ayam', 'Bakar', '28000', 'Sambal', 'Terasi', $price, 'tidak', '0', '1'],
    ];
    $first = previewOf($this, 'menu-options', sheetFile($rows('2000')), $manager)->assertOk()->json();
    $this->actingAs($manager)->postJson('/import/menu-options/apply', ['rows' => $first['payload']])->assertOk();

    $again = previewOf($this, 'menu-options', sheetFile($rows('2000')), $manager)->assertOk()->json();
    expect($again['summary'])->toMatchArray(['total' => 2, 'update' => 0, 'unchanged' => 2]);
    $done = $this->actingAs($manager)->postJson('/import/menu-options/apply', ['rows' => $again['payload']])->assertOk()->json();
    expect(json_encode($done))->toContain('tidak ada perubahan');

    $edited = previewOf($this, 'menu-options', sheetFile($rows('3000')), $manager)->assertOk()->json();
    expect($edited['summary'])->toMatchArray(['update' => 2, 'unchanged' => 0]);
});

// ---------------------------------------------------------------- assets

it('imports equipment: new ones get a code, existing codes are updated, labels and dates are understood', function () {
    $existing = Asset::create(['outlet_id' => (int) Outlet::query()->value('id'), 'code' => 'AST-0001', 'name' => 'Blender', 'category' => 'Elektronik', 'quantity' => 1, 'condition' => 'good']);
    $manager = userWithRole('manager');
    $file = sheetFile([
        ['Kode', 'Nama *', 'Kategori *', 'Merek', 'Model', 'No. seri', 'Jumlah', 'Tgl beli', 'Harga per unit', 'Lokasi', 'Kondisi', 'Catatan'],
        ['AST-0001', 'Blender besar', 'Elektronik', '', '', '', '2', '15/03/2026', '750.000', 'Bar', 'Perlu servis', ''],
        ['', 'Mesin espresso', 'Mesin kopi', 'La Marzocco', 'Linea', 'SN1', '1', '2026-01-10', '60000000', 'Bar', 'Baik', ''],
        ['', 'Alat baru', 'Alat barista', '', '', '', '1', '2026-02-01', '1000000', 'Bar', 'Baik', ''],
        ['AST-9999', 'Kode palsu', 'Mesin kopi', '', '', '', '1', '', '', '', 'Baik', ''],
        ['', 'Kursi', '', '', '', '', '10', 'bukan tanggal', '', '', '', ''],
        ['', 'Meja', 'Furnitur', '', '', '', '5', '', '', '', 'Hilang', ''],
    ]);
    $preview = previewOf($this, 'assets', $file, $manager)->assertOk()->json();
    // update 1 + new 2 + error: fake code, missing category+bad date, bad condition
    expect($preview['summary'])->toMatchArray(['total' => 6, 'new' => 2, 'update' => 1, 'error' => 3]);

    $this->actingAs($manager)->postJson('/import/assets/apply', ['rows' => $preview['payload']])->assertOk();
    expect($existing->fresh())->toMatchArray(['name' => 'Blender besar', 'quantity' => 2, 'condition' => 'needs_service', 'purchase_price' => 750000, 'category' => 'Elektronik']);
    expect($existing->fresh()->purchased_on->toDateString())->toBe('2026-03-15');
    $new = Asset::query()->where('name', 'Mesin espresso')->first();
    expect($new->code)->toBe('AST-0002')->and($new->brand)->toBe('La Marzocco');
    expect(Asset::query()->where('name', 'Alat baru')->value('category'))->toBe('Alat barista');
    expect(AssetDepreciation::categoryNames())->toContain('Alat barista');
    expect(Asset::query()->where('code', 'AST-9999')->exists())->toBeFalse();
});

// ---------------------------------------------------------------- guards

it('checks the permission of each import type', function () {
    $staff = userWithRole('waiter'); // a waiter may count stock but not buy, import or edit anything else
    foreach (['ingredients', 'purchase', 'recipes', 'products', 'menu-options', 'assets', 'suppliers', 'tables'] as $type) {
        $this->actingAs($staff)->get("/import/{$type}/template")->assertForbidden();
        $this->actingAs($staff)->postJson("/import/{$type}/apply", ['rows' => [['line' => 2, 'cells' => ['name' => 'x']]]])->assertForbidden();
    }
    $this->actingAs($staff)->get('/import/count/template')->assertOk();
    $this->actingAs($staff)->getJson('/import/bogus/template')->assertStatus(422);
});

it('does not trust the preview: apply checks again and refuses rows with errors', function () {
    ing('Gula', 'g', 10);
    $manager = userWithRole('manager');
    $forged = [['line' => 2, 'cells' => ['name' => 'Gula', 'qty' => '-5', 'total' => '10']]];
    $this->actingAs($manager)->postJson('/import/purchase/apply', ['rows' => $forged])->assertStatus(422)->assertJsonPath('message', 'Tidak ada baris yang bisa diimpor.');
    expect(Ingredient::query()->where('name', 'Gula')->value('stock'))->toBe(10.0);
});

it('finds the header row below a title block and refuses files without the needed columns', function () {
    $manager = userWithRole('manager');
    $file = sheetFile([['Daftar belanja minggu ini'], [''], ['Bahan', 'Satuan', 'Jumlah', 'Total harga'], ['Telur', 'pcs', '30', '75.000']]);
    $preview = previewOf($this, 'purchase', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 1, 'new' => 1]);

    $bad = sheetFile([['Foo', 'Bar'], ['1', '2']]);
    previewOf($this, 'purchase', $bad, $manager)->assertStatus(422);
    $missing = sheetFile([['Bahan', 'Satuan'], ['Telur', 'pcs']]);
    previewOf($this, 'purchase', $missing, $manager)->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'Kolom wajib'));
});

it('needs the import permission on top of the screen permission', function () {
    $role = Role::findOrCreate('stok-saja', 'web')->syncPermissions(['manage-inventory', 'count-stock']);
    $user = User::factory()->create(['is_active' => true, 'outlet_id' => userWithRole('owner')->outlet_id]);
    $user->assignRole($role);

    $this->actingAs($user)->get('/import/purchase/template')->assertForbidden();
    $this->actingAs($user)->get('/import/count/template')->assertOk(); // staff filling their own count
    $role->givePermissionTo('import-data');
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $this->actingAs($user->fresh())->get('/import/purchase/template')->assertOk();
    $this->actingAs($user->fresh())->get('/import/products/template')->assertForbidden(); // lacks manage-menu
});

it('imports suppliers and updates existing names', function () {
    $manager = userWithRole('manager');
    $outletId = (int) Outlet::query()->value('id');
    Supplier::create(['outlet_id' => $outletId, 'name' => 'Toko Lama', 'phone' => '0811']);

    $file = sheetFile([
        ['Pemasok *', 'Telepon / WA', 'Alamat', 'Catatan'],
        ['Toko Lama', '0812999', 'Jl. Baru', 'update'],
        ['Pemasok Baru', '62812', '', ''],
        ['', '0813', '', ''],
    ]);
    $preview = previewOf($this, 'suppliers', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 3, 'new' => 1, 'update' => 1, 'error' => 1]);

    $this->actingAs($manager)->postJson('/import/suppliers/apply', ['rows' => $preview['payload']])->assertOk();
    expect(Supplier::query()->where('name', 'Toko Lama')->value('phone'))->toBe('0812999')
        ->and(Supplier::query()->where('name', 'Pemasok Baru')->exists())->toBeTrue();
});

it('imports QR visibility and the sell dates of a menu item, leaving them alone when the cells are empty', function () {
    $manager = userWithRole('manager');
    $americano = product('Americano');
    $americano->update(['show_in_qr' => false, 'sell_from' => '2027-01-01', 'sell_until' => '2027-01-31']);

    $file = sheetFile([
        ['Menu *', 'Kategori *', 'Harga *', 'Stok porsi', 'Deskripsi', 'Tersedia', 'Foto', 'Tampil di QR', 'Dijual dari', 'Sampai tanggal'],
        ['Americano', 'Kopi', '25000', '', '', '', '', '', '', ''],                                  // nothing given: nothing changes
        ['Prasmanan', 'Event', '75000', '', '', '', '', 'tidak', '2027-02-01', '28/02/2027'],      // new, both date styles
        ['Nasi Goreng', 'Makanan', '35000', '', '', '', '', 'ya', '-', ''],                        // "-" clears a limit, "ya" shows in QR
        ['Roti', 'Makanan', '15000', '', '', '', '', 'mungkin', '', ''],                           // bad yes/no
        ['Kentang', 'Makanan', '15000', '', '', '', '', '', '2027-03-10', '2027-03-01'],           // ends before it starts
        ['Donat', 'Makanan', '15000', '', '', '', '', '', 'besok lusa?', ''],                      // unreadable date
    ]);
    $preview = previewOf($this, 'products', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 6, 'new' => 1, 'update' => 2, 'error' => 3]);

    $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $preview['payload']])->assertOk();

    $kept = $americano->fresh();
    expect($kept->show_in_qr)->toBeFalse()->and($kept->sell_from->toDateString())->toBe('2027-01-01')->and($kept->sell_until->toDateString())->toBe('2027-01-31');
    $event = Product::query()->where('name', 'Prasmanan')->firstOrFail();
    expect($event->show_in_qr)->toBeFalse()->and($event->sell_from->toDateString())->toBe('2027-02-01')->and($event->sell_until->toDateString())->toBe('2027-02-28');
    $nasi = product('Nasi Goreng')->fresh();
    expect($nasi->show_in_qr)->toBeTrue()->and($nasi->sell_from)->toBeNull();

    // a plain menu item imported the old way is shown in the QR and not limited by date
    expect(Product::query()->where('name', 'Roti')->exists())->toBeFalse();
});

it('imports the tax-exempt flag of a menu item and leaves it alone when the cell is empty', function () {
    $manager = userWithRole('manager');
    $americano = product('Americano');
    $americano->update(['tax_exempt' => true]);

    $file = sheetFile([
        ['Menu *', 'Kategori *', 'Harga *', 'Bebas pajak'],
        ['Americano', 'Kopi', '22000', ''],        // empty: stays exempt
        ['Prasmanan', 'Event', '75000', 'ya'],      // new and exempt
        ['Roti', 'Makanan', '15000', 'mungkin'],    // bad yes/no
    ]);
    $preview = previewOf($this, 'products', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 3, 'new' => 1, 'update' => 0, 'unchanged' => 1, 'error' => 1]);
    $this->actingAs($manager)->postJson('/import/products/apply', ['rows' => $preview['payload']])->assertOk();

    expect($americano->fresh()->tax_exempt)->toBeTrue()->and(Product::query()->where('name', 'Prasmanan')->value('tax_exempt'))->toBeTrue();
});

it('imports tables: creates areas, moves existing tables, keeps capacity when empty, and gives each new table a QR token', function () {
    $manager = userWithRole('manager');
    $outletId = (int) Outlet::query()->value('id');
    $indoor = Area::create(['outlet_id' => $outletId, 'name' => 'Indoor', 'sort' => 1]);
    $old = Table::create(['outlet_id' => $outletId, 'area_id' => $indoor->id, 'name' => 'T1', 'capacity' => 6]);

    $file = sheetFile([
        ['Area *', 'Meja *', 'Kapasitas'],
        ['Indoor', '1', '4'],
        ['Teras', 't1', ''],        // existing table (any case) moves to a new area, capacity kept
        ['Teras', 'T2', '99'],      // capacity out of range
        ['', 'T3', '2'],            // no area
        ['Teras', '1', '2'],        // duplicate of row 1
    ]);
    $preview = previewOf($this, 'tables', $file, $manager)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 5, 'new' => 1, 'update' => 1, 'error' => 3]);

    $this->actingAs($manager)->postJson('/import/tables/apply', ['rows' => $preview['payload']])->assertOk();

    $teras = Area::query()->where('name', 'Teras')->first();
    expect($teras)->not->toBeNull()
        ->and($old->fresh()->area_id)->toBe($teras->id)->and($old->fresh()->capacity)->toBe(6);
    $new = Table::query()->where('name', '1')->first();
    expect($new->capacity)->toBe(4)->and($new->qr_token)->toHaveLength(32);
});

it('imports staff in bulk: temporary unique PINs, usernames from names, only PIN-login roles, and existing usernames just get new names', function () {
    $owner = userWithRole('owner');
    User::factory()->create(['username' => 'budi', 'name' => 'Lama', 'outlet_id' => (int) Outlet::query()->value('id')]);

    $file = sheetFile([
        ['Nama *', 'Nama lengkap', 'Username', 'Peran *'],
        ['Budi', 'Budi Santoso', 'budi', 'Kasir'],        // existing username: names only
        ['Sari Dewi', 'Sari Dewi Lestari', '', 'Waiter'],   // username made from the name
        ['Eko', '', 'eko.dapur', 'Dapur/Bar'],
        ['Rani', '', 'rani', 'Manager'],                    // a role with a password: not importable
        ['Dika', '', 'Eko.Dapur', 'Waiter'],                // same username as row above
        ['', '', 'x1', 'Waiter'],                           // no name
    ]);
    $preview = previewOf($this, 'users', $file, $owner)->assertOk()->json();
    expect($preview['summary'])->toMatchArray(['total' => 6, 'new' => 2, 'update' => 1, 'error' => 3]);

    $this->actingAs($owner)->postJson('/import/users/apply', ['rows' => $preview['payload']])->assertOk();

    $sari = User::query()->where('username', 'sari.dewi')->firstOrFail();
    $eko = User::query()->where('username', 'eko.dapur')->firstOrFail();
    expect($sari->full_name)->toBe('Sari Dewi Lestari')->and($sari->getRoleNames()->first())->toBe('waiter')
        ->and($sari->pin_must_change)->toBeTrue()->and($eko->pin_must_change)->toBeTrue()
        ->and(Crypt::decryptString($sari->pin_encrypted))->not->toBe(Crypt::decryptString($eko->pin_encrypted));
    expect(User::query()->where('username', 'budi')->first())->name->toBe('Budi')->full_name->toBe('Budi Santoso')->pin_hash->toBeNull();
    expect(User::query()->where('username', 'rani')->exists())->toBeFalse();
});

it('hands the temporary PINs out as a sheet only to people allowed to read PINs', function () {
    $owner = userWithRole('owner');
    $this->actingAs($owner)->post('/admin/users', ['name' => 'Dina', 'username' => 'dina', 'role' => 'cashier'])->assertSessionDoesntHaveErrors();

    $this->actingAs($owner)->get('/admin/users/pins/export')->assertOk();
    $this->actingAs(userWithRole('cashier'))->get('/admin/users/pins/export')->assertForbidden();
});
