"""PostgreSQL (Neon) ulanishi: ilova uchun pooled DATABASE_URL, sxema uchun DATABASE_URL_UNPOOLED."""
import json
import re
import ssl
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import asyncpg

from .config import DATABASE_URL, DATABASE_URL_UNPOOLED

pool: asyncpg.Pool | None = None

NOW = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')"

SCHEMA = [
    f"""CREATE TABLE IF NOT EXISTS users (
      id BIGINT PRIMARY KEY,
      first_name TEXT, last_name TEXT, username TEXT, language_code TEXT,
      full_name TEXT, phone TEXT,
      type TEXT NOT NULL DEFAULT 'personal',
      business_id TEXT, business_name TEXT,
      registered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT ({NOW}))""",
    f"""CREATE TABLE IF NOT EXISTS places (
      id SERIAL PRIMARY KEY,
      owner_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      category TEXT NOT NULL, name TEXT NOT NULL,
      description TEXT DEFAULT '', address TEXT DEFAULT '',
      lat DOUBLE PRECISION, lng DOUBLE PRECISION,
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
      created_at TEXT NOT NULL DEFAULT ({NOW}))""",
    f"""CREATE TABLE IF NOT EXISTS reviews (
      id SERIAL PRIMARY KEY,
      place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      text TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT ({NOW}))""",
    f"""CREATE TABLE IF NOT EXISTS bookings (
      id SERIAL PRIMARY KEY,
      place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL, time TEXT NOT NULL,
      people INTEGER NOT NULL DEFAULT 1,
      phone TEXT DEFAULT '', note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT ({NOW}))""",
    f"""CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      data BYTEA NOT NULL,
      created_at TEXT NOT NULL DEFAULT ({NOW}))""",
    # Kunlik faollik (statistika): foydalanuvchi shu kuni (Toshkent vaqti) bot yoki ilovani ochgan
    """CREATE TABLE IF NOT EXISTS visits (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      PRIMARY KEY (user_id, day))""",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS loc_at TEXT",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen TEXT",
    "CREATE INDEX IF NOT EXISTS idx_places_cat ON places(category)",
    "CREATE INDEX IF NOT EXISTS idx_reviews_place ON reviews(place_id)",
    "CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_bookings_place ON bookings(place_id)",
    "CREATE INDEX IF NOT EXISTS idx_visits_day ON visits(day)",
]


def _conn_args(url: str) -> tuple[str, object]:
    """asyncpg uchun DSN va SSL: libpq'ga xos `sslmode`/`channel_binding` olib tashlanadi,
    TLS esa tizimning ishonchli sertifikatlari bilan (hostname + sertifikat tekshiriladi)."""
    parts = urlsplit(url)
    q = dict(parse_qsl(parts.query))
    mode = q.pop("sslmode", "")
    q.pop("channel_binding", None)
    dsn = urlunsplit(parts._replace(query=urlencode(q)))
    local = bool(re.search(r"@(localhost|127\.0\.0\.1)", url))
    return dsn, (False if mode == "disable" or (local and not mode) else ssl.create_default_context())


async def init_db() -> None:
    global pool
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL berilmagan (Neon Postgres ulanishi kerak)")
    dsn, tls = _conn_args(DATABASE_URL_UNPOOLED)
    conn = await asyncpg.connect(dsn, ssl=tls)
    try:
        for stmt in SCHEMA:
            await conn.execute(stmt)
    finally:
        await conn.close()
    # Neon pooled ulanish (PgBouncer) — tayyorlangan so'rovlar keshini o'chiramiz
    dsn, tls = _conn_args(DATABASE_URL)
    pool = await asyncpg.create_pool(dsn, ssl=tls, min_size=1, max_size=5, statement_cache_size=0,
                                     max_inactive_connection_lifetime=60)
    await seed()


async def close_db() -> None:
    if pool:
        await pool.close()


async def fetch(sql: str, *args) -> list[dict]:
    return [dict(r) for r in await pool.fetch(sql, *args)]


async def fetchrow(sql: str, *args) -> dict | None:
    r = await pool.fetchrow(sql, *args)
    return dict(r) if r else None


async def fetchval(sql: str, *args):
    return await pool.fetchval(sql, *args)


async def execute(sql: str, *args) -> int:
    """Ta'sirlangan qatorlar sonini qaytaradi."""
    status = await pool.execute(sql, *args)
    try:
        return int(status.split()[-1])
    except (ValueError, IndexError):
        return 0


# ---------- Namuna (demo) ma'lumotlar ----------
async def seed() -> None:
    if await fetchval("SELECT COUNT(*) FROM places"):
        return
    P = "+998 91 234 56 78"
    rows = [
        ("restaurant", "XON Restoran", "Milliy va Yevropa taomlari, oilaviy kechalar va to'ylar uchun zal.", "Namuna manzil, 1-uy", 41.3125, 69.2790, P, "11:00", "00:00", 0, "O'rtacha chek: 120 000 so'm", 1, 12, "Wi-Fi, bolalar burchagi, jonli musiqa (juma-shanba)", ["/img/xon.jpg"], 1, 1),
        ("hotel", "XON Mehmonxona", "Shahar markazidagi qulay mehmonxona. Nonushta narxga kiritilgan.", "Namuna manzil, 1-uy", 41.3127, 69.2795, P, "00:00", "00:00", 1, "Xona: 450 000 so'mdan / kecha", 1, 8, "24/7 qabulxona, transfer xizmati", ["/img/xon.jpg"], 1, 1),
        ("game", "Play Game Club", "Kuchli kompyuterlar, PS5 va VIP xonalar.", "Namuna manzil, 15-uy", 41.3060, 69.2700, P, "10:00", "23:00", 0, "1 soat: 15 000 so'm", 0, 20, "Turnirlar har shanba", ["/img/play.jpg"], 1, 1),
        ("game", "Bilyard Club", "Professional bilyard stollari, sokin muhit.", "Namuna manzil, 22-uy", 41.3180, 69.2900, P, "11:00", "01:00", 0, "1 soat: 40 000 so'm", 1, 4, "Rus va amerika bilyardi", ["/img/billiard.jpg"], 1, 1),
        ("restaurant", "Kafe Afruza", "Shinam kafe: shirinliklar, qahva va yengil taomlar.", "Namuna manzil, 7-uy", 41.3090, 69.2850, P, "08:00", "23:00", 0, "O'rtacha chek: 60 000 so'm", 1, 6, "Yozgi ayvon", ["/img/afruza.jpg"], 1, 1),
        ("taxi", "Duovel Taksi", "Shahar bo'ylab tezkor taksi xizmati. Qo'ng'iroq qiling — 5 daqiqada yetib boramiz.", "Butun shahar bo'ylab", 41.3111, 69.2797, P, "00:00", "00:00", 1, "Boshlang'ich: 8 000 so'm", 0, None, "Komfort va biznes klass", [], 0, 0),
        ("hospital", "Shahar shifoxonasi (namuna)", "Ko'p tarmoqli shifoxona, tez yordam bo'limi.", "Namuna manzil, 40-uy", 41.3200, 69.2650, "103", "00:00", "00:00", 1, "", 1, None, "Tez yordam: 103", [], 0, 0),
        ("market", "Markaziy bozor (namuna)", "Meva-sabzavot, go'sht va kundalik mahsulotlar.", "Namuna manzil, 3-uy", 41.3260, 69.2350, P, "06:00", "19:00", 0, "", 1, None, "", [], 0, 0),
        ("park", "Markaziy bog' (namuna)", "Sayr qilish, bolalar maydonchasi va attraksionlar.", "Namuna manzil", 41.3150, 69.2550, "", "07:00", "23:00", 0, "Kirish bepul", 1, None, "", [], 0, 0),
        ("bank", "Bankomat 24/7 (namuna)", "Uzcard / Humo / Visa kartalari uchun bankomat.", "Namuna manzil, 9-uy", 41.3100, 69.2800, "", "00:00", "00:00", 1, "", 0, None, "", [], 0, 0),
    ]
    for r in rows:
        v = list(r)
        v[14] = json.dumps(v[14])
        await execute(
            """INSERT INTO places (category,name,description,address,lat,lng,phone,open_time,close_time,is_24h,price,
               parking,free_seats,extra,images,bookable,featured)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)""", *v)
