// Ma'lumotlar bazasi: DATABASE_URL berilsa — PostgreSQL (Neon va h.k.), aks holda — lokal SQLite fayl.
// Barcha so'rovlar `?` placeholder bilan yoziladi; Postgres uchun $1, $2... ga aylantiriladi.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DATABASE_URL } from './config.js';

const NOW_PG = `to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')`;

function schema(pg) {
  const id = pg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const now = pg ? NOW_PG : `datetime('now')`;
  const real = pg ? 'DOUBLE PRECISION' : 'REAL';
  const big = pg ? 'BIGINT' : 'INTEGER';
  const blob = pg ? 'BYTEA' : 'BLOB';
  return [
    `CREATE TABLE IF NOT EXISTS users (
      id ${big} PRIMARY KEY,
      first_name TEXT, last_name TEXT, username TEXT, language_code TEXT,
      full_name TEXT, phone TEXT,
      type TEXT NOT NULL DEFAULT 'personal',
      business_id TEXT, business_name TEXT,
      registered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (${now}))`,
    `CREATE TABLE IF NOT EXISTS places (
      id ${id},
      owner_id ${big} REFERENCES users(id) ON DELETE SET NULL,
      category TEXT NOT NULL, name TEXT NOT NULL,
      description TEXT DEFAULT '', address TEXT DEFAULT '',
      lat ${real}, lng ${real},
      phone TEXT DEFAULT '',
      open_time TEXT DEFAULT '09:00', close_time TEXT DEFAULT '18:00',
      is_24h INTEGER NOT NULL DEFAULT 0,
      price TEXT DEFAULT '',
      parking INTEGER NOT NULL DEFAULT 0,
      free_seats INTEGER,
      extra TEXT DEFAULT '',
      images TEXT NOT NULL DEFAULT '[]',
      bookable INTEGER NOT NULL DEFAULT 1,
      featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (${now}))`,
    `CREATE TABLE IF NOT EXISTS reviews (
      id ${id},
      place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
      user_id ${big} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      text TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (${now}))`,
    `CREATE TABLE IF NOT EXISTS favorites (
      user_id ${big} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (${now}),
      PRIMARY KEY (user_id, place_id))`,
    `CREATE TABLE IF NOT EXISTS bookings (
      id ${id},
      place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
      user_id ${big} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL, time TEXT NOT NULL,
      people INTEGER NOT NULL DEFAULT 1,
      phone TEXT DEFAULT '', note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (${now}))`,
    `CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      data ${blob} NOT NULL,
      created_at TEXT NOT NULL DEFAULT (${now}))`,
    `CREATE INDEX IF NOT EXISTS idx_places_cat ON places(category)`,
    `CREATE INDEX IF NOT EXISTS idx_reviews_place ON reviews(place_id)`,
    `CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_bookings_place ON bookings(place_id)`,
  ];
}

/** @type {{ all(sql:string, params?:any[]):Promise<any[]>, get(sql:string, params?:any[]):Promise<any>, run(sql:string, params?:any[]):Promise<number> }} */
export let db;
export let dbKind = '';

// Lokal Postgres — TLS'siz; Neon va boshqalar — connection string'dagi sslmode (sertifikat tekshiriladi)
const sslFor = (url) => (/localhost|127\.0\.0\.1/.test(url) || /sslmode=disable/.test(url) ? false : undefined);
// pg hozir ham `require` ni `verify-full` deb tushunadi; aniq yozamiz (ogohlantirishsiz, xatti-harakat o'zgarmaydi)
const pgUrl = (url) => url.replace(/sslmode=require\b/, 'sslmode=verify-full');
const conv = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

// Sxema (DDL) to'g'ridan-to'g'ri ulanish orqali bajariladi (Neon tavsiyasi: migratsiyalar uchun -pooler emas).
async function migratePg(pg) {
  const url = process.env.DATABASE_URL_UNPOOLED || DATABASE_URL;
  const client = new pg.Client({ connectionString: pgUrl(url), ssl: sslFor(url) });
  await client.connect();
  try { for (const stmt of schema(true)) await client.query(stmt); } finally { await client.end(); }
}

async function connectPg() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, (v) => Number(v)); // BIGINT -> number (Telegram ID lar xavfsiz diapazonda)
  await migratePg(pg);
  // Ilova so'rovlari: pooled DATABASE_URL (PgBouncer), uzoq yashovchi server uchun node-postgres Pool
  const pool = new pg.Pool({ connectionString: pgUrl(DATABASE_URL), ssl: sslFor(DATABASE_URL), max: 5, idleTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('PG pool xatosi:', e.message));
  dbKind = 'postgres';
  return {
    all: async (sql, p = []) => (await pool.query(conv(sql), p)).rows,
    get: async (sql, p = []) => (await pool.query(conv(sql), p)).rows[0],
    run: async (sql, p = []) => (await pool.query(conv(sql), p)).rowCount,
  };
}

async function connectSqlite() {
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const s = new DatabaseSync(path.join(DATA_DIR, 'duovel.db'));
  s.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  dbKind = 'sqlite';
  return {
    all: async (sql, p = []) => s.prepare(sql).all(...p),
    get: async (sql, p = []) => s.prepare(sql).get(...p),
    run: async (sql, p = []) => Number(s.prepare(sql).run(...p).changes),
  };
}

export async function initDb() {
  db = DATABASE_URL ? await connectPg() : await connectSqlite();
  if (dbKind === 'sqlite') for (const stmt of schema(false)) await db.run(stmt);
  await seed();
  console.log(`🗄  Baza: ${dbKind}`);
}

// ---------- Namuna (demo) ma'lumotlar ----------
async function seed() {
  const { c } = await db.get('SELECT CAST(COUNT(*) AS INTEGER) AS c FROM places');
  if (c > 0) return;
  const P = '+998 91 234 56 78';
  const rows = [
    ['restaurant', 'XON Restoran', "Milliy va Yevropa taomlari, oilaviy kechalar va to'ylar uchun zal.", 'Namuna manzil, 1-uy', 41.3125, 69.2790, P, '11:00', '00:00', 0, "O'rtacha chek: 120 000 so'm", 1, 12, 'Wi-Fi, bolalar burchagi, jonli musiqa (juma-shanba)', ['/img/xon.jpg'], 1, 1],
    ['hotel', 'XON Mehmonxona', 'Shahar markazidagi qulay mehmonxona. Nonushta narxga kiritilgan.', 'Namuna manzil, 1-uy', 41.3127, 69.2795, P, '00:00', '00:00', 1, "Xona: 450 000 so'mdan / kecha", 1, 8, '24/7 qabulxona, transfer xizmati', ['/img/xon.jpg'], 1, 1],
    ['game', 'Play Game Club', 'Kuchli kompyuterlar, PS5 va VIP xonalar.', 'Namuna manzil, 15-uy', 41.3060, 69.2700, P, '10:00', '23:00', 0, "1 soat: 15 000 so'm", 0, 20, 'Turnirlar har shanba', ['/img/play.jpg'], 1, 1],
    ['game', 'Bilyard Club', 'Professional bilyard stollari, sokin muhit.', 'Namuna manzil, 22-uy', 41.3180, 69.2900, P, '11:00', '01:00', 0, "1 soat: 40 000 so'm", 1, 4, 'Rus va amerika bilyardi', ['/img/billiard.jpg'], 1, 1],
    ['restaurant', 'Kafe Afruza', 'Shinam kafe: shirinliklar, qahva va yengil taomlar.', 'Namuna manzil, 7-uy', 41.3090, 69.2850, P, '08:00', '23:00', 0, "O'rtacha chek: 60 000 so'm", 1, 6, 'Yozgi ayvon', ['/img/afruza.jpg'], 1, 1],
    ['taxi', 'Duovel Taksi', "Shahar bo'ylab tezkor taksi xizmati. Qo'ng'iroq qiling — 5 daqiqada yetib boramiz.", "Butun shahar bo'ylab", 41.3111, 69.2797, P, '00:00', '00:00', 1, "Boshlang'ich: 8 000 so'm", 0, null, 'Komfort va biznes klass', [], 0, 0],
    ['hospital', 'Shahar shifoxonasi (namuna)', "Ko'p tarmoqli shifoxona, tez yordam bo'limi.", 'Namuna manzil, 40-uy', 41.3200, 69.2650, '103', '00:00', '00:00', 1, '', 1, null, 'Tez yordam: 103', [], 0, 0],
    ['market', 'Markaziy bozor (namuna)', "Meva-sabzavot, go'sht va kundalik mahsulotlar.", 'Namuna manzil, 3-uy', 41.3260, 69.2350, P, '06:00', '19:00', 0, '', 1, null, '', [], 0, 0],
    ['park', "Markaziy bog' (namuna)", 'Sayr qilish, bolalar maydonchasi va attraksionlar.', 'Namuna manzil', 41.3150, 69.2550, '', '07:00', '23:00', 0, 'Kirish bepul', 1, null, '', [], 0, 0],
    ['bank', 'Bankomat 24/7 (namuna)', 'Uzcard / Humo / Visa kartalari uchun bankomat.', 'Namuna manzil, 9-uy', 41.3100, 69.2800, '', '00:00', '00:00', 1, '', 0, null, '', [], 0, 0],
  ];
  for (const r of rows) {
    const v = [...r]; v[14] = JSON.stringify(v[14]);
    await db.run(`INSERT INTO places
      (category,name,description,address,lat,lng,phone,open_time,close_time,is_24h,price,parking,free_seats,extra,images,bookable,featured)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, v);
  }
}
