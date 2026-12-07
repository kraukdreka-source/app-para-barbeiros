// App para Barbeiros — servidor único (Node.js puro, sem dependências).
// Banco: SQLite embutido do Node (node:sqlite). Serve o frontend estático
// em public/ e a API REST em /api.
// Para rodar:  node server.js        (porta: env PORT, padrão 3000)
// Variáveis de ambiente:
//   PORT                    porta do servidor (padrão 3000)
//   DATABASE_PATH           caminho do arquivo SQLite (padrão ./data/app.db)
//   SEED_CARLIN_ACCESS_KEY  chave de acesso da barbearia Carlin, criada no
//                           primeiro boot. Se não for definida, uma chave
//                           aleatória é gerada e impressa no log do servidor.
//                           Guarde-a: é a chave da área do profissional.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'app.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

// ---------- Banco ----------
db.exec(`
CREATE TABLE IF NOT EXISTS barbers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_name TEXT NOT NULL,
  barber_name TEXT NOT NULL,
  instagram TEXT NOT NULL,
  access_key_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id INTEGER NOT NULL REFERENCES barbers(id),
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  duration_min INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
  barber_id INTEGER NOT NULL REFERENCES barbers(id),
  weekday INTEGER NOT NULL, -- 0=domingo .. 6=sábado
  open INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  PRIMARY KEY (barber_id, weekday)
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id INTEGER NOT NULL REFERENCES barbers(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  client_name TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  start_time TEXT NOT NULL,  -- HH:MM
  end_time TEXT NOT NULL,    -- HH:MM
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'confirmada', -- confirmada | cancelada
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS holidays (
  barber_id INTEGER NOT NULL REFERENCES barbers(id),
  date TEXT NOT NULL,        -- YYYY-MM-DD
  open INTEGER NOT NULL DEFAULT 1,
  start_time TEXT NOT NULL DEFAULT '10:00',
  end_time TEXT NOT NULL DEFAULT '14:00',
  PRIMARY KEY (barber_id, date)
);
CREATE TABLE IF NOT EXISTS booking_services (
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  PRIMARY KEY (booking_id, service_id)
);
`);
// Migração: quantidade de clientes por marcação (1 a 4). Bancos antigos não têm a coluna.
try { db.exec('ALTER TABLE bookings ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1'); } catch { /* coluna já existe */ }
// Migração Pix: chave Pix do barbeiro e status de pagamento da marcação.
try { db.exec('ALTER TABLE barbers ADD COLUMN pix_key TEXT'); } catch { /* coluna já existe */ }
try { db.exec("ALTER TABLE bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'sem_pix'"); } catch { /* coluna já existe */ }
// Migração Caixa: conta do patrão (dono da barbearia) e fechamentos de caixa.
// O barbeiro ganha 50% e o patrão 50% de cada corte/serviço.
try { db.exec('ALTER TABLE barbers ADD COLUMN owner_name TEXT'); } catch { /* coluna já existe */ }
try { db.exec('ALTER TABLE barbers ADD COLUMN owner_pix_key TEXT'); } catch { /* coluna já existe */ }
// Migração Caixa: forma de pagamento de cada marcação — pix, dinheiro, débito ou crédito.
try { db.exec('ALTER TABLE bookings ADD COLUMN payment_method TEXT'); } catch { /* coluna já existe */ }
db.exec(`
CREATE TABLE IF NOT EXISTS cash_closings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id INTEGER NOT NULL REFERENCES barbers(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  barber_cents INTEGER NOT NULL,
  owner_cents INTEGER NOT NULL,
  bookings_count INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}
function randomKey() {
  return crypto.randomBytes(4).toString('hex').toUpperCase(); // 8 caracteres
}
function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// Horários padrão: seg–qui 10:00–20:00, sex 09:30–20:00, sáb 08:30–18:00, dom fechado
const DEFAULT_SCHEDULE = [
  { weekday: 0, open: 0, start_time: '00:00', end_time: '00:00' },
  { weekday: 1, open: 1, start_time: '10:00', end_time: '20:00' },
  { weekday: 2, open: 1, start_time: '10:00', end_time: '20:00' },
  { weekday: 3, open: 1, start_time: '10:00', end_time: '20:00' },
  { weekday: 4, open: 1, start_time: '10:00', end_time: '20:00' },
  { weekday: 5, open: 1, start_time: '09:30', end_time: '20:00' },
  { weekday: 6, open: 1, start_time: '08:30', end_time: '18:00' },
];

function seedBarber(shop, barber, instagram, accessKey, services) {
  const ins = db.prepare(
    'INSERT INTO barbers (shop_name, barber_name, instagram, access_key_hash) VALUES (?, ?, ?, ?)'
  );
  const { lastInsertRowid } = ins.run(shop, barber, instagram, hashKey(accessKey));
  const barberId = Number(lastInsertRowid);
  const svc = db.prepare(
    'INSERT INTO services (barber_id, name, price_cents, duration_min) VALUES (?, ?, ?, ?)'
  );
  for (const s of services) svc.run(barberId, s.name, s.price_cents, s.duration_min);
  const sch = db.prepare(
    'INSERT INTO schedules (barber_id, weekday, open, start_time, end_time) VALUES (?, ?, ?, ?, ?)'
  );
  for (const d of DEFAULT_SCHEDULE) sch.run(barberId, d.weekday, d.open, d.start_time, d.end_time);
  return barberId;
}

// Serviços do Carlos — os mesmos vão para o Guilherme, tudo igual.
const SEED_SERVICES = [
  { name: 'Degradê', price_cents: 4500, duration_min: 40 },
  { name: 'Social', price_cents: 4500, duration_min: 20 },
  { name: 'Barba', price_cents: 4000, duration_min: 20 },
  { name: 'Nevou', price_cents: 15000, duration_min: 100 },
  { name: 'Platinado', price_cents: 15000, duration_min: 100 },
  { name: 'Sobrancelha', price_cents: 1500, duration_min: 10 },
  { name: 'Pigmentação', price_cents: 4000, duration_min: 30 },
  { name: 'Limpeza de pele', price_cents: 2000, duration_min: 15 },
];
function seedHolidays(barberId) {
  // Feriados com horário especial 10:00–14:00 (regra do Carlos, 07/12/2026)
  // Exceção: Natal 25/12/2026 não abre — fechado
  const hol = db.prepare('INSERT OR REPLACE INTO holidays (barber_id, date, open, start_time, end_time) VALUES (?, ?, ?, ?, ?)');
  hol.run(barberId, '2026-12-25', 0, '00:00', '00:00'); // Natal — fechado
  hol.run(barberId, '2027-01-01', 1, '10:00', '14:00'); // Ano Novo — feriado 10:00–14:00
}
// Semente: Inspired Barber é a primeira barbearia do app (Carlos, @carlosh_s.g).
// O Guilherme entra com os mesmos serviços, horários e feriados — tudo igual
// ao Carlos — quando a variável SEED_GUILHERME_ACCESS_KEY estiver definida.
if (db.prepare('SELECT COUNT(*) AS n FROM barbers').get().n === 0) {
  const seedKey = process.env.SEED_CARLIN_ACCESS_KEY || randomKey();
  const id = seedBarber('Inspired Barber', 'Carlos', 'carlosh_s.g', seedKey, SEED_SERVICES);
  seedHolidays(id);
  console.log(`[seed] Inspired Barber criada (id=${id}).`);
  if (process.env.SEED_GUILHERME_ACCESS_KEY) {
    const gid = seedBarber('Inspired Barber', 'Guilherme Fioravante', 'guilherme_fiorat', process.env.SEED_GUILHERME_ACCESS_KEY, SEED_SERVICES);
    seedHolidays(gid);
    console.log(`[seed] Guilherme criado (id=${gid}).`);
  }
  console.log('[seed] Chave de acesso da Carlin (área do profissional): ' + seedKey);
  console.log('[seed] Para fixar a chave, defina a variável SEED_CARLIN_ACCESS_KEY antes do primeiro boot.');
}

// ---------- Utilidades ----------
function toMin(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
function toTime(min) {
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
}
// ---------- Pix (código copia e cola, padrão BR Code / EMV) ----------
// Gera o código Pix copia e cola a partir da chave, nome, cidade, valor e txid.
// Sem dependência externa: CRC16-CCITT (0xFFFF, polinômio 0x1021).
function pixCrc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
function pixField(id, value) {
  return id + String(value.length).padStart(2, '0') + value;
}
function pixNoAccents(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 25) || 'Barbearia';
}
function pixPayload(key, name, city, amountCents, txid) {
  const amount = (amountCents / 100).toFixed(2);
  const gui = pixField('00', 'br.gov.bcb.pix') + pixField('01', String(key).trim());
  let p = '';
  p += pixField('00', '01');
  p += pixField('26', gui);
  p += pixField('52', '0000');
  p += pixField('53', '986');
  p += pixField('54', amount);
  p += pixField('58', 'BR');
  p += pixField('59', pixNoAccents(name));
  p += pixField('60', pixNoAccents(city).slice(0, 15));
  p += pixField('62', pixField('05', String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'));
  p += '6304';
  return p + pixCrc16(p);
}
function todayStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
function weekdayOf(dateStr) {
  return new Date(dateStr + 'T12:00:00').getDay();
}
function publicBarber(row) {
  return {
    id: row.id,
    shop_name: row.shop_name,
    barber_name: row.barber_name,
    instagram: row.instagram,
  };
}
function getServices(barberId) {
  return db.prepare('SELECT id, name, price_cents, duration_min FROM services WHERE barber_id = ? ORDER BY id').all(barberId);
}
function getSchedule(barberId) {
  return db.prepare('SELECT weekday, open, start_time, end_time FROM schedules WHERE barber_id = ? ORDER BY weekday').all(barberId);
}
function getHoliday(barberId, dateStr) {
  return db.prepare('SELECT date, open, start_time, end_time FROM holidays WHERE barber_id = ? AND date = ?').get(barberId, dateStr) || null;
}
function getHolidays(barberId) {
  return db.prepare('SELECT date, open, start_time, end_time FROM holidays WHERE barber_id = ? ORDER BY date').all(barberId);
}
function getBookingServices(bookingId) {
  const rows = db.prepare(
    `SELECT s.id, s.name, s.price_cents, s.duration_min FROM booking_services bs
     JOIN services s ON s.id = bs.service_id WHERE bs.booking_id = ? ORDER BY s.id`
  ).all(bookingId);
  return rows;
}
function bookingServiceNames(bookingId, fallbackName) {
  const svcs = getBookingServices(bookingId);
  if (!svcs.length) return fallbackName || '';
  return svcs.map((s) => s.name).join(' + ');
}
function bookingPriceCents(b) {
  const svcs = getBookingServices(b.id);
  const unit = svcs.length ? svcs.reduce((a, s) => a + s.price_cents, 0) : (b.price_cents || 0);
  return unit * (b.quantity || 1);
}
// Caixa: soma só marcações confirmadas (canceladas não entram) no período,
// com o rateio 50% barbeiro / 50% patrão.
function cashSummary(barberId, from, to) {
  const rows = db
    .prepare(
      `SELECT bk.*, s.name AS service_name, s.price_cents FROM bookings bk
       JOIN services s ON s.id = bk.service_id
       WHERE bk.barber_id = ? AND bk.date >= ? AND bk.date <= ? AND bk.status = 'confirmada'
       ORDER BY bk.date, bk.start_time`
    )
    .all(barberId, from, to);
  let total = 0;
  let received = 0;
  const byService = {};
  const byPayment = {};
  const byMethod = { pix: 0, dinheiro: 0, debito: 0, credito: 0 };
  const bookings = rows.map((b) => {
    const price = bookingPriceCents(b);
    total += price;
    const paid = b.payment_status === 'pago';
    if (paid) received += price;
    const name = bookingServiceNames(b.id, b.service_name);
    byService[name] = byService[name] || { count: 0, total_cents: 0 };
    byService[name].count += b.quantity || 1;
    byService[name].total_cents += price;
    byPayment[b.payment_status || 'sem_pix'] = (byPayment[b.payment_status || 'sem_pix'] || 0) + price;
    const method = b.payment_method || (b.payment_status === 'aguardando_pix' ? 'pix' : null);
    if (method && byMethod[method] !== undefined) byMethod[method] += price;
    return { id: b.id, client_name: b.client_name, date: b.date, start_time: b.start_time, end_time: b.end_time, code: b.code, quantity: b.quantity || 1, payment_status: b.payment_status || 'sem_pix', payment_method: method, service_name: name, price_cents: price };
  });
  const barberCents = Math.round(total / 2);
  return { from, to, total_cents: total, received_cents: received, pending_cents: total - received, barber_cents: barberCents, owner_cents: total - barberCents, bookings_count: rows.length, cuts_count: bookings.reduce((a, b) => a + (b.quantity || 1), 0), by_service: byService, by_payment: byPayment, by_method: byMethod, bookings };
}
function freeSlots(barberId, service, dateStr) {
  // Feriado tem prioridade sobre o horário da semana: 10:00–14:00 por padrão
  const hol = getHoliday(barberId, dateStr);
  let open, close;
  if (hol) {
    if (!hol.open) return [];
    open = toMin(hol.start_time);
    close = toMin(hol.end_time);
  } else {
    const day = getSchedule(barberId).find((d) => d.weekday === weekdayOf(dateStr));
    if (!day || !day.open) return [];
    open = toMin(day.start_time);
    close = toMin(day.end_time);
  }
  const dur = service.duration_min;
  const taken = db
    .prepare("SELECT start_time, end_time FROM bookings WHERE barber_id = ? AND date = ? AND status = 'confirmada'")
    .all(barberId, dateStr)
    .map((b) => [toMin(b.start_time), toMin(b.end_time)]);
  const slots = [];
  for (let s = open; s + dur <= close; s += 30) {
    const e = s + dur;
    const clash = taken.some(([ts, te]) => s < te && ts < e);
    if (!clash) slots.push(toTime(s));
  }
  return slots;
}
function requireKey(req, barberId) {
  const key = req.headers['x-access-key'];
  if (!key) return false;
  const row = db.prepare('SELECT access_key_hash FROM barbers WHERE id = ?').get(barberId);
  return !!row && row.access_key_hash === hashKey(key);
}

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // ----- API -----
    if (p.startsWith('/api/')) {
      const body = req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE' ? await readBody(req) : {};

      // Listar barbearias (diretório público)
      if (req.method === 'GET' && p === '/api/barbers') {
        const rows = db.prepare('SELECT id, shop_name, barber_name, instagram FROM barbers ORDER BY shop_name').all();
        const list = rows.map((b) => ({ ...publicBarber(b), services: getServices(b.id), schedule: getSchedule(b.id) }));
        return sendJson(res, 200, { ok: true, barbers: list });
      }

      // Perfil público de uma barbearia
      let m = p.match(/^\/api\/barbers\/(\d+)$/);
      if (req.method === 'GET' && m) {
        const row = db.prepare('SELECT id, shop_name, barber_name, instagram, pix_key FROM barbers WHERE id = ?').get(m[1]);
        if (!row) return sendJson(res, 404, { ok: false, error: 'Barbearia não encontrada.' });
        return sendJson(res, 200, { ok: true, barber: { ...publicBarber(row), has_pix: !!row.pix_key, services: getServices(row.id), schedule: getSchedule(row.id), holidays: getHolidays(row.id) } });
      }

      // Cadastrar barbearia
      if (req.method === 'POST' && p === '/api/barbers') {
        const { shop_name, barber_name, instagram, access_key } = body;
        if (!shop_name || !barber_name || !instagram || !access_key || String(access_key).length < 4) {
          return sendJson(res, 400, { ok: false, error: 'Preencha nome da barbearia, nome do barbeiro, Instagram e uma chave de acesso com pelo menos 4 caracteres.' });
        }
        const cleanIg = String(instagram).replace(/^@/, '').trim();
        const id = seedBarber(String(shop_name).trim(), String(barber_name).trim(), cleanIg, String(access_key), []);
        return sendJson(res, 201, { ok: true, barber_id: id });
      }

      // Login do barbeiro (área do profissional)
      m = p.match(/^\/api\/barbers\/(\d+)\/login$/);
      if (req.method === 'POST' && m) {
        if (!requireKey(req, m[1]) && !(body.access_key && hashKey(body.access_key) === (db.prepare('SELECT access_key_hash FROM barbers WHERE id = ?').get(m[1]) || {}).access_key_hash)) {
          return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        }
        const row = db.prepare('SELECT id, shop_name, barber_name, instagram, pix_key, owner_name, owner_pix_key FROM barbers WHERE id = ?').get(m[1]);
        return sendJson(res, 200, { ok: true, barber: { ...publicBarber(row), pix_key: row.pix_key || '', owner_name: row.owner_name || '', owner_pix_key: row.owner_pix_key || '', services: getServices(row.id), schedule: getSchedule(row.id), holidays: getHolidays(row.id) } });
      }

      // Horários livres de um serviço num dia — aceita 1 ou vários serviços
      // (service_id=1 ou service_ids=1,3,6). A duração total é a soma dos serviços.
      // quantity = quantos clientes (ex.: casal, 2 cortes): tempo e preço multiplicam.
      m = p.match(/^\/api\/barbers\/(\d+)\/availability$/);
      if (req.method === 'GET' && m) {
        const dateStr = url.searchParams.get('date');
        const quantity = Math.min(4, Math.max(1, Number(url.searchParams.get('quantity')) || 1));
        const idsParam = url.searchParams.get('service_ids');
        const ids = idsParam
          ? idsParam.split(',').map((x) => Number(x)).filter((n) => Number.isFinite(n))
          : [Number(url.searchParams.get('service_id'))];
        if (!ids.length) return sendJson(res, 404, { ok: false, error: 'Serviço não encontrado.' });
        const placeholders = ids.map(() => '?').join(',');
        const services = db.prepare(`SELECT * FROM services WHERE id IN (${placeholders}) AND barber_id = ?`).all(...ids, m[1]);
        if (!services.length || services.length !== ids.length) return sendJson(res, 404, { ok: false, error: 'Serviço não encontrado.' });
        const totalDuration = services.reduce((a, s) => a + s.duration_min, 0) * quantity;
        const totalPrice = services.reduce((a, s) => a + s.price_cents, 0) * quantity;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return sendJson(res, 400, { ok: false, error: 'Data inválida.' });
        if (dateStr < todayStr(0) || dateStr > todayStr(30)) return sendJson(res, 400, { ok: false, error: 'Escolha um dia entre hoje e 30 dias à frente.' });
        return sendJson(res, 200, { ok: true, slots: freeSlots(Number(m[1]), { duration_min: totalDuration }, dateStr), total_duration_min: totalDuration, total_price_cents: totalPrice, quantity, services });
      }

      // Criar marcação — aceita 1 serviço (service_id) ou vários (service_ids: [1,3,6])
      // quantity = quantos clientes (ex.: casal, 2 cortes): tempo e preço multiplicam.
      if (req.method === 'POST' && p === '/api/bookings') {
        const { barber_id, service_id, service_ids, date, start_time, client_name } = body;
        // Forma de pagamento escolhida pelo cliente na hora de marcar:
        // pix, dinheiro, débito ou crédito. Fica gravada na marcação e o
        // caixa soma por forma de pagamento sem depender do barbeiro lembrar.
        const payMethod = ['pix', 'dinheiro', 'debito', 'credito'].includes(body.payment_method) ? body.payment_method : null;
        const quantity = Math.min(4, Math.max(1, Number(body.quantity) || 1));
        const ids = Array.isArray(service_ids) && service_ids.length
          ? service_ids.map((x) => Number(x)).filter((n) => Number.isFinite(n))
          : [Number(service_id)];
        if (!ids.length) return sendJson(res, 404, { ok: false, error: 'Serviço não encontrado.' });
        const placeholders = ids.map(() => '?').join(',');
        const services = db.prepare(`SELECT * FROM services WHERE id IN (${placeholders}) AND barber_id = ?`).all(...ids, barber_id);
        if (!services.length || services.length !== ids.length) return sendJson(res, 404, { ok: false, error: 'Serviço não encontrado.' });
        // Mantém a ordem escolhida pelo cliente
        const ordered = ids.map((id) => services.find((s) => s.id === id));
        const totalDuration = ordered.reduce((a, s) => a + s.duration_min, 0) * quantity;
        const totalPrice = ordered.reduce((a, s) => a + s.price_cents, 0) * quantity;
        const serviceNames = ordered.map((s) => s.name).join(' + ');
        if (!client_name || !String(client_name).trim()) return sendJson(res, 400, { ok: false, error: 'Informe o nome do cliente.' });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date < todayStr(0) || date > todayStr(30)) {
          return sendJson(res, 400, { ok: false, error: 'Escolha um dia entre hoje e 30 dias à frente.' });
        }
        const slots = freeSlots(Number(barber_id), { duration_min: totalDuration }, date);
        if (!slots.includes(start_time)) return sendJson(res, 409, { ok: false, error: 'Esse horário não está mais livre. Escolha outro.' });
        const endTime = toTime(toMin(start_time) + totalDuration);
        let code = genCode();
        let bookingId = null;
        const barberRow = db.prepare('SELECT instagram, shop_name, pix_key FROM barbers WHERE id = ?').get(barber_id);
        // Pix: fica aguardando e mostra o QR. Dinheiro/débito/crédito: o cliente
        // paga na barbearia e o barbeiro dá baixa em "Recebido" na agenda.
        const paymentStatus = (payMethod === 'pix' || !payMethod) && barberRow && barberRow.pix_key ? 'aguardando_pix' : 'sem_pix';
        for (let i = 0; i < 5; i++) {
          try {
            const r = db.prepare(
              'INSERT INTO bookings (barber_id, service_id, client_name, date, start_time, end_time, code, quantity, payment_status, payment_method) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(barber_id, ordered[0].id, String(client_name).trim(), date, start_time, endTime, code, quantity, paymentStatus, payMethod);
            bookingId = Number(r.lastInsertRowid);
            break;
          } catch (e) {
            code = genCode();
          }
        }
        if (!bookingId) return sendJson(res, 500, { ok: false, error: 'Não consegui criar a marcação. Tente de novo.' });
        const linkStmt = db.prepare('INSERT INTO booking_services (booking_id, service_id) VALUES (?, ?)');
        for (const s of ordered) linkStmt.run(bookingId, s.id);
        const barber = barberRow;
        // Pix simples: se o cliente escolheu Pix (ou não escolheu nada) e o
        // barbeiro cadastrou chave Pix, gera o código copia e cola.
        // O barbeiro confirma o pagamento na mão, vendo o dinheiro cair no banco.
        let pix = null;
        if (barber && barber.pix_key && (!payMethod || payMethod === 'pix')) {
          pix = {
            key: barber.pix_key,
            amount_cents: totalPrice,
            copy_paste: pixPayload(barber.pix_key, barber.shop_name, 'Maringa', totalPrice, code),
          };
        }
        return sendJson(res, 201, {
          ok: true,
          booking: { code, date, start_time, end_time: endTime, client_name: String(client_name).trim(), service: serviceNames, services: ordered, total_duration_min: totalDuration, total_price_cents: totalPrice, quantity, payment_status: paymentStatus, payment_method: payMethod },
          barber: { instagram: barber.instagram, shop_name: barber.shop_name },
          pix,
        });
      }

      // Buscar marcação pelo código
      m = p.match(/^\/api\/bookings\/([A-Z0-9]+)$/);
      if (req.method === 'GET' && m) {
        const b = db
          .prepare(
            `SELECT bk.*, s.name AS service_name, s.price_cents, br.shop_name, br.barber_name, br.instagram
             FROM bookings bk JOIN services s ON s.id = bk.service_id
             JOIN barbers br ON br.id = bk.barber_id WHERE bk.code = ?`
          )
          .get(m[1].toUpperCase());
        if (!b) return sendJson(res, 404, { ok: false, error: 'Nenhuma marcação encontrada com esse código.' });
        const svcs = getBookingServices(b.id);
        if (svcs.length) {
          b.services = svcs;
          b.service_name = svcs.map((s) => s.name).join(' + ');
          b.price_cents = svcs.reduce((a, s) => a + s.price_cents, 0) * (b.quantity || 1);
        }
        return sendJson(res, 200, { ok: true, booking: b });
      }

      // Cancelar marcação pelo código
      if (req.method === 'DELETE' && m) {
        const r = db.prepare("UPDATE bookings SET status = 'cancelada' WHERE code = ? AND status = 'confirmada'").run(m[1].toUpperCase());
        if (r.changes === 0) return sendJson(res, 404, { ok: false, error: 'Marcação não encontrada ou já cancelada.' });
        return sendJson(res, 200, { ok: true });
      }

      // ----- Caixa (precisa da chave no header X-Access-Key) -----
      // Uma caixinha por profissional: soma todos os cortes/serviços do período,
      // por forma de pagamento (Pix, dinheiro, débito, crédito), com o rateio
      // 50% barbeiro / 50% patrão. Canceladas não entram.
      m = p.match(/^\/api\/barbers\/(\d+)\/cash(\/closings|\/close)?$/);
      if (m) {
        const barberId = Number(m[1]);
        if (!requireKey(req, barberId)) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        if (req.method === 'GET' && !m[2]) {
          const from = url.searchParams.get('from') || todayStr(-7);
          const to = url.searchParams.get('to') || todayStr(0);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return sendJson(res, 400, { ok: false, error: 'Datas inválidas. Use AAAA-MM-DD.' });
          return sendJson(res, 200, { ok: true, cash: cashSummary(barberId, from, to) });
        }
        if (req.method === 'GET' && m[2] === '/closings') {
          const rows = db.prepare('SELECT * FROM cash_closings WHERE barber_id = ? ORDER BY created_at DESC LIMIT 20').all(barberId);
          return sendJson(res, 200, { ok: true, closings: rows });
        }
        if (req.method === 'POST' && m[2] === '/close') {
          const { period_start, period_end } = body;
          if (!period_start || !period_end) return sendJson(res, 400, { ok: false, error: 'Informe o período do fechamento.' });
          const s = cashSummary(barberId, period_start, period_end);
          const r = db.prepare('INSERT INTO cash_closings (barber_id, period_start, period_end, total_cents, barber_cents, owner_cents, bookings_count) VALUES (?, ?, ?, ?, ?, ?, ?)').run(barberId, period_start, period_end, s.total_cents, s.barber_cents, s.owner_cents, s.bookings_count);
          return sendJson(res, 201, { ok: true, closing: { id: Number(r.lastInsertRowid), barber_id: barberId, period_start, period_end, total_cents: s.total_cents, barber_cents: s.barber_cents, owner_cents: s.owner_cents, bookings_count: s.bookings_count, by_method: s.by_method, received_cents: s.received_cents, pending_cents: s.pending_cents } });
        }
        return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
      }

      // ----- Área do profissional (precisa da chave no header X-Access-Key) -----
      const proMatch = p.match(/^\/api\/barbers\/(\d+)\/(agenda|services|schedule|profile|change-key|holidays)$/);
      if (proMatch) {
        const barberId = Number(proMatch[1]);
        const action = proMatch[2];
        if (!requireKey(req, barberId)) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });

        if (req.method === 'GET' && action === 'holidays') {
          return sendJson(res, 200, { ok: true, holidays: getHolidays(barberId) });
        }
        if (req.method === 'POST' && action === 'holidays') {
          const { date, start_time, end_time, open } = body;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return sendJson(res, 400, { ok: false, error: 'Data inválida. Use AAAA-MM-DD.' });
          // Padrão do Carlos para feriado: abre 10:00, fecha 14:00
          const st = start_time || '10:00';
          const et = end_time || '14:00';
          db.prepare('INSERT OR REPLACE INTO holidays (barber_id, date, open, start_time, end_time) VALUES (?, ?, ?, ?, ?)').run(barberId, date, open === 0 ? 0 : 1, st, et);
          return sendJson(res, 201, { ok: true, holiday: { date, open: open === 0 ? 0 : 1, start_time: st, end_time: et } });
        }
        if (req.method === 'DELETE' && action === 'holidays') {
          const { date } = body;
          if (!date) return sendJson(res, 400, { ok: false, error: 'Informe a data.' });
          db.prepare('DELETE FROM holidays WHERE barber_id = ? AND date = ?').run(barberId, date);
          return sendJson(res, 200, { ok: true });
        }

        if (req.method === 'GET' && action === 'agenda') {
          const from = url.searchParams.get('from') || todayStr(0);
          const rows = db
            .prepare(
              `SELECT bk.*, s.name AS service_name FROM bookings bk
               JOIN services s ON s.id = bk.service_id
               WHERE bk.barber_id = ? AND bk.date >= ? ORDER BY bk.date, bk.start_time`
            )
            .all(barberId, from);
          for (const r of rows) r.service_name = bookingServiceNames(r.id, r.service_name);
          return sendJson(res, 200, { ok: true, bookings: rows });
        }
        if (req.method === 'POST' && action === 'services') {
          const { name, price_cents, duration_min } = body;
          if (!name || !(price_cents >= 0) || !(duration_min >= 5)) return sendJson(res, 400, { ok: false, error: 'Informe nome, preço e duração do serviço.' });
          const r = db.prepare('INSERT INTO services (barber_id, name, price_cents, duration_min) VALUES (?, ?, ?, ?)').run(barberId, name, price_cents, duration_min);
          return sendJson(res, 201, { ok: true, service_id: Number(r.lastInsertRowid) });
        }
        if (req.method === 'PUT' && action === 'schedule') {
          const days = body.days;
          if (!Array.isArray(days) || days.length !== 7) return sendJson(res, 400, { ok: false, error: 'Envie os 7 dias da semana.' });
          const upd = db.prepare('UPDATE schedules SET open = ?, start_time = ?, end_time = ? WHERE barber_id = ? AND weekday = ?');
          for (const d of days) upd.run(d.open ? 1 : 0, d.start_time, d.end_time, barberId, d.weekday);
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'PUT' && action === 'profile') {
          const { shop_name, barber_name, instagram, pix_key, owner_name, owner_pix_key } = body;
          db.prepare('UPDATE barbers SET shop_name = ?, barber_name = ?, instagram = ?, pix_key = ?, owner_name = ?, owner_pix_key = ? WHERE id = ?').run(
            shop_name, barber_name, String(instagram || '').replace(/^@/, ''), pix_key ? String(pix_key).trim() : null,
            owner_name ? String(owner_name).trim() : null, owner_pix_key ? String(owner_pix_key).trim() : null, barberId
          );
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'POST' && action === 'change-key') {
          const { new_access_key } = body;
          if (!new_access_key || String(new_access_key).length < 4) return sendJson(res, 400, { ok: false, error: 'A nova chave precisa ter pelo menos 4 caracteres.' });
          db.prepare('UPDATE barbers SET access_key_hash = ? WHERE id = ?').run(hashKey(new_access_key), barberId);
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
      }

      // Excluir um feriado pela data: DELETE /api/barbers/:id/holidays/:date
      m = p.match(/^\/api\/barbers\/(\d+)\/holidays\/(\d{4}-\d{2}-\d{2})$/);
      if (req.method === 'DELETE' && m) {
        if (!requireKey(req, m[1])) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        db.prepare('DELETE FROM holidays WHERE barber_id = ? AND date = ?').run(m[1], m[2]);
        // Também limpa da tabela se a barbearia for excluída futuramente — mantido simples aqui
        return sendJson(res, 200, { ok: true });
      }

      // Serviços: editar / excluir (área do profissional)
      m = p.match(/^\/api\/services\/(\d+)$/);
      if (m) {
        const svc = db.prepare('SELECT * FROM services WHERE id = ?').get(m[1]);
        if (!svc) return sendJson(res, 404, { ok: false, error: 'Serviço não encontrado.' });
        if (!requireKey(req, svc.barber_id)) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        if (req.method === 'PUT') {
          const { name, price_cents, duration_min } = body;
          db.prepare('UPDATE services SET name = ?, price_cents = ?, duration_min = ? WHERE id = ?').run(name, price_cents, duration_min, m[1]);
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM services WHERE id = ?').run(m[1]);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Cancelar marcação pela agenda do barbeiro
      m = p.match(/^\/api\/barbers\/(\d+)\/bookings\/(\d+)\/cancel$/);
      if (req.method === 'POST' && m) {
        if (!requireKey(req, m[1])) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        db.prepare("UPDATE bookings SET status = 'cancelada' WHERE id = ? AND barber_id = ?").run(m[2], m[1]);
        return sendJson(res, 200, { ok: true });
      }

      // Confirmar pagamento Pix na mão: o barbeiro viu o dinheiro cair no banco
      // e marca a reserva como paga na área do profissional.
      m = p.match(/^\/api\/barbers\/(\d+)\/bookings\/(\d+)\/pay$/);
      if (req.method === 'POST' && m) {
        if (!requireKey(req, m[1])) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        const method = ['pix', 'dinheiro', 'debito', 'credito'].includes(body.payment_method) ? body.payment_method : null;
        if (method) db.prepare("UPDATE bookings SET payment_status = 'pago', payment_method = ? WHERE id = ? AND barber_id = ? AND status = 'confirmada'").run(method, m[2], m[1]);
        else db.prepare("UPDATE bookings SET payment_status = 'pago' WHERE id = ? AND barber_id = ? AND status = 'confirmada'").run(m[2], m[1]);
        return sendJson(res, 200, { ok: true });
      }

      // Registrar a forma de pagamento sem dar baixa: o cliente pagou em dinheiro,
      // débito ou crédito na hora, ou vai pagar no Pix.
      m = p.match(/^\/api\/barbers\/(\d+)\/bookings\/(\d+)\/payment-method$/);
      if (req.method === 'POST' && m) {
        if (!requireKey(req, m[1])) return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        if (!['pix', 'dinheiro', 'debito', 'credito'].includes(body.payment_method)) return sendJson(res, 400, { ok: false, error: 'Forma de pagamento inválida.' });
        db.prepare("UPDATE bookings SET payment_method = ? WHERE id = ? AND barber_id = ? AND status = 'confirmada'").run(body.payment_method, m[2], m[1]);
        return sendJson(res, 200, { ok: true });
      }

      // Excluir uma barbearia (só o dono da Carlin, barbeiro id 1, pode excluir outras)
      m = p.match(/^\/api\/barbers\/(\d+)$/);
      if (req.method === 'DELETE' && m) {
        const targetId = Number(m[1]);
        if (targetId === 1) return sendJson(res, 403, { ok: false, error: 'A Inspired Barber não pode ser excluída.' });
        const owner = db.prepare('SELECT access_key_hash FROM barbers WHERE id = 1').get();
        if (!owner || !req.headers['x-access-key'] || hashKey(req.headers['x-access-key']) !== owner.access_key_hash) {
          return sendJson(res, 401, { ok: false, error: 'Chave de acesso incorreta.' });
        }
        const target = db.prepare('SELECT id FROM barbers WHERE id = ?').get(targetId);
        if (!target) return sendJson(res, 404, { ok: false, error: 'Barbearia não encontrada.' });
        db.prepare('DELETE FROM booking_services WHERE booking_id IN (SELECT id FROM bookings WHERE barber_id = ?)').run(targetId);
        db.prepare('DELETE FROM bookings WHERE barber_id = ?').run(targetId);
        db.prepare('DELETE FROM services WHERE barber_id = ?').run(targetId);
        db.prepare('DELETE FROM schedules WHERE barber_id = ?').run(targetId);
        db.prepare('DELETE FROM holidays WHERE barber_id = ?').run(targetId);
        db.prepare('DELETE FROM barbers WHERE id = ?').run(targetId);
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { ok: false, error: 'Rota da API não encontrada.' });
    }

    // ----- Arquivos estáticos -----
    let filePath = p === '/' ? '/index.html' : p;
    filePath = path.normalize(path.join(PUBLIC_DIR, filePath));
    if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { ok: false, error: 'Acesso negado.' });
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Erro interno do servidor.' });
  }
});

server.listen(PORT, () => {
  console.log(`App para Barbeiros rodando em http://localhost:${PORT}`);
});
