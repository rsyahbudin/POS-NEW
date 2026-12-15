# Handoff — Customer QR (scan meja → pesan → bayar)

Desain alur customer untuk POS kafe. Hanya sisi customer (halaman publik `/m/{token}` dan struk `/r/{id}`).
Stack target: Laravel + React/Inertia + TypeScript + Tailwind + PostgreSQL.

## Isi folder

| Folder | Isi | Cara pakai |
| --- | --- | --- |
| `preview/` | 13 layar HTML statis yang bisa diklik | Buka `preview/Cust-Scan.html` di browser, lalu ikuti tombolnya |
| `design-source/` | Sumber desain asli (format kanvas) | Referensi ukuran, warna, dan teks yang tepat. Abaikan `{{…}}`, `<x-dc>`, `<helmet>`, dan `DCLogic`: itu format kanvas, bukan kode produksi |
| `HANDOFF.md` | Dokumen ini | Spesifikasi |
| `PROMPT-CLAUDE-CODE.md` | Prompt siap tempel | Untuk memulai di Claude Code |

Semua angka, nama menu, dan nama orang adalah **data contoh**. `[Nama Outlet]` dan `[Alamat singkat]` adalah placeholder. Kotak bertanda "Foto" adalah tempat foto kafe dan foto menu.

## Alur

```
1 Scan  →  2 Menu  →  3 Pilihan (sheet)  →  4 Keranjang  →  5 Pilih cara bayar
                                                              ├─ A1 QRIS → A2 Lunas & status
                                                              └─ B1 Bayar di kasir → B2 Lunas di kasir
Diskon: C1 Menu promo, C2 Keranjang + kupon, C3 Sheet kupon
Struk digital: /r/{id}
```

| Layar | File | Catatan |
| --- | --- | --- |
| 1 Setelah scan | `Cust-Scan` | Banner foto kafe, nomor meja, cara pesan, info kafe, Panggil waiter |
| 2 Menu | `Cust-Menu` | Banner promo, cari, chip kategori, item + foto 84px, bar keranjang melayang |
| 3 Pilihan | `Cust-Pilihan` | Bottom sheet: foto 16:9, grup wajib/opsional (min/maks), opsi bawaan tercentang, catatan, qty |
| 4 Keranjang | `Cust-Keranjang` | Thumbnail 56px, ubah pilihan, **nama panggilan wajib**, ringkasan total |
| 5 Pilih cara bayar | `Cust-Bayar` | Radio card: QRIS sekarang / Bayar di kasir. Label & tujuan tombol ikut pilihan |
| A1 QRIS | `Cust-QRIS` | QR dinamis, hitung mundur, unduh PNG, bisa ganti ke kasir |
| A2 Lunas | `Cust-QRIS-Lunas` | Sukses, tracker Diterima → Dibuat → Siap, struk, ajakan review |
| B1 Bayar di kasir | `Cust-Kasir` | Status Belum dibayar, "Meja 7 · Andi", kode order, bisa ganti ke QRIS |
| B2 Lunas di kasir | `Cust-Kasir-Lunas` | Otomatis berubah saat kasir mencatat bayar |
| C1–C3 | `Cust-Promo-*`, `Cust-Kupon` | Lihat bagian Diskon |
| Struk | `Struk` | Struk bertoken, bisa dibagikan |

Tombol "Saya sudah bayar" (A1) dan "Pratinjau: setelah kasir menerima bayar" (B1) **hanya untuk prototipe**. Di produksi, halaman berpindah sendiri saat status berubah.

## Aturan bisnis (jangan diubah di UI)

- Semua perhitungan harga, promo, pajak, dan total **di server**. UI hanya menampilkan.
- PB1 10% eksklusif (di atas harga) pada contoh. Ikuti pengaturan Pembayaran & Pajak.
- Pesanan QR masuk ke kasir untuk dikonfirmasi, kecuali "Konfirmasi QR otomatis" aktif. Target muncul di kasir ≤ 3 detik (banner + bunyi).
- **QRIS sekarang:** pesanan diproses dapur setelah lunas *(asumsi desain, konfirmasi ke owner)*.
- **Bayar di kasir:** pesanan tetap dikirim; di peta meja kasir tampil "Menunggu bayar".
- Customer bisa pindah QRIS ↔ kasir selama belum lunas.
- QRIS dinamis berlaku 10 menit; kedaluwarsa → buat ulang atau bayar di kasir. Tombol simulasi hanya non-produksi.
- Menu HABIS tidak bisa ditambah; menu tanpa harga tidak tampil.
- Review Google muncul sekali per 12 jam per HP, hanya jika link diisi.

## Diskon

- **Promo terjadwal (C1, C2): ada di PRD.** Berlaku otomatis. Tampilkan badge −20%, harga baru merah, harga lama dicoret, banner promo, chip "Promo", "Hemat RpX" di bar keranjang, baris promo di ringkasan.
- **Kupon (C3): BELUM ada di PRD** ("voucher pelanggan" = non-goal). Jangan dibangun sebelum disetujui. Butuh: master kupon, min. belanja, kuota, masa berlaku, aturan gabung, validasi server, pencatatan di laporan Diskon/Pembatalan/Refund.

## Token visual

| Token | Nilai |
| --- | --- |
| Font | Inter 400–700 (teks), Space Grotesk 500–600 (angka besar & judul). Angka: `tabular-nums` |
| Latar | `#FFFFFF` (halaman), `#F5F6F8` (latar sekunder/kotak ringkasan) |
| Garis | `#E4E6EB`, pemisah baris `#F0F1F3`, border input `#D5D9E0` |
| Teks | `#0F1115` utama, `#4A505C` sekunder, `#5B616E` keterangan |
| Aksi utama customer | `#0F1115` (tinta) dengan teks putih |
| Aksen / info | `#3355FF`, latar `#EEF1FF`, teks `#2340D9` |
| Status | Hijau `#146C34` on `#E7F5EC` · Kuning `#8A4B08` on `#FEF3C7` · Merah `#B42318` on `#FDECEA` · Abu `#4A505C` on `#F0F1F3` |
| Radius | 10–12px kontrol, 14–16px kartu, 16px sheet (atas) |
| Bayangan | Hanya elemen melayang (bar keranjang, dropdown) |

Aturan: sentuh ≥ 44px, input 16px (cegah zoom iOS), kontras ≥ 4,5:1, tanpa scroll horizontal di 360px, status selalu warna + teks, satu aksi utama per layar.

## Komponen yang perlu dibuat

`TableHeader` (nomor meja chip) · `HeroBanner` (foto + label) · `MenuItemRow` (foto, harga, harga coret, badge, stepper/Pilih/HABIS) · `CategoryChips` (sticky, scroll horizontal) · `CartBar` (melayang) · `ItemOptionsSheet` (radio/checkbox grup, min/maks, bawaan) · `CartLine` · `PriceSummary` · `PaymentMethodCard` · `QrisPanel` (QR, countdown, unduh) · `OrderTracker` (3 langkah) · `StatusBadge` · `ReviewPrompt` · `CouponSheet` (bila disetujui)

## Data yang dibutuhkan halaman

- Outlet: nama, logo, alamat, jam buka, foto banner, link WA/IG/Maps/review.
- Meja dari token: nomor, area, valid/tidak (token salah → layar galat ramah).
- Menu: kategori, item (nama, deskripsi, foto, harga, harga promo, tersedia), varian, grup modifier (min, maks, wajib, opsi bawaan), paket.
- Promo aktif saat ini.
- Order: item per ronde, status per ronde, total dari server, status bayar, metode, kode order.
- Realtime status: broadcast (Reverb/Echo) atau polling ±3 detik.

## Keadaan yang wajib ada

Memuat (skeleton), token meja tidak valid, menu kosong, item habis saat checkout, offline/galat jaringan saat kirim, QRIS menunggu/lunas/kedaluwarsa, kupon galat (bila dibangun).

## Belum termasuk

Versi tablet/desktop halaman customer, layar token meja tidak valid, layar galat kirim pesanan, multi-bahasa.
