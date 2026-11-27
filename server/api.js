import express from 'express';
import crypto from 'node:crypto';
import { db } from './db.js';
import { auth } from './auth.js';
import { ADMIN_IDS } from './config.js';
import { notify, getBotUsername } from './notify.js';
import { storageEnabled, putObject } from './storage.js';
import { realtimeEnabled, sealBookings } from './realtime.js';
import { aiEnabled, describePlace, AiError } from './ai.js';

export const CATEGORIES = [
  { id: 'taxi', name: 'Taksi', icon: '🚕' },
  { id: 'restaurant', name: 'Restoran va kafe', icon: '🍽️' },
  { id: 'hotel', name: 'Mehmonxona', icon: '🏨' },
  { id: 'game', name: 'Game club', icon: '🎮' },
  { id: 'hospital', name: 'Shifoxona', icon: '🏥' },
  { id: 'market', name: "Bozor va do'kon", icon: '🛒' },
  { id: 'park', name: "Bog' va parklar", icon: '🌳' },
  { id: 'bank', name: 'Bank va bankomat', icon: '🏧' },
];
const CAT_IDS = new Set(CATEGORIES.map((c) => c.id));

const router = express.Router();
router.use(express.json({ limit: '8mb' }));
router.use(auth);

// ---------- yordamchilar ----------
function tashkentNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour').value) % 24;
  const m = Number(parts.find((p) => p.type === 'minute').value);
  return h * 60 + m;
}
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function isOpen(p, now = tashkentNow()) {
  if (p.is_24h) return true;
  const o = toMin(p.open_time), c = toMin(p.close_time);
  if (o === c) return true;
  return o < c ? now >= o && now < c : now >= o || now < c; // yarim tundan o'tsa
}
function distanceKm(a, b, c, d) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const isAdmin = (u) => ADMIN_IDS.includes(Number(u.id));
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Ikkala bazada (SQLite / Postgres) bir xil ishlaydigan SQL
const placeSelect = `
  SELECT p.*, CAST(COALESCE(ROUND(AVG(r.rating), 1), 0) AS REAL) AS rating, CAST(COUNT(r.id) AS INTEGER) AS reviews_count
  FROM places p LEFT JOIN reviews r ON r.place_id = p.id`;

async function favSet(userId) {
  if (userId === undefined) return null;
  return new Set((await db.all('SELECT place_id FROM favorites WHERE user_id=?', [userId])).map((r) => Number(r.place_id)));
}
function shape(p, favs) {
  const out = {
    ...p, rating: Math.round(Number(p.rating) * 10) / 10, reviews_count: Number(p.reviews_count),
    images: JSON.parse(p.images || '[]'), parking: !!p.parking, is_24h: !!p.is_24h, bookable: !!p.bookable, featured: !!p.featured,
  };
  out.open_now = isOpen(p);
  if (favs) out.is_favorite = favs.has(Number(p.id));
  return out;
}
const getPlace = (id) => db.get(`${placeSelect} WHERE p.id = ? GROUP BY p.id`, [id]);
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const like = (q) => `%${str(q, 80).toLowerCase()}%`;

// ---------- foydalanuvchi ----------
router.get('/me', (req, res) => res.json({
  user: { ...req.user, is_admin: isAdmin(req.user) },
  bot_username: getBotUsername(),
  categories: CATEGORIES,
  features: { storage: storageEnabled, realtime: realtimeEnabled, ai: aiEnabled },
}));

// ---------- Neon Realtime: muhrlangan jonli so'rovlar ----------
router.get('/live/bookings', async (req, res) => {
  const kind = req.query.kind === 'owner' ? 'owner' : 'mine';
  if (kind === 'owner' && req.user.type !== 'business' && !isAdmin(req.user)) return bad(res, "Ruxsat yo'q", 403);
  const r = await sealBookings(kind, req.user.id);
  if (!r) return bad(res, 'Realtime sozlanmagan', 503);
  res.set('Cache-Control', 'no-store').json(r);
});

router.post('/register', async (req, res) => {
  const type = req.body.type === 'business' ? 'business' : 'personal';
  const phone = str(req.body.phone, 32);
  const full_name = str(req.body.full_name, 120);
  const business_id = str(req.body.business_id, 32);
  const business_name = str(req.body.business_name, 120);
  if (!/^\+?[0-9\s\-()]{7,20}$/.test(phone)) return bad(res, "Telefon raqamni to'g'ri kiriting");
  if (type === 'personal' && full_name.length < 3) return bad(res, 'F.I.SH ni kiriting');
  if (type === 'business' && !/^[0-9]{9,14}$/.test(business_id)) return bad(res, "Shaxsiy raqam (STIR/JSHSHIR) 9–14 ta raqamdan iborat bo'lishi kerak");
  if (type === 'business' && business_name.length < 2) return bad(res, 'Biznes nomini kiriting');
  await db.run('UPDATE users SET type=?, phone=?, full_name=?, business_id=?, business_name=?, registered=1 WHERE id=?',
    [type, phone, full_name || [req.user.first_name, req.user.last_name].filter(Boolean).join(' '), business_id || null, business_name || null, req.user.id]);
  res.json({ user: await db.get('SELECT * FROM users WHERE id=?', [req.user.id]) });
});

// ---------- kategoriyalar va joylar ----------
router.get('/categories', async (req, res) => {
  const rows = await db.all('SELECT category, CAST(COUNT(*) AS INTEGER) AS c FROM places GROUP BY category');
  const counts = Object.fromEntries(rows.map((r) => [r.category, Number(r.c)]));
  res.json(CATEGORIES.map((c) => ({ ...c, count: counts[c.id] || 0 })));
});

router.get('/places', async (req, res) => {
  const { category, q, sort = 'rating', open, parking, free, lat, lng } = req.query;
  const where = [], args = [];
  if (category && CAT_IDS.has(category)) { where.push('p.category = ?'); args.push(category); }
  if (q) { where.push('(LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(p.address) LIKE ?)'); const l = like(q); args.push(l, l, l); }
  if (parking === '1') where.push('p.parking = 1');
  if (free === '1') where.push('(p.free_seats IS NULL OR p.free_seats > 0)');
  const favs = await favSet(req.user.id);
  let rows = (await db.all(`${placeSelect} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} GROUP BY p.id`, args)).map((p) => shape(p, favs));
  if (open === '1') rows = rows.filter((p) => p.open_now);
  const la = Number(lat), ln = Number(lng);
  if (lat !== undefined && Number.isFinite(la) && Number.isFinite(ln)) {
    rows.forEach((p) => { if (p.lat != null) p.distance_km = Math.round(distanceKm(la, ln, p.lat, p.lng) * 10) / 10; });
  }
  const sorters = {
    rating: (a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count,
    name: (a, b) => a.name.localeCompare(b.name),
    distance: (a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9),
    new: (a, b) => b.id - a.id,
  };
  rows.sort(sorters[sort] || sorters.rating);
  res.json(rows);
});

router.get('/featured', async (req, res) => {
  const rows = await db.all(`${placeSelect} WHERE p.featured = 1 OR p.images <> '[]' GROUP BY p.id ORDER BY p.featured DESC, rating DESC LIMIT 8`);
  res.json(rows.map((p) => shape(p)));
});

router.get('/recommended', async (req, res) => {
  const rows = await db.all(`${placeSelect} GROUP BY p.id ORDER BY rating DESC, reviews_count DESC, p.featured DESC LIMIT 6`);
  const favs = await favSet(req.user.id);
  res.json(rows.map((p) => shape(p, favs)));
});

router.get('/places/:id', async (req, res) => {
  const p = await getPlace(Number(req.params.id));
  if (!p) return bad(res, 'Joy topilmadi', 404);
  const reviews = await db.all(`SELECT r.*, COALESCE(NULLIF(u.full_name,''), u.first_name, 'Foydalanuvchi') AS author
    FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.place_id = ? ORDER BY r.id DESC LIMIT 100`, [p.id]);
  const out = shape(p, await favSet(req.user.id));
  out.reviews = reviews;
  out.can_edit = Number(p.owner_id) === Number(req.user.id) || isAdmin(req.user);
  res.json(out);
});

router.post('/places/:id/reviews', async (req, res) => {
  const p = await getPlace(Number(req.params.id));
  if (!p) return bad(res, 'Joy topilmadi', 404);
  const rating = Math.round(Number(req.body.rating));
  if (!(rating >= 1 && rating <= 5)) return bad(res, 'Bahoni tanlang (1–5)');
  const text = str(req.body.text, 1000);
  await db.run('INSERT INTO reviews (place_id, user_id, rating, text) VALUES (?,?,?,?)', [p.id, req.user.id, rating, text]);
  if (p.owner_id && Number(p.owner_id) !== Number(req.user.id)) {
    notify(p.owner_id, `💬 <b>${esc(p.name)}</b> uchun yangi izoh: ${'⭐'.repeat(rating)}\n${esc(text)}`);
  }
  res.json({ ok: true });
});

router.delete('/reviews/:id', async (req, res) => {
  const r = await db.get('SELECT * FROM reviews WHERE id=?', [Number(req.params.id)]);
  if (!r) return bad(res, 'Topilmadi', 404);
  if (Number(r.user_id) !== Number(req.user.id) && !isAdmin(req.user)) return bad(res, "Ruxsat yo'q", 403);
  await db.run('DELETE FROM reviews WHERE id=?', [r.id]);
  res.json({ ok: true });
});

// ---------- sevimlilar ----------
router.post('/places/:id/favorite', async (req, res) => {
  const id = Number(req.params.id);
  if (!(await db.get('SELECT id FROM places WHERE id=?', [id]))) return bad(res, 'Joy topilmadi', 404);
  const ex = await db.get('SELECT 1 AS x FROM favorites WHERE user_id=? AND place_id=?', [req.user.id, id]);
  if (ex) await db.run('DELETE FROM favorites WHERE user_id=? AND place_id=?', [req.user.id, id]);
  else await db.run('INSERT INTO favorites (user_id, place_id) VALUES (?,?)', [req.user.id, id]);
  res.json({ is_favorite: !ex });
});

router.get('/favorites', async (req, res) => {
  const rows = await db.all(`${placeSelect} JOIN favorites f ON f.place_id = p.id AND f.user_id = ? GROUP BY p.id ORDER BY MAX(f.created_at) DESC`, [req.user.id]);
  const favs = await favSet(req.user.id);
  res.json(rows.map((p) => shape(p, favs)));
});

// ---------- bron qilish ----------
const STATUS_UZ = { pending: '⏳ Kutilmoqda', confirmed: '✅ Tasdiqlandi', rejected: '❌ Rad etildi', cancelled: '🚫 Bekor qilindi', expired: "⌛ Muddati o'tdi" };

router.post('/places/:id/bookings', async (req, res) => {
  const p = await getPlace(Number(req.params.id));
  if (!p) return bad(res, 'Joy topilmadi', 404);
  if (!p.bookable) return bad(res, "Bu joyni bron qilib bo'lmaydi");
  const date = str(req.body.date, 10), time = str(req.body.time, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return bad(res, 'Sana va vaqtni tanlang');
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10); // Toshkent vaqti
  if (date < today) return bad(res, "O'tgan sanani tanlab bo'lmaydi");
  const people = Math.min(Math.max(Math.round(Number(req.body.people) || 1), 1), 100);
  const phone = str(req.body.phone || req.user.phone, 32);
  const note = str(req.body.note, 500);
  const { id: bookingId } = await db.get('INSERT INTO bookings (place_id,user_id,date,time,people,phone,note) VALUES (?,?,?,?,?,?,?) RETURNING id',
    [p.id, req.user.id, date, time, people, phone, note]);
  const who = esc(req.user.full_name || req.user.first_name) + (req.user.username ? ` (@${esc(req.user.username)})` : '');
  const text = `🆕 <b>Yangi bron #${bookingId}</b>\n🏷 ${esc(p.name)}\n👤 ${who}\n📞 ${esc(phone || '—')}\n📅 ${date} ⏰ ${time}\n👥 ${people} kishi${note ? `\n📝 ${esc(note)}` : ''}`;
  const kb = { inline_keyboard: [[{ text: '✅ Tasdiqlash', callback_data: `bk:confirmed:${bookingId}` }, { text: '❌ Rad etish', callback_data: `bk:rejected:${bookingId}` }]] };
  new Set([p.owner_id, ...ADMIN_IDS].filter(Boolean).map(Number)).forEach((t) => notify(t, text, kb));
  notify(req.user.id, `📩 Broningiz qabul qilindi (#${bookingId}).\n🏷 ${esc(p.name)}\n📅 ${date} ⏰ ${time}, ${people} kishi\nHolati: ${STATUS_UZ.pending}`);
  res.json({ id: bookingId, status: 'pending' });
});

const bookingSelect = `SELECT b.*, p.name AS place_name, p.category, p.images, p.phone AS place_phone, p.address, p.owner_id,
  COALESCE(NULLIF(u.full_name,''), u.first_name) AS user_name, u.username
  FROM bookings b JOIN places p ON p.id = b.place_id JOIN users u ON u.id = b.user_id`;
const shapeB = (b) => ({ ...b, images: JSON.parse(b.images || '[]'), status_text: STATUS_UZ[b.status] });

router.get('/bookings', async (req, res) => {
  res.json((await db.all(`${bookingSelect} WHERE b.user_id = ? ORDER BY b.id DESC`, [req.user.id])).map(shapeB));
});

router.post('/bookings/:id/cancel', async (req, res) => {
  const b = await db.get(`${bookingSelect} WHERE b.id = ?`, [Number(req.params.id)]);
  if (!b || Number(b.user_id) !== Number(req.user.id)) return bad(res, 'Bron topilmadi', 404);
  if (!['pending', 'confirmed'].includes(b.status)) return bad(res, "Bu bronni bekor qilib bo'lmaydi");
  await db.run("UPDATE bookings SET status='cancelled' WHERE id=?", [b.id]);
  if (b.owner_id) notify(b.owner_id, `🚫 Bron #${b.id} (${esc(b.place_name)}, ${b.date} ${b.time}) mijoz tomonidan bekor qilindi.`);
  res.json({ ok: true });
});

/** Biznes egasi bron holatini o'zgartiradi (bot callback ham shu funksiyadan foydalanadi) */
export async function setBookingStatus(bookingId, status, actorId) {
  if (!['confirmed', 'rejected'].includes(status)) return { error: "Noto'g'ri holat" };
  const b = await db.get(`${bookingSelect} WHERE b.id = ?`, [bookingId]);
  if (!b) return { error: 'Bron topilmadi' };
  if (Number(b.owner_id) !== Number(actorId) && !ADMIN_IDS.includes(Number(actorId))) return { error: "Ruxsat yo'q" };
  if (b.status === 'cancelled') return { error: 'Mijoz bronni bekor qilgan' };
  if (b.status === 'expired') return { error: "Bron muddati o'tgan" };
  await db.run('UPDATE bookings SET status=? WHERE id=?', [status, b.id]);
  notify(b.user_id, `${STATUS_UZ[status]}: bron #${b.id}\n🏷 ${esc(b.place_name)}\n📅 ${b.date} ⏰ ${b.time}, ${b.people} kishi${b.place_phone ? `\n📞 ${esc(b.place_phone)}` : ''}`);
  return { ok: true };
}

// ---------- biznes kabineti ----------
function requireBusiness(req, res, next) {
  if (req.user.type !== 'business' && !isAdmin(req.user)) return bad(res, "Bu bo'lim faqat biznes akkauntlar uchun", 403);
  next();
}

function placeFromBody(b) {
  const category = CAT_IDS.has(b.category) ? b.category : null;
  const name = str(b.name, 120);
  if (!category) throw new Error('Kategoriyani tanlang');
  if (name.length < 2) throw new Error('Joy nomini kiriting');
  const time = (t, d) => (/^\d{2}:\d{2}$/.test(t) ? t : d);
  const lat = b.lat === '' || b.lat == null ? null : Number(b.lat);
  const lng = b.lng === '' || b.lng == null ? null : Number(b.lng);
  const images = Array.isArray(b.images) ? b.images.filter((u) => typeof u === 'string' && /^(\/uploads\/|\/img\/|https:\/\/)/.test(u)).slice(0, 10) : [];
  const seats = b.free_seats === '' || b.free_seats == null ? null : Math.max(0, Math.round(Number(b.free_seats)) || 0);
  return {
    category, name,
    description: str(b.description, 2000), address: str(b.address, 300),
    lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null,
    phone: str(b.phone, 32), open_time: time(b.open_time, '09:00'), close_time: time(b.close_time, '18:00'),
    is_24h: b.is_24h ? 1 : 0, price: str(b.price, 200), parking: b.parking ? 1 : 0, free_seats: seats,
    extra: str(b.extra, 1000), images: JSON.stringify(images), bookable: b.bookable ? 1 : 0,
  };
}

router.get('/my/places', requireBusiness, async (req, res) => {
  const rows = isAdmin(req.user) && req.query.all === '1'
    ? await db.all(`${placeSelect} GROUP BY p.id ORDER BY p.id DESC`)
    : await db.all(`${placeSelect} WHERE p.owner_id = ? GROUP BY p.id ORDER BY p.id DESC`, [req.user.id]);
  res.json(rows.map((p) => shape(p)));
});

router.post('/my/places', requireBusiness, async (req, res) => {
  let d; try { d = placeFromBody(req.body); } catch (e) { return bad(res, e.message); }
  const cols = Object.keys(d);
  const { id } = await db.get(`INSERT INTO places (owner_id, ${cols.join(',')}) VALUES (?, ${cols.map(() => '?').join(',')}) RETURNING id`,
    [req.user.id, ...Object.values(d)]);
  res.json(shape(await getPlace(id)));
});

async function ownPlace(req, res) {
  const p = await db.get('SELECT * FROM places WHERE id=?', [Number(req.params.id)]);
  if (!p) { bad(res, 'Joy topilmadi', 404); return null; }
  if (Number(p.owner_id) !== Number(req.user.id) && !isAdmin(req.user)) { bad(res, "Ruxsat yo'q", 403); return null; }
  return p;
}

router.put('/my/places/:id', requireBusiness, async (req, res) => {
  const p = await ownPlace(req, res); if (!p) return;
  let d; try { d = placeFromBody(req.body); } catch (e) { return bad(res, e.message); }
  await db.run(`UPDATE places SET ${Object.keys(d).map((k) => `${k}=?`).join(',')} WHERE id=?`, [...Object.values(d), p.id]);
  res.json(shape(await getPlace(p.id)));
});

router.patch('/my/places/:id/seats', requireBusiness, async (req, res) => {
  const p = await ownPlace(req, res); if (!p) return;
  const v = req.body.free_seats === null ? null : Math.max(0, Math.round(Number(req.body.free_seats)) || 0);
  await db.run('UPDATE places SET free_seats=? WHERE id=?', [v, p.id]);
  res.json({ free_seats: v });
});

router.delete('/my/places/:id', requireBusiness, async (req, res) => {
  const p = await ownPlace(req, res); if (!p) return;
  await db.run('DELETE FROM places WHERE id=?', [p.id]);
  res.json({ ok: true });
});

router.get('/my/bookings', requireBusiness, async (req, res) => {
  const rows = isAdmin(req.user)
    ? await db.all(`${bookingSelect} ORDER BY b.id DESC LIMIT 200`)
    : await db.all(`${bookingSelect} WHERE p.owner_id = ? ORDER BY b.id DESC LIMIT 200`, [req.user.id]);
  res.json(rows.map(shapeB));
});

router.post('/my/bookings/:id/status', requireBusiness, async (req, res) => {
  const r = await setBookingStatus(Number(req.params.id), req.body.status, req.user.id);
  if (r.error) return bad(res, r.error);
  res.json({ ok: true });
});

// ---------- AI tavsif (Neon AI Gateway) ----------
router.post('/my/ai-describe', requireBusiness, async (req, res) => {
  const name = str(req.body.name, 120);
  if (name.length < 2) return bad(res, 'Avval joy nomini kiriting');
  try {
    const text = await describePlace({
      name, category: CATEGORIES.find((c) => c.id === req.body.category)?.name || '',
      address: str(req.body.address, 300), extra: str(req.body.extra, 500), price: str(req.body.price, 200),
    });
    res.json({ text });
  } catch (e) {
    if (e instanceof AiError) { console.warn('AI Gateway:', e.status, e.reason); return bad(res, e.message, e.status === 403 ? 402 : 502); }
    throw e;
  }
});

// ---------- rasm yuklash (base64 data URL) ----------
// Neon Object Storage sozlangan bo'lsa — `uploads` bucketiga, aks holda bazadagi `uploads` jadvaliga.
router.post('/upload', requireBusiness, async (req, res) => {
  const m = String(req.body.data || '').match(/^data:(image\/(jpeg|png|webp));base64,(.+)$/);
  if (!m) return bad(res, "Rasm formati noto'g'ri (jpeg/png/webp)");
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 5 * 1024 * 1024) return bad(res, 'Rasm 5 MB dan katta');
  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  if (storageEnabled) {
    const key = `places/${id}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`;
    await putObject(key, buf, m[1]);
    return res.json({ url: `/uploads/${key}` });
  }
  await db.run('INSERT INTO uploads (id, mime, data) VALUES (?,?,?)', [id, m[1], buf]);
  res.json({ url: `/uploads/${id}` });
});

router.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Server xatosi' });
});

export default router;
