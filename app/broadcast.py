"""Ko'pchilikka xabar: yangi joy e'loni, admin xabari, yangi foydalanuvchi haqida adminlarga xabar.
Telegram limiti ~30 xabar/soniya — ketma-ket yuboramiz; RetryAfter'da kutamiz, Forbidden'da `blocked` belgilaymiz."""
import asyncio

from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError, TelegramRetryAfter
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from . import db, tg
from .admins import admin_ids
from .config import HTTPS_APP, PUBLIC_URL, app_url
from .shared import cat_of, distance_km, esc, fmt_km, hours_text

NEAR_KM = 5
GAP = 0.04
running = False


async def _deliver(uid: int, send) -> str:
    for _ in range(4):
        try:
            await send()
            return "ok"
        except TelegramRetryAfter as e:
            await asyncio.sleep(e.retry_after + 0.25)
        except TelegramForbiddenError:
            await db.execute("UPDATE users SET blocked=1 WHERE id=$1", uid)
            return "blocked"
        except TelegramBadRequest as e:
            if "chat not found" in str(e).lower() or "deactivated" in str(e).lower():
                await db.execute("UPDATE users SET blocked=1 WHERE id=$1", uid)
                return "blocked"
            print(f"broadcast({uid}):", e)
            return "failed"
        except Exception as e:  # noqa: BLE001
            print(f"broadcast({uid}):", e)
            return "failed"
    return "failed"


async def send_to_all(send, on_progress=None) -> dict:
    """send(user) — bitta foydalanuvchiga xabar yuboruvchi korutina."""
    global running
    users = await db.fetch("SELECT id, lat, lng FROM users WHERE blocked = 0 ORDER BY id")
    res = {"total": len(users), "sent": 0, "blocked": 0, "failed": 0}
    running = True
    try:
        for i, u in enumerate(users, 1):
            r = await _deliver(int(u["id"]), lambda u=u: send(u))
            res["sent" if r == "ok" else r] += 1
            if on_progress and i % 25 == 0:
                await on_progress(i, res)
            await asyncio.sleep(GAP)
    finally:
        running = False
    return res


def place_keyboard(place: dict) -> InlineKeyboardMarkup | None:
    rows = []
    if HTTPS_APP:
        rows.append([InlineKeyboardButton(text="👉 Tashrif buyurish uchun bosing", web_app=WebAppInfo(url=app_url(f"/place/{place['id']}")))])
    if place.get("lat") is not None:
        rows.append([InlineKeyboardButton(text="🧭 Yo'nalish", url=f"https://www.google.com/maps/dir/?api=1&destination={place['lat']},{place['lng']}")])
    return InlineKeyboardMarkup(inline_keyboard=rows) if rows else None


def announce_text(place: dict, km: float | None) -> str:
    cat = cat_of(place["category"])
    near = km is not None and km <= NEAR_KM
    head = (f"📍 <b>Sizga yaqin joyda yangi {cat['noun']} qo'shildi!</b>" if near
            else f"🆕 <b>DUOVEL'da yangi {cat['noun']} qo'shildi!</b>")
    lines = [head, "", f"{cat['icon']} <b>{esc(place['name'])}</b>"]
    if place.get("address"):
        lines.append(f"📌 {esc(place['address'])}" + (f" · {fmt_km(km)}" if km is not None else ""))
    elif km is not None:
        lines.append(f"📏 Sizdan {fmt_km(km)} uzoqlikda")
    lines.append(f"🕒 {hours_text(place)}")
    if place.get("price"):
        lines.append(f"💰 {esc(place['price'])}")
    desc = place.get("description") or ""
    if desc:
        lines.append("\n" + esc(desc[:300]) + ("…" if len(desc) > 300 else ""))
    lines += ["", "Tashrif buyurish uchun pastdagi tugmani bosing 👇"]
    return "\n".join(lines)


async def announce_place(place: dict, by_user_id: int | None = None) -> dict | None:
    """Yangi joy haqida barcha foydalanuvchilarga xabar. Joylashuvi ma'lum bo'lganlarga — masofa bilan."""
    if not tg.bot:
        return None
    img = (place.get("images") or [None])[0]
    photo = {"v": (img if img.startswith("http") else PUBLIC_URL + img) if img and HTTPS_APP else None}
    kb = place_keyboard(place)
    near = 0

    async def send(u):
        nonlocal near
        km = (distance_km(u["lat"], u["lng"], place["lat"], place["lng"])
              if u.get("lat") is not None and place.get("lat") is not None else None)
        if km is not None and km <= NEAR_KM:
            near += 1
        text = announce_text(place, km)
        if photo["v"]:
            try:
                m = await tg.bot.send_photo(u["id"], photo["v"], caption=text[:1024], reply_markup=kb)
                photo["v"] = m.photo[-1].file_id  # keyingilarga Telegram'dagi nusxa
                return
            except TelegramBadRequest as e:
                if "chat not found" in str(e).lower():
                    raise
                print("announce: rasm yuborilmadi, matn bilan davom etamiz:", e)
                photo["v"] = None
        await tg.bot.send_message(u["id"], text, reply_markup=kb, disable_web_page_preview=True)

    res = await send_to_all(send)
    res["near"] = near
    if by_user_id:
        tg.notify(by_user_id, f"📢 <b>{esc(place['name'])}</b> haqida xabar yuborildi.\n"
                              f"✅ Yetkazildi: {res['sent']} (yaqin atrofdagilar: {near})\n"
                              f"🚫 Botni bloklagan: {res['blocked']}" + (f"\n⚠️ Xato: {res['failed']}" if res["failed"] else ""))
    return res


async def notify_new_user(u: dict) -> None:
    """Yangi foydalanuvchi haqida adminlarga xabar."""
    if not tg.bot:
        return
    total = await db.fetchval("SELECT COUNT(*) FROM users")
    today = await db.fetchval("SELECT COUNT(*) FROM visits v JOIN users u ON u.id = v.user_id WHERE v.day = TO_CHAR(NOW() AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD')")
    name = " ".join(x for x in [u.get("first_name"), u.get("last_name")] if x) or "—"
    text = (f"👤 <b>Botga yangi foydalanuvchi qo'shildi!</b>\n\n"
            f"Ism: <b>{esc(name)}</b>\n"
            + (f"Username: @{esc(u['username'])}\n" if u.get("username") else "")
            + f"ID: <code>{u['id']}</code>"
            + (f"\nTil: {esc(u['language_code'])}" if u.get("language_code") else "")
            + f"\n\n👥 Jami foydalanuvchilar: <b>{total}</b> · bugun faol: {today}")
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="📊 Statistika", callback_data="adm:stats")]])
    for aid in await admin_ids():
        if aid != int(u["id"]):
            tg.notify(aid, text, kb)
