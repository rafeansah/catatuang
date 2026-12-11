# catatuang

Aplikasi web sederhana untuk mencatat dan mengatur keuangan pribadi langsung dari browser. Dibangun menggunakan HTML, CSS, dan Vanilla JavaScript tanpa memerlukan server atau database eksternal.

## Fitur Utama

- **Batas Belanja Harian Otomatis:** Menghitung maksimal pengeluaran per hari berdasarkan sisa dana belanja dan sisa hari menuju tanggal akhir periode.
- **Multi-Jalur & Transfer:** Mendukung pencatatan saldo di beberapa jalur (BCA, DANA, Cash, ShopeePay, GoPay) beserta perhitungan otomatis biaya admin transfer.
- **Sisihkan Tabungan:** Mengalokasikan nominal tabungan untuk menurunkan batas belanja harian tanpa mengurangi total saldo.
- **Manajemen Hutang & Piutang:** Mencatat hutang/piutang, tenggat waktu, serta riwayat pembayaran cicilan yang otomatis memperbarui saldo jalur.
- **Grafik & Riwayat Transaksi:** Menampilkan perbandingan pemasukan dan pengeluaran harian dalam grafik batang interaktif.
- **Cadangan Excel (`.xlsx`):** Mengekspor seluruh catatan ke file Excel lengkap dengan rumus otomatis, serta mengimpornya kembali untuk pemulihan data atau pindah perangkat.
- **Mode Gelap & Terang:** Tampilan responsif untuk ponsel maupun desktop dengan tema yang dapat disesuaikan.

## Cara Menjalankan

Buka file `index.html` langsung di browser atau akses melalui tautan GitHub Pages. Seluruh data tersimpan secara otomatis di penyimpanan lokal browser (`localStorage`).
