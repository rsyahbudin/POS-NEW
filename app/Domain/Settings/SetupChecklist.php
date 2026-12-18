<?php

namespace App\Domain\Settings;

use App\Domain\Catalog\Models\Product;
use App\Domain\Floor\Models\Table;
use App\Domain\Ordering\Models\Order;
use App\Domain\Payment\Models\PaymentMethod;
use App\Domain\Printing\Models\Printer;
use App\Domain\Settings\Models\Outlet;
use App\Domain\Shift\Models\Shift;
use App\Models\User;

/** The first steps a new owner takes to get the shop ready, each with a live "done" check and the page that does it. */
class SetupChecklist
{
    public function __construct(private OutletContext $outlet, private SettingsRepository $settings) {}

    /**
     * @return array{steps: list<array{key: string, label: string, hint: string, href: string, done: bool}>, done: int, total: int}|null null once everything is done or the owner hid it
     */
    public function forDashboard(): ?array
    {
        if ((bool) $this->settings->get('setup.dismissed', false)) {
            return null;
        }
        $oid = $this->outlet->id();
        $o = Outlet::query()->find($oid);

        $steps = [
            ['key' => 'outlet', 'label' => 'Isi profil outlet', 'hint' => 'Nama dan alamat tampil di struk.', 'href' => '/admin/settings', 'done' => $o !== null && filled($o->name) && filled($o->address)],
            ['key' => 'menu', 'label' => 'Tambah menu', 'hint' => 'Kategori, produk, dan harga.', 'href' => '/admin/menu', 'done' => Product::query()->where('outlet_id', $oid)->exists()],
            ['key' => 'payment', 'label' => 'Atur metode pembayaran dan pajak', 'hint' => 'Tunai, QRIS, dan pajak bila ada.', 'href' => '/admin/payment-settings', 'done' => PaymentMethod::query()->where('outlet_id', $oid)->where('is_active', true)->exists()],
            ['key' => 'printer', 'label' => 'Pasang printer struk', 'hint' => 'Struk dan tiket dapur.', 'href' => '/admin/printers', 'done' => Printer::query()->where('outlet_id', $oid)->exists()],
            ['key' => 'tables', 'label' => 'Buat meja dan QR', 'hint' => 'Supaya tamu bisa pesan dari meja.', 'href' => '/admin/tables', 'done' => Table::query()->where('outlet_id', $oid)->exists()],
            ['key' => 'team', 'label' => 'Tambah tim', 'hint' => 'Kasir, waiter, dan peran lain.', 'href' => '/admin/users', 'done' => User::query()->count() > 1],
            ['key' => 'shift', 'label' => 'Buka shift pertama', 'hint' => 'Isi uang laci awal di Kasir.', 'href' => '/pos', 'done' => Shift::query()->where('outlet_id', $oid)->exists()],
            ['key' => 'order', 'label' => 'Coba satu order sampai bayar', 'hint' => 'Pastikan struk dan printer berjalan.', 'href' => '/pos', 'done' => Order::query()->where('outlet_id', $oid)->where('status', 'paid')->exists()],
        ];
        $done = count(array_filter($steps, fn ($s) => $s['done']));

        return $done === count($steps) ? null : ['steps' => $steps, 'done' => $done, 'total' => count($steps)];
    }
}
