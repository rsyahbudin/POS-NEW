# Inventaris Fitur POS — Brief Redesign UI/UX

Dokumen ini merangkum **semua fitur yang sudah ada** dari sudut pandang **management (office)** dan **tim operasional (lantai)**. Tujuannya: memberi konteks lengkap untuk redesign tampilan agar UI/UX lebih baik tanpa mengubah perilaku bisnis yang sudah dikunci.

| Meta | Nilai |
| --- | --- |
| Produk | POS satu outlet (kafe/restoran) |
| Stack | Laravel + React/Inertia, TypeScript, Tailwind, PostgreSQL |
| Sumber | PRD v2.0 + navigasi aplikasi (`nav-items`) + catatan implementasi terkini |
| Bahasa UI | Indonesia ringkas |

---

## 1. Dua dunia tampilan (wajib dihormati redesign)

Aplikasi punya **dua shell** yang konsisten. Redesign tidak boleh menyatukan keduanya menjadi satu dashboard untuk semua orang.

| Dunia | Siapa | Shell UI | Mendarat di |
| --- | --- | --- | --- |
| **Office** | Owner, manager, dan peran dengan izin kelola/laporan | **Sidebar** + konten (maks ~1400 px) | Dashboard |
| **Lantai** | Kasir, waiter, dapur/bar, MOD, staf stok | **Tanpa sidebar**; bilah atas `← Layar kerja` + lonceng + avatar | Kasir / Dapur / Daftar Stok |

**Aturan shell:**

- Layar kerja (Kasir, Dapur, Shift, kiosk absensi) selalu **layar penuh** tanpa sidebar, untuk siapa pun.
- Staf lantai membuka halaman lain lewat **menu akun (avatar)** di pojok kanan atas.
- Tidak punya izin = **menu hilang**, bukan halaman error.
- Fitur opsional (stok, KDS, absensi/jadwal, QRIS, dll.) **default mati** — UI tidak boleh memaksa setup penuh.

---

## 2. Persona & pekerjaan inti

| Peran | Perangkat utama | Job to be done |
| --- | --- | --- |
| **Owner** | Laptop / HP | Lihat omzet & margin, atur harga/pajak/user/peran, terima laporan harian |
| **Manager / Supervisor** | Tablet / laptop | Setujui belanja/opname, void/diskon, shift, pengeluaran, cek laporan |
| **MOD (Manager on Duty)** | HP / tablet | Jadwal, persetujuan absen/longshift, merangkap stasiun lantai; **bukan office** |
| **Kasir** | Tablet 10" / HP | Order cepat, konfirmasi QR, bayar, struk, buka/tutup shift |
| **Waiter** | HP | Order dari meja, antar yang siap, cetak ulang tiket/struk |
| **Dapur / Bar** | Tablet dapur | Antrean per stasiun, status Dibuat → Siap |
| **Staf belanja / gudang** | HP | Belanja, opname, waste |
| **Customer** | HP sendiri | Scan QR → pesan → status → (opsional) bayar QRIS |

### Matriks kemampuan bawaan (ringkas)

| Kemampuan | Owner | Manager | Kasir | Waiter | Dapur | MOD |
| --- | --- | --- | --- | --- | --- | --- |
| Buat / ubah order | Ya | Ya | Ya | Ya | Tidak | Ya* |
| Terima pembayaran | Ya | Ya | Ya | Tidak | Tidak | Ya* |
| Diskon di atas batas / Batalkan / Komplimen | Ya | Ya | PIN manager | Tidak | Tidak | Sesuai izin |
| Refund | Ya | Ya | Tidak | Tidak | Tidak | Sesuai izin |
| Buka / tutup shift | Ya | Ya (termasuk orang lain) | Shift sendiri | Tidak | Tidak | Ya* |
| Update status dapur | Ya | Ya | Ya | Tidak | Ya | Ya* |
| Laporan, akuntansi, pengaturan | Ya | Sebagian | Rekap shift | Tidak | Tidak | Terbatas |
| Stok, resep, belanja, waste | Ya | Ya | Izin tambahan | Tidak | Tidak | Sesuai izin |

\*MOD biasanya punya izin lantai + jadwal/persetujuan; detail diatur di **Peran & Akses**.

**Login:** staf → PIN 6 digit (keypad besar); owner/manager → email + password (+ passkey/2FA). PIN manager di perangkat kasir untuk aksi sensitif; nama penyetuju tercatat di jejak aktivitas.

---

## 3. Prinsip produk yang memengaruhi desain

1. **Sederhana untuk karyawan, ketat untuk uang** — sedikit ketukan di lantai; perhitungan di server.
2. **Setiap fitur punya izin sendiri** — tidak ada peran terkunci di kode.
3. **Fitur opsional default mati** — stok/HPP, KDS, absensi/jadwal, QRIS, pengiriman laporan.
4. **Jelas siapa melakukan apa** — audit log + pelaku di order/bayar/shift/belanja/opname/waste.
5. **Notifikasi ringan** — hanya yang perlu ditindak peran itu.

### Success criteria yang relevan untuk UX

- Order 3 item oleh kasir ≤ **30 detik** (median).
- Pesanan QR muncul di kasir/dapur ≤ **3 detik**.
- Selisih kas tutup shift ≤ Rp0 untuk ≥ 95% shift (alasan wajib jika ada).
- Halaman operasional lolos performa & aksesibilitas mobile.

---

## 4. Navigasi aplikasi (peta layar)

### 4.1 Menu atas / harian (sering dipakai lantai + office)

| Layar | Path | Izin utama | Fitur opsional |
| --- | --- | --- | --- |
| Dashboard | `/dashboard` | `view-sales-reports` | — |
| Kasir | `/pos` | `create-order` / `receive-payment` | — |
| Dapur (KDS) | `/kds` | `update-kitchen-status` | `kds` |
| Shift & Kas | `/shift` | open/close / manage / rekap sendiri | — |
| Absensi | `/staff` | attendance / schedule / approve | `staffing` |
| Daftar Stok | `/stock` | `view-stock` | inventory |
| Stok Opname | `/stock/count` | `count-stock` | inventory |
| Belanja Bahan | `/stock/purchase` | `record-purchase` | inventory |
| Bahan Terbuang | `/stock/waste` | `record-waste` | inventory |
| Stasiun Cetak | `/print-station` | `use-print-station` | — |

### 4.2 Sidebar office — Menu, Stok & Aset

| Layar | Path | Izin |
| --- | --- | --- |
| Menu | `/admin/menu` | `manage-menu` |
| Stok & Bahan | `/admin/inventory` | `manage-inventory` |
| Resep & HPP | `/admin/recipes` | `manage-inventory` |
| Diskon & Promo | `/admin/discounts` | `manage-discount-presets` |
| Pemasok | `/admin/suppliers` | `manage-suppliers` |
| Aset & Alat | `/assets` | `view-assets` |
| Meja & QR | `/admin/tables` | `manage-tables` |

### 4.3 Sidebar office — Laporan

| Layar | Path | Izin / catatan |
| --- | --- | --- |
| Laporan Penjualan (Sales Recapitulation) | `/admin/reports/sales` | `view-sales-reports` |
| Margin & HPP | `/admin/reports/margin` | `view-margin-report` |
| Kinerja Dapur | `/admin/reports/kitchen` | `view-kitchen-report` + fitur KDS |
| Laporan Belanja | `/admin/reports/purchases` | `view-purchase-report` |
| Laporan Waste | `/admin/reports/waste` | `view-waste-report` |
| Pembayaran Online | `/admin/online-payments` | `manage-online-payments` |
| Jejak Aktivitas | `/admin/activity` | `view-activity-log` |
| Diskon/Void/Refund | `/admin/reports/adjustments` | `view-sales-reports` |

### 4.4 Sidebar office — Keuangan

| Layar | Path | Izin |
| --- | --- | --- |
| Pengeluaran (tab: Pengeluaran, Beban tetap, Kas laci) | `/admin/spending` | `input-expense` / `manage-fixed-expenses` / `view-cash-ledger` |
| Pembayaran & Pajak | `/admin/payment-settings` | `manage-pricing` |
| Akuntansi | `/admin/accounting` | `view-accounting` |
| Laporan Harian / Tutup hari | `/admin/day-close` | `manage-shifts-any` |

### 4.5 Sidebar office — Pengaturan

| Layar | Path | Izin |
| --- | --- | --- |
| Pengaturan | `/admin/settings` | `manage-settings` |
| Printer | `/admin/printers` | `manage-printers` |
| User | `/admin/users` | `manage-users` |
| Peran & Akses | `/admin/roles` | `manage-roles` |

### 4.6 Halaman publik (tanpa login staf)

| Layar | Path | Pengguna |
| --- | --- | --- |
| Menu QR meja | `/m/{token}` | Customer |
| Struk digital | `/r/{id}` | Customer / bagikan |
| Login | `/login` dll. | Staf / owner |

---

## 5. Fitur detail — Tim ops (lantai)

### 5.1 Kasir / Waiter (`/pos`) — layar paling kritis

**Tujuan UX:** order 3 item ≤ 30 detik; berdiri; sedikit ketukan.

| Area | Fitur | Implikasi desain |
| --- | --- | --- |
| **Meja** | Peta area; status Kosong / Terisi / Menunggu bayar; panggilan waiter | Warna + teks status; kartu meja besar di tablet |
| **Tipe order** | Dine-in (meja), Takeaway, Dine-in bayar dulu, Online/Ojol | 3 tombol cepat di HP |
| **Menu** | Kategori, chip **Favorit**, cari **semua kategori**, tile + badge HABIS / Favorit / BELUM ADA HARGA | Search fokus di HP; ketuk singkat = tambah cepat |
| **Modifier / varian** | Grup wajib/opsional, min/maks; opsi **bawaan** tercentang; paket dengan pilihan isi | Bottom sheet; 1 aksi utama “Tambah” |
| **Interaksi tile** | Ketuk singkat = quick-add (bawaan); **tahan lama** / klik kanan = ubah pilihan | Jangan buka sheet untuk setiap item sederhana |
| **Keranjang / panel order** | Qty, catatan, kirim dapur, ronde baru, void/diskon/komplimen per item | Tombol **total melayang** di HP; denyut singkat saat item masuk |
| **Bayar** | Tunai / QRIS / transfer, kembalian, quick cash, split bill, bayar sebagian | Dialog angka besar; **wajib shift terbuka** |
| **Kontrol sensitif** | Diskon di atas batas, batalkan, komplimen, refund → PIN manager | Gate PIN jelas, bukan error kabur |
| **Inbox QR** | Banner hijau “Masuk dari meja”; bunyi berulang sampai **Oke** | Prioritas tinggi; tidak boleh kalah elemen lain |
| **QRIS masuk** | Notifikasi + bunyi saat pembayaran online tercatat | Tampil singkat (~15 dtk) + bunyi ulang sesuai setting |
| **Meja lanjut** | Pindah / gabung meja, pindah item | Aksi sekunder |
| **Cetak** | Struk, pre-bill, cetak ulang tiket/struk (izin terpisah) | Feedback “terkirim / gagal” |
| **Paket menu** | Satu baris harga di struk; tiket pecah per isi ke stasiun masing-masing | Sheet pilihan parts bila perlu |

**Alur emas:** Meja → Menu → (sheet bila perlu) → Kirim → Bayar → Struk.

**Aturan shift:** tanpa shift terbuka, Bayar / Kirim & bayar / walk-in ditolak; UI dorong dialog **Buka shift** bagi yang berizin.

#### Layout per perangkat (Kasir)

| Perangkat | Tata letak |
| --- | --- |
| HP (360–767) | Satu kolom; tab Meja & order / Menu; total melayang; keranjang & bayar = bottom sheet |
| Tablet (768–1279) | Dua kolom: kiri meja/menu, kanan panel pesanan tetap |
| Desktop | Mirip tablet / lebar penuh kerja |

---

### 5.2 Dapur — KDS (`/kds`) — opsional

| Fitur | Detail |
| --- | --- |
| Antrean tiket | Per stasiun (Dapur / Bar) |
| Status item | Baru → Dibuat → Siap |
| Umur tiket | Warna menurut usia antrean |
| Mode | Gelap default |
| Paket | Tampil di stasiun paket (atau stasiun isi pertama) dengan daftar isi |

**UX:** satu kolom tiket, target sentuh besar, tanpa sidebar, tanpa elemen office.

---

### 5.3 Shift & Kas (`/shift`)

| Tab | Isi |
| --- | --- |
| **Ringkasan** | Kas seharusnya (angka besar), masuk/keluar, metode bayar, transaksi, shift sebelumnya |
| **Uang laci** | Belanja dari laci (kategori yang `allow_drawer`), kas masuk + alasan, foto nota; biaya lain hanya manajer shift |
| **Tutup shift** | Hitung pecahan, selisih + alasan wajib |

**Aturan uang:** belanja tunai dari laci hanya lewat Shift (bukan form Pengeluaran admin) agar laci tidak selisih. Hanya kategori beban yang diizinkan untuk staf.

---

### 5.4 Absensi & Jadwal (`/staff`) — opsional (`staffing`)

Satu entri **Absensi**; tab muncul sesuai izin + fitur aktif.

| Tab / area | Siapa | Job |
| --- | --- | --- |
| **Absensi saya** | Semua staf | Status kerja, kalender bulanan, ajukan koreksi, Absen Masuk/Pulang (akun sendiri + wajah) |
| **Jadwal** | Lihat semua; kelola MOD/manager | Grid per station × hari; isi cepat (kuas shift); Sen–Jum / Semua / Kosongkan; unduh PDF |
| **Rekap tim** | Owner/manager | Sedang bekerja, belum absen, ringkasan, koreksi, Excel/PDF |
| **Persetujuan** | MOD/owner | Koreksi absen, absen di luar jadwal, longshift |
| **Wajah** | Owner/manager | Daftar wajah 4 pose → 128-d descriptor (bukan foto) |
| **Kiosk** | Opsional, default mati | Pilih Masuk/Pulang → pilih nama → kamera 1:1 |

**Aturan penting untuk desain:**

- Cara utama: login sendiri → Absen Masuk/Pulang (bukan menebak wajah di kiosk).
- Geofence opsional (radius dari titik kafe).
- Alasan wajib untuk absen di luar jadwal / pulang kelamaan.
- Longshift = jam kerja nyata − jam dijadwalkan; harus disetujui MOD.
- Owner/manajemen **tidak dijadwalkan** di grid station (absen tetap bisa dicatat).

---

### 5.5 Stok harian (staf) — opsional inventory

| Layar | Job | Catatan UX |
| --- | --- | --- |
| **Daftar Stok** | Lihat sisa | Tanpa harga untuk staf biasa; filter station bila stok per station aktif |
| **Belanja Bahan** | 2 langkah: (1) centang bahan (menipis / ulangi terakhir / cari) → (2) harga + pemasok + bayar + nota | Draft di perangkat; status menunggu/disetujui/ditolak |
| **Stok Opname** | Isi qty (autosave) → review selisih → kirim | Persetujuan bawaan **mati** (langsung berlaku) kecuali dinyalakan |
| **Bahan Terbuang** | Tab bahan / menu jadi + alasan | Manager kelola daftar alasan |

**Bahan baru cepat:** dialog sama di stok, belanja, resep — ketik nama belum ada → Buat bahan baru (izin Kelola stok).

---

### 5.6 Stasiun Cetak (`/print-station`)

Perangkat di cafe yang mengantri job cetak untuk printer tanpa koneksi langsung dari VPS. Printer LAN ber-IP dilayani **jembatan cetak** (Node) dan **tidak** muncul di sini (hindari cetak dobel).

---

### 5.7 Publik — Customer

#### Menu QR (`/m/{token}`)

| Fitur | Detail |
| --- | --- |
| Identitas | Header outlet + nomor meja; Info kafe (WA, sosmed, maps, review Google) |
| Menu | Cari, **Favorit**, chip kategori, + / Pilih |
| Modifier | Sheet sama seperti kasir; opsi bawaan |
| Keranjang | Nama panggilan, kirim, status per ronde |
| Bayar | QRIS opsional (kode + hitung mundur + unduh PNG); simulasi hanya non-production |
| Review | Ajakan Google review setelah pesan (sekali / 12 jam / HP) bila link diisi |

Bila “langsung masuk dapur” atau bayar QRIS auto-confirm aktif, pesanan bisa masuk tanpa tunggu kasir (dengan aturan stok).

#### Struk digital (`/r/...`)

Struk bertoken, bisa dibagikan.

#### Login

Kartu bersih + logo/nama kafe; PIN besar untuk staf; tautan “Owner / manager? Masuk dengan email”.

---

## 6. Fitur detail — Management (office)

### 6.1 Dashboard

- Periode: Hari ini / Kemarin / 7 hari / Bulan ini / Bulan lalu / rentang bebas.
- Kartu: **Net Sales**, Gross Sales, Order, Rata-rata, Item, Diskon, Pajak & service, Total diterima — masing-masing **growth %**.
- Grafik Net Sales (hari/jam/tipe), metode bayar, produk terlaris.

**Definisi uang (jangan keliru di UI):**

| Istilah | Arti |
| --- | --- |
| Gross Sales | Subtotal menu |
| Net Sales | Gross − diskon − pajak/service yang sudah termasuk di harga − porsi refund; **pajak/service di atas harga tidak masuk penjualan** |
| Total diterima | Total ditagih − refund (uang yang benar-benar masuk) |

**UX:** angka besar + tren; bukan keranjang fitur.

---

### 6.2 Menu (`/admin/menu`)

| Fitur | Detail |
| --- | --- |
| Produk | Nama, kategori, harga (boleh kosong → BELUM ADA HARGA / belum dijual), foto, deskripsi, SKU, stasiun, tersedia/habis, urutan |
| Favorit | `is_favorite` — centang, bintang, filter; muncul di kasir & QR |
| Varian | Ganti harga dasar (Hot/Iced, ukuran) |
| Modifier | Grup min/maks, wajib/opsional, opsi **Bawaan** (`is_default`) |
| Paket | Bundle isi menu; tiket pecah per stasiun; pilihan varian/modifier per isi |
| Form | Empat essensial dulu; detail di section collapsible |
| Wizard **Siapkan menu** | 3 langkah: identitas → resep → harga disarankan (bila stok aktif) |
| Impor | Excel |

---

### 6.3 Stok & Bahan / Resep & HPP

| Layar | Job manajemen |
| --- | --- |
| **Stok & Bahan** | Master bahan, kemasan (g/ml/pcs), setujui belanja/opname (bila perlu), riwayat, impor, station |
| **Resep & HPP** | Baris resep + hitungan biaya; kartu **Harga dan margin**; harga disarankan = HPP ÷ target food cost (bulat Rp500); tombol Pakai sebagai harga jual |
| **Stok per station** | Opsional; staf hanya lihat/hitung/belanja bahan station-nya; reminder opname terjadwal |

---

### 6.4 Diskon & Promo

- Preset bernama untuk kasir (mis. Staff 10%, Owner 20%).
- Promo terjadwal: jam / hari / tanggal, per kategori atau menu, opsi digabung.

---

### 6.5 Pemasok / Aset / Meja & QR

| Layar | Job |
| --- | --- |
| Pemasok | Master, riwayat, banding harga, impor |
| Aset & Alat | Inventaris, kondisi, riwayat servis |
| Meja & QR | Area, kapasitas, token QR, cetak PDF, aktif/nonaktif |

---

### 6.6 Laporan

| Laporan | Pertanyaan yang dijawab | Keluaran |
| --- | --- | --- |
| **Sales Recapitulation** | Omzet, Net Sales, per hari/jam/produk/metode/staf/tipe | Excel lengkap (banyak sheet + Report detail per item), PDF ringkas |
| **Margin & HPP** | Menu mana menguntungkan | Tabel + filter |
| **Kinerja Dapur** | Lama siap (butuh KDS) | — |
| **Belanja** | Apa dibeli, dari siapa, berapa | Excel/PDF |
| **Waste** | Apa terbuang | — |
| **Diskon/Void/Refund** | Kebocoran / pengecualian | — |
| **Pembayaran Online** | QRIS tertahan / catat ulang / simulasi | — |
| **Jejak Aktivitas** | Siapa melakukan apa | Cari + filter |

---

### 6.7 Keuangan

| Layar / tab | Job |
| --- | --- |
| **Pengeluaran** | Beban harian (bukan dari laci) |
| **Beban tetap** | Biaya rutin bulanan (gaji, sewa…); tagihan otomatis; bayar / lewati; pengingat lonceng |
| **Kas laci** | Rekap per shift: modal, tunai, masuk/keluar, refund, seharusnya, dihitung, selisih, setoran; Excel/PDF |
| **Pembayaran & Pajak** | Metode, rekening, PB1 / service / PPN, inklusif/eksklusif |
| **Akuntansi** | Chart of accounts, jurnal otomatis, buku besar, laba rugi, neraca, arus kas, tutup buku |
| **Laporan Harian / Z** | Tutup hari bisnis; kirim email/Telegram + PDF berwarna; email ringkas, rincian di PDF |

---

### 6.8 Pengaturan

| Layar | Isi utama |
| --- | --- |
| **Pengaturan** | Tab: Operasional, Pesanan QR, Stok & HPP, Dapur, Kasir & struk, Keamanan, QRIS Online, Notifikasi, Profil outlet |
| **Printer** | Peran struk/bill/tiket (satu perangkat multi-role), IP LAN, token jembatan, status, cetak ulang gagal |
| **User** | Akun, PIN, kolom Wajah (daftar/ulang/hapus bila absensi aktif) |
| **Peran & Akses** | Centang permission per aksi; peran bawaan + kustom |

---

## 7. Alur lintas peran yang harus mulus

```mermaid
flowchart TB
  subgraph customer [Customer]
    QR[Scan QR] --> Order[Pesan]
    Order --> Status[Lihat status]
    Status --> PayQR[Bayar QRIS opsional]
  end
  subgraph floor [Lantai]
    Kasir[Kasir konfirmasi / bayar] --> KDS[Dapur update status]
    Kasir --> Shift[Shift dan laci]
  end
  subgraph back [Belakang]
    Belanja[Belanja / opname] --> Setuju[Manager setujui]
    Setuju --> HPP[HPP dan margin]
    Kasir --> Laporan[Dashboard dan laporan harian]
  end
  Order --> Kasir
  PayQR --> Kasir
```

1. **QR → kasir/dapur** ≤ 3 detik (banner + bunyi).
2. **Kasir:** meja → menu → kirim → bayar → struk.
3. **Belanja:** pilih bahan → harga → (setuju) → stok naik.
4. **Manager:** lonceng → setujui → cek laporan.
5. **Tutup hari:** Z-report + kirim laporan owner.

---

## 8. Aturan UX yang tidak boleh dilanggar redesign

1. **Kecepatan > hiasan** di lantai.
2. **Satu aksi utama** per layar (tombol solid aksen).
3. **Status = warna + teks** (hijau/kuning/merah/biru/abu tetap bermakna; aksen brand boleh diganti).
4. **Bottom sheet di HP**, dialog tengah di desktop/tablet.
5. **Tabel → kartu** di HP; tanpa scroll horizontal di 360 px.
6. **Sentuh ≥ 44 px**; input HP 16 px; kontras ≥ 4,5:1.
7. **Bahasa Indonesia ringkas** — UI pakai “Batalkan / Pembatalan”, bukan “void”.
8. **Fitur opsional default mati** — jangan memaksa wizard setup penuh.
9. **Tidak ada izin = menu hilang**.
10. **Keadaan wajib didesain:** kosong, loading, offline, shift belum dibuka, stok menipis/habis, menunggu/ditolak, QRIS menunggu/lunas/kedaluwarsa, tidak ada izin, galat jaringan/validasi.

### Token visual saat ini (boleh disempurnakan)

| Token | Nilai sekarang |
| --- | --- |
| Font | Inter 400–700 (redesign boleh ganti, tetap terbaca operasional) |
| Latar | Netral dingin terang; mode gelap tersedia; KDS gelap |
| Aksen | Biru default; alternatif Hijau / Oranye / Ungu |
| Status | Hijau / Kuning / Merah / Biru muda / Abu + label teks |
| Radius | 8–12 px kontrol; 16 px sheet |
| Bayangan | Hampir tidak ada; hanya elemen melayang |
| Gerak | 150–200 ms; tidak dekoratif |

> Catatan redesign: PRD lama menyarankan menghindari “look AI generik”. Tetap utamakan kejelasan operasional; arah visual baru boleh ekspresif selama lantai tetap cepat.

---

## 9. Komponen design system yang harus ada

- Tombol: utama / outline / ghost / destruktif (tinggi 40–56 px) + tombol ikon
- Input teks, angka, **rupiah**, tanggal, catatan
- **Combobox ketik-untuk-cari** (hasil, sorotan, kosong)
- Select, tab garis bawah, segmented control, chip kategori
- Tabel responsif (cari, filter, sort, aksi diam) ↔ kartu HP
- Kartu statistik (label, angka besar, tren)
- Grafik: garis, kolom, batang horizontal
- Dialog / bottom sheet + footer menempel
- Kartu meja, tile menu, baris item order, panel pesanan
- Dialog bayar, split, diskon, **PIN pad**
- Lonceng + badge, toast, banner peringatan
- Sidebar office (grup + ciut + aktif)
- Skeleton, empty state + CTA, pesan galat inline

---

## 10. Prioritas permukaan untuk redesign

| Prioritas | Layar | Mengapa |
| --- | --- | --- |
| **P0** | Kasir HP/tablet + QR customer | Omzet & antrean |
| **P0** | Login + shell lantai vs office | First impression & navigasi |
| **P1** | KDS, Shift & Kas, Belanja/Opname | Operasi harian |
| **P1** | Dashboard + Sales Recapitulation | Keputusan owner |
| **P2** | Menu/Resep wizard, Pengaturan | Setup; wizard > dump tab |
| **P2** | Absensi / Jadwal / Persetujuan | Kompleks; sederhanakan antrean MOD |
| **P3** | Akuntansi, Aset, Jejak, Printer bridge | Jarang dipakai, tetap jelas |

---

## 11. Fitur opsional (saklar)

| Fitur | Saklar tipikal | Dampak UI |
| --- | --- | --- |
| Stok & HPP | Pengaturan › Stok | Menu stok, resep, belanja, opname, waste, laporan terkait |
| Stok per station | Stok & HPP | Filter bahan/staf per station; reminder opname |
| KDS | Dapur | `/kds` + laporan kinerja dapur |
| Jadwal + Absensi | Operasional › staffing | `/staff` dan tab-tabnya |
| Kiosk bersama | Absensi wajah | Tombol “Buka layar absen” |
| Geofence absen | Absensi wajah | GPS wajib saat clock-in/out |
| QRIS online | QRIS | Bayar di QR + admin pembayaran online |
| Konfirmasi QR otomatis | Pesanan QR | Lewati antrean kasir |
| Laporan harian otomatis | Notifikasi | Email/Telegram |
| Persetujuan opname | Stok | Status menunggu di opname |

---

## 12. Non-goals (belum dibangun — jangan didesain seolah sudah ada)

- Multi-outlet aktif (skema `outlet_id` siap)
- Mode offline penuh / PWA sync
- Hutang pemasok & pembayaran bertahap
- Loyalty, member, poin, voucher pelanggan
- Integrasi API GoFood / GrabFood / ShopeeFood
- Verifikasi QRIS statis ke bank
- Aplikasi native Android/iOS
- Payroll / E-Faktur / PO otomatis ke pemasok / stok multi-gudang

---

## 13. Checklist brief untuk desainer

- [ ] Bedakan **shell office** vs **shell lantai** di semua wireframe.
- [ ] Definisikan **satu aksi utama** per layar P0–P1.
- [ ] Desain keadaan: kosong, loading, offline, shift tertutup, stok habis, menunggu setuju, QRIS pending.
- [ ] HP: bottom sheet + total melayang + tanpa scroll horizontal.
- [ ] Tablet kasir: dua kolom (menu | panel order).
- [ ] Status meja/order/KDS: warna + teks.
- [ ] Istilah UI Indonesia (“Batalkan”, “Siap”, “Menunggu bayar”).
- [ ] Jangan asumsikan semua modul aktif — tampilkan empty/CTA “aktifkan di Pengaturan” bila perlu.
- [ ] Prioritaskan P0 sebelum mempercantik laporan P3.

---

## 14. Glosarium singkat

| Istilah UI | Arti |
| --- | --- |
| Batalkan / Pembatalan | Membatalkan item/order (void di backend) |
| Komplimen | Item gratis (dicatat) |
| Ronde | Batch kiriman dapur dalam satu order meja |
| Shift | Periode kas laci kasir (bukan shift kerja karyawan) |
| Shift kerja / jadwal | Pola jam kerja karyawan |
| Longshift | Jam nyata di atas jam dijadwalkan (perlu persetujuan) |
| Net Sales | Penjualan bersih menurut definisi pajak di atas |
| HPP | Harga pokok penjualan per porsi (rata-rata bergerak) |
| Food cost | HPP ÷ harga jual |
| Stasiun / station | Dapur, Bar, Kasir, Waiter, MOD |
| Jembatan cetak | Skrip Node di LAN cafe untuk printer IP |
| MOD | Manager on Duty — lantai + persetujuan |

---

*Dokumen ini untuk redesign UI/UX. Perilaku bisnis, izin, dan perhitungan mengikuti server/PRD; jika ada bentrok antara visual baru dan aturan di atas, aturan operasional menang.*
