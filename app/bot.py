"""Telegram bot (aiogram 3): /start, yaqin joylar, qidiruv, bronlar va admin panel."""
import asyncio
import hashlib
import json

from aiogram import BaseMiddleware, Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.types import (BotCommand, BotCommandScopeChat, BotCommandScopeDefault, CallbackQuery, FSInputFile,
                           InlineKeyboardButton, InlineKeyboardMarkup, KeyboardButton, MenuButtonWebApp, Message,
                           ReplyKeyboardMarkup, Update, WebAppInfo)

from . import db, tg
from .admins import admin_ids, find_user, is_admin_id, is_super, list_admins, set_admin
from .auth import ensure_user, forget_user, on_new_user
from .broadcast import notify_new_user, place_keyboard, send_to_all
from .config import BOT_TOKEN, HTTPS_APP, PUBLIC_DIR, PUBLIC_URL, app_url
from .shared import CATEGORIES, cat_of, distance_km, esc, fmt_km, hours_text, is_open
from .stats import get_stats

router = Router()
dp = Dispatcher()
dp.include_router(router)
WEBHOOK_PATH = "/tg/webhook"
WEBHOOK_SECRET = hashlib.sha256(f"duovel:{BOT_TOKEN}".encode()).hexdigest()[:48]
_tasks: set = set()
_welcome_photo: str | None = None

BTN_NEAR, BTN_CATS, BTN_BOOKINGS, BTN_ADMIN = "📍 Yaqin joylar", "🗂 Toifalar", "🗓 Bronlarim", "🛠 Admin panel"
MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"]


class AdminSG(StatesGroup):
    add_admin = State()
    broadcast = State()


def bg(coro) -> None:
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def ikb(rows) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[r for r in rows if r])


def wa(text: str, hash_: str = "") -> InlineKeyboardButton | None:
    """Mini App tugmasi (faqat HTTPS manzil bo'lsa)."""
    return InlineKeyboardButton(text=text, web_app=WebAppInfo(url=app_url(hash_))) if HTTPS_APP else None


def cb(text: str, data: str) -> InlineKeyboardButton:
    return InlineKeyboardButton(text=text, callback_data=data)


async def main_keyboard(uid: int) -> ReplyKeyboardMarkup:
    rows = [[KeyboardButton(text=BTN_NEAR, request_location=True)],
            [KeyboardButton(text=BTN_CATS), KeyboardButton(text=BTN_BOOKINGS)]]
    if await is_admin_id(uid):
        rows.append([KeyboardButton(text=BTN_ADMIN)])
    return ReplyKeyboardMarkup(keyboard=rows, resize_keyboard=True, input_field_placeholder="Joy nomini yozing…")


# ---------- har bir yangilanishda foydalanuvchini bazaga yozamiz ----------
class UserMiddleware(BaseMiddleware):
    async def __call__(self, handler, event, data):
        u = data.get("event_from_user")
        if u and not u.is_bot:
            data["user"] = await ensure_user(u.model_dump())
        return await handler(event, data)


router.message.outer_middleware(UserMiddleware())
router.callback_query.outer_middleware(UserMiddleware())


# ---------- /start ----------
def welcome_text(name: str) -> str:
    return (
        f"Assalomu alaykum, <b>{esc(name)}</b>! 👋\n\n"
        "<b>DUOVEL</b> — shahringizdagi barcha manzillar bitta joyda:\n\n"
        "🍽 Restoran va kafelar\n🏨 Mehmonxonalar\n🎮 Game clublar\n🚕 Taksi\n"
        "🏥 Shifoxonalar\n🛒 Bozor va do'konlar\n🌳 Bog' va parklar\n🏧 Bank va bankomatlar\n\n"
        "🗺 Xaritada qidiruv · ⭐ Reyting va izohlar · 🗓 Onlayn bron\n\n"
        "👇 Ilovani ochish uchun tugmani bosing yoki shunchaki joy nomini yozing."
    )


def welcome_kb() -> InlineKeyboardMarkup:
    rows = [[wa("🚀 DUOVEL'ni ochish")], [wa("🗺 Xaritadan qidirish", "/map")]]
    cats = [wa(f"{c['icon']} {c['name']}", f"/category/{c['id']}") if HTTPS_APP else cb(f"{c['icon']} {c['name']}", f"cat:{c['id']}")
            for c in CATEGORIES]
    rows += [cats[i:i + 2] for i in range(0, len(cats), 2)]
    return ikb([[b for b in r if b] for r in rows])


@router.message(CommandStart())
async def start(m: Message, command: CommandObject, state: FSMContext):
    global _welcome_photo
    await state.clear()
    payload = (command.args or "").strip()
    if payload.startswith("place_") and payload[6:].isdigit():
        if await send_place_card(m.chat.id, int(payload[6:])):
            return
    text, kb = welcome_text(m.from_user.first_name or ""), welcome_kb()
    try:
        photo = _welcome_photo or FSInputFile(PUBLIC_DIR / "img" / "hero.jpg")
        msg = await m.answer_photo(photo, caption=text, reply_markup=kb)
        _welcome_photo = msg.photo[-1].file_id
    except Exception as e:  # noqa: BLE001
        print("welcome photo:", e)
        await m.answer(text, reply_markup=kb)
    await m.answer("📍 Yaqin atrofdagi joylarni ko'rish uchun pastdagi <b>«Yaqin joylar»</b> tugmasini bosing.",
                   reply_markup=await main_keyboard(m.from_user.id))


async def send_place_card(chat_id: int, pid: int) -> bool:
    p = await db.fetchrow("SELECT * FROM places WHERE id=$1", pid)
    if not p:
        return False
    p["images"] = json.loads(p["images"] or "[]")
    cat = cat_of(p["category"])
    text = (f"{cat['icon']} <b>{esc(p['name'])}</b> {'🟢 ochiq' if is_open(p) else '🔴 yopiq'}\n"
            + (f"📌 {esc(p['address'])}\n" if p["address"] else "") + f"🕒 {hours_text(p)}"
            + (f"\n📞 {esc(p['phone'])}" if p["phone"] else "") + (f"\n\n{esc(p['description'][:400])}" if p["description"] else ""))
    img = p["images"][0] if p["images"] else None
    kb = place_keyboard(p)
    try:
        if img and HTTPS_APP:
            await tg.bot.send_photo(chat_id, img if img.startswith("http") else PUBLIC_URL + img, caption=text[:1024], reply_markup=kb)
            return True
    except Exception as e:  # noqa: BLE001
        print("place card photo:", e)
    await tg.bot.send_message(chat_id, text, reply_markup=kb)
    return True


@router.message(Command("help"))
async def help_(m: Message):
    await m.answer("ℹ️ <b>Buyruqlar</b>\n/start — bosh menyu\n/joylar — toifalar\n/bronlarim — mening bronlarim\n"
                   "📍 Joylashuv yuboring — yaqin joylar\nJoy nomini yozing — qidiruv natijalari", reply_markup=await main_keyboard(m.from_user.id))


@router.message(Command("cancel"))
async def cancel(m: Message, state: FSMContext):
    await state.clear()
    await m.answer("Bekor qilindi.", reply_markup=await main_keyboard(m.from_user.id))


@router.message(Command("joylar"))
@router.message(F.text == BTN_CATS)
async def categories(m: Message):
    counts = {r["category"]: r["c"] for r in await db.fetch("SELECT category, COUNT(*)::int AS c FROM places GROUP BY category")}
    btns = [wa(f"{c['icon']} {c['name']} ({counts.get(c['id'], 0)})", f"/category/{c['id']}") if HTTPS_APP
            else cb(f"{c['icon']} {c['name']} ({counts.get(c['id'], 0)})", f"cat:{c['id']}") for c in CATEGORIES]
    await m.answer("🗂 Toifani tanlang:", reply_markup=ikb([btns[i:i + 2] for i in range(0, len(btns), 2)]))


@router.callback_query(F.data.startswith("cat:"))
async def cat_cb(c: CallbackQuery):
    await c.answer()
    rows = await db.fetch("SELECT * FROM places WHERE category=$1 ORDER BY featured DESC, id LIMIT 10", c.data[4:])
    await c.message.answer("\n\n".join(map(place_line, rows)) if rows else "Bu toifada hozircha joy yo'q.")


def place_line(p: dict, km: float | None = None) -> str:
    return (f"{cat_of(p['category'])['icon']} <b>{esc(p['name'])}</b> {'🟢' if is_open(p) else '🔴'}"
            + (f" · {fmt_km(km)}" if km is not None else "") + f"\n🕒 {hours_text(p)}"
            + (f"\n📌 {esc(p['address'])}" if p.get("address") else "") + (f"\n📞 {esc(p['phone'])}" if p.get("phone") else ""))


@router.message(Command("bronlarim"))
@router.message(F.text == BTN_BOOKINGS)
async def bookings(m: Message):
    rows = await db.fetch("SELECT b.*, p.name FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.user_id=$1 ORDER BY b.id DESC LIMIT 10", m.from_user.id)
    if not rows:
        return await m.answer("Sizda hali bronlar yo'q.", reply_markup=ikb([[wa("🚀 Joy tanlash")]]) if HTTPS_APP else None)
    st = {"pending": "⏳", "confirmed": "✅", "rejected": "❌", "cancelled": "🚫", "expired": "⌛"}
    await m.answer("\n".join(f"{st.get(b['status'], '•')} #{b['id']} <b>{esc(b['name'])}</b> — {b['date']} {b['time']}, {b['people']} kishi" for b in rows),
                   reply_markup=ikb([[wa("📋 Barcha bronlar", "/bookings")]]) if HTTPS_APP else None)


@router.message(F.location)
async def location(m: Message):
    lat, lng = m.location.latitude, m.location.longitude
    await db.execute("UPDATE users SET lat=$1, lng=$2, loc_at=TO_CHAR(NOW() AT TIME ZONE 'utc','YYYY-MM-DD HH24:MI:SS') WHERE id=$3", lat, lng, m.from_user.id)
    rows = await db.fetch("SELECT * FROM places WHERE lat IS NOT NULL")
    near = sorted(((distance_km(lat, lng, p["lat"], p["lng"]), p) for p in rows), key=lambda x: x[0])[:5]
    if not near:
        return await m.answer("Atrofda hozircha joylar yo'q.")
    kb = [[wa(f"{cat_of(p['category'])['icon']} {p['name']} · {fmt_km(km)}", f"/place/{p['id']}")] for km, p in near]
    kb.append([wa("🗺 Hammasini xaritada ko'rish", "/map")])
    await m.answer("📍 <b>Sizga eng yaqin joylar:</b>\n\n" + "\n\n".join(place_line(p, km) for km, p in near)
                   + "\n\n🔔 Endi yaqiningizda yangi joy ochilsa, sizga xabar beramiz!",
                   reply_markup=ikb(kb) if HTTPS_APP else None)


@router.message(F.contact)
async def contact(m: Message):
    c = m.contact
    if c.user_id != m.from_user.id:
        return await m.answer("Iltimos, o'zingizning raqamingizni ulashing.")
    phone = c.phone_number if c.phone_number.startswith("+") else f"+{c.phone_number}"
    await db.execute("UPDATE users SET phone=$1 WHERE id=$2", phone, m.from_user.id)
    forget_user(m.from_user.id)
    await m.answer(f"✅ Raqam saqlandi: {phone}", reply_markup=await main_keyboard(m.from_user.id))


# ---------- bron tasdiqlash (joy egasi / admin) ----------
@router.callback_query(F.data.regexp(r"^bk:(confirmed|rejected):(\d+)$"))
async def booking_cb(c: CallbackQuery):
    from .api import set_booking_status
    _, status, bid = c.data.split(":")
    err = await set_booking_status(int(bid), status, c.from_user.id)
    if err:
        return await c.answer(err, show_alert=True)
    await c.answer("Tasdiqlandi" if status == "confirmed" else "Rad etildi")
    mark = "\n\n✅ <b>Tasdiqlandi</b>" if status == "confirmed" else "\n\n❌ <b>Rad etildi</b>"
    try:
        await c.message.edit_text(esc(c.message.text or f"Bron #{bid}") + mark)
    except Exception:  # noqa: BLE001
        pass


# ======================= ADMIN PANEL =======================
def admin_menu_kb() -> InlineKeyboardMarkup:
    return ikb([
        [cb("📊 Kunlik statistika", "adm:stats"), cb("📆 Oylik", "adm:month")],
        [cb("👥 Adminlar", "adm:admins"), cb("📢 Xabar yuborish", "adm:bc")],
        [cb("🆕 Oxirgi foydalanuvchilar", "adm:users")],
        [wa("➕ Yangi joy qo'shish", "/admin/place/new")],
        [wa("🖥 To'liq admin panel", "/admin")],
    ])


ADMIN_MENU_TEXT = ("🛠 <b>DUOVEL admin panel</b>\n\nStatistika, adminlar va xabar yuborish shu yerda.\n"
                   "Joy qo'shsangiz — barcha foydalanuvchilarga avtomatik xabar boradi (yaqin atrofdagilarga masofa bilan).")


@router.message(Command("admin"))
@router.message(F.text == BTN_ADMIN)
async def admin_menu(m: Message, state: FSMContext):
    if not await is_admin_id(m.from_user.id):
        return await m.answer("Bu bo'lim faqat adminlar uchun.")
    await state.clear()
    await m.answer(ADMIN_MENU_TEXT, reply_markup=admin_menu_kb())


async def admin_only(c: CallbackQuery) -> bool:
    if await is_admin_id(c.from_user.id):
        return True
    await c.answer("Faqat adminlar uchun", show_alert=True)
    return False


async def edit(c: CallbackQuery, text: str, kb: InlineKeyboardMarkup):
    try:
        await c.message.edit_text(text, reply_markup=kb, disable_web_page_preview=True)
    except Exception:  # noqa: BLE001  (o'zgarmagan matn yoki rasmli xabar)
        await c.message.answer(text, reply_markup=kb, disable_web_page_preview=True)


def fmt_day(d: str) -> str:
    return f"{d[8:10]}.{d[5:7]}"


def stats_text(s: dict) -> str:
    t = s["totals"]
    days = s["daily"][-7:]
    peak = max([d["active"] for d in days] + [1])
    bars = "\n".join(
        f"{fmt_day(d['day'])} {'▇' * max(1 if d['active'] else 0, round(d['active'] / peak * 8)):<8} "
        f"+{d['users']} · {d['active']} faol · {d['bookings']} bron" for d in days)
    top = "\n".join(f"{i}. {esc(p['name'])} — {p['bookings']} ta" for i, p in enumerate(s["top_places"], 1))
    return (f"📊 <b>DUOVEL statistikasi</b> — {fmt_day(s['today'])}.{s['today'][:4]}\n\n"
            f"👥 <b>Foydalanuvchilar</b>\n"
            f"├ Jami: <b>{t['users']}</b> (botni bloklagan: {t['blocked']})\n"
            f"├ Bugun yangi: <b>+{t['users_today']}</b> · bu oy: +{t['users_month']}\n"
            f"└ Bugun faol: <b>{t['active_today']}</b> · bu oy faol: {t['active_month']}\n\n"
            f"🗓 <b>Bronlar</b>\n"
            f"├ Bugun: <b>{t['bookings_today']}</b> · bu oy: {t['bookings_month']} · jami: {t['bookings']}\n"
            f"└ Kutilmoqda: {t['bookings_pending']}\n\n"
            f"📍 Joylar: <b>{t['places']}</b> (bu oy +{t['places_month']}) · 💬 Izohlar: {t['reviews']}\n\n"
            f"📈 <b>Oxirgi 7 kun</b> (yangi · faol · bron)\n<code>{bars}</code>"
            + (f"\n\n🏆 <b>Bu oy eng ko'p bron qilingan</b>\n{top}" if top else ""))


def month_text(s: dict) -> str:
    rows = []
    for mo in s["monthly"][-6:]:
        y, mm = mo["month"].split("-")
        rows.append(f"<b>{MONTHS[int(mm) - 1]} {y}</b>\n  👤 +{mo['users']} yangi · 🔥 {mo['active']} faol · 🗓 {mo['bookings']} bron")
    t = s["totals"]
    return ("📆 <b>Oylik statistika</b> (oxirgi 6 oy)\n\n" + "\n".join(rows)
            + f"\n\n👥 Jami foydalanuvchilar: <b>{t['users']}</b>\n🗓 Jami bronlar: <b>{t['bookings']}</b>")


BACK = [cb("⬅️ Orqaga", "adm:menu")]


@router.callback_query(F.data == "adm:menu")
async def adm_menu_cb(c: CallbackQuery, state: FSMContext):
    if await admin_only(c):
        await state.clear()
        await c.answer()
        await edit(c, ADMIN_MENU_TEXT, admin_menu_kb())


@router.callback_query(F.data == "adm:stats")
async def adm_stats(c: CallbackQuery):
    if await admin_only(c):
        await c.answer()
        await edit(c, stats_text(await get_stats()), ikb([[cb("🔄 Yangilash", "adm:stats"), cb("📆 Oylik", "adm:month")],
                                                         [wa("📈 Grafiklar", "/admin")], BACK]))


@router.callback_query(F.data == "adm:month")
async def adm_month(c: CallbackQuery):
    if await admin_only(c):
        await c.answer()
        await edit(c, month_text(await get_stats()), ikb([[cb("📊 Kunlik", "adm:stats")], BACK]))


@router.callback_query(F.data == "adm:users")
async def adm_users(c: CallbackQuery):
    if not await admin_only(c):
        return
    await c.answer()
    rows = await db.fetch("SELECT id, first_name, last_name, username, created_at, blocked FROM users ORDER BY created_at DESC LIMIT 15")
    lines = [f"{'🚫' if r['blocked'] else '•'} {esc(' '.join(x for x in [r['first_name'], r['last_name']] if x) or '—')}"
             + (f" @{esc(r['username'])}" if r["username"] else "") + f" · <code>{r['id']}</code> · {r['created_at'][:10]}" for r in rows]
    await edit(c, "🆕 <b>Oxirgi 15 foydalanuvchi</b>\n\n" + "\n".join(lines), ikb([BACK]))


async def admins_view(uid: int) -> tuple[str, InlineKeyboardMarkup]:
    admins = await list_admins()
    lines = [f"{'👑' if a['super'] else '🛡'} {esc(a['name'])}" + (f" @{esc(a['username'])}" if a["username"] else "") + f" · <code>{a['id']}</code>"
             for a in admins]
    rows = []
    if is_super(uid):
        rows.append([cb("➕ Admin qo'shish", "adm:add")])
        rows += [[cb(f"❌ {a['name'][:28]}", f"adm:rm:{a['id']}")] for a in admins if not a["super"]]
    rows.append(BACK)
    note = "" if is_super(uid) else "\n\nAdmin qo'shish/o'chirish — faqat bosh admin."
    return "👥 <b>Adminlar</b>\n👑 — bosh admin (ADMIN_IDS)\n\n" + "\n".join(lines) + note, ikb(rows)


@router.callback_query(F.data == "adm:admins")
async def adm_admins(c: CallbackQuery, state: FSMContext):
    if await admin_only(c):
        await state.clear()
        await c.answer()
        await edit(c, *await admins_view(c.from_user.id))


@router.callback_query(F.data == "adm:add")
async def adm_add(c: CallbackQuery, state: FSMContext):
    if not await admin_only(c):
        return
    if not is_super(c.from_user.id):
        return await c.answer("Faqat bosh admin", show_alert=True)
    await c.answer()
    await state.set_state(AdminSG.add_admin)
    await c.message.answer("➕ Yangi admin: uning <b>Telegram ID</b> raqamini yoki <b>@username</b>ini yuboring "
                           "(yoki uning xabarini shu yerga forward qiling).\n\n"
                           "⚠️ U avval botga /start yozgan bo'lishi kerak. Bekor qilish: /cancel")


@router.message(AdminSG.add_admin)
async def adm_add_msg(m: Message, state: FSMContext):
    if not is_super(m.from_user.id):
        return await state.clear()
    fo = m.forward_origin
    query = str(fo.sender_user.id) if fo is not None and getattr(fo, "sender_user", None) else (m.text or "")
    u = await find_user(query)
    if not u:
        return await m.answer("❗ Foydalanuvchi topilmadi. ID yoki @username ni tekshiring — u botga /start yozgan bo'lishi kerak. Bekor qilish: /cancel")
    await state.clear()
    await set_admin(u["id"], True)
    bg(refresh_admin_commands())
    name = " ".join(x for x in [u["first_name"], u["last_name"]] if x) or str(u["id"])
    tg.notify(u["id"], "🛡 Siz <b>DUOVEL</b> admini etib tayinlandingiz!\nAdmin panel: /admin")
    await m.answer(f"✅ <b>{esc(name)}</b> admin qilindi.")
    text, kb = await admins_view(m.from_user.id)
    await m.answer(text, reply_markup=kb)


@router.callback_query(F.data.regexp(r"^adm:rm:(\d+)$"))
async def adm_rm(c: CallbackQuery):
    if not is_super(c.from_user.id):
        return await c.answer("Faqat bosh admin", show_alert=True)
    aid = int(c.data.split(":")[2])
    if is_super(aid):
        return await c.answer("Bosh adminni o'chirib bo'lmaydi", show_alert=True)
    await set_admin(aid, False)
    bg(refresh_admin_commands())
    tg.notify(aid, "ℹ️ Sizning DUOVEL adminlik huquqingiz olib tashlandi.")
    await c.answer("Adminlikdan olindi")
    await edit(c, *await admins_view(c.from_user.id))


# ---------- xabar yuborish (broadcast) ----------
@router.callback_query(F.data == "adm:bc")
async def adm_bc(c: CallbackQuery, state: FSMContext):
    if not await admin_only(c):
        return
    from . import broadcast
    if broadcast.running:
        return await c.answer("Hozir boshqa xabar yuborilmoqda, kuting", show_alert=True)
    await c.answer()
    await state.set_state(AdminSG.broadcast)
    await c.message.answer("📢 Barcha foydalanuvchilarga yuboriladigan xabarni yuboring (matn, rasm, video — istalgan).\n"
                           "Avval sizga ko'rsatiladi, tasdiqlagandan keyin yuboriladi. Bekor qilish: /cancel")


@router.message(AdminSG.broadcast)
async def adm_bc_msg(m: Message, state: FSMContext):
    if not await is_admin_id(m.from_user.id):
        return await state.clear()
    await state.update_data(chat_id=m.chat.id, message_id=m.message_id)
    n = await db.fetchval("SELECT COUNT(*) FROM users WHERE blocked = 0")
    await m.answer(f"👆 Shu xabar <b>{n}</b> ta foydalanuvchiga yuborilsinmi?",
                   reply_markup=ikb([[cb("✅ Yuborish", "bc:go"), cb("❌ Bekor qilish", "bc:no")]]))


@router.callback_query(F.data == "bc:no")
async def bc_no(c: CallbackQuery, state: FSMContext):
    await state.clear()
    await c.answer("Bekor qilindi")
    await edit(c, "❌ Xabar yuborish bekor qilindi.", ikb([BACK]))


@router.callback_query(F.data == "bc:go")
async def bc_go(c: CallbackQuery, state: FSMContext):
    if not await admin_only(c):
        return
    from . import broadcast
    data = await state.get_data()
    await state.clear()
    if not data.get("message_id"):
        return await c.answer("Xabar topilmadi, qaytadan boshlang", show_alert=True)
    if broadcast.running:
        return await c.answer("Hozir boshqa xabar yuborilmoqda", show_alert=True)
    await c.answer("Yuborilmoqda…")
    chat_id, msg_id = c.message.chat.id, c.message.message_id

    async def status(text: str, kb=None):
        try:
            await tg.bot.edit_message_text(text, chat_id=chat_id, message_id=msg_id, reply_markup=kb)
        except Exception:  # noqa: BLE001  (matn o'zgarmagan bo'lsa)
            pass

    async def run():
        await status("⏳ Yuborilmoqda…")
        res = await send_to_all(lambda u: tg.bot.copy_message(u["id"], data["chat_id"], data["message_id"]),
                                lambda i, r: status(f"⏳ Yuborilmoqda… {i}/{r['total']}"))
        await status(f"✅ <b>Xabar yuborildi</b>\n\n📬 Yetkazildi: {res['sent']} / {res['total']}\n"
                     f"🚫 Botni bloklagan: {res['blocked']}" + (f"\n⚠️ Xato: {res['failed']}" if res["failed"] else ""),
                     ikb([BACK]))
    bg(run())


# ---------- oddiy matn — joy qidirish ----------
@router.message(F.text & ~F.text.startswith("/"))
async def search(m: Message):
    q = m.text.strip()[:60].lower()
    rows = await db.fetch("SELECT * FROM places WHERE LOWER(name) LIKE $1 OR LOWER(description) LIKE $1 OR LOWER(address) LIKE $1 LIMIT 5", f"%{q}%")
    if not rows:
        return await m.answer(f"«{esc(m.text.strip()[:60])}» bo'yicha hech narsa topilmadi. Ilovada toifalar yoki xarita orqali qidirib ko'ring.",
                              reply_markup=ikb([[wa("🗺 Xaritadan qidirish", "/map")]]) if HTTPS_APP else None)
    kb = [[wa(f"📍 {p['name']}", f"/place/{p['id']}")] for p in rows]
    await m.answer("🔎 <b>Topilgan joylar:</b>\n\n" + "\n\n".join(map(place_line, rows)), reply_markup=ikb(kb) if HTTPS_APP else None)


# ======================= ishga tushirish =======================
USER_COMMANDS = [BotCommand(command="start", description="Bosh menyu"), BotCommand(command="joylar", description="Toifalar"),
                 BotCommand(command="bronlarim", description="Mening bronlarim"), BotCommand(command="help", description="Yordam")]


async def refresh_admin_commands() -> None:
    if not tg.bot:
        return
    for aid in await admin_ids():
        try:
            await tg.bot.set_my_commands([*USER_COMMANDS, BotCommand(command="admin", description="🛠 Admin panel")],
                                         scope=BotCommandScopeChat(chat_id=aid))
        except Exception as e:  # noqa: BLE001  (admin botga hali yozmagan bo'lsa)
            print(f"admin buyruqlari ({aid}):", e)


async def start_bot() -> None:
    if not BOT_TOKEN:
        print("⚠️  BOT_TOKEN berilmagan — bot ishga tushmaydi (faqat Mini App serveri ishlaydi).")
        return
    tg.bot = Bot(BOT_TOKEN, default=DefaultBotProperties(parse_mode="HTML"))
    me = await tg.bot.get_me()
    tg.bot_username = me.username
    on_new_user(notify_new_user)
    print(f"🤖 Bot: @{me.username}")
    await tg.bot.set_my_commands(USER_COMMANDS, scope=BotCommandScopeDefault())
    bg(refresh_admin_commands())
    if HTTPS_APP:
        await tg.bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="DUOVEL", web_app=WebAppInfo(url=app_url())))
        await tg.bot.set_webhook(f"{PUBLIC_URL}{WEBHOOK_PATH}", secret_token=WEBHOOK_SECRET,
                                 allowed_updates=["message", "callback_query"], drop_pending_updates=False)
        print(f"🔗 Webhook: {PUBLIC_URL}{WEBHOOK_PATH}")
    else:
        await tg.bot.delete_webhook()
        bg(dp.start_polling(tg.bot, handle_signals=False, allowed_updates=["message", "callback_query"]))
        print("🔄 Bot long polling rejimida (PUBLIC_URL https emas — Mini App tugmalari o'chirilgan).")


async def feed_webhook(data: dict) -> None:
    await dp.feed_update(tg.bot, Update.model_validate(data, context={"bot": tg.bot}))


async def stop_bot() -> None:
    if tg.bot:
        await tg.bot.session.close()

