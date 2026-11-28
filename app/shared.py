"""Umumiy yordamchilar: toifalar, ish vaqti, masofa, HTML escape."""
import math
from datetime import datetime, timedelta, timezone

CATEGORIES = [
    {"id": "taxi", "name": "Taksi", "icon": "🚕", "noun": "taksi xizmati"},
    {"id": "restaurant", "name": "Restoran va kafe", "icon": "🍽️", "noun": "restoran"},
    {"id": "hotel", "name": "Mehmonxona", "icon": "🏨", "noun": "mehmonxona"},
    {"id": "game", "name": "Game club", "icon": "🎮", "noun": "game club"},
    {"id": "hospital", "name": "Shifoxona", "icon": "🏥", "noun": "shifoxona"},
    {"id": "market", "name": "Bozor va do'kon", "icon": "🛒", "noun": "do'kon"},
    {"id": "park", "name": "Bog' va parklar", "icon": "🌳", "noun": "park"},
    {"id": "bank", "name": "Bank va bankomat", "icon": "🏧", "noun": "bank"},
]
CAT_IDS = {c["id"] for c in CATEGORIES}
TASHKENT = timezone(timedelta(hours=5))


def cat_of(cid: str) -> dict:
    return next((c for c in CATEGORIES if c["id"] == cid), {"id": cid, "name": cid, "icon": "📍", "noun": "joy"})


def esc(s) -> str:
    return str(s if s is not None else "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def now_tk() -> datetime:
    return datetime.now(TASHKENT)


def utc_now_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _min(t) -> int:
    try:
        h, m = str(t or "0:0").split(":")[:2]
        return int(h) * 60 + int(m)
    except ValueError:
        return 0


def is_open(p: dict, now: int | None = None) -> bool:
    if p.get("is_24h"):
        return True
    if now is None:
        n = now_tk()
        now = n.hour * 60 + n.minute
    o, c = _min(p.get("open_time")), _min(p.get("close_time"))
    if o == c:
        return True
    return o <= now < c if o < c else (now >= o or now < c)  # yarim tundan o'tsa


def hours_text(p: dict) -> str:
    return "24/7" if p.get("is_24h") else f"{p.get('open_time')} – {p.get('close_time')}"


def distance_km(a: float, b: float, c: float, d: float) -> float:
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


def fmt_km(km: float) -> str:
    return f"{round(km * 1000)} m" if km < 1 else f"{km:.1f} km"
