"""Telegram WebApp initData tekshiruvi, foydalanuvchini bazaga yozish va kunlik faollik."""
import asyncio
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from fastapi import Header, HTTPException

from . import db
from .config import ALLOW_DEV_AUTH, BOT_TOKEN
from .shared import now_tk, utc_now_str

MAX_AGE_SEC = 24 * 3600
_new_user_hook = None  # bot o'rnatadi: yangi foydalanuvchi haqida adminlarga xabar
_seen: dict[int, str] = {}
_tasks: set = set()


def on_new_user(fn) -> None:
    global _new_user_hook
    _new_user_hook = fn


def verify_init_data(init_data: str) -> dict | None:
    if not init_data or not BOT_TOKEN:
        return None
    params = dict(parse_qsl(init_data, keep_blank_values=True))
    h = params.pop("hash", None)
    if not h:
        return None
    check = "\n".join(f"{k}={v}" for k, v in sorted(params.items()))
    secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    calc = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(calc, h):
        return None
    auth_date = int(params.get("auth_date") or 0)
    if not auth_date or time.time() - auth_date > MAX_AGE_SEC:
        return None
    try:
        return json.loads(params.get("user") or "null")
    except json.JSONDecodeError:
        return None


async def touch(user_id: int) -> None:
    """Bugungi faollikni bir marta yozadi (statistika uchun)."""
    day = now_tk().strftime("%Y-%m-%d")
    if _seen.get(user_id) == day:
        return
    _seen[user_id] = day
    try:
        await db.execute("INSERT INTO visits (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING", user_id, day)
        await db.execute("UPDATE users SET last_seen=$1 WHERE id=$2", utc_now_str(), user_id)
    except Exception as e:  # noqa: BLE001
        _seen.pop(user_id, None)
        print("touch:", e)


_cache: dict[int, tuple[float, tuple, dict]] = {}
CACHE_SEC = 20  # har so'rovda bazaga yozmaslik uchun qisqa kesh


def forget_user(uid: int) -> None:
    """Foydalanuvchi ma'lumoti o'zgarganda (admin, telefon) keshni tozalash."""
    _cache.pop(int(uid), None)


async def ensure_user(tg: dict) -> dict:
    uid = int(tg["id"])
    vals = (tg.get("first_name") or "", tg.get("last_name") or "", tg.get("username") or "", tg.get("language_code") or "")
    hit = _cache.get(uid)
    if hit and hit[1] == vals and time.monotonic() - hit[0] < CACHE_SEC:
        await touch(uid)
        return dict(hit[2])
    # xmax = 0 — qator hozirgina qo'shilgan (yangi foydalanuvchi)
    user = await db.fetchrow(
        """INSERT INTO users (id, first_name, last_name, username, language_code) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (id) DO UPDATE SET first_name=EXCLUDED.first_name, last_name=EXCLUDED.last_name,
             username=EXCLUDED.username, language_code=EXCLUDED.language_code, blocked=0
           RETURNING *, (xmax = 0) AS _inserted""", uid, *vals)
    inserted = user.pop("_inserted")
    _cache[uid] = (time.monotonic(), vals, user)
    await touch(uid)
    if inserted and _new_user_hook:
        t = asyncio.create_task(_new_user_hook(user))
        _tasks.add(t)
        t.add_done_callback(_done)
    return user


def _done(t: asyncio.Task) -> None:
    _tasks.discard(t)
    if not t.cancelled() and t.exception():
        print("new user hook xato:", repr(t.exception()))


async def current_user(x_telegram_init_data: str = Header(default=""), x_dev_user: str = Header(default="")) -> dict:
    """FastAPI dependency: Mini App so'rovidagi Telegram imzosini tekshiradi."""
    tg = verify_init_data(x_telegram_init_data)
    if not tg and ALLOW_DEV_AUTH:  # lokal sinov: brauzerda Telegramsiz
        tg = {"id": int(x_dev_user or 1), "first_name": "Test", "last_name": "Foydalanuvchi", "username": "test_user"}
    if not tg:
        raise HTTPException(401, "Avtorizatsiya xatosi. Ilovani Telegram orqali oching.")
    return await ensure_user(tg)
