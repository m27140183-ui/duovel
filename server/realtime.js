// Neon Realtime: bron holatlarini jonli kuzatish.
// Backend so'rovni NEON_REALTIME_SECRET bilan "muhrlaydi" (seal), brauzer faqat muhrlangan so'rovga obuna bo'ladi
// va uning SQL yoki parametrlarini o'zgartira olmaydi. Foydalanuvchi ID si Telegram imzosidan olinadi.
import { createRealtime, rawSql } from '@neon/realtime/server';
import { DATABASE_URL } from './config.js';

const URL_ = process.env.NEON_REALTIME_URL || '';
const SECRET = process.env.NEON_REALTIME_SECRET || '';
export const realtimeEnabled = !!(URL_ && SECRET && DATABASE_URL);

const dbName = (() => { try { return decodeURIComponent(new URL(DATABASE_URL).pathname.slice(1)) || 'neondb'; } catch { return 'neondb'; } })();
const realtime = realtimeEnabled ? createRealtime({ secret: SECRET, db: dbName }) : null;

// Mijozning o'z bronlari
const myBookings = (userId) => rawSql(
  'SELECT b.id, b.status, b.date, b.time, b.people FROM bookings b WHERE b.user_id = $1 ORDER BY b.id DESC LIMIT 100',
  [userId],
);
// Biznes egasining joylariga kelgan bronlar
const ownerBookings = (ownerId) => rawSql(
  'SELECT b.id, b.status, b.date, b.time, b.people, b.place_id FROM bookings b JOIN places p ON p.id = b.place_id WHERE p.owner_id = $1 ORDER BY b.id DESC LIMIT 200',
  [ownerId],
);

export async function sealBookings(kind, userId) {
  if (!realtime) return null;
  const query = kind === 'owner' ? ownerBookings(Number(userId)) : myBookings(Number(userId));
  return { url: URL_, sealed: await realtime.seal({ query }) };
}
