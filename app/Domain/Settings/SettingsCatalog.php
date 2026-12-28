<?php

namespace App\Domain\Settings;

use App\Support\Accent;

/**
 * Every adjustable setting, with its label, help text, type and default.
 * The settings page renders from this list and validation is derived from it,
 * so adding a setting here makes it editable in the UI with no other change.
 *
 * Types: bool | int | text | time | select | secret | list (comma-separated rupiah amounts)
 */
final class SettingsCatalog
{
    /** @return list<array{key: string, label: string, groups: list<array<string, mixed>>}> */
    public static function tabs(): array
    {
        return [
            ['key' => 'ops', 'label' => 'Operasional', 'groups' => [[
                'title' => 'Harga & tampilan',
                'fields' => [
                    ['key' => 'pricing.rounding', 'type' => 'select', 'label' => 'Pembulatan grand total', 'hint' => 'Selisih pembulatan dicatat di akun tersendiri.', 'default' => 0, 'options' => [['0', 'Tanpa pembulatan'], ['100', 'Ke Rp100 terdekat'], ['500', 'Ke Rp500 terdekat']]],
                    ['key' => 'ui.accent', 'type' => 'select', 'label' => 'Warna aksen aplikasi', 'hint' => 'Warna tombol, menu aktif, dan grafik di semua perangkat. Warna status (meja kosong/terisi, pesanan siap, peringatan) tidak ikut berubah supaya tetap jelas dibaca.', 'default' => 'blue', 'options' => Accent::options()],
                    ['key' => 'discount.cashier_limit_percent', 'type' => 'int', 'label' => 'Batas diskon kasir tanpa PIN (%)', 'hint' => 'Diskon di atas batas ini butuh PIN dari pemegang izin "Diskon di atas batas".', 'default' => 10, 'min' => 0, 'max' => 100],
                ],
            ], [
                'title' => 'Beban tetap bulanan',
                'fields' => [
                    ['key' => 'fixed_expense.remind', 'type' => 'bool', 'label' => 'Ingatkan tagihan beban tetap', 'hint' => 'Aktif: setiap pagi (08.00) pemilik dan manager mendapat pengingat di lonceng untuk tagihan gaji, sewa, listrik, dan lainnya yang akan jatuh tempo atau sudah lewat. Pengingat hilang sendiri setelah tagihan dibayar atau dilewati.', 'default' => false],
                    ['key' => 'fixed_expense.remind_days', 'type' => 'int', 'label' => 'Ingatkan berapa hari sebelum jatuh tempo', 'hint' => 'Hanya berlaku bila pengingat aktif. 0 berarti baru diingatkan pada hari jatuh tempo.', 'default' => 3, 'min' => 0, 'max' => 30],
                ],
            ], [
                'title' => 'Jadwal kerja karyawan',
                'fields' => [
                    ['key' => 'schedule.enabled', 'type' => 'bool', 'label' => 'Pakai jadwal kerja karyawan', 'hint' => 'Aktif: menu Jadwal Kerja muncul. Manager mengatur siapa masuk pada shift apa tiap hari (sampai 3 shift per orang per hari, mis. Pagi dan Malam); karyawan melihat jadwalnya sendiri. Mati: menu dan halamannya ditutup, data jadwal tetap tersimpan.', 'default' => false],
                    ['key' => 'schedule.standard_hours', 'type' => 'int', 'label' => 'Lama satu shift standar (jam)', 'hint' => 'Dipakai hanya untuk catatan lama yang belum memilih shift dan hari itu tidak ada jadwal: jam akhir dihitung dari absen masuk ditambah lama ini. Absen baru menghitung longshift dari jam akhir shift yang dipilih. Longshift diajukan karyawan dan baru diakui setelah disetujui MOD. Bawaan 9 jam.', 'default' => 9, 'min' => 1, 'max' => 16],
                ],
            ], [
                'title' => 'Absensi wajah',
                'fields' => [
                    ['key' => 'attendance.enabled', 'type' => 'bool', 'label' => 'Pakai absensi wajah', 'hint' => 'Aktif: menu Absensi, Kiosk Absensi, dan Wajah Karyawan muncul. Karyawan didaftarkan wajahnya sekali (dengan persetujuan), lalu absen masuk dan pulang dengan menghadap kamera tablet di outlet. Yang disimpan hanya deretan angka dari wajah, bukan foto. Mati: semua halaman absensi ditutup, data tetap tersimpan.', 'default' => false],
                    ['key' => 'attendance.shared_kiosk', 'type' => 'bool', 'label' => 'Aktifkan kiosk bersama (pilih nama)', 'hint' => 'Cara utama absen adalah karyawan login dengan akunnya sendiri (PIN) lalu menekan Absen Masuk atau Pulang di halaman Absensi; wajah harus cocok dengan pemilik akun. Kiosk bersama adalah tablet yang dipakai bergantian: orang memilih namanya dari daftar. Karena nama dipilih, orang lain bisa memilih nama rekannya (wajah tetap diperiksa, tapi ada penundaan bagi nama itu). Nyalakan hanya bila tablet bersama memang dipakai dan diawasi.', 'default' => false],
                    ['key' => 'attendance.geofence', 'type' => 'bool', 'label' => 'Absen hanya sah di sekitar kafe', 'hint' => 'Aktif: kiosk mengirim lokasi perangkat (GPS) dan absen ditolak bila lebih jauh dari radius dari titik kafe. Titik kafe diisi di Pengaturan > Profil outlet (tombol "Pakai lokasi perangkat ini"). Butuh izin lokasi di tablet dan koneksi https. Lokasi ini berasal dari perangkat, jadi bukan bukti mutlak (aplikasi pemalsu lokasi bisa mengelabui); kiosk sebaiknya tetap diawasi.', 'default' => false],
                    ['key' => 'attendance.radius_m', 'type' => 'int', 'label' => 'Radius dari kafe (meter)', 'hint' => 'Berlaku bila "Absen hanya sah di sekitar kafe" aktif. Bawaan 500 meter. Terlalu kecil bisa menolak absen yang sah karena GPS dalam ruangan kurang tepat.', 'default' => 500, 'min' => 50, 'max' => 5000],
                    ['key' => 'attendance.early_grace_minutes', 'type' => 'int', 'label' => 'Jendela pilih shift (menit)', 'hint' => 'Dipakai hanya untuk menebak shift bawaan saat absen masuk: shift yang mulai dalam sekian menit ke depan, atau yang sedang berjalan, ikut terpilih. Masuk lebih awal tidak ditandai dan tidak minta alasan.', 'default' => 30, 'min' => 0, 'max' => 240],
                    ['key' => 'attendance.out_grace_minutes', 'type' => 'int', 'label' => 'Toleransi pulang (menit)', 'hint' => 'Tidak lagi menandai absen pulang. Pulang dicatat sesuai jam absen. Longshift hanya dihitung bila karyawan menekan Ajukan longshift, per jam penuh dari jam akhir shift yang dipilih, dan baru diakui setelah disetujui MOD.', 'default' => 15, 'min' => 0, 'max' => 240],
                    ['key' => 'attendance.late_grace_minutes', 'type' => 'int', 'label' => 'Toleransi terlambat (menit)', 'hint' => 'Masuk sampai sekian menit setelah jam mulai shift yang dipilih masih dianggap tepat waktu. Lewat dari itu, laporan menulis berapa menit terlambatnya, dihitung dari jam mulai shift. Bawaan 10 menit, paling lama 120 menit.', 'default' => 10, 'min' => 0, 'max' => 120],
                ],
            ]]],
            ['key' => 'qr', 'label' => 'Pesanan QR', 'groups' => [[
                'title' => 'Alur pesanan dari meja',
                'fields' => [
                    ['key' => 'qr.auto_confirm', 'type' => 'bool', 'label' => 'Langsung masuk dapur tanpa konfirmasi kasir', 'hint' => 'Aktif: pesanan QR otomatis diterima dan tiket dapur langsung muncul. Kasir tetap mendapat notifikasi. Jika stok tidak cukup, pesanan tetap menunggu konfirmasi kasir. Nonaktif: kasir harus menekan Konfirmasi dulu (lebih aman dari pesanan iseng). Bila Bayar QRIS dari HP pelanggan aktif, pesanan selalu langsung masuk karena pelanggan membayar sendiri.', 'default' => false],
                    ['key' => 'qr.confirm_alert_seconds', 'type' => 'int', 'label' => 'Alarm jika belum dikonfirmasi (detik)', 'hint' => 'Hanya berlaku bila konfirmasi kasir diwajibkan. Bunyi dan notifikasi diulang sampai ditangani.', 'default' => 180, 'min' => 30, 'max' => 3600],
                ],
            ], [
                'title' => 'Halaman awal QR meja',
                'fields' => [
                    ['key' => 'qr.welcome_text', 'type' => 'text', 'label' => 'Teks sambutan', 'hint' => 'Tampil di bawah alamat. Kosongkan untuk memakai teks bawaan.', 'default' => '', 'max' => 200],
                ],
            ], [
                'title' => 'Ajakan review Google',
                'fields' => [
                    ['key' => 'qr.review_popup', 'type' => 'bool', 'label' => 'Ajak pelanggan memberi review Google setelah memesan', 'hint' => 'Muncul sebagai jendela kecil sekali setelah pesanan terkirim (tidak lebih dari sekali per 12 jam di HP yang sama), dengan tombol ke halaman review Google. Hanya tampil bila "Link review Google" diisi di Pengaturan > Profil outlet. Link yang sama selalu ada di Info kafe.', 'default' => true],
                ],
            ], [
                'title' => 'Kritik & saran',
                'fields' => [
                    ['key' => 'qr.feedback', 'type' => 'bool', 'default' => false, 'label' => 'Terima kritik & saran dari QR meja', 'hint' => 'Tamu memberi penilaian dan tulisan dari HP. Masuk ke halaman Kritik & saran dan email laporan harian. Saat aktif, ajakan review Google pindah ke layar terima kasih.'],
                ],
            ], [
                'title' => 'Panggil waiter dari meja',
                'fields' => [
                    ['key' => 'call.enabled', 'type' => 'bool', 'label' => 'Tombol "Panggil waiter" di halaman QR', 'hint' => 'Aktif: pelanggan bisa memanggil staf dari HP-nya (butuh bantuan, minta bill, minta air). Meja yang memanggil ditandai di peta meja dan staf mendengar bunyi.', 'default' => false],
                    ['key' => 'call.to_pos', 'type' => 'bool', 'label' => 'Tampilkan panggilan di layar kasir dan waiter', 'hint' => 'Panggilan muncul di atas layar Kasir (semua yang punya izin Tangani panggilan meja) dengan bunyi.', 'default' => true],
                    ['key' => 'call.to_kitchen', 'type' => 'bool', 'label' => 'Tampilkan panggilan di layar dapur (KDS)', 'hint' => 'Berguna kalau dapur yang mengantar pesanan atau tidak ada waiter. Boleh aktif bersama layar kasir.', 'default' => false],
                    ['key' => 'alert.keep_ringing', 'type' => 'bool', 'label' => 'Bunyi berulang sampai ditangani', 'hint' => 'Aktif: bunyi terus berulang sampai pesanan QR dikonfirmasi, panggilan meja ditandai selesai, dan tiket baru di dapur mulai dibuat. Mati: bunyi hanya beberapa kali. Bunyi bisa dibisukan lewat tombol speaker di layar.', 'default' => true],
                    ['key' => 'alert.repeat_seconds', 'type' => 'int', 'label' => 'Jeda bunyi berulang (detik)', 'hint' => 'Selang waktu antar bunyi saat "Bunyi berulang sampai ditangani" aktif. Makin kecil makin sering berbunyi; 4 sampai 8 detik cukup mendesak.', 'default' => 5, 'min' => 2, 'max' => 60],
                ],
            ], [
                'title' => 'Anti-spam',
                'fields' => [
                    ['key' => 'qr.max_submits_per_window', 'type' => 'int', 'label' => 'Maksimal kiriman per meja', 'hint' => 'Jumlah pesanan yang boleh dikirim satu meja dalam rentang waktu di bawah.', 'default' => 5, 'min' => 1, 'max' => 50],
                    ['key' => 'qr.window_minutes', 'type' => 'int', 'label' => 'Rentang waktu anti-spam (menit)', 'hint' => 'Contoh: 5 kiriman per 10 menit.', 'default' => 10, 'min' => 1, 'max' => 120],
                ],
            ]]],
            ['key' => 'member', 'label' => 'Member', 'groups' => [[
                'title' => 'Program member',
                'fields' => [
                    ['key' => 'member.enabled', 'type' => 'bool', 'label' => 'Pakai program member', 'hint' => 'Aktif: pelanggan bisa didaftarkan sebagai member lewat kasir atau QR meja, dan menu Member muncul. Mati: semua tampilan member disembunyikan, data tetap tersimpan.', 'default' => false],
                    ['key' => 'member.eligibility', 'type' => 'select', 'label' => 'Siapa yang boleh jadi member', 'hint' => 'Semua pelanggan: tanpa syarat. Minimal belanja: nilai order yang sedang dibuat. Minimal kunjungan: jumlah order lunas dengan nomor HP yang sama. Hanya lewat kasir: QR meja tidak menawarkan pendaftaran.', 'default' => 'all', 'options' => [['all', 'Semua pelanggan'], ['min_spend', 'Minimal belanja'], ['min_visits', 'Minimal kunjungan'], ['staff_only', 'Hanya didaftarkan kasir']]],
                    ['key' => 'member.min_spend', 'type' => 'int', 'label' => 'Minimal belanja untuk jadi member (Rp)', 'hint' => 'Berlaku bila syaratnya Minimal belanja.', 'default' => 50000, 'min' => 0, 'max' => 100000000],
                    ['key' => 'member.min_visits', 'type' => 'int', 'label' => 'Minimal kunjungan untuk jadi member', 'hint' => 'Berlaku bila syaratnya Minimal kunjungan. Dihitung dari order lunas dengan nomor HP yang sama.', 'default' => 3, 'min' => 1, 'max' => 100],
                    ['key' => 'member.qr_signup', 'type' => 'bool', 'label' => 'Tawarkan daftar member di QR meja', 'hint' => 'Aktif: pelanggan melihat pilihan "Ikut member" di langkah akhir pesanan. Pelanggan yang tidak memilihnya tetap memesan seperti biasa.', 'default' => true],
                ],
            ], [
                'title' => 'Data yang diminta dari member',
                'fields' => [
                    ['key' => 'member.field.birth_date', 'type' => 'select', 'label' => 'Tanggal lahir', 'hint' => 'Berguna untuk promo ulang tahun.', 'default' => 'required', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.email', 'type' => 'select', 'label' => 'Email', 'hint' => '', 'default' => 'required', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.instagram', 'type' => 'select', 'label' => 'Instagram', 'hint' => '', 'default' => 'optional', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.facebook', 'type' => 'select', 'label' => 'Facebook', 'hint' => '', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.tiktok', 'type' => 'select', 'label' => 'TikTok', 'hint' => '', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.gender', 'type' => 'select', 'label' => 'Jenis kelamin', 'hint' => '', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.occupation', 'type' => 'select', 'label' => 'Pekerjaan', 'hint' => '', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.address', 'type' => 'select', 'label' => 'Alamat atau kota', 'hint' => '', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                    ['key' => 'member.field.allergies', 'type' => 'select', 'label' => 'Alergi atau pantangan', 'hint' => 'Hanya diisi bila memang dipakai dapur.', 'default' => 'off', 'options' => [['off', 'Tidak ditanya'], ['optional', 'Boleh dikosongkan'], ['required', 'Wajib diisi']]],
                ],
            ], [
                'title' => 'Poin',
                'fields' => [
                    ['key' => 'member.points_enabled', 'type' => 'bool', 'label' => 'Member mengumpulkan poin', 'hint' => 'Aktif: tiap order member yang lunas menambah poin. Poin ditukar sebagai potongan di kasir. Mati: member tetap tercatat tanpa poin.', 'default' => false],
                    ['key' => 'member.points_per_rupiah', 'type' => 'int', 'label' => 'Belanja berapa untuk 1 poin (Rp)', 'hint' => 'Mis. 10000: belanja Rp45.000 menghasilkan 4 poin. Dihitung dari total tagihan.', 'default' => 10000, 'min' => 100, 'max' => 10000000],
                    ['key' => 'member.point_value', 'type' => 'int', 'label' => 'Nilai 1 poin saat ditukar (Rp)', 'hint' => 'Mis. 500: 10 poin dipotongkan Rp5.000.', 'default' => 500, 'min' => 1, 'max' => 1000000],
                    ['key' => 'member.min_redeem', 'type' => 'int', 'label' => 'Minimal poin untuk ditukar', 'hint' => '', 'default' => 10, 'min' => 1, 'max' => 100000],
                ],
            ]]],
            ['key' => 'inventory', 'label' => 'Stok & HPP', 'groups' => [[
                'title' => 'Stok bahan dan harga pokok',
                'fields' => [
                    ['key' => 'inventory.enabled', 'type' => 'bool', 'label' => 'Pakai stok bahan, resep, dan HPP', 'hint' => 'Aktif: tiap penjualan memakai bahan sesuai resep, stok berkurang otomatis, dan laporan margin menghitung keuntungan per menu. Nonaktif: menu dan laporan stok disembunyikan dan penjualan tidak menyentuh stok bahan.', 'default' => false],
                    ['key' => 'inventory.block_when_empty', 'type' => 'bool', 'label' => 'Tolak pesanan jika bahan tidak cukup', 'hint' => 'Aktif: pesanan gagal bila stok bahan kurang dari resep. Nonaktif (disarankan di awal, saat stok belum rapi): pesanan tetap jalan dan stok bisa minus sebagai tanda perlu opname.', 'default' => false],
                    ['key' => 'inventory.purchase_needs_approval', 'type' => 'bool', 'label' => 'Belanja bahan perlu disetujui manager (tidak dipakai)', 'hint' => 'Tidak dipakai lagi: belanja langsung menambah stok. Yang boleh mencatat hanya user dengan izin catat belanja / kelola stok. Setelan ini diabaikan; biarkan mati.', 'default' => false],
                    ['key' => 'inventory.post_journals', 'type' => 'bool', 'label' => 'Catat stok ke jurnal akuntansi', 'hint' => 'Aktif: belanja bahan (disetujui), HPP penjualan, bahan terbuang, dan selisih opname otomatis masuk jurnal dan laporan keuangan (Persediaan Bahan, HPP, Beban Bahan Terbuang, Selisih Stok). Belanja dicatat keluar dari akun Kas Belanja Bahan, jadi jangan catat belanja yang sama lagi sebagai Pengeluaran. Berlaku mulai saat diaktifkan; kejadian sebelumnya tidak ikut.', 'default' => false],
                    ['key' => 'assets.post_journals', 'type' => 'bool', 'label' => 'Catat depresiasi aset ke jurnal akuntansi', 'hint' => 'Aktif: penyusutan bulanan masuk jurnal (Beban Penyusutan, Akumulasi Penyusutan, Aset Tetap) lalu terlihat di laba rugi dan neraca. Jadwal otomatis tiap tanggal 1 untuk bulan sebelumnya; dari halaman Aset bisa posting / samakan buku manual. Saldo akumulasi sebelum bulan pertama posting masuk ke Modal (bukan beban bulan itu).', 'default' => true],
                    ['key' => 'pricing.target_margin', 'type' => 'int', 'label' => 'Target margin umum (% dari harga jual)', 'hint' => 'Dipakai halaman Resep & HPP untuk menyarankan harga jual: harga disarankan = HPP ÷ (100% − margin). Margin 65% berarti dari tiap Rp100 harga jual, Rp35 untuk bahan dan Rp65 sisanya. Angka ini berlaku untuk semua menu; kategori atau satu menu bisa punya margin sendiri.', 'default' => 65, 'min' => 10, 'max' => 90],
                    ['key' => 'pricing.cost_buffer_pct', 'type' => 'int', 'label' => 'Cadangan waste / salah takar pada HPP (%)', 'hint' => 'HPP real = HPP bahan ÷ (1 − persen ini), sama seperti Excel. Contoh 10%: HPP Rp5.000 → HPP real Rp5.556. Hanya untuk perhitungan harga; stok dan jurnal tetap memakai harga bahan asli.', 'default' => 10, 'min' => 0, 'max' => 50],
                    ['key' => 'pricing.payment_fee_pct', 'type' => 'int', 'label' => 'Biaya QRIS pada harga jual (%)', 'hint' => 'Harga disarankan = HPP real ÷ (1 − QRIS% − target margin%), lalu dibulatkan ke atas per Rp500. Persen ini digabung dengan margin di penyebut (bukan dikali di atas). Isi 0 bila tidak dipakai.', 'default' => 1, 'min' => 0, 'max' => 10],
                    ['key' => 'inventory.price_alert_percent', 'type' => 'int', 'label' => 'Peringatan kenaikan harga bahan (%)', 'hint' => 'Manager diberi tahu kalau harga beli sebuah bahan naik lebih dari persen ini dibanding biaya rata-ratanya. Isi 0 untuk mematikan.', 'default' => 15, 'min' => 0, 'max' => 500],
                    ['key' => 'inventory.count_needs_approval', 'type' => 'bool', 'label' => 'Hasil stok opname staf perlu disetujui manager', 'hint' => 'Aktif: hitungan staf menunggu persetujuan pemegang izin Kelola stok sebelum stok berubah. Nonaktif (bawaan): stok langsung disesuaikan begitu staf mengirim hitungan.', 'default' => false],
                    ['key' => 'inventory.blind_count', 'type' => 'bool', 'label' => 'Sembunyikan stok sistem saat staf menghitung', 'hint' => 'Aktif: staf hanya melihat kolom isian, bukan angka stok di sistem, sehingga hitungannya jujur. Manager tetap melihat angka sistem.', 'default' => true],
                ],
            ], [
                'title' => 'Stok per station',
                'fields' => [
                    ['key' => 'stock.by_station', 'type' => 'bool', 'label' => 'Stok dipegang per station', 'hint' => 'Aktif: tiap bahan dihubungkan ke satu station atau lebih (di Stok & bahan), dan tiap staf ke stationnya (di Manajemen user). Staf hanya melihat, menghitung, dan mencatat belanja bahan station-nya. Pemegang izin Stok semua station tetap melihat semuanya. Nonaktif: semua staf melihat semua bahan.', 'default' => false],
                    ['key' => 'stock.opname_frequency', 'type' => 'select', 'label' => 'Kewajiban stok opname per station', 'hint' => 'Tiap station wajib mengirim hitungan stok bahannya. Bila belum sampai batas jam, staf station itu dan manager diberi tahu. Tidak ada kewajiban bila dimatikan.', 'default' => 'off', 'options' => [['off', 'Tidak ada kewajiban'], ['daily', 'Tiap hari'], ['weekly', 'Tiap minggu']]],
                    ['key' => 'stock.opname_weekday', 'type' => 'select', 'label' => 'Hari opname mingguan', 'hint' => 'Dipakai bila kewajibannya tiap minggu.', 'default' => '1', 'options' => [['1', 'Senin'], ['2', 'Selasa'], ['3', 'Rabu'], ['4', 'Kamis'], ['5', 'Jumat'], ['6', 'Sabtu'], ['7', 'Minggu']]],
                    ['key' => 'stock.opname_deadline', 'type' => 'time', 'label' => 'Batas jam mengirim opname', 'hint' => 'Lewat jam ini dan hitungan belum masuk, pengingat dikirim.', 'default' => '22:00'],
                ],
            ]]],
            ['key' => 'kitchen', 'label' => 'Dapur (KDS)', 'groups' => [[
                'title' => 'Aktifkan layar dapur',
                'fields' => [
                    ['key' => 'kitchen.enabled', 'type' => 'bool', 'label' => 'Pakai layar dapur (KDS)', 'hint' => 'Aktif: pesanan tampil sebagai tiket di layar dapur, staf dapur menandai Dibuat/Siap, dan laporan "Kinerja dapur" mencatat berapa menit tiap pesanan selesai. Nonaktif (cocok jika kasir sekaligus yang membuat dan mengantar): menu dapur, status dapur, dan laporan disembunyikan.', 'default' => false],
                ],
            ], [
                'title' => 'Warna tiket berdasarkan umur',
                'fields' => [
                    ['key' => 'kitchen.warn_minutes', 'type' => 'int', 'label' => 'Tiket menguning setelah (menit)', 'hint' => 'Peringatan awal untuk tiket yang lama.', 'default' => 10, 'min' => 1, 'max' => 240],
                    ['key' => 'kitchen.danger_minutes', 'type' => 'int', 'label' => 'Tiket memerah setelah (menit)', 'hint' => 'Tiket sangat terlambat.', 'default' => 20, 'min' => 1, 'max' => 240],
                ],
            ], [
                'title' => 'Berapa lama tiket tetap terlihat',
                'fields' => [
                    ['key' => 'kitchen.ready_visible_minutes', 'type' => 'int', 'label' => 'Item "Siap" tetap tampil (menit)', 'hint' => 'Setelah itu hilang dari layar dapur.', 'default' => 5, 'min' => 1, 'max' => 120],
                    ['key' => 'kitchen.void_visible_minutes', 'type' => 'int', 'label' => 'Item dibatalkan tetap tampil dengan coretan (menit)', 'hint' => 'Agar dapur sempat tahu item dibatalkan.', 'default' => 10, 'min' => 1, 'max' => 120],
                ],
            ]]],
            ['key' => 'pos', 'label' => 'Kasir & struk', 'groups' => [[
                'title' => 'Layar kasir',
                'fields' => [
                    ['key' => 'offline.enabled', 'type' => 'bool', 'label' => 'Mode offline (penjualan darurat)', 'hint' => 'Aktif: layar kasir bisa dibuka tanpa internet (setelah pernah dibuka sekali saat online), dan kasir bisa mencatat penjualan tunai darurat. Penjualan disimpan di perangkat lalu dikirim otomatis saat internet kembali. Hanya untuk menu sederhana tanpa pilihan wajib; harga, pajak, dan promo dihitung ulang server saat dikirim.', 'default' => false],
                    ['key' => 'pos.receipt_whatsapp', 'type' => 'bool', 'label' => 'Tombol bagikan struk lewat WhatsApp', 'hint' => 'Aktif: setelah bayar, layar struk punya tombol WhatsApp yang membuka WhatsApp di perangkat kasir dengan tautan struk sudah terisi; kasir memilih nomor pelanggan lalu mengirim sendiri. Tidak butuh gateway atau akun apa pun, dan terpisah dari pengiriman laporan ke owner.', 'default' => false],
                    ['key' => 'pos.quick_cash', 'type' => 'list', 'label' => 'Tombol cepat uang tunai', 'hint' => 'Nominal dipisah koma. Tombol "Uang pas" selalu ada. Contoh: 50000,100000,150000,200000', 'default' => '50000,100000,150000,200000'],
                    ['key' => 'pos.ready_alert_minutes', 'type' => 'int', 'label' => 'Item siap antar tampil di kasir (menit)', 'hint' => 'Daftar "siap diantar" di atas layar kasir.', 'default' => 15, 'min' => 1, 'max' => 180],
                ],
            ], [
                'title' => 'Isi struk (pratinjau di sebelah kanan)',
                'fields' => [
                    ['key' => 'receipt.header', 'type' => 'text', 'label' => 'Teks tambahan di bawah nama outlet', 'hint' => 'Mis. nomor WhatsApp, Instagram, atau jam buka. Nama, alamat, dan NPWP diatur di tab Outlet.', 'default' => '', 'max' => 120],
                    ['key' => 'receipt.show_npwp', 'type' => 'bool', 'label' => 'Tampilkan NPWP', 'hint' => 'Hanya tampil jika NPWP diisi di tab Outlet.', 'default' => true],
                    ['key' => 'receipt.show_cashier', 'type' => 'bool', 'label' => 'Tampilkan nama kasir', 'hint' => '', 'default' => true],
                    ['key' => 'receipt.show_table', 'type' => 'bool', 'label' => 'Tampilkan nomor meja', 'hint' => '', 'default' => true],
                    ['key' => 'receipt.show_call_number', 'type' => 'bool', 'label' => 'Tampilkan nomor panggil (takeaway)', 'hint' => '', 'default' => true],
                    ['key' => 'receipt.show_link', 'type' => 'bool', 'label' => 'Cetak link struk digital', 'hint' => 'Customer bisa membuka struk di HP lewat link ini.', 'default' => false],
                    ['key' => 'receipt.footer', 'type' => 'text', 'label' => 'Catatan kaki struk', 'hint' => 'Tampil di bagian bawah struk.', 'default' => 'Terima kasih atas kunjungan Anda', 'max' => 200],
                ],
            ]]],
            ['key' => 'security', 'label' => 'Keamanan', 'groups' => [[
                'title' => 'Login',
                'fields' => [
                    ['key' => 'security.require_owner_2fa', 'type' => 'bool', 'label' => 'Wajibkan 2FA untuk owner', 'hint' => 'Aktif: owner harus mengaktifkan verifikasi dua langkah (aplikasi authenticator) sebelum memakai aplikasi.', 'default' => false],
                ],
            ], [
                'title' => 'Pembatalan',
                'fields' => [
                    ['key' => 'security.cancel_needs_pin', 'type' => 'bool', 'label' => 'Pembatalan pesanan/item (belum dibayar) butuh PIN manager', 'hint' => 'Nonaktif (disarankan untuk kafe kecil): staf boleh membatalkan sendiri dengan alasan wajib; tercatat di laporan Diskon/Pembatalan/Refund beserta siapa pembatalnya. Refund setelah bayar tetap butuh PIN.', 'default' => false],
                ],
            ], [
                'title' => 'PIN manager',
                'fields' => [
                    ['key' => 'security.reset_locked', 'type' => 'bool', 'label' => 'Kunci reset data transaksi', 'hint' => 'Aktif: tombol Reset Data menolak bekerja, supaya data asli tidak terhapus tanpa sengaja setelah toko buka. Nyala otomatis bila dipilih saat reset.', 'default' => false],
                    ['key' => 'security.pin_max_attempts', 'type' => 'int', 'label' => 'Salah PIN maksimal', 'hint' => 'Setelah sebanyak ini salah, kasir terkunci sementara.', 'default' => 5, 'min' => 1, 'max' => 20],
                    ['key' => 'security.pin_lock_minutes', 'type' => 'int', 'label' => 'Lama terkunci (menit)', 'hint' => 'Kasir tidak bisa memakai PIN manager selama ini.', 'default' => 15, 'min' => 1, 'max' => 1440],
                ],
            ]]],
            ['key' => 'qris', 'label' => 'QRIS Online', 'groups' => [[
                'title' => 'Bayar dari HP pelanggan',
                'fields' => [
                    ['key' => 'qris.enabled', 'type' => 'bool', 'label' => 'Pelanggan bisa bayar QRIS dari halaman QR meja', 'hint' => 'Aktif: setelah pesanan dikonfirmasi, halaman QR meja menampilkan tombol Bayar QRIS. Pembayaran yang masuk otomatis tercatat lunas di shift yang sedang terbuka. Butuh akun payment gateway (lihat petunjuk di halaman Pembayaran Online).', 'default' => false],
                    ['key' => 'qris.provider', 'type' => 'select', 'label' => 'Gateway', 'hint' => 'Midtrans untuk pembayaran sungguhan. Simulasi untuk uji coba: tidak ada uang yang bergerak, manager menandai lunas sendiri.', 'default' => 'midtrans', 'options' => [['midtrans', 'Midtrans'], ['fake', 'Simulasi (uji coba)']]],
                    ['key' => 'qris.midtrans_server_key', 'type' => 'secret', 'label' => 'Midtrans Server Key', 'hint' => 'Dari dashboard Midtrans > Settings > Access Keys. Tidak ditampilkan lagi setelah disimpan. Pakai key Sandbox untuk uji coba.', 'default' => null],
                    ['key' => 'qris.production', 'type' => 'bool', 'label' => 'Mode produksi Midtrans', 'hint' => 'Nonaktif = Sandbox (uji coba, tanpa uang asli). Aktifkan hanya setelah akun Midtrans Anda diverifikasi dan Server Key yang dipakai adalah key Production.', 'default' => false],
                    ['key' => 'qris.expiry_minutes', 'type' => 'int', 'label' => 'QR berlaku (menit)', 'hint' => 'Setelah waktu ini kode QR kedaluwarsa dan pelanggan bisa meminta yang baru.', 'default' => 15, 'min' => 3, 'max' => 60],
                ],
            ]]],
            ['key' => 'notif', 'label' => 'Notifikasi', 'groups' => [[
                'title' => 'Apa yang dikirim ke HP / email',
                'fields' => [
                    ['key' => 'report.send_daily', 'type' => 'bool', 'label' => 'Laporan harian', 'hint' => 'Ringkasan omzet per jam, metode bayar, diskon, pembatalan, dan rekap tiap shift (penjualan per metode, kas seharusnya, kas dihitung, selisih), dikirim otomatis begitu shift terakhir ditutup. Kalau toko buka lagi dan angkanya berubah, laporan diperbarui dikirim lagi.', 'default' => true],
                    ['key' => 'notify.forward_alerts', 'type' => 'bool', 'label' => 'Teruskan peringatan penting', 'hint' => 'Stok menipis, selisih kas, shift yang lupa ditutup, dan aset rusak ikut dikirim ke saluran di bawah (selain muncul di lonceng).', 'default' => false],
                ],
            ], [
                'title' => 'Telegram',
                'fields' => [
                    ['key' => 'telegram.bot_token', 'type' => 'secret', 'label' => 'Bot token', 'hint' => 'Dari @BotFather. Tidak ditampilkan lagi setelah disimpan.', 'default' => null],
                    ['key' => 'telegram.chat_id', 'type' => 'text', 'label' => 'Chat ID', 'hint' => 'Tujuan pengiriman (pribadi atau grup).', 'default' => null, 'max' => 60],
                ],
            ], [
                'title' => 'Email',
                'fields' => [
                    ['key' => 'notify.email_to', 'type' => 'text', 'label' => 'Alamat email penerima', 'hint' => 'Pisahkan dengan koma untuk lebih dari satu. Laporan harian dikirim sebagai email bergambar rapi. Pengiriman lewat Resend (isi MAIL_MAILER=resend, RESEND_API_KEY, dan MAIL_FROM_ADDRESS dengan domain yang sudah diverifikasi di file .env server) atau SMTP biasa; tanpa itu email hanya tercatat di log.', 'default' => null, 'max' => 300],
                ],
            ], [
                'title' => 'WhatsApp (lewat gateway)',
                'fields' => [
                    ['key' => 'whatsapp.token', 'type' => 'secret', 'label' => 'Token gateway', 'hint' => 'WhatsApp tidak punya jalur gratis resmi untuk pesan otomatis. Aplikasi memakai layanan gateway (fonnte.com): daftar, hubungkan nomor pengirim, lalu tempel token di sini. Biaya dan syarat mengikuti layanan itu.', 'default' => null],
                    ['key' => 'whatsapp.targets', 'type' => 'text', 'label' => 'Nomor penerima', 'hint' => 'Pisahkan dengan koma. Boleh ditulis 0812... atau 62812...', 'default' => null, 'max' => 200],
                ],
            ]]],
        ];
    }

    /** @return array<string, array<string, mixed>> field definitions keyed by setting key */
    public static function fields(): array
    {
        $out = [];
        foreach (self::tabs() as $tab) {
            foreach ($tab['groups'] as $group) {
                foreach ($group['fields'] as $field) {
                    $out[$field['key']] = $field;
                }
            }
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public static function defaults(): array
    {
        return array_map(fn (array $f) => $f['default'], self::fields());
    }

    /** @return array<string, list<string>> laravel validation rules per key */
    public static function rules(): array
    {
        $rules = [];
        foreach (self::fields() as $key => $f) {
            $rules[$key] = match ($f['type']) {
                'bool' => ['nullable', 'boolean'],
                'int' => ['nullable', 'integer', 'min:'.($f['min'] ?? 0), 'max:'.($f['max'] ?? 100000)],
                'time' => ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
                'select' => ['nullable', 'in:'.implode(',', array_column($f['options'], 0))],
                'list' => ['nullable', 'regex:/^\s*\d+(\s*,\s*\d+)*\s*$/'],
                default => ['nullable', 'string', 'max:'.($f['max'] ?? 200)],
            };
        }

        return $rules;
    }

    /** Casts a submitted value to the type stored/read by the app. */
    public static function cast(string $key, mixed $value): mixed
    {
        $f = self::fields()[$key] ?? null;
        if ($f === null || $value === null || $value === '') {
            return $f['default'] ?? null;
        }

        return match ($f['type']) {
            'bool' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'int' => (int) $value,
            'select' => is_numeric($f['default']) ? (int) $value : (string) $value,
            'list' => implode(',', array_map('intval', array_map('trim', explode(',', (string) $value)))),
            default => (string) $value,
        };
    }
}
