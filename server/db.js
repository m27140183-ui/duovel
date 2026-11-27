import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'duovel.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,               -- Telegram user id
  first_name TEXT, last_name TEXT, username TEXT, language_code TEXT,
  full_name TEXT, phone TEXT,
  type TEXT NOT NULL DEFAULT 'personal', -- personal | business
  business_id TEXT,                      -- shaxsiy raqam / STIR
  business_name TEXT,
  registered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  address TEXT DEFAULT '',
  lat REAL, lng REAL,
  phone TEXT DEFAULT '',
  open_time TEXT DEFAULT '09:00',
  close_time TEXT DEFAULT '18:00',
  is_24h INTEGER NOT NULL DEFAULT 0,
  price TEXT DEFAULT '',
  parking INTEGER NOT NULL DEFAULT 0,
  free_seats INTEGER,                    -- bo'sh joylar soni (null = noma'lum)
  extra TEXT DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  bookable INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, place_id)
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL, time TEXT NOT NULL,
  people INTEGER NOT NULL DEFAULT 1,
  phone TEXT DEFAULT '',
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | rejected | cancelled
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_places_cat ON places(category);
CREATE INDEX IF NOT EXISTS idx_reviews_place ON reviews(place_id);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_place ON bookings(place_id);
`);

// ---------- Namuna (demo) ma'lumotlar ----------
const count = db.prepare('SELECT COUNT(*) AS c FROM places').get().c;
if (count === 0) {
  const ins = db.prepare(`INSERT INTO places
    (category,name,description,address,lat,lng,phone,open_time,close_time,is_24h,price,parking,free_seats,extra,images,bookable,featured)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const P = '+998 91 234 56 78';
  const seed = [
    ['restaurant', 'XON Restoran', "Milliy va Yevropa taomlari, oilaviy kechalar va to'ylar uchun zal.", 'Namuna manzil, 1-uy', 41.3125, 69.2790, P, '11:00', '00:00', 0, "O'rtacha chek: 120 000 so'm", 1, 12, 'Wi-Fi, bolalar burchagi, jonli musiqa (juma-shanba)', ['/img/xon.jpg'], 1, 1],
    ['hotel', 'XON Mehmonxona', "Shahar markazidagi qulay mehmonxona. Nonushta narxga kiritilgan.", 'Namuna manzil, 1-uy', 41.3127, 69.2795, P, '00:00', '00:00', 1, "Xona: 450 000 so'mdan / kecha", 1, 8, '24/7 qabulxona, transfer xizmati', ['/img/xon.jpg'], 1, 1],
    ['game', 'Play Game Club', "Kuchli kompyuterlar, PS5 va VIP xonalar.", 'Namuna manzil, 15-uy', 41.3060, 69.2700, P, '10:00', '23:00', 0, "1 soat: 15 000 so'm", 0, 20, 'Turnirlar har shanba', ['/img/play.jpg'], 1, 1],
    ['game', 'Bilyard Club', "Professional bilyard stollari, sokin muhit.", 'Namuna manzil, 22-uy', 41.3180, 69.2900, P, '11:00', '01:00', 0, "1 soat: 40 000 so'm", 1, 4, 'Rus va amerika bilyardi', ['/img/billiard.jpg'], 1, 1],
    ['restaurant', 'Kafe Afruza', "Shinam kafe: shirinliklar, qahva va yengil taomlar.", 'Namuna manzil, 7-uy', 41.3090, 69.2850, P, '08:00', '23:00', 0, "O'rtacha chek: 60 000 so'm", 1, 6, 'Yozgi ayvon', ['/img/afruza.jpg'], 1, 1],
    ['taxi', 'Duovel Taksi', "Shahar bo'ylab tezkor taksi xizmati. Qo'ng'iroq qiling — 5 daqiqada yetib boramiz.", 'Butun shahar bo\'ylab', 41.3111, 69.2797, P, '00:00', '00:00', 1, "Boshlang'ich: 8 000 so'm", 0, null, 'Komfort va biznes klass', [], 0, 0],
    ['hospital', 'Shahar shifoxonasi (namuna)', "Ko'p tarmoqli shifoxona, tez yordam bo'limi.", 'Namuna manzil, 40-uy', 41.3200, 69.2650, '103', '00:00', '00:00', 1, '', 1, null, "Tez yordam: 103", [], 0, 0],
    ['market', 'Markaziy bozor (namuna)', "Meva-sabzavot, go'sht va kundalik mahsulotlar.", 'Namuna manzil, 3-uy', 41.3260, 69.2350, P, '06:00', '19:00', 0, '', 1, null, '', [], 0, 0],
    ['park', "Markaziy bog' (namuna)", "Sayr qilish, bolalar maydonchasi va attraksionlar.", 'Namuna manzil', 41.3150, 69.2550, '', '07:00', '23:00', 0, 'Kirish bepul', 1, null, '', [], 0, 0],
    ['bank', 'Bankomat 24/7 (namuna)', "Uzcard / Humo / Visa kartalari uchun bankomat.", 'Namuna manzil, 9-uy', 41.3100, 69.2800, '', '00:00', '00:00', 1, '', 0, null, '', [], 0, 0],
  ];
  for (const s of seed) {
    const row = [...s];
    row[14] = JSON.stringify(row[14]);
    ins.run(...row);
  }
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
