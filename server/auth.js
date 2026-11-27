import crypto from 'node:crypto';
import { BOT_TOKEN, ALLOW_DEV_AUTH } from './config.js';
import { db } from './db.js';

const MAX_AGE_SEC = 24 * 60 * 60;

/** Telegram WebApp initData ni tekshiradi. To'g'ri bo'lsa user obyektini qaytaradi. */
export function verifyInitData(initData) {
  if (!initData || !BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > MAX_AGE_SEC) return null;
  try { return JSON.parse(params.get('user') || 'null'); } catch { return null; }
}

export async function ensureUser(tg) {
  await db.run(`
    INSERT INTO users (id, first_name, last_name, username, language_code)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name,
      username=excluded.username, language_code=excluded.language_code`,
  [tg.id, tg.first_name || '', tg.last_name || '', tg.username || '', tg.language_code || '']);
  return db.get('SELECT * FROM users WHERE id = ?', [tg.id]);
}

/** Express middleware: req.user ni o'rnatadi */
export async function auth(req, res, next) {
  const initData = req.get('X-Telegram-Init-Data') || '';
  let tg = verifyInitData(initData);
  if (!tg && ALLOW_DEV_AUTH) {
    // Lokal sinov: brauzerda Telegramsiz ochish
    const devId = Number(req.get('X-Dev-User') || 1);
    tg = { id: devId, first_name: 'Test', last_name: 'Foydalanuvchi', username: 'test_user' };
  }
  if (!tg) return res.status(401).json({ error: "Avtorizatsiya xatosi. Ilovani Telegram orqali oching." });
  try { req.user = await ensureUser(tg); } catch (e) { return next(e); }
  next();
}
