// Aplikasi Ujian Anti Nyontek — versi web mandiri (Node.js + SQLite bawaan)
// Tanpa dependency eksternal. Jalankan: node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');
const db = new DatabaseSync(DB_PATH);
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS exams (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, title TEXT, subject TEXT, description TEXT, duration_min INTEGER, max_violations INTEGER, shuffle_q INTEGER, shuffle_o INTEGER, require_camera INTEGER, show_score INTEGER, status TEXT, questions TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER, token TEXT UNIQUE, name TEXT, order_json TEXT, answers TEXT, violations TEXT, started_at INTEGER, deadline INTEGER, submitted_at INTEGER, score REAL, max_score REAL, essay_scores TEXT);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER);
`);
const getSet = (k) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : null; };
const setSet = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
if (!getSet('teacher_pin')) setSet('teacher_pin', process.env.TEACHER_PIN || '123456');

// Seed contoh Bahasa Indonesia kelas XI
if (!db.prepare('SELECT id FROM exams WHERE code=?').get('2PF3E4')) {
  const qs = [
    ['Struktur teks prosedur yang benar adalah...', ['Tujuan, langkah-langkah, penutup','Orientasi, komplikasi, resolusi','Tesis, argumen, penegasan ulang','Abstrak, orientasi, krisis, reaksi, koda'], 0],
    ['Kalimat imperatif dalam teks prosedur ditandai dengan...', ['Kata tanya','Kata kerja perintah','Kata sifat','Kata ganti orang'], 1],
    ['Teks eksplanasi bertujuan untuk...', ['Menghibur pembaca','Menjelaskan proses terjadinya fenomena','Membujuk pembaca','Menceritakan pengalaman pribadi'], 1],
    ['Struktur teks eksplanasi adalah...', ['Pernyataan umum, deretan penjelas, interpretasi','Tujuan, bahan, langkah','Pembuka, isi, penutup surat','Judul, teras, tubuh, ekor berita'], 0],
    ['Bagian ceramah yang berisi sapaan dan ucapan syukur adalah...', ['Isi','Penutup','Pembuka','Kesimpulan'], 2],
    ['Proposal kegiatan biasanya memuat...', ['Latar belakang, tujuan, susunan acara, anggaran','Orientasi dan komplikasi','Rima dan bait','Dialog dan monolog'], 0],
    ['Ciri karya ilmiah adalah...', ['Bahasa kiasan','Objektif dan sistematis','Banyak dialog','Mengandung unsur humor'], 1],
    ["Kata 'menganalisis' termasuk kata kerja...", ['Material','Mental','Relasional','Verbal'], 0],
    ['Konjungsi kausalitas yang tepat adalah...', ['Kemudian','Karena','Tetapi','Atau'], 1],
    ['Kalimat efektif adalah kalimat yang...', ['Panjang dan bertele-tele','Jelas, hemat kata, dan sesuai kaidah','Mengandung banyak kata asing','Tidak memiliki subjek'], 1],
  ].map(([text, options, correctIndex]) => ({ type: 'mc', text, options, correctIndex, points: 10 }));
  qs.push({ type: 'essay', text: 'Jelaskan perbedaan teks prosedur dan teks eksplanasi beserta contohnya!', options: [], correctIndex: null, points: 20 });
  qs.push({ type: 'essay', text: 'Buatlah kerangka proposal kegiatan bakti sosial di sekolahmu!', options: [], correctIndex: null, points: 20 });
  db.prepare('INSERT INTO exams(code,title,subject,description,duration_min,max_violations,shuffle_q,shuffle_o,require_camera,show_score,status,questions,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('2PF3E4', 'Contoh Ujian Bahasa Indonesia Kelas XI', 'Bahasa Indonesia', 'Teks prosedur, teks eksplanasi, ceramah, proposal, dan karya ilmiah.', 60, 3, 1, 1, 0, 1, 'open', JSON.stringify(qs), Date.now());
}

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const code6 = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const token = () => crypto.randomBytes(24).toString('hex');
const isTeacher = (req) => { const t = (req.headers.authorization || '').replace('Bearer ', ''); if (!t) return false; const s = db.prepare('SELECT token FROM sessions WHERE token=? AND expires>?').get(t, Date.now()); return !!s; };

function send(res, status, obj, type = 'application/json') {
  const body = type === 'application/json' ? JSON.stringify(obj) : obj;
  res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
const readBody = (req) => new Promise((resolve) => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } }); });

function gradeAttempt(att, exam) {
  const qs = JSON.parse(exam.questions); const answers = JSON.parse(att.answers || '{}'); const essay = JSON.parse(att.essay_scores || '{}');
  let score = 0, max = 0;
  qs.forEach((q, i) => { max += q.points; if (q.type === 'mc') { if (answers[i] === q.correctIndex) score += q.points; } else if (essay[i] != null) score += Number(essay[i]); });
  return { score, max };
}
function submitAttempt(att) {
  if (att.submitted_at) return att;
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(att.exam_id);
  const { score, max } = gradeAttempt(att, exam);
  db.prepare('UPDATE attempts SET submitted_at=?, score=?, max_score=? WHERE id=?').run(Date.now(), score, max, att.id);
  return db.prepare('SELECT * FROM attempts WHERE id=?').get(att.id);
}
function publicQuestions(exam, order) {
  const qs = JSON.parse(exam.questions);
  return order.map(({ qi, opts }) => { const q = qs[qi]; return { qi, type: q.type, text: q.text, points: q.points, options: opts.map(oi => q.options[oi]), optMap: opts }; });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  try {
    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'), 'text/html');
    if (!p.startsWith('/api/')) return send(res, 404, { error: 'Tidak ditemukan' });
    const body = req.method === 'POST' ? await readBody(req) : {};

    if (p === '/api/teacher/login' && req.method === 'POST') {
      if (String(body.pin) !== getSet('teacher_pin')) return send(res, 401, { error: 'PIN salah' });
      const t = token(); db.prepare('INSERT INTO sessions(token,expires) VALUES(?,?)').run(t, Date.now() + 12 * 3600e3);
      return send(res, 200, { token: t });
    }
    if (p === '/api/teacher/pin' && req.method === 'POST') {
      if (!isTeacher(req)) return send(res, 401, { error: 'Bukan guru' });
      if (!body.pin || String(body.pin).length < 4) return send(res, 400, { error: 'PIN minimal 4 karakter' });
      setSet('teacher_pin', String(body.pin)); return send(res, 200, { ok: true });
    }
    if (p === '/api/exams' && req.method === 'GET') {
      if (!isTeacher(req)) return send(res, 401, { error: 'Bukan guru' });
      const rows = db.prepare('SELECT e.*, (SELECT COUNT(*) FROM attempts a WHERE a.exam_id=e.id) AS peserta FROM exams e ORDER BY e.id DESC').all();
      return send(res, 200, rows.map(r => ({ ...r, questions: JSON.parse(r.questions) })));
    }
    if (p === '/api/exams' && req.method === 'POST') {
      if (!isTeacher(req)) return send(res, 401, { error: 'Bukan guru' });
      if (!body.title || !Array.isArray(body.questions) || !body.questions.length) return send(res, 400, { error: 'Judul dan soal wajib diisi' });
      let code = code6(); while (db.prepare('SELECT id FROM exams WHERE code=?').get(code)) code = code6();
      const r = db.prepare('INSERT INTO exams(code,title,subject,description,duration_min,max_violations,shuffle_q,shuffle_o,require_camera,show_score,status,questions,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(code, body.title, body.subject || '', body.description || '', body.durationMin || 60, body.maxViolations ?? 3, body.shuffleQuestions === false ? 0 : 1, body.shuffleOptions === false ? 0 : 1, body.requireCamera ? 1 : 0, body.showScore === false ? 0 : 1, 'open', JSON.stringify(body.questions), Date.now());
      return send(res, 200, { id: Number(r.lastInsertRowid), code });
    }
    const examMatch = p.match(/^\/api\/exams\/(\d+)(\/(status|csv))?$/);
    if (examMatch) {
      if (!isTeacher(req) && !(examMatch[3] === 'csv' && url.searchParams.get('token') && db.prepare('SELECT token FROM sessions WHERE token=? AND expires>?').get(url.searchParams.get('token'), Date.now())))
        return send(res, 401, { error: 'Bukan guru' });
      const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(Number(examMatch[1]));
      if (!exam) return send(res, 404, { error: 'Ujian tidak ditemukan' });
      if (req.method === 'DELETE') { db.prepare('DELETE FROM attempts WHERE exam_id=?').run(exam.id); db.prepare('DELETE FROM exams WHERE id=?').run(exam.id); return send(res, 200, { ok: true }); }
      if (examMatch[3] === 'status' && req.method === 'POST') { db.prepare('UPDATE exams SET status=? WHERE id=?').run(body.status === 'open' ? 'open' : 'closed', exam.id); return send(res, 200, { ok: true }); }
      if (examMatch[3] === 'csv') {
        const atts = db.prepare('SELECT * FROM attempts WHERE exam_id=? ORDER BY name').all(exam.id);
        const csv = 'Nama,Mulai,Selesai,Pelanggaran,Nilai,Nilai Maksimal\n' + atts.map(a => [JSON.stringify(a.name), new Date(a.started_at).toISOString(), a.submitted_at ? new Date(a.submitted_at).toISOString() : '', JSON.parse(a.violations || '[]').length, a.score ?? '', a.max_score ?? ''].join(',')).join('\n');
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename=rekap.csv' }); return res.end(csv);
      }
      const atts = db.prepare('SELECT * FROM attempts WHERE exam_id=? ORDER BY started_at DESC').all(exam.id)
        .map(a => ({ ...a, answers: JSON.parse(a.answers || '{}'), violations: JSON.parse(a.violations || '[]'), essay_scores: JSON.parse(a.essay_scores || '{}') }));
      return send(res, 200, { ...exam, questions: JSON.parse(exam.questions), attempts: atts });
    }
    if (p === '/api/grade-essay' && req.method === 'POST') {
      if (!isTeacher(req)) return send(res, 401, { error: 'Bukan guru' });
      const att = db.prepare('SELECT * FROM attempts WHERE id=?').get(body.attemptId);
      if (!att) return send(res, 404, { error: 'Peserta tidak ditemukan' });
      const essay = JSON.parse(att.essay_scores || '{}'); Object.assign(essay, body.scores || {});
      db.prepare('UPDATE attempts SET essay_scores=? WHERE id=?').run(JSON.stringify(essay), att.id);
      const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(att.exam_id);
      const { score, max } = gradeAttempt({ ...att, essay_scores: JSON.stringify(essay) }, exam);
      db.prepare('UPDATE attempts SET score=?, max_score=? WHERE id=?').run(score, max, att.id);
      return send(res, 200, { ok: true, score, max });
    }
    if (p === '/api/lookup' && req.method === 'POST') {
      const exam = db.prepare('SELECT * FROM exams WHERE code=?').get(String(body.code || '').toUpperCase());
      if (!exam) return send(res, 404, { error: 'Kode tidak ditemukan' });
      return send(res, 200, { title: exam.title, subject: exam.subject, durationMin: exam.duration_min, maxViolations: exam.max_violations, status: exam.status, requireCamera: !!exam.require_camera, total: JSON.parse(exam.questions).length });
    }
    if (p === '/api/join' && req.method === 'POST') {
      const exam = db.prepare('SELECT * FROM exams WHERE code=?').get(String(body.code || '').toUpperCase());
      if (!exam) return send(res, 404, { error: 'Kode tidak ditemukan' });
      if (exam.status !== 'open') return send(res, 403, { error: 'Ujian belum dibuka / sudah ditutup' });
      if (!body.name) return send(res, 400, { error: 'Nama wajib diisi' });
      const qs = JSON.parse(exam.questions);
      let idx = qs.map((_, i) => i); if (exam.shuffle_q) idx = shuffle(idx);
      const order = idx.map(qi => { let opts = qs[qi].options.map((_, i) => i); if (exam.shuffle_o) opts = shuffle(opts); return { qi, opts }; });
      const t = token(); const now = Date.now();
      db.prepare('INSERT INTO attempts(exam_id,token,name,order_json,answers,violations,started_at,deadline,essay_scores) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(exam.id, t, body.name, JSON.stringify(order), '{}', '[]', now, now + exam.duration_min * 60e3, '{}');
      return send(res, 200, { token: t, title: exam.title, deadline: now + exam.duration_min * 60e3, maxViolations: exam.max_violations, requireCamera: !!exam.require_camera, showScore: !!exam.show_score, questions: publicQuestions(exam, order) });
    }
    const attMatch = p.match(/^\/api\/attempt\/([a-f0-9]+)(\/(answer|violation|submit))?$/);
    if (attMatch) {
      let att = db.prepare('SELECT * FROM attempts WHERE token=?').get(attMatch[1]);
      if (!att) return send(res, 404, { error: 'Sesi tidak ditemukan' });
      const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(att.exam_id);
      if (!att.submitted_at && Date.now() > att.deadline) att = submitAttempt(att);
      if (req.method === 'GET') {
        return send(res, 200, { title: exam.title, name: att.name, deadline: att.deadline, submitted: !!att.submitted_at, score: exam.show_score ? att.score : null, maxScore: att.max_score, violations: JSON.parse(att.violations || '[]').length, maxViolations: exam.max_violations, showScore: !!exam.show_score, answers: JSON.parse(att.answers || '{}'), questions: publicQuestions(exam, JSON.parse(att.order_json)) });
      }
      if (att.submitted_at) return send(res, 403, { error: 'Ujian sudah dikumpulkan', submitted: true, score: exam.show_score ? att.score : null, maxScore: att.max_score });
      if (attMatch[3] === 'answer') {
        const answers = JSON.parse(att.answers || '{}'); answers[body.qi] = body.value;
        db.prepare('UPDATE attempts SET answers=? WHERE id=?').run(JSON.stringify(answers), att.id);
        return send(res, 200, { ok: true });
      }
      if (attMatch[3] === 'violation') {
        const v = JSON.parse(att.violations || '[]'); v.push({ type: body.type || 'pelanggaran', at: Date.now() });
        db.prepare('UPDATE attempts SET violations=? WHERE id=?').run(JSON.stringify(v), att.id);
        if (v.length > exam.max_violations) { const done = submitAttempt({ ...att, violations: JSON.stringify(v) }); return send(res, 200, { violations: v.length, autoSubmitted: true, score: exam.show_score ? done.score : null, maxScore: done.max_score }); }
        return send(res, 200, { violations: v.length, autoSubmitted: false });
      }
      if (attMatch[3] === 'submit') { const done = submitAttempt(att); return send(res, 200, { ok: true, score: exam.show_score ? done.score : null, maxScore: done.max_score }); }
    }
    return send(res, 404, { error: 'Tidak ditemukan' });
  } catch (e) { console.error(e); return send(res, 500, { error: 'Kesalahan server' }); }
});
if (require.main === module) server.listen(PORT, () => console.log('Aplikasi Ujian jalan di http://localhost:' + PORT));
module.exports = server;
