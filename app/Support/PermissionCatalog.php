<?php

namespace App\Support;

use App\Domain\Settings\SettingsRepository;
use App\Models\User;
use Spatie\Permission\Models\Role;

/**
 * Human-readable description of every permission, grouped for the role editor.
 * Permissions are checked by name in code; this catalog only labels them.
 */
final class PermissionCatalog
{
    /** @return array<string, array{label: string, items: array<string, array{label: string, hint: string}>}> */
    public static function groups(): array
    {
        return [
            'order' => ['label' => 'Pesanan & pembayaran', 'items' => [
                'create-order' => ['label' => 'Buat / ubah order', 'hint' => 'Input pesanan, tambah ronde, pindah / gabung meja (boleh sebelum ada bill), tandai habis.'],
                'receive-payment' => ['label' => 'Terima pembayaran', 'hint' => 'Bayar, split bill, konfirmasi/tolak pesanan QR, cetak ulang struk.'],
                'sell-offline' => ['label' => 'Jual saat offline', 'hint' => 'Mencatat penjualan tunai darurat di kasir saat internet putus. Penjualan tersimpan di perangkat lalu dikirim otomatis begitu internet kembali. Hanya tampil bila Mode offline diaktifkan di Pengaturan.'],
                'discount-within-limit' => ['label' => 'Diskon sampai batas kasir', 'hint' => 'Batas persen diatur di Pengaturan. Di atasnya butuh PIN orang yang punya izin "Diskon di atas batas".'],
                'discount-custom' => ['label' => 'Diskon manual (isi sendiri)', 'hint' => 'Boleh mengetik nilai diskon sendiri. Cabut dari peran kasir agar kasir hanya bisa memilih diskon yang sudah terdaftar.'],
                'discount-over-limit' => ['label' => 'Diskon di atas batas', 'hint' => 'Pemegang izin ini bisa menyetujui diskon lewat PIN 6 digit.'],
                'void' => ['label' => 'Batalkan item/order & komplimen', 'hint' => 'Membatalkan item atau order yang sudah masuk, dan menandai komplimen/staff meal. Peran tanpa izin ini butuh PIN dari pemegang izin.'],
                'refund' => ['label' => 'Refund', 'hint' => 'Refund pembayaran yang sudah lunas (jurnal pembalik).'],
                'cancel-order' => ['label' => 'Batalkan pesanan / item (belum dibayar)', 'hint' => 'Batalkan sendiri dengan alasan wajib (tercatat di laporan). Peran tanpa izin ini butuh PIN dari pemegang izin "Batalkan item/order & komplimen".'],
                'reprint-receipt' => ['label' => 'Cetak ulang struk', 'hint' => 'Mencetak salinan struk yang sudah dibayar (berlabel SALINAN dan tercatat di log). Tidak perlu izin menerima pembayaran, jadi waiter bisa membantu tamu yang minta salinan.'],
                'reprint-ticket' => ['label' => 'Cetak ulang tiket pesanan', 'hint' => 'Mengirim ulang tiket pesanan ke printer bar atau dapur (atau mencetaknya di perangkat ini), mis. saat kertas habis atau tiket tidak keluar.'],
                'use-print-station' => ['label' => 'Pakai Stasiun Cetak', 'hint' => 'Membuka halaman Stasiun Cetak untuk mencetak antrean struk, bill, dan tiket.'],
                'update-kitchen-status' => ['label' => 'Update status dapur', 'hint' => 'Buka layar dapur dan majukan status item.'],
            ]],
            'shift' => ['label' => 'Shift & kas', 'items' => [
                'open-close-shift' => ['label' => 'Buka / tutup shift sendiri', 'hint' => 'Wajib punya shift terbuka untuk menerima pembayaran.'],
                'manage-shifts-any' => ['label' => 'Kelola shift orang lain & tutup hari', 'hint' => 'Tutup shift siapa pun, buka kembali shift, pindah/gabung meja.'],
                'write-shift-notes' => ['label' => 'Isi eval hari ini', 'hint' => 'Tulis evaluasi hari ini di halaman Shift. Ikut terkirim di isi email laporan harian.'],
                'view-own-shift-recap' => ['label' => 'Lihat rekap shift sendiri', 'hint' => 'Rekap shift kasir.'],
                'view-cash-ledger' => ['label' => 'Lihat laporan kas laci', 'hint' => 'Laporan per shift: modal, penjualan tunai, kas masuk/keluar, belanja tunai per kategori beserta foto nota, selisih, dan setoran. Bisa diunduh Excel/PDF.'],
                'manage-fixed-expenses' => ['label' => 'Kelola beban tetap bulanan', 'hint' => 'Daftar gaji, sewa, listrik, internet dan tagihan rutin lain; membayar atau melewati tagihan tiap bulan; menerima pengingat jatuh tempo.'],
                'view-schedule' => ['label' => 'Lihat jadwal kerja', 'hint' => 'Melihat jadwal shift kerja seluruh karyawan dan jadwal sendiri. Hanya tampil bila Jadwal kerja diaktifkan di Pengaturan.'],
                'manage-schedule' => ['label' => 'Atur jadwal kerja', 'hint' => 'Membuat pola shift, mengisi jadwal mingguan (sampai 3 shift per orang per hari), dan menyalin jadwal minggu lalu.'],
                'generate-schedule' => ['label' => 'Buat jadwal otomatis', 'hint' => 'Mengisi jadwal satu minggu sekaligus menurut aturan (orang per shift, hari kerja, tanggal merah). Hasilnya tetap bisa diubah manual.'],
                'clock-own-attendance' => ['label' => 'Absen masuk dan pulang dengan akun sendiri', 'hint' => 'Tombol Absen Masuk dan Absen Pulang di halaman Absensi: wajah harus cocok dengan wajah pemilik akun yang sedang login. Hanya tampil bila Absensi wajah aktif.'],
                'view-own-attendance' => ['label' => 'Lihat absensi sendiri', 'hint' => 'Halaman Absensi: kapan masuk dan pulang sendiri, dan riwayat per bulan. Hanya tampil bila Absensi wajah aktif.'],
                'manage-attendance' => ['label' => 'Kelola absensi & wajah karyawan', 'hint' => 'Melihat dan mengoreksi absensi, mengunduh laporan, mendaftarkan atau menghapus data wajah karyawan. Data wajah bersifat sensitif: batasi ke owner dan manager.'],
                'enroll-faces' => ['label' => 'Daftarkan wajah staf', 'hint' => 'Mendaftarkan atau mendaftar ulang wajah staf lapangan dari menu Wajah, tanpa melihat rekap tim atau log absensi. Akun back office hanya bisa didaftarkan manager atau owner. Menghapus data wajah tetap butuh Kelola absensi & wajah.'],
                'use-attendance-kiosk' => ['label' => 'Pakai kiosk absensi', 'hint' => 'Membuka layar kamera absensi di tablet outlet. Disarankan satu akun khusus dengan izin ini saja.'],
                'approve-attendance' => ['label' => 'Setujui koreksi absen', 'hint' => 'Memutuskan pengajuan lupa absen masuk atau pulang. Untuk MOD dan owner.'],
                'approve-longshift' => ['label' => 'Setujui longshift', 'hint' => 'Menyetujui atau menolak pengajuan longshift karyawan. Jam dihitung dari jam akhir shift dan baru masuk laporan HR setelah disetujui. Untuk MOD dan owner.'],
                'input-expense' => ['label' => 'Input pengeluaran', 'hint' => 'Catat pengeluaran operasional.'],
            ]],
            'member' => ['label' => 'Member & pelanggan', 'items' => [
                'serve-members' => ['label' => 'Layani member di kasir', 'hint' => 'Mencari member lewat nomor HP, mendaftarkan member baru, menautkannya ke order, dan menukar poin sebagai potongan. Hanya tampil bila Member diaktifkan di Pengaturan.'],
                'view-members' => ['label' => 'Lihat daftar member', 'hint' => 'Halaman Member: daftar, profil, riwayat poin, jumlah kunjungan dan total belanja. Berisi data pribadi, batasi ke owner dan manager.'],
                'manage-members' => ['label' => 'Kelola member', 'hint' => 'Mengubah dan menghapus member, menyesuaikan poin, dan mengunduh data member.'],
                'record-dp' => ['label' => 'Kelola booking dine-in', 'hint' => 'Halaman Booking Dine-in: catat, ubah, batalkan, dan catat DP. Memilih booking di tagihan cukup dengan izin Terima pembayaran.'],
                'manage-event-bookings' => ['label' => 'Catat booking acara', 'hint' => 'Halaman Acara: catat, ubah, batalkan acara, dan lihat rekap booking per bulan. Tidak menyentuh kasir dan laporan penjualan.'],
                'view-bookings' => ['label' => 'Lihat booking', 'hint' => 'Halaman Pesanan Booking: jumlah tamu dan menu per tanggal. Hanya lihat, tanpa nomor HP dan uang.'],
                'seat-bookings' => ['label' => 'Atur meja booking', 'hint' => 'Pilih dan gabung meja untuk tamu booking di halaman Pesanan Booking. Tidak bisa ubah menu atau pembayaran.'],
                'manage-bookings' => ['label' => 'Kelola booking', 'hint' => 'Halaman Booking: konfirmasi, ubah menu, atur meja, batalkan, input manual, catat DP, dan pengaturan booking.'],
            ]],
            'report' => ['label' => 'Laporan & akuntansi', 'items' => [
                'view-sales-reports' => ['label' => 'Laporan penjualan & dashboard', 'hint' => 'Dashboard, laporan penjualan, laporan diskon/pembatalan/refund.'],
                'view-kitchen-report' => ['label' => 'Laporan kinerja dapur', 'hint' => 'Berapa menit dapur menyelesaikan pesanan.'],
                'view-margin-report' => ['label' => 'Laporan margin & HPP', 'hint' => 'Biaya bahan, laba kotor, dan nilai stok. Data sensitif, batasi ke owner/manager.'],
                'view-feedback' => ['label' => 'Lihat kritik & saran pelanggan', 'hint' => 'Halaman Kritik & saran: penilaian dan tulisan tamu yang dikirim dari QR meja.'],
                'view-activity-log' => ['label' => 'Lihat jejak aktivitas', 'hint' => 'Siapa melakukan apa dan kapan: pesanan, pembayaran, shift, stok, pengaturan.'],
                'view-accounting' => ['label' => 'Lihat laporan akuntansi', 'hint' => 'Laba rugi, neraca, arus kas, buku besar, jurnal (hanya baca).'],
                'manage-accounting' => ['label' => 'Kelola akuntansi', 'hint' => 'Jurnal manual, jurnal pembalik, tutup buku, ubah akun.'],
            ]],
            'admin' => ['label' => 'Pengaturan', 'items' => [
                'manage-menu' => ['label' => 'Kelola menu', 'hint' => 'Produk, kategori, modifier, stasiun dapur.'],
                'manage-bundles' => ['label' => 'Kelola paket menu', 'hint' => 'Membuat produk paket yang isinya beberapa menu, dengan tiket dipecah per printer.'],
                'manage-inventory' => ['label' => 'Kelola stok, bahan & resep', 'hint' => 'Bahan baku, pembelian, opname, resep, dan pengaturan HPP.'],
                'manage-printers' => ['label' => 'Kelola printer', 'hint' => 'Daftar printer dan routing struk, bill, dan tiket per kategori/menu.'],
                'view-stock' => ['label' => 'Lihat daftar stok', 'hint' => 'Daftar bahan dan jumlah stok (tanpa harga/biaya).'],
                'stock-all-stations' => ['label' => 'Stok semua station', 'hint' => 'Melihat, menghitung, dan mencatat belanja bahan milik semua station. Tanpa izin ini, staf hanya memegang bahan station-nya sendiri (bila Pengaturan > Stok per station aktif).'],
                'count-stock' => ['label' => 'Stok opname', 'hint' => 'Menghitung stok bahan dan mengirim hasilnya. Persetujuan diatur di Pengaturan > Stok & HPP.'],
                'record-purchase' => ['label' => 'Catat belanja bahan', 'hint' => 'Karyawan yang berbelanja mencatat bahan yang dibeli (jumlah dan harga). Persetujuan diatur di Pengaturan > Stok & HPP.'],
                'pay-purchase-from-drawer' => ['label' => 'Bayar belanja dari laci kas', 'hint' => 'Saat mencatat belanja bahan, boleh memilih dibayar dari laci kas. Uang keluar tercatat otomatis di shift yang berjalan. Butuh shift terbuka.'],
                'view-assets' => ['label' => 'Lihat daftar aset & alat', 'hint' => 'Melihat daftar peralatan, kondisi, dan riwayat servis.'],
                'manage-assets' => ['label' => 'Kelola aset & alat', 'hint' => 'Tambah/ubah/hapus aset, catat servis dan perbaikan.'],
                'import-data' => ['label' => 'Impor dari Excel', 'hint' => 'Mengunggah template Excel untuk bahan, pembelian, resep, menu, varian & opsi, pemasok, dan aset. Tetap butuh izin kelola layar yang bersangkutan. Stok opname tidak memakai izin ini.'],
                'manage-suppliers' => ['label' => 'Kelola data pemasok', 'hint' => 'Tambah/ubah pemasok, lihat riwayat belanja dan perbandingan harga.'],
                'view-today-summary' => ['label' => 'Lihat ringkasan penjualan hari ini', 'hint' => 'Halaman Hari Ini dari menu akun: omzet, jumlah transaksi, penjualan per jam, menu terlaris. Untuk staf tanpa akses dashboard.'],
                'reopen-shift' => ['label' => 'Buka kembali shift yang tertutup', 'hint' => 'Membatalkan penutupan shift (salah pencet atau hitung ulang). Tanpa izin Kelola shift orang lain, hanya untuk shift yang ditutup sendiri dalam 30 menit.'],
                'handle-calls' => ['label' => 'Tangani panggilan meja', 'hint' => 'Melihat dan menandai selesai panggilan "Panggil waiter" dari pelanggan, dengan bunyi di layar kasir atau dapur.'],
                'mark-sold-out' => ['label' => 'Tandai menu habis', 'hint' => 'Menandai menu habis / tersedia lagi dari layar kasir. Menu habis ikut hilang dari QR pelanggan.'],
                'record-waste' => ['label' => 'Catat bahan / menu terbuang', 'hint' => 'Mencatat waste dengan alasan. Stok berkurang dan nilainya masuk laporan waste.'],
                'export-receipts' => ['label' => 'Unduh struk satu bulan (PDF)', 'hint' => 'Membuat satu PDF berisi semua struk di bulan dan tahun yang dipilih, termasuk bulan yang sudah lewat.'],
                'view-purchase-report' => ['label' => 'Lihat laporan belanja', 'hint' => 'Membaca laporan belanja bahan: apa yang dibeli, dari siapa, berapa jumlah dan harganya, per bahan, pemasok, hari, dan pencatat.'],
                'view-waste-report' => ['label' => 'Laporan waste', 'hint' => 'Nilai rupiah dan penyebab bahan terbuang.'],
                'manage-online-payments' => ['label' => 'Pembayaran QRIS online', 'hint' => 'Melihat daftar pembayaran QRIS dari HP pelanggan, mencatat ulang yang tertahan, dan menerima peringatannya.'],
                'manage-discount-presets' => ['label' => 'Kelola diskon & promo', 'hint' => 'Halaman Diskon & Promo: diskon bernama yang dipilih kasir (mis. Staff 10%) dan promo terjadwal (Happy Hour).'],
                'manage-tables' => ['label' => 'Kelola meja & QR', 'hint' => 'Area, meja, token QR, cetak QR.'],
                'manage-pricing' => ['label' => 'Pembayaran & pajak', 'hint' => 'Halaman Pembayaran & Pajak: metode bayar, pajak, dan service charge.'],
                'manage-settings' => ['label' => 'Pengaturan outlet', 'hint' => 'Profil outlet, metode bayar, pajak, promo, notifikasi.'],
                'manage-users' => ['label' => 'Kelola user', 'hint' => 'Buat user, nonaktifkan, reset password, set PIN.'],
                'reset-data' => ['label' => 'Reset data latihan', 'hint' => 'Menghapus semua transaksi, shift, kas, pembelian, member, dan log untuk memulai dari nol sebelum toko buka. Menu, user, dan pengaturan tidak terhapus. Hanya owner.'],
                'view-staff-pins' => ['label' => 'Lihat PIN staf', 'hint' => 'Menampilkan PIN 6 digit semua staf di halaman User. Hanya PIN yang dibuat atau diatur ulang setelah fitur ini aktif yang bisa dilihat. Berikan hanya ke owner.'],
                'manage-roles' => ['label' => 'Kelola peran & akses', 'hint' => 'Mengatur izin tiap peran (halaman ini). Sebaiknya hanya owner.'],
            ]],
        ];
    }

    /** @return list<string> */
    public static function all(): array
    {
        return array_keys(array_merge(...array_column(self::groups(), 'items')));
    }

    /**
     * Whoever holds any of these works from the back office (sidebar). Everybody else is floor staff (cashier, waiter, kitchen,
     * bar, MOD) and gets the work screens plus a plain top bar, never a sidebar. Day-to-day rights (expenses, closing the
     * shift, planning the schedule, approving longshift) are deliberately not here: a MOD is floor staff with extra duties.
     *
     * @var list<string>
     */
    public const OFFICE = [
        'view-sales-reports', 'view-accounting', 'manage-accounting', 'view-margin-report', 'view-kitchen-report', 'view-activity-log', 'view-waste-report', 'view-purchase-report',
        'manage-menu', 'manage-bundles', 'manage-inventory', 'manage-pricing', 'manage-discount-presets', 'manage-settings', 'manage-users', 'manage-roles', 'manage-tables',
        'manage-printers', 'manage-online-payments', 'manage-suppliers', 'manage-assets', 'import-data', 'export-receipts',
        'manage-fixed-expenses', 'view-cash-ledger', 'manage-attendance', 'view-members', 'manage-members', 'manage-bookings', 'manage-event-bookings', 'view-feedback',
    ];

    /**
     * Rights that belong to the people on the floor even though they sit on the back-office list: a staff member who is
     * given face enrolment or member handling still works from the plain top bar. They do not open the sidebar alone.
     *
     * @var list<string>
     */
    public const STAFF_DESK = ['manage-attendance', 'view-members', 'manage-members', 'manage-bookings', 'manage-event-bookings'];

    /** The page a person lands on, and returns to with the Layar kerja button. */
    public static function homeFor(?User $user): string
    {
        return match (true) {
            $user === null => '/login',
            $user->can('view-sales-reports') => '/dashboard',
            $user->can('receive-payment') || $user->can('create-order') => '/pos',
            $user->can('update-kitchen-status') && (bool) app(SettingsRepository::class)->get('kitchen.enabled', false) => '/kds',
            $user->can('record-dp') => '/bookings',
            $user->can('manage-event-bookings') => '/bookings',
            $user->can('view-stock') => '/stock',
            $user->can('view-own-attendance') && (bool) app(SettingsRepository::class)->get('attendance.enabled', false) => '/attendance/mine',
            default => '/settings/profile',
        };
    }

    public static function shellFor(?User $user): string
    {
        if ($user === null) {
            return 'floor';
        }

        if ($user->hasRole('owner')) {
            return 'office';
        }

        // a role can say outright which shell it gets (Peran & Akses); otherwise the permissions decide
        $chosen = $user->roles->map(fn ($r) => $r->getAttribute('shell'))->filter();
        if ($chosen->contains('office')) {
            return 'office';
        }
        if ($chosen->contains('floor')) {
            return 'floor';
        }

        $backOffice = array_diff(self::OFFICE, self::STAFF_DESK);

        return collect($backOffice)->contains(fn (string $p) => $user->can($p)) ? 'office' : 'floor';
    }

    /** What people read for a role: the name set on the roles page, else the built-in name, else the role name. */
    public static function roleLabel(string $name): string
    {
        // Kept in the container, so it lives for one request (or one test) and never goes stale.
        $labels = app()->bound('role.labels') ? app('role.labels') : app()->instance('role.labels', Role::query()->whereNotNull('label')->pluck('label', 'name')->all());

        return $labels[$name] ?? self::BUILT_IN[$name] ?? $name;
    }

    public static function forgetRoleLabels(): void
    {
        app()->forgetInstance('role.labels');
    }

    /** Roles shipped with the app: cannot be deleted; owner cannot be edited. */
    public const BUILT_IN = ['owner' => 'Owner', 'manager' => 'Manager / Supervisor', 'cashier' => 'Kasir', 'waiter' => 'Waiter', 'kitchen' => 'Dapur / Bar', 'mod' => 'MOD (Manager on Duty)'];
}
