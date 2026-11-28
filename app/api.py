"""Mini App uchun REST API (/api/...). Har bir so'rov Telegram imzosi (initData) bilan tekshiriladi."""
import asyncio
import base64
import json
import re
import secrets
import time

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup
from fastapi import APIRouter, Depends, HTTPException, Request

from . import db, tg
from .admins import admin_ids, find_user, is_admin_id, is_admin_user, is_super, list_admins, set_admin
from .ai import AiError, ai_enabled, describe_place
from .auth import current_user, forget_user
from .broadcast import announce_place
from .config import GOOGLE_MAP_ID, GOOGLE_MAPS_API_KEY, YANDEX_MAPS_API_KEY
from .shared import CAT_IDS, CATEGORIES, cat_of, distance_km, esc, is_open, utc_now_str
from .stats import get_stats, recent_users
from .storage import put_object, storage_enabled

router = APIRouter(prefix="/api")
_tasks: set = set()


def bg(coro) -> None:
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def bad(msg: str, code: int = 400):
    raise HTTPException(code, msg)


async def body(req: Request) -> dict:
    try:
        data = await req.json()
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def s(v, n: int = 500) -> str:
    return str(v if v is not None else "").strip()[:n]


def num(v):
    try:
        f = float(v)
        return f if f == f and abs(f) != float("inf") else None
    except (TypeError, ValueError):
        return None


PLACE_SELECT = """
  SELECT p.*, COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0)::float8 AS rating, COUNT(r.id)::int AS reviews_count
  FROM places p LEFT JOIN reviews r ON r.place_id = p.id"""


def shape(p: dict) -> dict:
    out = dict(p)
    out.update(rating=round(float(p.get("rating") or 0), 1), reviews_count=int(p.get("reviews_count") or 0),
               images=json.loads(p.get("images") or "[]"), parking=bool(p["parking"]), is_24h=bool(p["is_24h"]),
               bookable=bool(p["bookable"]), featured=bool(p["featured"]), open_now=is_open(p))
    return out


async def get_place(pid: int) -> dict | None:
    return await db.fetchrow(f"{PLACE_SELECT} WHERE p.id = $1 GROUP BY p.id", pid)


async def is_staff(u: dict) -> bool:
    return is_admin_user(u) or bool(await db.fetchval("SELECT 1 FROM places WHERE owner_id=$1 LIMIT 1", u["id"]))


async def require_staff(u: dict = Depends(current_user)) -> dict:
    if not await is_staff(u):
        bad("Bu bo'lim faqat adminlar uchun", 403)
    return u


async def require_admin(u: dict = Depends(current_user)) -> dict:
    if not is_admin_user(u):
        bad("Bu bo'lim faqat adminlar uchun", 403)
    return u


# ---------- foydalanuvchi ----------
@router.get("/me")
async def me(u: dict = Depends(current_user)):
    return {
        "user": {**u, "is_admin": is_admin_user(u), "is_super": is_super(u["id"]), "is_staff": await is_staff(u)},
        "bot_username": tg.bot_username,
        "categories": CATEGORIES,
        "features": {"storage": storage_enabled, "ai": ai_enabled,
                     "maps": ({"yandex_key": YANDEX_MAPS_API_KEY} if YANDEX_MAPS_API_KEY else
                              {"google_key": GOOGLE_MAPS_API_KEY, "map_id": GOOGLE_MAP_ID} if GOOGLE_MAPS_API_KEY else None)},
    }


@router.post("/me/location")
async def me_location(req: Request, u: dict = Depends(current_user)):
    b = await body(req)
    lat, lng = num(b.get("lat")), num(b.get("lng"))
    if lat is None or lng is None or not (-90 <= lat <= 90 and -180 <= lng <= 180):
        bad("Joylashuv noto'g'ri")
    await db.execute("UPDATE users SET lat=$1, lng=$2, loc_at=$3 WHERE id=$4", lat, lng, utc_now_str(), u["id"])
    return {"ok": True}


# ---------- joylar ----------
@router.get("/categories")
async def categories(u: dict = Depends(current_user)):
    rows = {r["category"]: r["c"] for r in await db.fetch("SELECT category, COUNT(*)::int AS c FROM places GROUP BY category")}
    return [{**c, "count": rows.get(c["id"], 0)} for c in CATEGORIES]


@router.get("/places")
async def places(category: str = "", q: str = "", sort: str = "rating", open: str = "", parking: str = "",
                 free: str = "", lat: str = "", lng: str = "", u: dict = Depends(current_user)):
    where, args = [], []
    if category in CAT_IDS:
        args.append(category)
        where.append(f"p.category = ${len(args)}")
    if q.strip():
        args.append(f"%{s(q, 80).lower()}%")
        n = len(args)
        where.append(f"(LOWER(p.name) LIKE ${n} OR LOWER(p.description) LIKE ${n} OR LOWER(p.address) LIKE ${n})")
    if parking == "1":
        where.append("p.parking = 1")
    if free == "1":
        where.append("(p.free_seats IS NULL OR p.free_seats > 0)")
    rows = [shape(p) for p in await db.fetch(
        f"{PLACE_SELECT} {'WHERE ' + ' AND '.join(where) if where else ''} GROUP BY p.id", *args)]
    if open == "1":
        rows = [p for p in rows if p["open_now"]]
    la, ln = num(lat), num(lng)
    if la is not None and ln is not None:
        for p in rows:
            if p["lat"] is not None:
                p["distance_km"] = round(distance_km(la, ln, p["lat"], p["lng"]), 3)
    keys = {
        "name": lambda p: p["name"].lower(),
        "distance": lambda p: p.get("distance_km", 1e9),
        "new": lambda p: -p["id"],
    }
    rows.sort(key=keys.get(sort, lambda p: (-p["rating"], -p["reviews_count"])))
    return rows


@router.get("/featured")
async def featured(u: dict = Depends(current_user)):
    rows = await db.fetch(f"{PLACE_SELECT} WHERE p.featured = 1 OR p.images <> '[]' GROUP BY p.id ORDER BY p.featured DESC, rating DESC LIMIT 8")
    return [shape(p) for p in rows]


@router.get("/recommended")
async def recommended(u: dict = Depends(current_user)):
    rows = await db.fetch(f"{PLACE_SELECT} GROUP BY p.id ORDER BY rating DESC, reviews_count DESC, p.featured DESC LIMIT 6")
    return [shape(p) for p in rows]


@router.get("/places/{pid}")
async def place(pid: int, u: dict = Depends(current_user)):
    p = await get_place(pid)
    if not p:
        bad("Joy topilmadi", 404)
    out = shape(p)
    out["reviews"] = await db.fetch(
        """SELECT r.*, COALESCE(NULLIF(u.full_name,''), u.first_name, 'Foydalanuvchi') AS author
           FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.place_id = $1 ORDER BY r.id DESC LIMIT 100""", pid)
    out["can_edit"] = p["owner_id"] == u["id"] or is_admin_user(u)
    return out


@router.post("/places/{pid}/reviews")
async def add_review(pid: int, req: Request, u: dict = Depends(current_user)):
    p = await get_place(pid)
    if not p:
        bad("Joy topilmadi", 404)
    b = await body(req)
    rating = round(num(b.get("rating")) or 0)
    if not 1 <= rating <= 5:
        bad("Bahoni tanlang (1–5)")
    text = s(b.get("text"), 1000)
    await db.execute("INSERT INTO reviews (place_id, user_id, rating, text) VALUES ($1,$2,$3,$4)", pid, u["id"], rating, text)
    if p["owner_id"] and p["owner_id"] != u["id"]:
        tg.notify(p["owner_id"], f"💬 <b>{esc(p['name'])}</b> uchun yangi izoh: {'⭐' * rating}\n{esc(text)}")
    return {"ok": True}


@router.delete("/reviews/{rid}")
async def del_review(rid: int, u: dict = Depends(current_user)):
    r = await db.fetchrow("SELECT * FROM reviews WHERE id=$1", rid)
    if not r:
        bad("Topilmadi", 404)
    if r["user_id"] != u["id"] and not is_admin_user(u):
        bad("Ruxsat yo'q", 403)
    await db.execute("DELETE FROM reviews WHERE id=$1", rid)
    return {"ok": True}


# ---------- bron qilish ----------
STATUS_UZ = {"pending": "⏳ Kutilmoqda", "confirmed": "✅ Tasdiqlandi", "rejected": "❌ Rad etildi",
             "cancelled": "🚫 Bekor qilindi", "expired": "⌛ Muddati o'tdi"}
BOOKING_SELECT = """SELECT b.*, p.name AS place_name, p.category, p.images, p.phone AS place_phone, p.address, p.owner_id,
  COALESCE(NULLIF(u.full_name,''), u.first_name) AS user_name, u.username
  FROM bookings b JOIN places p ON p.id = b.place_id JOIN users u ON u.id = b.user_id"""


def shape_b(b: dict) -> dict:
    return {**b, "images": json.loads(b.get("images") or "[]"), "status_text": STATUS_UZ.get(b["status"], b["status"])}


@router.post("/places/{pid}/bookings")
async def book(pid: int, req: Request, u: dict = Depends(current_user)):
    p = await get_place(pid)
    if not p:
        bad("Joy topilmadi", 404)
    if not p["bookable"]:
        bad("Bu joyni bron qilib bo'lmaydi")
    b = await body(req)
    date, tm = s(b.get("date"), 10), s(b.get("time"), 5)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or not re.fullmatch(r"\d{2}:\d{2}", tm):
        bad("Sana va vaqtni tanlang")
    today = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 5 * 3600))  # Toshkent vaqti
    if date < today:
        bad("O'tgan sanani tanlab bo'lmaydi")
    people = min(max(round(num(b.get("people")) or 1), 1), 100)
    phone = s(b.get("phone") or u.get("phone"), 32)
    if not re.fullmatch(r"\+?[0-9\s\-()]{7,20}", phone):
        bad("Telefon raqamni kiriting")
    note = s(b.get("note"), 500)
    bid = await db.fetchval("INSERT INTO bookings (place_id,user_id,date,time,people,phone,note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
                            pid, u["id"], date, tm, people, phone, note)
    if not u.get("phone"):
        await db.execute("UPDATE users SET phone=$1 WHERE id=$2", phone, u["id"])
        forget_user(u["id"])
    who = esc(u.get("full_name") or u.get("first_name")) + (f" (@{esc(u['username'])})" if u.get("username") else "")
    text = (f"🆕 <b>Yangi bron #{bid}</b>\n🏷 {esc(p['name'])}\n👤 {who}\n📞 {esc(phone)}\n📅 {date} ⏰ {tm}\n👥 {people} kishi"
            + (f"\n📝 {esc(note)}" if note else ""))
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="✅ Tasdiqlash", callback_data=f"bk:confirmed:{bid}"),
                                                InlineKeyboardButton(text="❌ Rad etish", callback_data=f"bk:rejected:{bid}")]])
    for t in dict.fromkeys([x for x in [p["owner_id"], *await admin_ids()] if x]):
        tg.notify(t, text, kb)
    tg.notify(u["id"], f"📩 Broningiz qabul qilindi (#{bid}).\n🏷 {esc(p['name'])}\n📅 {date} ⏰ {tm}, {people} kishi\nHolati: {STATUS_UZ['pending']}")
    return {"id": bid, "status": "pending"}


@router.get("/bookings")
async def my_bookings(u: dict = Depends(current_user)):
    return [shape_b(b) for b in await db.fetch(f"{BOOKING_SELECT} WHERE b.user_id = $1 ORDER BY b.id DESC", u["id"])]


@router.post("/bookings/{bid}/cancel")
async def cancel(bid: int, u: dict = Depends(current_user)):
    b = await db.fetchrow(f"{BOOKING_SELECT} WHERE b.id = $1", bid)
    if not b or b["user_id"] != u["id"]:
        bad("Bron topilmadi", 404)
    if b["status"] not in ("pending", "confirmed"):
        bad("Bu bronni bekor qilib bo'lmaydi")
    await db.execute("UPDATE bookings SET status='cancelled' WHERE id=$1", bid)
    if b["owner_id"]:
        tg.notify(b["owner_id"], f"🚫 Bron #{bid} ({esc(b['place_name'])}, {b['date']} {b['time']}) mijoz tomonidan bekor qilindi.")
    return {"ok": True}


async def set_booking_status(bid: int, status: str, actor_id: int) -> str | None:
    """Bron holatini o'zgartiradi (bot tugmasi ham shundan foydalanadi). Xato bo'lsa matnini qaytaradi."""
    if status not in ("confirmed", "rejected"):
        return "Noto'g'ri holat"
    b = await db.fetchrow(f"{BOOKING_SELECT} WHERE b.id = $1", bid)
    if not b:
        return "Bron topilmadi"
    if b["owner_id"] != actor_id and not await is_admin_id(actor_id):
        return "Ruxsat yo'q"
    if b["status"] == "cancelled":
        return "Mijoz bronni bekor qilgan"
    if b["status"] == "expired":
        return "Bron muddati o'tgan"
    await db.execute("UPDATE bookings SET status=$1 WHERE id=$2", status, bid)
    tg.notify(b["user_id"], f"{STATUS_UZ[status]}: bron #{bid}\n🏷 {esc(b['place_name'])}\n📅 {b['date']} ⏰ {b['time']}, {b['people']} kishi"
              + (f"\n📞 {esc(b['place_phone'])}" if b["place_phone"] else ""))
    return None


# ---------- joylarni boshqarish (adminlar; joy egalari — o'z joylarini) ----------
def place_from_body(b: dict) -> dict:
    category = b.get("category") if b.get("category") in CAT_IDS else None
    name = s(b.get("name"), 120)
    if not category:
        bad("Kategoriyani tanlang")
    if len(name) < 2:
        bad("Joy nomini kiriting")

    def t(v, d):
        return v if isinstance(v, str) and re.fullmatch(r"\d{2}:\d{2}", v) else d
    images = [x for x in (b.get("images") or []) if isinstance(x, str) and re.match(r"^(/uploads/|/img/|https://)", x)][:10]
    seats = b.get("free_seats")
    seats = None if seats in ("", None) else max(0, round(num(seats) or 0))
    lat, lng = num(b.get("lat")), num(b.get("lng"))
    return {
        "category": category, "name": name, "description": s(b.get("description"), 2000), "address": s(b.get("address"), 300),
        "lat": lat if lng is not None else None, "lng": lng if lat is not None else None,
        "phone": s(b.get("phone"), 32), "open_time": t(b.get("open_time"), "09:00"), "close_time": t(b.get("close_time"), "18:00"),
        "is_24h": 1 if b.get("is_24h") else 0, "price": s(b.get("price"), 200), "parking": 1 if b.get("parking") else 0,
        "free_seats": seats, "extra": s(b.get("extra"), 1000), "images": json.dumps(images), "bookable": 1 if b.get("bookable") else 0,
    }


async def own_place(pid: int, u: dict) -> dict:
    p = await db.fetchrow("SELECT * FROM places WHERE id=$1", pid)
    if not p:
        bad("Joy topilmadi", 404)
    if p["owner_id"] != u["id"] and not is_admin_user(u):
        bad("Ruxsat yo'q", 403)
    return p


@router.get("/my/places")
async def manage_places(u: dict = Depends(require_staff)):
    if is_admin_user(u):
        rows = await db.fetch(f"{PLACE_SELECT} GROUP BY p.id ORDER BY p.id DESC")
    else:
        rows = await db.fetch(f"{PLACE_SELECT} WHERE p.owner_id = $1 GROUP BY p.id ORDER BY p.id DESC", u["id"])
    return [shape(p) for p in rows]


@router.post("/my/places")
async def create_place(req: Request, u: dict = Depends(require_admin)):
    b = await body(req)
    d = place_from_body(b)
    cols = list(d)
    pid = await db.fetchval(
        f"INSERT INTO places (owner_id, {','.join(cols)}) VALUES ($1, {','.join(f'${i + 2}' for i in range(len(cols)))}) RETURNING id",
        u["id"], *d.values())
    out = shape(await get_place(pid))
    out["announced"] = bool(b.get("notify", True)) and tg.bot is not None
    if out["announced"]:
        bg(announce_place(out, u["id"]))
    return out


@router.put("/my/places/{pid}")
async def update_place(pid: int, req: Request, u: dict = Depends(require_staff)):
    await own_place(pid, u)
    d = place_from_body(await body(req))
    sets = ", ".join(f"{k}=${i + 1}" for i, k in enumerate(d))
    await db.execute(f"UPDATE places SET {sets} WHERE id=${len(d) + 1}", *d.values(), pid)
    return shape(await get_place(pid))


@router.patch("/my/places/{pid}/seats")
async def set_seats(pid: int, req: Request, u: dict = Depends(require_staff)):
    await own_place(pid, u)
    v = (await body(req)).get("free_seats")
    v = None if v is None else max(0, round(num(v) or 0))
    await db.execute("UPDATE places SET free_seats=$1 WHERE id=$2", v, pid)
    return {"free_seats": v}


@router.delete("/my/places/{pid}")
async def delete_place(pid: int, u: dict = Depends(require_staff)):
    await own_place(pid, u)
    await db.execute("DELETE FROM places WHERE id=$1", pid)
    return {"ok": True}


@router.get("/my/bookings")
async def incoming(u: dict = Depends(require_staff)):
    if is_admin_user(u):
        rows = await db.fetch(f"{BOOKING_SELECT} ORDER BY b.id DESC LIMIT 200")
    else:
        rows = await db.fetch(f"{BOOKING_SELECT} WHERE p.owner_id = $1 ORDER BY b.id DESC LIMIT 200", u["id"])
    return [shape_b(b) for b in rows]


@router.post("/my/bookings/{bid}/status")
async def booking_status(bid: int, req: Request, u: dict = Depends(require_staff)):
    err = await set_booking_status(bid, (await body(req)).get("status"), u["id"])
    if err:
        bad(err)
    return {"ok": True}


@router.post("/my/ai-describe")
async def ai_describe(req: Request, u: dict = Depends(require_staff)):
    b = await body(req)
    name = s(b.get("name"), 120)
    if len(name) < 2:
        bad("Avval joy nomini kiriting")
    try:
        text = await describe_place(name, cat_of(b.get("category")).get("name", ""), s(b.get("address"), 300),
                                    s(b.get("extra"), 500), s(b.get("price"), 200))
    except AiError as e:
        print("AI Gateway:", e.status, e.reason)
        bad(str(e), 402 if e.status == 403 else 502)
    return {"text": text}


@router.post("/upload")
async def upload(req: Request, u: dict = Depends(require_staff)):
    m = re.match(r"^data:(image/(jpeg|png|webp));base64,(.+)$", str((await body(req)).get("data") or ""), re.S)
    if not m:
        bad("Rasm formati noto'g'ri (jpeg/png/webp)")
    buf = base64.b64decode(m.group(3))
    if len(buf) > 5 * 1024 * 1024:
        bad("Rasm 5 MB dan katta")
    fid = f"{int(time.time() * 1000)}-{secrets.token_hex(6)}"
    if storage_enabled:
        key = f"places/{fid}.{'jpg' if m.group(2) == 'jpeg' else m.group(2)}"
        await put_object(key, buf, m.group(1))
        return {"url": f"/uploads/{key}"}
    await db.execute("INSERT INTO uploads (id, mime, data) VALUES ($1,$2,$3)", fid, m.group(1), buf)
    return {"url": f"/uploads/{fid}"}


# ---------- admin panel ----------
@router.get("/admin/stats")
async def admin_stats(u: dict = Depends(require_admin)):
    return await get_stats()


@router.get("/admin/users")
async def admin_users(limit: int = 30, u: dict = Depends(require_admin)):
    return await recent_users(limit)


@router.get("/admin/admins")
async def admins(u: dict = Depends(require_admin)):
    return await list_admins()


@router.post("/admin/admins")
async def add_admin(req: Request, u: dict = Depends(require_admin)):
    if not is_super(u["id"]):
        bad("Adminlarni faqat bosh admin qo'sha oladi", 403)
    target = await find_user((await body(req)).get("query"))
    if not target:
        bad("Foydalanuvchi topilmadi. U avval botga /start yozgan bo'lishi kerak.", 404)
    await set_admin(target["id"], True)
    tg.notify(target["id"], "🛡 Siz <b>DUOVEL</b> admini etib tayinlandingiz!\nAdmin panel: /admin")
    from .bot import refresh_admin_commands
    bg(refresh_admin_commands())
    return await list_admins()


@router.delete("/admin/admins/{aid}")
async def remove_admin(aid: int, u: dict = Depends(require_admin)):
    if not is_super(u["id"]):
        bad("Adminlarni faqat bosh admin o'chira oladi", 403)
    if is_super(aid):
        bad("Bosh adminni o'chirib bo'lmaydi (ADMIN_IDS)")
    await set_admin(aid, False)
    from .bot import refresh_admin_commands
    bg(refresh_admin_commands())
    return await list_admins()
