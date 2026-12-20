/* E-Raport Sekolah - server penyimpanan Google Drive (Google Apps Script)
   Tempel seluruh isi file ini di script.google.com, lalu ubah ADMIN_KEY. */
const ADMIN_KEY = 'GANTI-DENGAN-KUNCI-RAHASIA-ANDA';
const FOLDER = 'E-Raport Server';

const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
const dir = () => { const i = DriveApp.getFoldersByName(FOLDER); return i.hasNext() ? i.next() : DriveApp.createFolder(FOLDER); };
const fl = n => { const d = dir(), i = d.getFilesByName(n); return i.hasNext() ? i.next() : d.createFile(n, 'null', 'application/json'); };
const rd = (n, v) => { try { const x = JSON.parse(fl(n).getBlob().getDataAsString()); return x == null ? v : x; } catch (e) { return v; } };
const wr = (n, o) => fl(n).setContent(JSON.stringify(o));
const sub = () => { const d = dir(), i = d.getFoldersByName('Berkas PPDB'); return i.hasNext() ? i.next() : d.createFolder('Berkas PPDB'); };
const today = () => Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
const hk = (u, k) => u.hak ? !!u.hak[k] : (u.role === 'wali' || k === 'input');
const KS = ['set', 'acc', 'lock', 'users', 'kelas', 'mapel', 'siswa', 'tugas', 'info', 'galeri', 'program', 'testi'];

/* Foto base64 -> file Drive publik (hanya dibaca, bukan diedit) */
function img(v, n) {
  if (typeof v !== 'string' || v.indexOf('data:') !== 0) return v;
  const m = v.match(/^data:(.*?);base64,(.*)$/);
  const f = dir().createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], n + '-' + Date.now() + (m[1].indexOf('png') > 0 ? '.png' : '.jpg')));
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://lh3.googleusercontent.com/d/' + f.getId() + '=w1600';
}
function fix(d) {
  if (d.set) ['logo', 'hero', 'foto'].forEach(k => d.set[k] = img(d.set[k], k));
  (d.galeri || []).forEach(g => g.img = img(g.img, 'galeri'));
  return d;
}

/* Data yang boleh dilihat tiap peran. Kata sandi hanya dikirim ke admin. */
function slice(d, u) {
  if (u.role === 'admin') return d;
  const mine = d.tugas.filter(t => t.guru === u.id), wk = d.kelas.filter(k => k.wali === u.id).map(k => k.id);
  let ks, sis, tg;
  if (u.role === 'siswa') {
    const s = d.siswa.find(x => x.id === u.ref); sis = s ? [s] : []; ks = s ? [s.kelas] : [];
    tg = d.tugas.filter(t => ks.indexOf(t.kelas) >= 0);
  } else {
    ks = wk.concat(mine.map(t => t.kelas)).filter((v, i, a) => a.indexOf(v) === i);
    sis = d.siswa.filter(s => ks.indexOf(s.kelas) >= 0);
    tg = d.tugas.filter(t => wk.indexOf(t.kelas) >= 0 || t.guru === u.id);
  }
  const ids = sis.map(s => s.id), nilai = {}, abs = {};
  for (const k in d.nilai) {
    const p = k.split('|'), s = sis.find(x => x.id === p[0]);
    if (s && (u.role === 'siswa' || wk.indexOf(s.kelas) >= 0 || mine.some(t => t.mapel === p[1] && t.kelas === s.kelas))) nilai[k] = d.nilai[k];
  }
  for (const k in d.abs) if (ids.indexOf(k.split('|')[0]) >= 0) abs[k] = d.abs[k];
  return {
    set: d.set, acc: d.acc, lock: d.lock, info: d.info, galeri: d.galeri, program: d.program, testi: d.testi, mapel: d.mapel,
    kelas: d.kelas.filter(k => ks.indexOf(k.id) >= 0), siswa: sis, tugas: tg, nilai: nilai, abs: abs,
    users: d.users.filter(x => x.role !== 'siswa' || x.id === u.id).map(x => ({ id: x.id, nama: x.nama, role: x.role, ref: x.ref }))
  };
}

/* Pengunjung: hanya konten publik */
function doGet() {
  const d = rd('db.json', null);
  return out(d ? { ok: 1, pub: { set: d.set, info: d.info, galeri: d.galeri, program: d.program, testi: d.testi } } : { ok: 0, err: 'kosong' });
}
function doPost(e) {
  const L = LockService.getScriptLock(); L.waitLock(25000);
  try { return out(run(JSON.parse(e.postData.contents))); }
  catch (x) { return out({ ok: 0, err: String(x) }); }
  finally { L.releaseLock(); }
}
function who(b) { const s = CacheService.getScriptCache().get('t_' + b.token); return s ? JSON.parse(s) : null; }

function run(b) {
  const a = b.a;
  if (a === 'ping') return { ok: 1 };
  if (a === 'import') {
    if (b.key !== ADMIN_KEY) return { ok: 0, err: 'Kunci server salah' };
    const d = b.db, p = d.ppdb || [], r = d.reg || [], pa = d.ppacc || []; delete d.ppdb; delete d.reg; delete d.ppacc;
    wr('db.json', fix(d)); wr('ppdb.json', p); wr('reg.json', r); wr('ppacc.json', pa); return { ok: 1 };
  }
  if (a === 'ppdbFile') {   // publik: berkas pendaftar PPDB (PDF/JPG, maks. 2 MB), disimpan PRIVAT di Drive pemilik
    const m = String(b.data || '').match(/^data:(application\/pdf|image\/jpeg);base64,(.*)$/);
    if (!m) return { ok: 0, err: 'Berkas harus PDF atau JPG' };
    const bytes = Utilities.base64Decode(m[2]);
    if (bytes.length > 2 * 1024 * 1024) return { ok: 0, err: 'Ukuran berkas maksimal 2 MB' };
    const P = PropertiesService.getScriptProperties(), n = +(P.getProperty('nfile') || 0);
    if (n > 5000) return { ok: 0, err: 'Penyimpanan berkas penuh' };
    const nm = String(b.name || 'berkas').replace(/[^\w.\-]/g, '_').slice(0, 60);
    const f = sub().createFile(Utilities.newBlob(bytes, m[1], Date.now() + '-' + nm));
    P.setProperty('nfile', String(n + 1));
    return { ok: 1, url: f.getUrl() };
  }
  const d = rd('db.json', null);
  if (!d) return { ok: 0, err: 'Server belum diisi data awal' };
  const free = un => /^[a-z0-9._-]{4,}$/.test(un) ? (d.users.some(u => String(u.username).toLowerCase() === un) || rd('ppacc.json', []).some(x => x.username === un) ? 'Username sudah dipakai, pilih yang lain' : '') : 'Username minimal 4 karakter (huruf, angka, titik, garis)';
  if (a === 'cekUser') { const m = free(String(b.u || '').toLowerCase()); return m ? { ok: 0, err: m } : { ok: 1 }; }
  if (a === 'ppdb') {   // publik: pendaftaran PPDB + otomatis membuat akun orang tua
    const l = rd('ppdb.json', []), ac = rd('ppacc.json', []); if (l.length > 3000) return { ok: 0, err: 'Penuh' };
    const un = String((b.acc || {}).username || '').toLowerCase(), m = free(un);
    if (m || !(b.acc || {}).pw) return { ok: 0, err: m || 'Kata sandi wajib diisi' };
    const o = b.o; o.tgl = today(); o.st = 'menunggu'; o.cat = '';
    l.push(o); ac.push({ id: 'pa' + o.id, username: un, pw: b.acc.pw, ppid: o.id });
    wr('ppdb.json', l); wr('ppacc.json', ac); return { ok: 1 };
  }
  if (a === 'daftarGuru') {
    const l = rd('reg.json', []), o = b.o;
    if (d.users.some(u => u.username === o.username) || l.some(x => x.username === o.username)) return { ok: 0, err: 'Username sudah dipakai' };
    l.push(o); wr('reg.json', l); return { ok: 1 };
  }
  if (a === 'login') {
    let u = d.users.find(x => x.username === b.u), pa = null;
    if (u && u.role === 'pendaftar') { pa = { id: u.id, pw: u.pw, ppid: u.ref, username: u.username }; u = null; }
    else if (!u) pa = rd('ppacc.json', []).find(x => x.username === String(b.u || '').toLowerCase());
    if (!u && !pa) return { ok: 0, err: 'Login gagal' };
    if ((u || pa).pw !== b.h) return { ok: 0, err: 'Login gagal' };
    const id = (u || pa).id, t = Utilities.getUuid(); CacheService.getScriptCache().put('t_' + t, JSON.stringify({ id: id }), 21600);
    if (pa) {   // orang tua pendaftar: hanya data pendaftarannya; hasil baru terlihat setelah tanggal pengumuman
      const o = rd('ppdb.json', []).find(x => x.id === pa.ppid); if (!o) return { ok: 0, err: 'Data pendaftaran tidak ditemukan' };
      const rel = !!d.set.ppdbPengumuman && today() >= d.set.ppdbPengumuman, me = Object.assign({}, o);
      if (!rel) { me.st = 'menunggu'; me.cat = ''; } me.rel = rel;
      return { ok: 1, token: t, user: { id: pa.id, role: 'pendaftar', ref: pa.ppid }, db: { set: d.set, acc: d.acc, lock: [], info: d.info, galeri: [], program: [], testi: [], mapel: [], kelas: [], siswa: [], tugas: [], nilai: {}, abs: {}, users: [{ id: pa.id, nama: (o.d && o.d.nama) || 'Pendaftar', username: pa.username, role: 'pendaftar', ref: pa.ppid }], ppdbMe: me } };
    }
    return { ok: 1, token: t, user: { id: u.id, role: u.role, ref: u.ref }, db: slice(d, u) };
  }
  const w = who(b); if (!w) return { ok: 0, err: 'Sesi berakhir, silakan masuk lagi' };
  const u = d.users.find(x => x.id === w.id); if (!u) return { ok: 0, err: 'Akun tidak ditemukan' };
  if (u.role === 'pendaftar') return { ok: 0, err: 'Tidak diizinkan' };
  const sem = d.set.tahun + '-' + d.set.smt;
  if (a === 'nilai') {
    const p = b.key.split('|'), s = d.siswa.find(x => x.id === p[0]);
    if (!s || p[2] !== sem || d.lock.indexOf(p[2]) >= 0 || !d.acc.guruInput || !hk(u, 'input') ||
      !d.tugas.some(t => t.guru === u.id && t.mapel === p[1] && t.kelas === s.kelas)) return { ok: 0, err: 'Tidak diizinkan' };
    d.nilai[b.key] = b.val; wr('db.json', d); return { ok: 1 };
  }
  if (a === 'abs') {
    const p = b.key.split('|'), s = d.siswa.find(x => x.id === p[0]);
    if (!s || p[1] !== sem || d.lock.indexOf(p[1]) >= 0 || !d.acc.waliCatatan || !hk(u, 'absen') ||
      !d.kelas.some(k => k.id === s.kelas && k.wali === u.id)) return { ok: 0, err: 'Tidak diizinkan' };
    d.abs[b.key] = b.val; wr('db.json', d); return { ok: 1 };
  }
  if (u.role !== 'admin') return { ok: 0, err: 'Khusus admin' };
  if (a === 'save') {
    KS.forEach(k => { if (b.db[k] !== undefined) d[k] = b.db[k]; });   // nilai & absensi tidak ditimpa
    wr('db.json', fix(d)); return { ok: 1, db: { set: d.set, galeri: d.galeri } };
  }
  if (a === 'adminData') return { ok: 1, ppdb: rd('ppdb.json', []), reg: rd('reg.json', []), ppacc: rd('ppacc.json', []) };
  if (a === 'ppStatus') {
    if (['menunggu', 'diterima', 'ditolak'].indexOf(b.st) < 0) return { ok: 0, err: 'Status tidak valid' };
    const l = rd('ppdb.json', []), o = l.find(x => x.id === b.id); if (!o) return { ok: 0, err: 'Data tidak ditemukan' };
    o.st = b.st; o.cat = String(b.cat || '').slice(0, 300); wr('ppdb.json', l); return { ok: 1 };
  }
  if (a === 'ppDel') { wr('ppdb.json', rd('ppdb.json', []).filter(x => x.id !== b.id)); wr('ppacc.json', rd('ppacc.json', []).filter(x => x.ppid !== b.id)); return { ok: 1 }; }
  if (a === 'setList') { if (b.name !== 'ppdb' && b.name !== 'reg') return { ok: 0 }; wr(b.name + '.json', b.list); return { ok: 1 }; }
  if (a === 'upload') return { ok: 1, url: img(b.data, b.name || 'foto') };
  if (a === 'quota') return { ok: 1, used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit() };
  return { ok: 0, err: 'Aksi tidak dikenal' };
}
