# Print bridge di PC Windows

PC ini hanya menyampaikan perintah cetak dari server POS ke printer LAN. POS dan datanya tetap di server.

## Jaringan

- PC harus satu jaringan (satu router) dengan printer LAN, supaya bisa menjangkau IP printer.
- PC harus bisa mengakses internet (hanya keluar) untuk menghubungi server POS.
- Tablet kasir, waiter, dan dapur tidak perlu satu jaringan dengan PC atau printer. Mereka hanya perlu internet.

## Pasang

1. Pasang Node.js LTS (versi 18 atau lebih baru) dari nodejs.org. Biarkan opsi "Add to PATH" aktif.
2. Buat folder `C:\pos-bridge`.
3. Di POS: Pengaturan > Printer. Tambahkan printer dengan alamat IP dan port 9100. Tekan **Buat token**.
4. Unduh `print-bridge.mjs` dari kartu Jembatan cetak di halaman itu, dan salin bersama `start-print-bridge.bat` ke `C:\pos-bridge`.
5. Buka `start-print-bridge.bat` dengan Notepad. Isi `PRINT_BRIDGE_URL` dan `PRINT_BRIDGE_TOKEN`.
6. Klik dua kali `start-print-bridge.bat`. Status di halaman Printer berubah menjadi "Terhubung".

## Jalan otomatis saat PC menyala

Buka Command Prompt sebagai Administrator, lalu jalankan:

```
schtasks /Create /TN "POS Print Bridge" /TR "C:\pos-bridge\start-print-bridge.bat" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
```

Tugas ini berjalan saat PC menyala, tanpa perlu login. Untuk mencoba tanpa restart: `schtasks /Run /TN "POS Print Bridge"`.

## Catatan

- Log ada di `C:\pos-bridge\print-bridge.log`.
- Jika PC mati, cetakan ke printer LAN berhenti. Tiket yang menunggu lebih dari 30 menit ditandai gagal dan bisa dicetak ulang dari halaman Printer.
- Jika token diganti, perbarui `start-print-bridge.bat`.
- Beri IP tetap pada printer (lewat router atau pengaturan printer), supaya alamatnya tidak berubah.

## Kalau ada error

- **"The term 'start-print-bridge.bat' is not recognized"** (PowerShell): PowerShell tidak menjalankan file dari folder saat ini tanpa awalan `.\`. Ketik `.\start-print-bridge.bat`, atau klik dua kali file-nya.
- **"'node' is not recognized"** (cmd atau klik dua kali): Node ada di PATH PowerShell tapi tidak di PATH cmd. Versi terbaru `start-print-bridge.bat` sudah mencoba `C:\Program Files\nodejs\node.exe` otomatis. Kalau Node ada di folder lain, jalankan `where node` di PowerShell (`(Get-Command node).Source`) dan ganti baris `set NODE=...` dengan jalur lengkapnya.
- Hasil jalannya tercatat di `print-bridge.log` di folder yang sama.

## Cara cepat: installer dari halaman Printer

Langkah di atas bisa dilewati. Di halaman Printer, buat token lalu klik **Unduh installer Windows** dan klik dua kali file `.bat` itu (pilih Ya saat diminta izin Administrator). Installer mengunduh jembatan ke `C:\pos-bridge`, menyimpan alamat dan token di `config.bat`, membuat tugas "POS Print Bridge" yang berjalan saat PC menyala, dan langsung menjalankannya. Node.js tetap harus terpasang lebih dulu. Setiap kali jembatan dimulai ia mengambil versi terbaru dari server, jadi tidak perlu dipasang ulang saat aplikasi diperbarui. Token baru berarti menjalankan installer yang baru diunduh.
