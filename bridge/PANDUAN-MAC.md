# Jembatan cetak di Mac

Untuk printer LAN. Jembatan berjalan di Mac yang selalu menyala di cafe dan mengirim antrean cetak dari server ke printer lewat IP.

1. Pasang Node.js LTS dari https://nodejs.org (sekali saja).
2. Di POS, buka Pengaturan › Printer › Jembatan cetak, lalu klik **Buat token**.
3. Klik **Unduh installer Mac**. Token ikut tertanam di file itu dan hanya tampil sekali.
4. Buka Terminal, ketik `bash ` (dengan spasi), seret file `pasang-jembatan-cetak.command` ke jendela Terminal, lalu tekan Enter.

Installer mengunduh jembatan ke `~/pos-bridge`, menyimpan alamat dan token di `config.env` (hanya bisa dibaca user ini), memasang layanan `com.pos.printbridge` di `~/Library/LaunchAgents`, dan menjalankannya. Sesudah itu jembatan hidup sendiri setiap kali Mac login dan hidup lagi kalau mati. `caffeinate` menahan Mac agar tidak tidur selama jembatan jalan.

## Catatan

- Layanan berjalan setelah **login**. Untuk Mac toko, aktifkan login otomatis di Pengaturan Sistem › Pengguna & Grup.
- Menutup layar membuat laptop tidur, kecuali tersambung ke daya dan monitor eksternal.
- Log ada di `~/pos-bridge/print-bridge.log`.
- Setiap kali dimulai, jembatan mengambil versi terbaru dari server.
- Token baru: jalankan installer yang baru diunduh. Ia menimpa yang lama.
- Mencopot: `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.pos.printbridge.plist`, lalu hapus plist dan folder `~/pos-bridge`.
