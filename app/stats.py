"""Kunlik va oylik statistika (Toshkent vaqti bo'yicha)."""
import asyncio
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from . import db
from .shared import TASHKENT, now_tk


def _tk_day(utc_str: str) -> str:
    """Bazadagi UTC "YYYY-MM-DD HH:MM:SS" -> Toshkent kuni "YYYY-MM-DD"."""
    try:
        d = datetime.strptime(str(utc_str)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        return d.astimezone(TASHKENT).strftime("%Y-%m-%d")
    except ValueError:
        return ""


def _month_add(month: str, n: int) -> str:
    y, m = map(int, month.split("-"))
    k = y * 12 + (m - 1) + n
    return f"{k // 12:04d}-{k % 12 + 1:02d}"


async def get_stats() -> dict:
    today_d = now_tk().date()
    today = today_d.isoformat()
    month = today[:7]
    from30 = (today_d - timedelta(days=29)).isoformat()
    from12 = _month_add(month, -11)

    # so'rovlar parallel (pool'dagi alohida ulanishlarda)
    users, bookings, places, reviews, v_daily, v_monthly, active_month, blocked = await asyncio.gather(
        db.fetch("SELECT created_at FROM users"),
        db.fetch("SELECT created_at, status, place_id FROM bookings"),
        db.fetch("SELECT id, name, created_at FROM places"),
        db.fetchval("SELECT COUNT(*) FROM reviews"),
        db.fetch("SELECT day, COUNT(*) AS c FROM visits WHERE day >= $1 GROUP BY day", from30),
        db.fetch("SELECT SUBSTR(day,1,7) AS m, COUNT(DISTINCT user_id) AS c FROM visits WHERE day >= $1 GROUP BY 1", from12 + "-01"),
        db.fetchval("SELECT COUNT(DISTINCT user_id) FROM visits WHERE day >= $1", month + "-01"),
        db.fetchval("SELECT COUNT(*) FROM users WHERE blocked = 1"),
    )

    u_days = Counter(_tk_day(r["created_at"]) for r in users)
    b_list = [(_tk_day(r["created_at"]), r["status"], int(r["place_id"])) for r in bookings]
    b_days = Counter(d for d, _, _ in b_list)
    p_days = [_tk_day(r["created_at"]) for r in places]
    vd = {r["day"]: int(r["c"]) for r in v_daily}
    vm = {r["m"]: int(r["c"]) for r in v_monthly}

    def in_month(counter: Counter, m: str) -> int:
        return sum(v for k, v in counter.items() if k.startswith(m))

    daily = []
    for i in range(30):
        d = (date.fromisoformat(from30) + timedelta(days=i)).isoformat()
        daily.append({"day": d, "users": u_days.get(d, 0), "active": vd.get(d, 0), "bookings": b_days.get(d, 0)})
    monthly = []
    for i in range(12):
        m = _month_add(from12, i)
        monthly.append({"month": m, "users": in_month(u_days, m), "active": vm.get(m, 0), "bookings": in_month(b_days, m)})

    names = {int(p["id"]): p["name"] for p in places}
    per = Counter(pid for d, _, pid in b_list if d.startswith(month))
    top = [{"id": pid, "name": names.get(pid, f"#{pid}"), "bookings": c} for pid, c in per.most_common(5)]

    return {
        "today": today, "month": month,
        "totals": {
            "users": len(users),
            "users_today": u_days.get(today, 0),
            "users_month": in_month(u_days, month),
            "active_today": vd.get(today, 0),
            "active_month": int(active_month or 0),
            "blocked": int(blocked or 0),
            "places": len(places),
            "places_month": sum(1 for d in p_days if d.startswith(month)),
            "bookings": len(b_list),
            "bookings_today": b_days.get(today, 0),
            "bookings_month": in_month(b_days, month),
            "bookings_pending": sum(1 for _, s, _ in b_list if s == "pending"),
            "reviews": int(reviews or 0),
        },
        "daily": daily, "monthly": monthly, "top_places": top,
    }


async def recent_users(limit: int = 30) -> list[dict]:
    return await db.fetch(
        """SELECT id, first_name, last_name, username, created_at, last_seen, blocked, is_admin
           FROM users ORDER BY created_at DESC LIMIT $1""", max(1, min(int(limit or 30), 100)))
