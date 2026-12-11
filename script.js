// ================================================================
  // SISTEM TEMA (GELAP / TERANG) & PERSISTENSI
  // ================================================================

  const THEME_KEY = 'app-theme';

  // Deteksi tema sistem bawaan pengguna
  function getSystemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  // Ambil tema aktif saat ini (atribut data-theme jika disetel, atau ikut sistem)
  function getEffectiveTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') {
      return attr;
    }
    return getSystemTheme();
  }

  // Perbarui UI tombol toggle dan warna meta bar browser
  function updateThemeUI() {
    const btn = $('#theme-toggle');
    const icon = $('#theme-icon');
    const text = $('#theme-text');
    if (!btn || !icon || !text) return;

    const current = getEffectiveTheme();
    // Jika tema aktif saat ini gelap, tombol menawarkan beralih ke 'Terang' (☀️)
    // Jika tema aktif saat ini terang, tombol menawarkan beralih ke 'Gelap' (🌙)
    if (current === 'dark') {
      icon.textContent = '☀️';
      text.textContent = 'Terang';
      btn.setAttribute('aria-label', 'Beralih ke mode terang');
      btn.setAttribute('title', 'Beralih ke mode terang');
    } else {
      icon.textContent = '🌙';
      text.textContent = 'Gelap';
      btn.setAttribute('aria-label', 'Beralih ke mode gelap');
      btn.setAttribute('title', 'Beralih ke mode gelap');
    }

    // Selaraskan meta theme-color untuk status bar browser ponsel
    const meta = $('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', current === 'dark' ? '#17535d' : '#0e3b43');
    }
  }

  // Terapkan tema ke <html> dan simpan ke localStorage
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (e) {}
    updateThemeUI();
  }

  // Ganti tema secara bergantian (toggle)
  function toggleTheme() {
    const current = getEffectiveTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  }

  // Inisialisasi event listener tema & listener perubahan preferensi sistem
  function initTheme() {
    const btn = $('#theme-toggle');
    if (btn) {
      btn.onclick = toggleTheme;
    }
    updateThemeUI();

    // Jika pengguna mengubah mode sistem di perangkat dan belum mengunci pilihan manual
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        try {
          if (!localStorage.getItem(THEME_KEY)) {
            updateThemeUI();
          }
        } catch (e) {}
      });
    }
  }

  // ================================================================
  // KONFIGURASI
  // ================================================================

  // Daftar jalur uang: [kode, nama tampilan, warna]
  const CH = [
    ['BCA', 'BCA', '#1565c0'],
    ['DANA', 'DANA', '#29a3f2'],
    ['CASH', 'Cash', '#3a9d5d'],
    ['SHOPEEPAY', 'ShopeePay', '#ee5a2b'],
    ['GOPAY', 'GoPay', '#00a5a8'],
  ];
  const CM = Object.fromEntries(CH.map(c => [c[0], c]));

  // Biaya admin transfer antar jalur: 'ASAL>TUJUAN' → biaya (Rp).
  // Induknya BCA. Rute yang tidak tercantum di sini dianggap gratis (Rp 0).
  // Mau ubah biaya atau tambah rute baru? Cukup edit daftar ini.
  const FEE = {
    'BCA>GOPAY': 1000,
    'BCA>DANA': 0,
    'BCA>SHOPEEPAY': 0,
  };
  const feeOf = (from, to) => FEE[from + '>' + to] || 0;
  // Biaya admin yang tersimpan pada satu transaksi (hanya transfer yang bisa punya biaya)
  const txFee = t => (t && t.type === 'tf' ? Math.max(0, +t.fee || 0) : 0);

  // ================================================================
  // FUNGSI BANTU
  // ================================================================

  // Ambil satu elemen HTML dengan selector CSS
  const $ = s => document.querySelector(s);
  // Escape karakter HTML supaya teks pengguna aman ditampilkan
  const esc = s => String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
  // Format angka/uang (Rupiah) dan tanggal
  const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
  const rp = n => (n < 0 ? '−' : '') + 'Rp ' + nf.format(Math.abs(n));
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fd = (d, o) => d.toLocaleDateString('id-ID', o);
  const pd = s => {
    const [a, b, c] = s.split('-').map(Number);
    return new Date(a, b - 1, c);
  };

  // Kunci penyimpanan di localStorage
  const LS = 'catatan-kas-v1';

  // ================================================================
  // STATE APLIKASI
  // ================================================================

  let tx = [];        // daftar transaksi: {id, type, date, ch, amount, note, ts, to?, fee?}
  let day = 28;       // tanggal akhir periode hitung belanja harian
  let label = '';     // keterangan bulan (teks di bagian atas)
  let save = 0;       // tabungan yang disisihkan (Rp): TIDAK memotong saldo, hanya menurunkan batas belanja
  let mon = null;     // bulan akhir periode 0-11 (null = otomatis)
  let yr = null;      // tahun akhir periode (null = otomatis)
  let endCur = new Date(); // tanggal akhir yang sedang dipakai
  let col = null;     // koleksi database akun (null = pakai localStorage)
  let ready = false;  // true setelah data selesai dimuat
  let armed = null;   // id transaksi yang menunggu konfirmasi "Yakin hapus?"
  let mt;             // timer penghapus pesan status
  let rst = false;    // true saat tombol Reset menunggu konfirmasi
  let rt;             // timer pembatal konfirmasi reset
  let ed = null;      // id transaksi yang sedang diubah (null = mode tambah)
  let pb = {};        // saldo per jalur sebelumnya (untuk animasi angka)
  let pvd = {};       // data grafik sebelumnya (untuk animasi batang)
  let debts = [];     // hutang & piutang: {id, kind, name, ch, amount, date, due, note, payments: [{id, date, ch, amount}]}
  let de = null;      // id hutang/piutang yang sedang diubah
  let df = 'all';     // filter daftar: all | hutang | piutang
  let darm = null;    // id yang menunggu konfirmasi hapus
  let dp = null;      // panel bayar/terima yang terbuka: {id, ch, amt, date}
  let dparm = null;   // id pembayaran yang menunggu konfirmasi hapus
  let dopen = new Set(); // id hutang/piutang yang riwayat pembayarannya sedang dibuka
  let cb = {};        // saldo per jalur terkini (untuk pratinjau saat konfirmasi)
  let seen = null;    // id transaksi yang sudah tampil (untuk animasi baris baru)
  const HLIM = 7;     // jumlah transaksi terbaru yang tampil saat riwayat diringkas
  let hall = false;   // true = riwayat menampilkan semua transaksi

  // Apakah pengguna meminta animasi dikurangi?
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Animasi angka: bergerak halus dari nilai lama ke nilai baru
  function tw(el, to, from) {
    const a = from !== undefined ? from : (el._v || 0);
    cancelAnimationFrame(el._r);
    if (RM || a === to) {
      el._v = to;
      el.textContent = rp(to);
      return;
    }
    const t0 = performance.now();
    const f = n => {
      const p = Math.min(1, (n - t0) / 650);
      const v = a + (to - a) * (1 - Math.pow(1 - p, 3));
      el._v = v;
      el.textContent = rp(Math.round(v));
      if (p < 1) {
        el._r = requestAnimationFrame(f);
      }
    };
    el._r = requestAnimationFrame(f);
  }

  // ================================================================
  // PENYIMPANAN (localStorage) & STATUS SIMPAN
  // ================================================================

  // Bulan & tahun akhir periode: dicek dulu; kalau tidak valid → otomatis (null)
  function setTarget(m, y) {
    m = Number.isInteger(m) ? m : parseInt(m, 10);
    y = Number.isInteger(y) ? y : parseInt(y, 10);
    const ok = m >= 0 && m <= 11 && y >= 2000 && y <= 2100;
    mon = ok ? m : null;
    yr = ok ? y : null;
  }
  // Semua pengaturan yang ikut disimpan bersama transaksi
  const cfg = () => ({ day, label, mon, yr, save });

  // Muat data dari localStorage
  function lsLoad() {
    try {
      const o = JSON.parse(localStorage.getItem(LS) || '{}');
      tx = o.tx || [];
      debts = (o.debts || []).map(migDebt);
      day = o.day || 28;
      label = o.label || '';
      save = Math.max(0, Math.round(+o.save) || 0);
      setTarget(o.mon, o.yr);
    } catch (e) { }
  }

  // Simpan data ke localStorage
  function lsSave() {
    try {
      localStorage.setItem(LS, JSON.stringify({ tx, debts, ...cfg() }));
    } catch (e) { }
  }

  // Pesan status kecil di bawah form (ok / gagal)
  function msg(t, bad) {
    const m = $('#msg');
    m.textContent = t;
    m.className = '';
    void m.offsetWidth;
    m.className = (bad ? 'bad' : 'ok') + ' pop';
    clearTimeout(mt);
    mt = setTimeout(() => m.textContent = '', 3500);
  }

  // Cek apakah localStorage bisa dipakai
  function lsOk() {
    try {
      localStorage.setItem(LS + '-t', '1');
      localStorage.removeItem(LS + '-t');
      return true;
    } catch (e) {
      return false;
    }
  }

  // Tampilkan status "Tersimpan otomatis" (i = true: tanpa jam, dipakai saat awal)
  function stamp(i) {
    const s = $('#sv');
    const ok = col || lsOk();
    s.style.color = ok ? '' : 'var(--out)';
    if (!ok) {
      s.textContent = '⚠ Penyimpanan otomatis tidak tersedia di sini. Simpan ke file supaya data tidak hilang.';
      return;
    }
    const where = col ? 'di akun Anda' : 'di browser ini';
    const jam = i ? '' : ' · ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    s.textContent = '✓ Tersimpan otomatis ' + where + jam;
  }

  // ================================================================
  // CADANGAN: SIMPAN KE FILE & BUKA FILE
  // ================================================================

  // Pustaka Excel (ExcelJS) dimuat hanya saat dibutuhkan; CDN kedua jadi cadangan
  const XL_SRC = [
    'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
  ];
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const TL = { in: 'Pemasukan', out: 'Pengeluaran', tf: 'Transfer' };
  const RPF = '"Rp" #,##0;[Red]-"Rp" #,##0';
  const utc = s => new Date(Date.UTC(...s.split('-').map((n, i) => +n - (i === 1 ? 1 : 0))));

  function loadXL() {
    if (window.ExcelJS) {
      return Promise.resolve(window.ExcelJS);
    }
    return XL_SRC.reduce((p, src) => p.catch(() => new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (window.ExcelJS ? ok(window.ExcelJS) : no());
      s.onerror = no;
      document.head.appendChild(s);
    })), Promise.reject());
  }

  // Simpan laporan ke file Excel (.xlsx): sheet Ringkasan, Transaksi, Hutang Piutang, dan Pembayaran
  async function expo() {
    let XL;
    try {
      XL = await loadXL();
    } catch (e) {
      msg('Pustaka Excel gagal dimuat. Cek koneksi internet, lalu coba lagi.', 1);
      return;
    }
    const name = 'catatan-kas-' + ymd(new Date()) + '.xlsx';
    const rows = [...tx].sort((a, b) => a.date.localeCompare(b.date) || (a.ts || 0) - (b.ts || 0));
    const n = Math.max(rows.length + 1, 2);
    const rg = c => 'Transaksi!$' + c + '$2:$' + c + '$' + n;
    const S = (t, col, k) => `SUMIFS(${rg('E')},${rg('B')},"${t}"${k ? ',' + rg(col) + ',' + k : ''})`;
    // Hutang piutang: urut tanggal; pembayaran: dikumpulkan dari semua catatan
    const dRows = [...debts].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const pRows = dRows.flatMap(d => (d.payments || []).map(p => ({ ...p, d }))).sort((a, b) => a.date.localeCompare(b.date));
    const nd = Math.max(dRows.length + 1, 2);
    const np = Math.max(pRows.length + 1, 2);
    const rd = c => `'Hutang Piutang'!$${c}$2:$${c}$${nd}`;
    const rq = c => `Pembayaran!$${c}$2:$${c}$${np}`;
    const DL = { hutang: 'Hutang', piutang: 'Piutang' };
    const cname = k => (CM[k] || [])[1] || k;
    // Saldo jalur = transaksi + piutang yang dipinjamkan (−) + penerimaan piutang (+) − pembayaran hutang
    // Biaya admin transfer (kolom H) dipotong dari jalur asal
    const FT = k => `SUMIFS(${rg('H')},${rg('B')},"Transfer"${k ? ',' + rg('C') + ',' + k : ''})`;
    const sal = r => `${S('Pemasukan', 'C', 'A' + r)}-${S('Pengeluaran', 'C', 'A' + r)}-${S('Transfer', 'C', 'A' + r)}+${S('Transfer', 'D', 'A' + r)}-${FT('A' + r)}`
      + `-SUMIFS(${rd('D')},${rd('A')},"Piutang",${rd('C')},A${r})`
      + `+SUMIFS(${rq('E')},${rq('B')},"Piutang",${rq('D')},A${r})`
      + `-SUMIFS(${rq('E')},${rq('B')},"Hutang",${rq('D')},A${r})`;
    const HD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } } };
    const bal = Object.fromEntries(CH.map(c => [c[0], 0]));
    let tin = 0;
    let tout = 0;
    let tfee = 0;
    rows.forEach(t => {
      const a = +t.amount || 0;
      if (t.type === 'tf') {
        const f = txFee(t);
        bal[t.ch] = (bal[t.ch] || 0) - a - f;
        bal[t.to] = (bal[t.to] || 0) + a;
        tout += f;
        tfee += f;
      } else if (t.type === 'in') {
        tin += a;
        bal[t.ch] = (bal[t.ch] || 0) + a;
      } else {
        tout += a;
        bal[t.ch] = (bal[t.ch] || 0) - a;
      }
    });
    // Hutang & piutang ikut menggeser saldo (rumus sama dengan tampilan aplikasi)
    let dtot = 0;
    debts.forEach(d => debtMoves(d).forEach(([k, e]) => {
      bal[k] = (bal[k] || 0) + e;
      dtot += e;
    }));

    const wb = new XL.Workbook();
    wb.creator = 'Catatan Kas';
    const sm = wb.addWorksheet('Ringkasan');
    const ws = wb.addWorksheet('Transaksi', { views: [{ state: 'frozen', ySplit: 1 }] });

    // Sheet Transaksi
    ws.columns = [
      { header: 'Tanggal', width: 14 }, { header: 'Jenis', width: 14 }, { header: 'Jalur', width: 13 },
      { header: 'Ke jalur', width: 13 }, { header: 'Jumlah', width: 17 }, { header: 'Keterangan', width: 38 },
      { header: 'Kode (jangan diubah)', width: 22 }, { header: 'Biaya admin', width: 15 },
    ];
    rows.forEach(t => {
      const r = ws.addRow([utc(t.date), TL[t.type], (CM[t.ch] || [])[1] || t.ch,
        t.type === 'tf' ? (CM[t.to] || [])[1] || t.to : '', +t.amount, t.note || '', t.id,
        t.type === 'tf' ? txFee(t) : '']);
      r.getCell(1).numFmt = 'dd mmm yyyy';
      r.getCell(5).numFmt = RPF;
      r.getCell(2).font = { color: { argb: t.type === 'in' ? 'FF2E7D32' : t.type === 'out' ? 'FFC62828' : 'FF455A64' } };
      r.getCell(7).font = { size: 8, color: { argb: 'FF9E9E9E' } };
      r.getCell(8).numFmt = RPF;
    });
    ws.getRow(1).height = 22;
    ws.getRow(1).eachCell(c => Object.assign(c, HD, { alignment: { vertical: 'middle' } }));
    ws.autoFilter = 'A1:H' + n;

    // Sheet Hutang Piutang (kolom Dibayar & Sisa dihitung dari sheet Pembayaran) dan sheet Pembayaran
    const wd = wb.addWorksheet('Hutang Piutang', { views: [{ state: 'frozen', ySplit: 1 }] });
    const wp = wb.addWorksheet('Pembayaran', { views: [{ state: 'frozen', ySplit: 1 }] });
    wd.columns = [
      { header: 'Jenis', width: 11 }, { header: 'Nama', width: 22 }, { header: 'Jalur hutang/pinjam', width: 20 },
      { header: 'Jumlah', width: 17 }, { header: 'Tanggal', width: 14 }, { header: 'Jatuh tempo', width: 14 },
      { header: 'Dibayar', width: 17 }, { header: 'Sisa', width: 17 }, { header: 'Keterangan', width: 34 },
      { header: 'Kode (jangan diubah)', width: 22 },
    ];
    dRows.forEach(d => {
      const r = wd.addRow([DL[d.kind], d.name, cname(d.ch || 'CASH'), +d.amount, utc(d.date), d.due ? utc(d.due) : '', null, null, d.note || '', d.id]);
      r.getCell(7).value = { formula: `SUMIFS(${rq('E')},${rq('F')},J${r.number})`, result: paidOf(d) };
      r.getCell(8).value = { formula: `D${r.number}-G${r.number}`, result: leftOf(d) };
      [4, 7, 8].forEach(i => r.getCell(i).numFmt = RPF);
      r.getCell(5).numFmt = r.getCell(6).numFmt = 'dd mmm yyyy';
      r.getCell(10).font = { size: 8, color: { argb: 'FF9E9E9E' } };
    });
    wp.columns = [
      { header: 'Tanggal', width: 14 }, { header: 'Jenis', width: 11 }, { header: 'Nama', width: 22 },
      { header: 'Jalur', width: 13 }, { header: 'Jumlah', width: 17 },
      { header: 'Kode hutang-piutang (jangan diubah)', width: 32 }, { header: 'Kode pembayaran (jangan diubah)', width: 30 },
    ];
    pRows.forEach(p => {
      const r = wp.addRow([utc(p.date), DL[p.d.kind], p.d.name, cname(payCh(p.d, p)), +p.amount, p.d.id, p.id]);
      r.getCell(1).numFmt = 'dd mmm yyyy';
      r.getCell(5).numFmt = RPF;
      r.getCell(6).font = r.getCell(7).font = { size: 8, color: { argb: 'FF9E9E9E' } };
    });
    [wd, wp].forEach(sh => {
      sh.getRow(1).height = 22;
      sh.getRow(1).eachCell(c => Object.assign(c, HD, { alignment: { vertical: 'middle' } }));
    });
    wd.autoFilter = 'A1:J' + nd;
    wp.autoFilter = 'A1:G' + np;

    // Sheet Ringkasan (angka dihitung lewat rumus dari sheet Transaksi)
    const set = (a, v, o) => Object.assign(sm.getCell(a), { value: v }, o);
    sm.getColumn(1).width = 32;
    sm.getColumn(2).width = 20;
    set('A1', 'Catatan Kas', { font: { bold: true, size: 16, color: { argb: 'FF1F4E79' } } });
    set('A2', 'Keterangan bulan');
    set('B2', label, { alignment: { horizontal: 'right' } });
    set('A3', 'Tanggal akhir periode');
    set('B3', day);
    set('A4', 'Bulan akhir periode');
    set('B4', mon === null ? 'Otomatis' : yr + '-' + String(mon + 1).padStart(2, '0'), { alignment: { horizontal: 'right' } });
    set('A5', 'Jalur', HD);
    set('B5', 'Saldo', HD);
    CH.forEach((c, i) => {
      set('A' + (6 + i), c[1]);
      set('B' + (6 + i), { formula: sal(6 + i), result: bal[c[0]] }, { numFmt: RPF });
    });
    const t0 = 6 + CH.length;
    const bd = { top: { style: 'thin' } };
    set('A' + t0, 'Total saldo', { font: { bold: true }, border: bd });
    set('B' + t0, { formula: `SUM(B6:B${t0 - 1})`, result: tin - tout + dtot }, { font: { bold: true }, border: bd, numFmt: RPF });
    set('A' + (t0 + 2), 'Total pemasukan');
    set('B' + (t0 + 2), { formula: S('Pemasukan'), result: tin }, { numFmt: RPF });
    set('A' + (t0 + 3), 'Total pengeluaran');
    set('B' + (t0 + 3), { formula: S('Pengeluaran') + '+' + FT(), result: tout }, { numFmt: RPF });
    set('A' + (t0 + 4), '↳ Biaya admin transfer', { font: { color: { argb: 'FF757575' } } });
    set('B' + (t0 + 4), { formula: FT(), result: tfee }, { numFmt: RPF, font: { color: { argb: 'FF757575' } } });
    // Tabungan disisihkan (tidak memotong saldo) dan dana belanja yang tersisa
    set('A' + (t0 + 6), 'Tabungan disisihkan');
    set('B' + (t0 + 6), Math.max(0, save), { numFmt: RPF });
    set('A' + (t0 + 7), 'Dana belanja (saldo − tabungan)');
    set('B' + (t0 + 7), { formula: `B${t0}-B${t0 + 6}`, result: tin - tout + dtot - Math.max(0, save) }, { numFmt: RPF });

    [sm, ws, wd, wp].forEach(s => s.eachRow(r => r.eachCell(c => {
      c.font = { name: 'Arial', size: 10, ...c.font };
    })));

    const blob = new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_MIME });
    try {
      const dl = await claude.use('downloads');
      if (dl) {
        await dl.save({ filename: name, data: blob });
        msg('File Excel disimpan.');
        return;
      }
    } catch (e) {
      if (e && e.code === 'declined') {
        return;
      }
    }
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      msg('File Excel diunduh.');
    } catch (e) {
      msg('Gagal menyimpan file.', 1);
    }
  }

  // Baca file simpanan: .xlsx (utama) atau .json (cadangan lama) → {tx, day, label}
  async function readFile(f) {
    if (/\.json$/i.test(f.name)) {
      return JSON.parse(await f.text());
    }
    const XL = await loadXL();
    const wb = new XL.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const ws = wb.getWorksheet('Transaksi');
    if (!ws) {
      throw new Error('Sheet Transaksi tidak ditemukan');
    }
    const sm = wb.getWorksheet('Ringkasan');
    const v = c => {
      let x = c.value;
      if (x && typeof x === 'object' && !(x instanceof Date)) {
        x = 'result' in x ? x.result : x.richText ? x.richText.map(r => r.text).join('') : x.text;
      }
      return x == null ? '' : x;
    };
    const pad = s => String(s).padStart(2, '0');
    const dt = x => {
      if (x instanceof Date) {
        return x.toISOString().slice(0, 10);
      }
      const s = String(x).trim();
      let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) {
        return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
      }
      m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
      return m ? m[3] + '-' + pad(m[2]) + '-' + pad(m[1]) : '';
    };
    const ck = x => {
      const s = String(x).trim().toLowerCase();
      const c = CH.find(c => c[0].toLowerCase() === s || c[1].toLowerCase() === s);
      return c ? c[0] : '';
    };
    const types = { pemasukan: 'in', pengeluaran: 'out', transfer: 'tf' };
    const list = [];
    ws.eachRow((r, i) => {
      if (i < 2) {
        return;
      }
      const id = String(v(r.getCell(7))).trim();
      const old = tx.find(t => t.id === id);
      const am = v(r.getCell(5));
      const fe = v(r.getCell(8));   // biaya admin (file lama tidak punya kolom ini → 0)
      list.push({
        id: id || 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type: types[String(v(r.getCell(2))).trim().toLowerCase()],
        date: dt(v(r.getCell(1))),
        ch: ck(v(r.getCell(3))),
        to: ck(v(r.getCell(4))),
        amount: typeof am === 'number' ? am : String(am).replace(/\D/g, ''),
        note: String(v(r.getCell(6))).trim(),
        fee: typeof fe === 'number' ? fe : String(fe).replace(/\D/g, ''),
        ts: old ? old.ts : Date.now() + i,
      });
    });
    // Tabungan disisihkan: dicari lewat labelnya di sheet Ringkasan (file lama tidak punya)
    let sv;
    if (sm) {
      sm.eachRow(r => {
        if (String(v(r.getCell(1))).trim() === 'Tabungan disisihkan') {
          const x = v(r.getCell(2));
          sv = typeof x === 'number' ? x : String(x).replace(/\D/g, '');
        }
      });
    }
    const tg = sm ? String(v(sm.getCell('B4'))).trim() : '';
    const tm = tg.match(/^(\d{4})-(\d{1,2})$/);
    const tgt = tm ? { yr: +tm[1], mon: +tm[2] - 1 } : /^otomatis$/i.test(tg) ? { mon: null, yr: null } : {};
    // Sheet Hutang Piutang & Pembayaran (opsional: file lama tidak punya)
    let dl;
    const wd = wb.getWorksheet('Hutang Piutang');
    const wp = wb.getWorksheet('Pembayaran');
    if (wd) {
      const byId = {};
      dl = [];
      const rawNum = x => typeof x === 'number' ? x : String(x).replace(/\D/g, '');
      wd.eachRow((r, i) => {
        if (i < 2) {
          return;
        }
        const d = {
          id: String(v(r.getCell(10))).trim() || 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          kind: { hutang: 'hutang', piutang: 'piutang' }[String(v(r.getCell(1))).trim().toLowerCase()],
          name: String(v(r.getCell(2))).trim(),
          ch: ck(v(r.getCell(3))),
          amount: rawNum(v(r.getCell(4))),
          date: dt(v(r.getCell(5))),
          due: dt(v(r.getCell(6))),
          note: String(v(r.getCell(9))).trim(),
          payments: [],
        };
        byId[d.id] = d;
        dl.push(d);
      });
      if (wp) {
        wp.eachRow((r, i) => {
          const d = i > 1 && byId[String(v(r.getCell(6))).trim()];
          if (d) {
            d.payments.push({
              id: String(v(r.getCell(7))).trim() || payId(),
              date: dt(v(r.getCell(1))),
              ch: ck(v(r.getCell(4))),
              amount: rawNum(v(r.getCell(5))),
            });
          }
        });
      }
    }
    return { tx: list, ...(dl ? { debts: dl } : {}), day: sm ? v(sm.getCell('B3')) : 0, label: sm ? String(v(sm.getCell('B2'))) : undefined, ...(sv !== undefined ? { save: sv } : {}), ...tgt };
  }

  // Periksa satu transaksi dari file; hasilnya null jika tidak valid
  const cleanTx = t => {
    const valid = t
      && /^[\w-]{1,60}$/.test(t.id) && t.id !== 'cfg'
      && /^\d{4}-\d\d-\d\d$/.test(t.date)
      && CM[t.ch]
      && +t.amount > 0
      && ['in', 'out', 'tf'].includes(t.type)
      && (t.type !== 'tf' || CM[t.to]);
    if (!valid) {
      return null;
    }
    const r = {
      id: String(t.id),
      type: t.type,
      date: t.date,
      ch: t.ch,
      amount: Math.round(+t.amount),
      note: String(t.note || '').slice(0, 80),
      ts: +t.ts || Date.now(),
    };
    if (t.type === 'tf') {
      r.to = t.to;
      r.fee = Math.max(0, Math.round(+t.fee || 0));
    }
    return r;
  };

  // Periksa satu hutang/piutang dari file; hasilnya null jika tidak valid
  const cleanDebt = x => {
    const d = migDebt(x);
    const amount = Math.round(+d.amount);
    const okDate = t => /^\d{4}-\d\d-\d\d$/.test(t);
    const valid = /^[\w-]{1,60}$/.test(d.id)
      && ['hutang', 'piutang'].includes(d.kind)
      && String(d.name || '').trim()
      && amount > 0
      && okDate(d.date)
      && CM[d.ch];
    if (!valid) {
      return null;
    }
    let room = amount;   // total pembayaran tidak boleh melebihi jumlah
    const payments = (Array.isArray(d.payments) ? d.payments : []).map(p => {
      const a = p ? Math.min(Math.round(+p.amount), room) : 0;
      if (!(a > 0) || !okDate(p.date) || !CM[p.ch]) {
        return null;
      }
      room -= a;
      return { id: /^[\w-]{1,60}$/.test(p.id) ? String(p.id) : payId(), date: p.date, ch: p.ch, amount: a };
    }).filter(Boolean);
    return {
      id: String(d.id),
      kind: d.kind,
      name: String(d.name).trim().slice(0, 40),
      ch: d.ch,
      amount,
      date: d.date,
      due: okDate(d.due) ? d.due : '',
      note: String(d.note || '').slice(0, 80),
      payments,
    };
  };

  // Buka file simpanan (.xlsx atau .json lama) lalu gabungkan ke data yang ada
  async function impo(f) {
    if (!f || !ready) {
      return;
    }
    try {
      const o = await readFile(f);
      const ok = (Array.isArray(o.tx) ? o.tx : []).map(cleanTx).filter(Boolean);
      // File lama tanpa hutang-piutang: daftar yang ada tidak disentuh
      const dl = (Array.isArray(o.debts) ? o.debts : []).map(cleanDebt).filter(Boolean);
      if (!ok.length && !dl.length) {
        msg('File tidak berisi transaksi yang valid.', 1);
        return;
      }
      const d = parseInt(o.day, 10);
      if (d >= 1 && d <= 31) {
        day = d;
      }
      if (typeof o.label === 'string') {
        label = o.label.trim().slice(0, 30);
      }
      if ('mon' in o) {
        setTarget(o.mon, o.yr);
      }
      if ('save' in o) {
        save = Math.max(0, Math.round(+o.save) || 0);
      }
      if (dl.length) {
        const dm = new Map(debts.map(x => [x.id, x]));
        dl.forEach(x => dm.set(x.id, x));
        debts = [...dm.values()];
      }
      if (col) {
        if (dl.length) {
          await col.doc('debts').set({ list: debts });
        }
        for (let i = 0; i < ok.length; i += 8) {
          await Promise.all(ok.slice(i, i + 8).map(({ id, ...t }) => col.doc(id).set(t)));
        }
        await col.doc('cfg').set(cfg());
      } else {
        const m = new Map(tx.map(t => [t.id, t]));
        ok.forEach(t => m.set(t.id, t));
        tx = [...m.values()];
        lsSave();
      }
      render();
      stamp();
      msg(ok.length + ' transaksi' + (dl.length ? ' dan ' + dl.length + ' hutang-piutang' : '') + ' dipulihkan dari file.');
    } catch (e) {
      msg('File tidak bisa dibaca atau gagal disimpan. Pastikan itu file simpanan Catatan Kas.', 1);
    }
  }

  $('#exp').onclick = expo;
  $('#imp').onclick = () => $('#fi').click();
  $('#fi').onchange = async (e) => {
    await impo(e.target.files[0]);
    e.target.value = '';
  };

  // ================================================================
  // TAMPILAN (render)
  // ================================================================

  // Satu baris riwayat transaksi (HTML). sn = id transaksi yang sudah tampil sebelumnya
  function rowHTML(t, sn) {
    const c = CM[t.ch] || [t.ch, t.ch, '#888'];
    const c2 = CM[t.to] || [t.to, t.to, '#888'];
    const tf = t.type === 'tf';        // pindah saldo
    const inn = t.type === 'in';       // pemasukan
    const a = armed === t.id;          // menunggu konfirmasi hapus
    const dot = k => `<i class="dot" style="background:${k[2]}"></i>${esc(k[1])}`;
    const rowCls = 'row' + (ed === t.id ? ' editing' : '') + (sn && !sn.has(t.id) ? ' nw' : '');
    const noteCls = 'nt' + (t.note || tf ? '' : ' none');
    const noteTxt = t.note ? esc(t.note) : tf ? 'Pindah saldo' : 'Tanpa keterangan';
    const amtCls = 'am ' + (tf ? '' : inn ? 'in' : 'out');
    const sign = tf ? '' : inn ? '+' : '−';
    const tgl = fd(pd(t.date), { day: 'numeric', month: 'short', year: '2-digit' });
    const fee = txFee(t);              // biaya admin transfer
    return [
      `<li class="${rowCls}">`,
      `<b class="${noteCls}">${noteTxt}</b>`,
      `<span class="${amtCls}">${sign}Rp ${nf.format(t.amount)}</span>`,
      `<span class="meta">${tgl} ${dot(c)}${tf ? ' → ' + dot(c2) : ''}${fee ? ' · admin Rp ' + nf.format(fee) : ''}</span>`,
      `<span class="acts">`,
      `<button class="x" data-a="e" data-id="${esc(t.id)}">Ubah</button>`,
      `<button class="x${a ? ' arm' : ''}" data-id="${esc(t.id)}">${a ? 'Yakin hapus?' : 'Hapus'}</button>`,
      `</span></li>`,
    ].join('');
  }

  // Grafik batang SVG: pemasukan (hijau) dan pengeluaran (merah) per tanggal
  function chartHTML(byD, ds, mx) {
    const H = 150;                                 // tinggi area batang
    const W = Math.max(ds.length * 40 + 8, 260);   // lebar total grafik
    const bw = 14;                                 // lebar satu batang
    const bars = ds.map((d, k) => {
      const x = k * 40 + 6;
      const v = byD[d];
      const hi = Math.round(v.i / mx * H);         // tinggi batang masuk
      const ho = Math.round(v.o / mx * H);         // tinggi batang keluar
      const p = d.split('-');
      const tt = fd(pd(d), { day: 'numeric', month: 'short' }) + ': masuk ' + rp(v.i) + ', keluar ' + rp(v.o);
      const animIn = pvd[d] && pvd[d].i === v.i ? '' : ' gr';
      const animOut = pvd[d] && pvd[d].o === v.o ? '' : ' gr';
      return [
        `<g class="gp" data-t="${tt}"><title>${tt}</title>`,
        `<rect class="hit" x="${x - 4}" y="0" width="${bw * 2 + 10}" height="${H + 22}"/>`,
        `<rect class="bi${animIn}" x="${x}" y="${H - hi}" width="${bw}" height="${hi}" rx="2"/>`,
        `<rect class="bo${animOut}" x="${x + bw + 2}" y="${H - ho}" width="${bw}" height="${ho}" rx="2"/>`,
        `<text x="${x + bw + 1}" y="${H + 15}" text-anchor="middle">${+p[2]}/${+p[1]}</text></g>`,
      ].join('');
    });
    return [
      `<svg width="${W}" height="${H + 22}" role="img" aria-label="Grafik pemasukan dan pengeluaran per hari">`,
      bars.join(''),
      `<line class="ax" x1="0" x2="${W}" y1="${H}" y2="${H}"/></svg>`,
    ].join('');
  }

  // Hitung ulang semua angka lalu gambar ulang tampilan dari data transaksi
  function render() {
    // 1. Hitung saldo tiap jalur, total masuk dan total keluar
    const bal = Object.fromEntries(CH.map(c => [c[0], 0]));
    let tin = 0;
    let tout = 0;
    tx.forEach(t => {
      const a = +t.amount || 0;
      if (t.type === 'tf') {
        const f = txFee(t);
        bal[t.ch] = (bal[t.ch] || 0) - a - f;
        bal[t.to] = (bal[t.to] || 0) + a;
        tout += f;   // biaya admin dihitung sebagai pengeluaran
      } else if (t.type === 'in') {
        tin += a;
        bal[t.ch] = (bal[t.ch] || 0) + a;
      } else {
        tout += a;
        bal[t.ch] = (bal[t.ch] || 0) - a;
      }
    });
    // Hutang & piutang ikut menggeser saldo jalur dan total saldo
    let dtot = 0;
    debts.forEach(d => debtMoves(d).forEach(([k, e]) => {
      bal[k] = (bal[k] || 0) + e;
      dtot += e;
    }));
    const tot = tin - tout + dtot;
    cb = bal;
    // 2. Batas belanja per hari = total saldo ÷ sisa hari sampai tanggal akhir
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const mk = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
    const cus = mon !== null && yr !== null;   // true = bulan & tahun diatur sendiri
    let end = cus ? mk(yr, mon) : mk(now.getFullYear(), now.getMonth());
    if (!cus && end <= now) {
      end = mk(now.getFullYear(), now.getMonth() + 1);
    }
    endCur = end;
    const days = Math.round((end - now) / 864e5);
    // Tabungan disisihkan dari dana belanja, bukan dari saldo: total saldo tetap utuh
    const sv = Math.max(0, save);
    const avail = tot - sv;   // dana yang boleh dibelanjakan sampai tanggal akhir
    const max = avail > 0 && days > 0 ? Math.floor(avail / days) : 0;
    const endS = fd(end, { day: 'numeric', month: 'long', year: 'numeric' });
    // 3. Perbarui ringkasan di bagian atas
    tw($('#max'), max);
    let calcText;
    if (!ready) {
      calcText = 'Memuat data…';
    } else if (days < 1) {
      calcText = 'Tanggal tujuan ' + endS + ' sudah tiba atau lewat. Pilih tanggal yang lebih baru.';
    } else if (sv > 0 && avail > 0) {
      calcText = '(' + rp(tot) + ' − tabungan ' + rp(sv) + ') ÷ ' + days + ' hari sampai ' + endS;
    } else if (sv > 0 && tot > 0) {
      calcText = 'Tabungan ' + rp(sv) + ' sudah menghabiskan seluruh saldo ' + rp(tot) + ', belum ada sisa untuk dibelanjakan sampai ' + endS + '.';
    } else if (tot > 0) {
      calcText = rp(tot) + ' ÷ ' + days + ' hari sampai ' + endS;
    } else {
      calcText = 'Saldo ' + rp(tot) + ', belum ada sisa untuk dibelanjakan sampai ' + endS + '.';
    }
    $('#calc').textContent = calcText;
    // Info tabungan: saldo tetap utuh, plus perkiraan sisa uang di akhir periode
    if (document.activeElement !== $('#save')) {
      $('#save').value = sv ? nf.format(sv) : '';
    }
    let svInfo;
    if (!sv) {
      svInfo = 'Isi nominal untuk menyisihkan tabungan. Total saldo tidak berkurang, hanya batas belanja per hari yang turun.';
    } else {
      svInfo = 'Total saldo tetap ' + rp(tot) + '. Dana belanja: ' + rp(Math.max(0, avail)) + '.';
      if (avail < 0) {
        svInfo += '\nTabungan melebihi saldo sebesar ' + rp(-avail) + '.';
      } else if (days >= 1 && avail > 0) {
        svInfo += '\nJika belanja pas di batas tiap hari, sisa uang di akhir ' + rp(tot - max * days) + ' (termasuk tabungan).';
      }
    }
    $('#sav-info').textContent = svInfo;
    if (document.activeElement !== $('#day')) {
      $('#day').value = day;
    }
    $('#dt').dataset.m = cus ? 'cus' : 'auto';
    $('#m-auto').setAttribute('aria-pressed', String(!cus));
    $('#m-cus').setAttribute('aria-pressed', String(cus));
    if (cus && document.activeElement !== $('#mon')) {
      $('#mon').value = mon;
    }
    if (cus && document.activeElement !== $('#yr')) {
      $('#yr').value = yr;
    }
    const hint = cus
      ? (end.getDate() !== day ? 'Bulan itu tidak punya tanggal ' + day + ', jadi dipakai tanggal ' + end.getDate() + '.' : '')
      : 'Memakai tanggal ' + day + ' terdekat yang belum lewat, berganti bulan otomatis.';
    $('#hint').textContent = hint;
    $('#hint').hidden = !hint;
    if (document.activeElement !== $('#per')) {
      $('#per').value = label;
    }
    $('#per').disabled = $('#save').disabled = $('#day').disabled = $('#mon').disabled = $('#yr').disabled = $('#m-auto').disabled = $('#m-cus').disabled = $('#rst').disabled = !ready;
    tw($('#tot'), tot);
    tw($('#tin'), tin);
    tw($('#tout'), tout);
    // 4. Saldo per jalur
    $('#ch').innerHTML = CH.map(c => [
      `<li><i class="dot" style="background:${c[2]}"></i>`,
      `<span class="cn">${c[1]}</span>`,
      `<b class="${bal[c[0]] < 0 ? 'out' : ''}" data-k="${c[0]}">${rp(pb[c[0]] || 0)}</b></li>`,
    ].join('')).join('');
    CH.forEach(c => tw($('#ch [data-k=' + c[0] + ']'), bal[c[0]], pb[c[0]] || 0));
    pb = { ...bal };
    // 5. Riwayat transaksi (terbaru di atas)
    const rows = [...tx].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
    const sn = seen;
    if (ready) {
      seen = new Set(tx.map(t => t.id));
    }
    const hid = rows.length - HLIM;      // jumlah transaksi yang disembunyikan saat diringkas
    if (hid <= 0) {
      hall = false;                      // tidak ada yang perlu disembunyikan
    }
    const shown = hall ? rows : rows.slice(0, HLIM);
    $('#list').innerHTML = !ready
      ? '<li class="empty">Memuat data…</li>'
      : rows.length
        ? shown.map(t => rowHTML(t, sn)).join('')
        : '<li class="empty">Belum ada transaksi. Catat yang pertama di atas.</li>';
    const mb = $('#more');
    mb.hidden = !ready || hid <= 0;
    mb.textContent = hall ? 'Tampilkan lebih sedikit' : 'Lihat selengkapnya (' + hid + ' lainnya)';
    mb.setAttribute('aria-expanded', String(hall));
    // 6. Form: mode tambah atau mode ubah
    $('#add').disabled = !ready;
    if (ready && !$('#sv').textContent) {
      stamp(1);
    }
    if (ed && !tx.some(t => t.id === ed)) {
      ed = null;
    }
    $('#add').textContent = ed ? 'Simpan perubahan' : 'Simpan';
    $('#fh').textContent = ed ? 'Ubah transaksi' : 'Catat transaksi';
    $('#cnc').hidden = !ed;
    // 7. Grafik harian (total masuk dan keluar per tanggal)
    const byD = {};
    tx.forEach(t => {
      const f = txFee(t);
      if (t.type === 'tf' && !f) {
        return;
      }
      const o = byD[t.date] || (byD[t.date] = { i: 0, o: 0 });
      if (t.type === 'in') {
        o.i += +t.amount || 0;
      } else {
        o.o += t.type === 'tf' ? f : +t.amount || 0;   // transfer: hanya biaya admin yang dihitung
      }
    });
    const ds = Object.keys(byD).sort();
    const mx = Math.max(1, ...ds.map(d => Math.max(byD[d].i, byD[d].o)));
    $('#chart').innerHTML = ds.length
      ? chartHTML(byD, ds, mx)
      : '<p class="empty">Grafik muncul setelah ada pemasukan atau pengeluaran.</p>';
    $('#chart').scrollLeft = $('#chart').scrollWidth;
    pvd = byD;
    $('#cmx').textContent = ds.length ? 'Ketuk batang untuk melihat nilai per hari. Tertinggi: ' + rp(mx) + '.' : '';
    renderDebts();
  }

  // ================================================================
  // AKSI: TAMBAH / UBAH, HAPUS, PENGATURAN
  // ================================================================

  // Simpan transaksi baru, atau simpan perubahan jika sedang mode ubah
  async function add() {
    if (!ready) {
      return;
    }
    const type = document.querySelector('input[name=t]:checked').value;
    const date = $('#date').value;
    const ch = $('#chs').value;
    const amount = parseInt($('#amt').value.replace(/\D/g, ''), 10);
    const note = $('#note').value.trim();
    if (!date || !(amount > 0)) {
      msg('Isi tanggal dan jumlah lebih dari 0.', 1);
      return;
    }
    const to = $('#cht').value;
    if (type === 'tf' && to === ch) {
      msg('Pilih jalur asal dan tujuan yang berbeda.', 1);
      return;
    }
    const old = ed && tx.find(x => x.id === ed);
    const ts = old ? old.ts || Date.now() : Date.now();
    const id = old ? old.id : 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const t = { type, date, ch, amount, note, ts };
    if (type === 'tf') {
      t.to = to;
      t.fee = feeOf(ch, to);   // biaya admin dipotong dari jalur asal
    }
    try {
      if (col) {
        await col.doc(id).set(t);
      } else {
        if (old) {
          tx = tx.map(x => x.id === id ? { ...t, id } : x);
        } else {
          tx.push({ ...t, id });
        }
        lsSave();
        render();
      }
      stamp();
      $('#amt').value = '';
      $('#note').value = '';
      feeSync();
      if (old) {
        ed = null;
        render();
      }
      msg(old ? 'Perubahan tersimpan.' : type === 'in' ? 'Pemasukan tersimpan.' : type === 'tf' ? 'Pemindahan tersimpan.' + (t.fee ? ' Biaya admin ' + rp(t.fee) + ' dipotong dari ' + CM[ch][1] + '.' : '') : 'Pengeluaran tersimpan.');
    } catch (e) {
      msg('Gagal menyimpan. Coba lagi.', 1);
    }
  }

  // Hapus satu transaksi
  async function del(id) {
    try {
      if (col) {
        await col.doc(id).delete();
      } else {
        tx = tx.filter(t => t.id !== id);
        lsSave();
        render();
      }
      stamp();
    } catch (e) {
      msg('Gagal menghapus. Coba lagi.', 1);
    }
  }

  // Ubah tanggal akhir periode atau nama bulan
  async function setDay(d) {
    day = d;
    render();
    try {
      if (col) {
        await col.doc('cfg').set(cfg());
      } else {
        lsSave();
      }
      stamp();
    } catch (e) {
      msg('Gagal menyimpan pengaturan.', 1);
    }
  }

  // ================================================================
  // EVENT & INISIALISASI FORM
  // ================================================================

  // Inisialisasi tema
  initTheme();

  // Isi pilihan jalur, tanggal default, lalu pasang event form
  $('#chs').innerHTML = $('#cht').innerHTML = CH.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('');
  $('#cht').selectedIndex = 1;
  $('#per').placeholder = 'Tulis bulan, mis. ' + fd(new Date(), { month: 'long', year: 'numeric' });
  $('#date').value = ymd(new Date());
  $('#add').onclick = add;
  $('#amt').oninput = e => {
    const v = e.target.value.replace(/\D/g, '');
    e.target.value = v ? nf.format(+v) : '';
    feeSync();
  };

  $('#day').onchange = e => {
    const d = parseInt(e.target.value, 10);
    if (d >= 1 && d <= 31) {
      setDay(d);
    } else {
      e.target.value = day;
    }
  };

  // Tabungan: pratinjau langsung saat mengetik, disimpan saat selesai (blur / Enter)
  $('#save').oninput = e => {
    const v = e.target.value.replace(/\D/g, '').slice(0, 13);
    e.target.value = v ? nf.format(+v) : '';
    save = +v || 0;
    render();
  };
  $('#save').onchange = () => setDay(day);
  $('#save').onkeydown = e => {
    if (e.key === 'Enter') {
      e.target.blur();
    }
  };

  $('#per').onchange = e => {
    label = e.target.value.trim();
    setDay(day);
  };

  // Bulan & tahun akhir periode: Otomatis atau diatur sendiri
  $('#mon').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i}">${fd(new Date(2000, i, 1), { month: 'long' })}</option>`).join('');
  $('#m-auto').onclick = () => {
    mon = yr = null;
    setDay(day);
  };
  $('#m-cus').onclick = () => {
    if (mon === null) {
      mon = endCur.getMonth();
      yr = endCur.getFullYear();
      setDay(day);
    }
  };
  $('#mon').onchange = e => {
    mon = +e.target.value;
    setDay(day);
  };
  $('#yr').onchange = e => {
    const y = parseInt(e.target.value, 10);
    if (y >= 2000 && y <= 2100) {
      yr = y;
      setDay(day);
    } else {
      e.target.value = yr;
    }
  };

  // Tampilkan kolom "Ke" hanya saat mode Pindah
  function sync() {
    const tf = document.querySelector('input[name=t]:checked').value === 'tf';
    document.querySelector('.form').classList.toggle('tf', tf);
    $('#chl').textContent = tf ? 'Dari' : 'Jalur';
    feeSync();
  }

  // Info biaya admin di form: tampil saat mode Pindah dan rute punya aturan biaya (termasuk yang gratis)
  function feeSync() {
    const el = $('#tf-fee');
    const tf = document.querySelector('input[name=t]:checked').value === 'tf';
    const from = $('#chs').value;
    const to = $('#cht').value;
    const key = from + '>' + to;
    if (!tf || from === to || !(key in FEE)) {
      el.hidden = true;
      return;
    }
    const fee = FEE[key];
    const amt = parseInt($('#amt').value.replace(/\D/g, ''), 10) || 0;
    const a = CM[from][1];
    const b = CM[to][1];
    if (!fee) {
      el.textContent = 'Biaya admin ' + a + ' → ' + b + ': gratis.';
    } else if (amt > 0) {
      el.textContent = 'Biaya admin ' + rp(fee) + '. ' + a + ' berkurang ' + rp(amt + fee) + ' (jumlah + admin), ' + b + ' bertambah ' + rp(amt) + '.';
    } else {
      el.textContent = 'Biaya admin ' + a + ' → ' + b + ': ' + rp(fee) + ', dipotong dari saldo ' + a + '.';
    }
    el.hidden = false;
  }

  document.querySelectorAll('input[name=t]').forEach(r => r.onchange = sync);
  $('#chs').onchange = $('#cht').onchange = feeSync;
  sync();

  // Masuk mode ubah: isi form dengan data transaksi yang dipilih
  function startEdit(id) {
    const t = tx.find(x => x.id === id);
    if (!t) {
      return;
    }
    ed = id;
    document.getElementById('r-' + t.type).checked = true;
    sync();
    $('#date').value = t.date;
    $('#chs').value = t.ch;
    if (t.to) {
      $('#cht').value = t.to;
    }
    $('#amt').value = nf.format(t.amount);
    $('#note').value = t.note || '';
    feeSync();
    render();
    document.querySelector('.form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  $('#cnc').onclick = () => {
    ed = null;
    $('#amt').value = '';
    $('#note').value = '';
    feeSync();
    render();
  };

  $('#chart').onclick = e => {
    const g = e.target.closest('.gp');
    if (g) {
      $('#cmx').textContent = g.dataset.t;
    }
  };

  // Hapus semua transaksi dan nama bulan
  async function resetAll() {
    try {
      if (col) {
        const ids = tx.map(t => t.id);
        for (let i = 0; i < ids.length; i += 8) {
          await Promise.all(ids.slice(i, i + 8).map(id => col.doc(id).delete()));
        }
        label = '';
        save = 0;
        debts = [];
        await col.doc('debts').set({ list: [] });
        await col.doc('cfg').set(cfg());
      } else {
        tx = [];
        debts = [];
        label = '';
        save = 0;
        lsSave();
      }
      render();
      return true;
    } catch (e) {
      return false;
    }
  }

  $('#rst').onclick = async () => {
    const b = $('#rst');
    const off = () => {
      rst = false;
      b.textContent = 'Reset semua';
      b.classList.remove('arm');
    };
    if (!ready) {
      return;
    }
    if (!rst) {
      rst = true;
      b.textContent = 'Yakin hapus semua data?';
      b.classList.add('arm');
      rt = setTimeout(off, 4000);
      return;
    }
    clearTimeout(rt);
    off();
    if (!await resetAll()) {
      b.textContent = 'Reset gagal, coba lagi';
      setTimeout(() => {
        b.textContent = 'Reset semua';
      }, 3000);
    }
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('#amt,#note,#date')) {
      add();
    }
  });

  // Tombol lihat selengkapnya / tampilkan lebih sedikit
  $('#more').onclick = () => {
    hall = !hall;
    render();
  };

  $('#list').onclick = e => {
    const b = e.target.closest('.x');
    if (!b) {
      return;
    }
    const id = b.dataset.id;
    if (b.dataset.a === 'e') {
      startEdit(id);
      return;
    }
    if (armed !== id) {
      armed = id;
      render();
      setTimeout(() => {
        if (armed === id) {
          armed = null;
          render();
        }
      }, 3000);
      return;
    }
    armed = null;
    const li = b.closest('.row');
    if (li && !RM) {
      li.classList.add('gone');
      setTimeout(() => del(id), 220);
    } else {
      del(id);
    }
  };

  // ================================================================
  // HUTANG & PIUTANG
  // ================================================================

  const num = v => parseInt(String(v).replace(/\D/g, ''), 10) || 0;
  const dmsg = (t, bad) => {
    const m = $('#d-msg');
    m.textContent = t;
    m.style.color = bad ? 'var(--out)' : 'var(--in)';
    setTimeout(() => { if (m.textContent === t) m.textContent = ''; }, 3500);
  };

  // Simpan seluruh daftar hutang/piutang (termasuk riwayat pembayaran)
  async function saveDebts() {
    try {
      if (col) {
        await col.doc('debts').set({ list: debts });
      } else {
        lsSave();
      }
      stamp();
      render();   // saldo, total, dan batas belanja ikut dihitung ulang dari data
      return true;
    } catch (e) {
      dmsg('Gagal menyimpan. Coba lagi.', 1);
      return false;
    }
  }

  // ID unik untuk satu pembayaran
  const payId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // Jalur satu pembayaran (cadangan: jalur hutang/pinjam, lalu Cash)
  const payCh = (d, p) => p.ch || d.ch || 'CASH';
  // Tanggal singkat untuk daftar
  const sdt = x => fd(pd(x), { day: 'numeric', month: 'short', year: '2-digit' });

  // Total yang sudah dibayar = jumlah semua pembayaran; sisa = jumlah − dibayar
  function paidOf(d) {
    return (d.payments || []).reduce((n, p) => n + (+p.amount || 0), 0);
  }
  const leftOf = d => Math.max(0, (+d.amount || 0) - paidOf(d));

  // Migrasi data lama: kolom `paid` menjadi satu pembayaran. Aman dipanggil berulang (idempotent).
  function migDebt(d) {
    const { paid, ...r } = d || {};
    if (!Array.isArray(r.payments)) {
      const a = Math.min(+paid || 0, +r.amount || 0);
      r.payments = a > 0 ? [{ id: 'pm-' + r.id, date: r.date, ch: r.ch || 'CASH', amount: a }] : [];
    }
    return r;
  }

  // Pergerakan saldo satu catatan, berupa daftar [jalur, perubahan]:
  // piutang = jalur pinjam berkurang sebesar jumlah penuh; tiap penerimaan menambah jalur penerimaannya
  // hutang  = tiap pembayaran mengurangi jalur pembayarannya (jalur hutang tidak ikut berubah)
  function debtMoves(d) {
    const piu = d.kind === 'piutang';
    const m = piu ? [[d.ch || 'CASH', -(+d.amount || 0)]] : [];
    (d.payments || []).forEach(p => m.push([payCh(d, p), (piu ? 1 : -1) * (+p.amount || 0)]));
    return m;
  }

  function dkind() {
    const hut = document.querySelector('input[name=dk]:checked').value === 'hutang';
    $('#d-chl').textContent = hut ? 'Jalur hutang (rencana bayar)' : 'Jalur uang dipinjamkan';
    $('#d-fx').textContent = hut
      ? 'Saldo tidak berubah saat hutang dicatat. Saldo baru berkurang saat Anda menekan \"Sudah bayar\", hanya pada jalur yang dipilih saat konfirmasi (boleh berbeda dari jalur hutang, boleh dicicil).'
      : 'Saldo jalur ini langsung berkurang sebesar jumlah piutang. Saldo baru bertambah saat Anda menekan \"Terima bayaran\", hanya pada jalur penerimaan yang dipilih (boleh berbeda, boleh dicicil). Jalur pinjam tidak kembali.';
  }

  // Panel kecil di dalam baris: pilih jalur, nominal, tanggal, lalu konfirmasi
  function payPanel(d, left) {
    const hut = d.kind === 'hutang';
    const id = esc(d.id);
    return [
      `<div class="dpay" role="group" aria-label="${hut ? 'Konfirmasi pembayaran hutang' : 'Catat penerimaan piutang'} ${esc(d.name)}">`,
      `<label class="wide">${hut ? 'Dibayar lewat jalur' : 'Diterima di jalur'}<select class="fld" data-p="ch">`,
      CH.map(c => `<option value="${c[0]}"${c[0] === dp.ch ? ' selected' : ''}>${c[1]}</option>`).join(''),
      `</select></label>`,
      `<div class="dpam"><label>Nominal (Rp)<input class="fld" data-p="amt" inputmode="numeric" placeholder="0" autocomplete="off" value="${dp.amt ? nf.format(dp.amt) : ''}"></label>`,
      `<button type="button" class="x" data-a="full" data-id="${id}" aria-label="Lunas: isi nominal dengan sisa Rp ${nf.format(left)}">Lunas</button></div>`,
      `<label>Tanggal<input class="fld" type="date" data-p="date" value="${esc(dp.date)}"></label>`,
      `<div class="dpx" role="status" aria-live="polite"><p class="cm dpv" data-p="pv"></p><p class="cm dwn" data-p="wn" hidden></p></div>`,
      `<span class="acts"><button type="button" class="btn" data-a="ok" data-id="${id}">Konfirmasi</button>`,
      `<button type="button" class="ghost" data-a="no" data-id="${id}">Batal</button></span>`,
      `</div>`,
    ].join('');
  }

  // Satu baris riwayat pembayaran, dengan hapus dua langkah
  function histRow(d, p) {
    const hut = d.kind === 'hutang';
    const c = CM[payCh(d, p)] || [0, payCh(d, p), '#888'];
    const arm = dparm === p.id;
    const sg = (hut ? '−' : '+') + 'Rp ' + nf.format(p.amount);
    return [
      `<li class="dhi"><span class="meta">${sdt(p.date)} <i class="dot" style="background:${c[2]}"></i>${esc(c[1])}</span>`,
      `<b class="${hut ? 'out' : 'in'}">${sg}</b>`,
      `<button class="x${arm ? ' arm' : ''}" data-a="dp" data-id="${esc(d.id)}" data-pid="${esc(p.id)}" aria-label="Hapus pembayaran ${sdt(p.date)} ${esc(c[1])}">${arm ? 'Yakin hapus?' : 'Hapus'}</button>`,
      arm ? `<span class="cm dwn">Saldo ${esc(c[1])} akan dikembalikan seperti sebelum pembayaran ini (${hut ? '+' : '−'}Rp ${nf.format(p.amount)}).</span>` : '',
      `</li>`,
    ].join('');
  }

  function debtRow(d) {
    const cn = (CM[d.ch || 'CASH'] || [0, d.ch])[1];
    const hut = d.kind === 'hutang';
    const paid = paidOf(d);
    const left = leftOf(d);
    const done = left === 0;
    const late = !done && d.due && d.due < ymd(new Date());
    const pct = +d.amount ? Math.min(100, Math.round(paid / d.amount * 100)) : 0;
    const a = darm === d.id;
    const id = esc(d.id);
    const ps = d.payments || [];
    const open = dopen.has(d.id);
    const payOpen = !!(dp && dp.id === d.id && !done);
    const pill = done ? '<span class="pill done">Lunas</span>' : late ? '<span class="pill late">Lewat tempo</span>' : '';
    return [
      `<li class="row${de === d.id ? ' editing' : ''}">`,
      `<b class="nt">${esc(d.name)} <span class="pill">${hut ? 'Hutang' : 'Piutang'}</span> ${pill}</b>`,
      `<span class="am ${done ? '' : hut ? 'out' : 'in'}">${done ? 'Rp ' + nf.format(d.amount) : 'Sisa Rp ' + nf.format(left)}</span>`,
      `<span class="meta">${hut ? 'Jalur hutang' : 'Jalur pinjam'}: ${esc(cn)} · ${sdt(d.date)}${d.due ? ' · tempo ' + sdt(d.due) : ''} · ${pct}% dari Rp ${nf.format(d.amount)}${d.note ? ' · ' + esc(d.note) : ''}</span>`,
      `<span class="acts">`,
      done ? '' : `<button class="x" data-a="l" data-id="${id}" aria-expanded="${payOpen}">${hut ? 'Sudah bayar' : 'Terima bayaran'}</button>`,
      ps.length ? `<button class="x" data-a="h" data-id="${id}" aria-expanded="${open}" aria-controls="dh-${id}">Riwayat (${ps.length})</button>` : '',
      `<button class="x" data-a="e" data-id="${id}">Ubah</button>`,
      `<button class="x${a ? ' arm' : ''}" data-a="d" data-id="${id}">${a ? 'Yakin hapus?' : 'Hapus'}</button>`,
      `</span><span class="prog" aria-hidden="true"><i style="width:${pct}%"></i></span>`,
      payOpen ? payPanel(d, left) : '',
      ps.length ? `<ul class="dhist" id="dh-${id}" aria-label="Riwayat pembayaran ${esc(d.name)}"${open ? '' : ' hidden'}>${ps.map(p => histRow(d, p)).join('')}</ul>` : '',
      `</li>`,
    ].join('');
  }

  // Pratinjau saldo dan validasi di panel bayar/terima (tanpa menggambar ulang daftar)
  function payPreview() {
    const d = dp && debts.find(x => x.id === dp.id);
    const pv = $('#d-list [data-p=pv]');
    if (!d || !pv) {
      return;
    }
    const hut = d.kind === 'hutang';
    const left = leftOf(d);
    const cn = (CM[dp.ch] || [0, dp.ch])[1];
    const now = cb[dp.ch] || 0;
    const ok = dp.amt > 0 && dp.amt <= left && !!dp.date;
    const low = ok && hut && now < dp.amt;   // saldo tidak cukup: hanya peringatan, tidak memblokir
    pv.textContent = !dp.date ? 'Isi tanggal.'
      : !ok ? 'Nominal harus lebih dari 0 dan maksimal sisa Rp ' + nf.format(left) + '.'
        : 'Saldo ' + cn + ': ' + rp(now) + ' → ' + rp(now + (hut ? -dp.amt : dp.amt));
    pv.classList.toggle('bad', !ok);
    const wn = $('#d-list [data-p=wn]');
    wn.hidden = !low;
    wn.textContent = low ? '⚠ Saldo ' + cn + ' (' + rp(now) + ') tidak cukup untuk Rp ' + nf.format(dp.amt) + '; saldo akan menjadi minus. Anda tetap bisa mengonfirmasi.' : '';
    $('#d-list [data-a=ok]').disabled = !ok;
  }

  // Konfirmasi: tambahkan satu pembayaran ke riwayat (saldo dihitung ulang dari data)
  async function confirmPay() {
    const d = dp && debts.find(x => x.id === dp.id);
    if (!ready || !d) {
      return;
    }
    if (!(dp.amt > 0 && dp.amt <= leftOf(d)) || !dp.date) {
      payPreview();
      return;
    }
    const p = { id: payId(), date: dp.date, ch: dp.ch, amount: dp.amt };
    const cn = (CM[p.ch] || [0, p.ch])[1];
    const hut = d.kind === 'hutang';
    debts = debts.map(x => x.id === d.id ? { ...x, payments: [...(x.payments || []), p] } : x);
    dp = null;
    if (await saveDebts()) {
      dmsg((hut ? 'Pembayaran Rp ' : 'Penerimaan Rp ') + nf.format(p.amount) + (hut ? ' lewat ' : ' di ') + cn + ' dicatat.' + (leftOf(d) - p.amount <= 0 ? ' Lunas.' : ''));
    }
  }

  function renderDebts() {
    if (de && !debts.some(x => x.id === de)) {
      de = null;
    }
    if (dp) {
      const o = debts.find(x => x.id === dp.id);
      if (!o || leftOf(o) === 0) {
        dp = null;
      }
    }
    const sum = k => debts.filter(d => d.kind === k).reduce((n, d) => n + leftOf(d), 0);
    $('#d-tout').textContent = rp(sum('hutang'));
    $('#d-tin').textContent = rp(sum('piutang'));
    const rows = debts.filter(d => df === 'all' || d.kind === df)
      .sort((a, b) => (leftOf(a) === 0) - (leftOf(b) === 0) || (a.due || '9999').localeCompare(b.due || '9999'));
    const ae = document.activeElement;
    const fk = ae && ae.closest('#d-list') ? ae.dataset.p : null;   // ingat kolom panel yang sedang diketik
    $('#d-list').innerHTML = rows.length ? rows.map(debtRow).join('') : '<li class="empty">Belum ada catatan hutang atau piutang.</li>';
    if (fk) {
      const el = $('#d-list [data-p=' + fk + ']');
      if (el) {
        el.focus();
      }
    }
    $('#d-add').textContent = de ? 'Simpan perubahan' : 'Simpan';
    $('#d-cnc').hidden = !de;
    $('#dh').textContent = de ? 'Ubah hutang & piutang' : 'Hutang & piutang';
    document.querySelectorAll('#d-tab button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === df)));
    if (dp) {
      payPreview();
    }
  }

  function dReset() {
    de = null;
    ['#d-name', '#d-amt', '#d-due', '#d-note'].forEach(i => $(i).value = '');
    $('#d-date').value = ymd(new Date());
    renderDebts();
  }

  async function addDebt() {
    if (!ready) {
      return;
    }
    const name = $('#d-name').value.trim();
    const amount = num($('#d-amt').value);
    const date = $('#d-date').value;
    const kind = document.querySelector('input[name=dk]:checked').value;
    if (!name || !date || amount <= 0) {
      dmsg('Isi nama, tanggal, dan jumlah lebih dari 0.', 1);
      return;
    }
    const old = de && debts.find(x => x.id === de);
    const paid = old ? paidOf(old) : 0;
    if (amount < paid) {
      dmsg('Jumlah tidak boleh lebih kecil dari yang sudah dibayar (Rp ' + nf.format(paid) + ').', 1);
      return;
    }
    if (old && old.payments && old.payments.length && kind !== old.kind) {
      dmsg('Jenis tidak bisa diubah karena sudah ada pembayaran. Hapus dulu riwayat pembayarannya.', 1);
      return;
    }
    const d = {
      id: old ? old.id : 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      kind, name, ch: $('#d-ch').value, amount, date, due: $('#d-due').value, note: $('#d-note').value.trim(),
      payments: old ? old.payments || [] : [],   // riwayat pembayaran tidak diedit lewat form ini
    };
    debts = old ? debts.map(x => x.id === d.id ? d : x) : [...debts, d];
    if (await saveDebts()) {
      dReset();
      dmsg(old ? 'Perubahan tersimpan.' : 'Catatan tersimpan.');
    }
  }

  $('#d-ch').innerHTML = CH.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('');
  document.querySelectorAll('input[name=dk]').forEach(r => r.onchange = dkind);
  dkind();
  $('#d-add').onclick = addDebt;
  $('#d-cnc').onclick = dReset;
  $('#d-date').value = ymd(new Date());
  $('#d-amt').oninput = e => {
    const v = num(e.target.value);
    e.target.value = v ? nf.format(v) : '';
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('#d-name,#d-amt,#d-date,#d-due,#d-note')) {
      addDebt();
    } else if (e.key === 'Enter' && e.target.matches('#d-list input[data-p]')) {
      confirmPay();
    }
  });
  $('#d-tab').onclick = e => {
    const b = e.target.closest('button');
    if (b) {
      df = b.dataset.f;
      renderDebts();
    }
  };

  // Isi panel bayar/terima: simpan ke state lalu perbarui pratinjau saja
  $('#d-list').oninput = e => {
    const f = e.target.dataset.p;
    if (!dp || !f) {
      return;
    }
    if (f === 'amt') {
      dp.amt = num(e.target.value);
      e.target.value = dp.amt ? nf.format(dp.amt) : '';
    } else {
      dp[f] = e.target.value;
    }
    payPreview();
  };

  // Kembalikan fokus ke tombol di baris setelah panel ditutup
  const focusBtn = (a, id) => {
    const t = [...document.querySelectorAll('#d-list button[data-a="' + a + '"]')].find(x => x.dataset.id === id);
    if (t) {
      t.focus();
    }
  };

  $('#d-list').onclick = async e => {
    const b = e.target.closest('button[data-id]');
    const d = b && debts.find(x => x.id === b.dataset.id);
    if (!d) {
      return;
    }
    const act = b.dataset.a;
    if (act === 'l') {
      // Buka/tutup panel: jalur default = jalur hutang/pinjam, nominal default = sisa, tanggal = hari ini
      const was = dp && dp.id === d.id;
      dp = was ? null : { id: d.id, ch: CM[d.ch] ? d.ch : 'CASH', amt: leftOf(d), date: ymd(new Date()) };
      renderDebts();
      if (was) {
        focusBtn('l', d.id);
      } else {
        $('#d-list [data-p=amt]').focus();
      }
    } else if (act === 'no') {
      dp = null;
      renderDebts();
      focusBtn('l', d.id);
    } else if (act === 'full') {
      dp.amt = leftOf(d);
      $('#d-list [data-p=amt]').value = nf.format(dp.amt);
      payPreview();
    } else if (act === 'ok') {
      await confirmPay();
    } else if (act === 'h') {
      const on = !dopen.has(d.id);
      on ? dopen.add(d.id) : dopen.delete(d.id);
      b.setAttribute('aria-expanded', String(on));
      document.getElementById('dh-' + d.id).hidden = !on;
    } else if (act === 'dp') {
      // Hapus satu pembayaran (dua langkah); saldo otomatis kembali karena dihitung dari data
      const pid = b.dataset.pid;
      if (dparm !== pid) {
        dparm = pid;
        renderDebts();
        setTimeout(() => { if (dparm === pid) { dparm = null; renderDebts(); } }, 3000);
      } else {
        dparm = null;
        debts = debts.map(x => x.id === d.id ? { ...x, payments: (x.payments || []).filter(p => p.id !== pid) } : x);
        if (await saveDebts()) {
          dmsg('Pembayaran dihapus, saldo dikembalikan.');
        }
      }
    } else if (act === 'e') {
      de = d.id;
      document.getElementById('d-' + d.kind).checked = true;
      $('#d-ch').value = d.ch || 'CASH';
      dkind();
      $('#d-name').value = d.name;
      $('#d-amt').value = nf.format(d.amount);
      $('#d-date').value = d.date;
      $('#d-due').value = d.due || '';
      $('#d-note').value = d.note || '';
      renderDebts();
      $('#dform').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (darm !== d.id) {
      darm = d.id;
      renderDebts();
      setTimeout(() => { if (darm === d.id) { darm = null; renderDebts(); } }, 3000);
    } else {
      darm = null;
      debts = debts.filter(x => x.id !== d.id);
      dopen.delete(d.id);
      if (de === d.id) {
        de = null;
      }
      await saveDebts();
    }
  };

  // ================================================================
  // MENU HAMBURGER (layar kecil)
  // ================================================================

  const nav = $('#nav');
  const burger = $('#burger');
  function setMenu(open) {
    nav.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  }
  burger.onclick = () => setMenu(!nav.classList.contains('open'));
  $('#menu').onclick = e => {
    if (e.target.closest('a')) {
      setMenu(false);
    }
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.classList.contains('open')) {
      setMenu(false);
      burger.focus();
    }
  });
  matchMedia('(min-width: 769px)').addEventListener('change', e => {
    if (e.matches) {
      setMenu(false);
    }
  });

  // ================================================================
  // MULAI APLIKASI
  // ================================================================

  // Pakai database akun bila tersedia; kalau tidak, pakai localStorage
  render();
  (async () => {
    try {
      const [u, d] = await Promise.all([claude.use('user'), claude.use('db')]);
      const uid = u ? await u.id() : null;
      if (d && uid) {
        col = d.collection('data/users/' + uid);
        $('#foot').textContent = 'Data tersimpan pribadi di akun Anda.';
        col.onSnapshot(s => {
          const a = [];
          s.docs.forEach(x => {
            const v = x.data() || {};
            if (x.id === 'debts') {
              debts = (v.list || []).map(migDebt);
            } else if (x.id === 'cfg') {
              day = v.day || 28;
              label = v.label || '';
              save = Math.max(0, Math.round(+v.save) || 0);
              setTarget(v.mon, v.yr);
            } else {
              a.push({ ...v, id: x.id });
            }
          });
          tx = a;
          if (!s.metadata.fromCache || !s.empty) {
            ready = true;
          }
          render();
        }, () => {
          col = null;
          lsLoad();
          ready = true;
          $('#foot').textContent = 'Data tersimpan di browser ini saja.';
          render();
        });
        return;
      }
    } catch (e) { }
    lsLoad();
    ready = true;
    $('#foot').textContent = 'Data tersimpan di browser ini saja.';
    render();
  })();