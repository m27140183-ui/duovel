"""Adminlar. ADMIN_IDS (env) — bosh adminlar: o'chirib bo'lmaydi va boshqa adminlarni qo'shadi/o'chiradi.
Qo'shilgan adminlar bazada users.is_admin = 1 bilan saqlanadi."""
import re

from . import db
from .auth import forget_user
from .config import ADMIN_IDS


def is_super(uid) -> bool:
    return int(uid) in ADMIN_IDS


def is_admin_user(u: dict | None) -> bool:
    return bool(u) and (is_super(u["id"]) or int(u.get("is_admin") or 0) == 1)


async def is_admin_id(uid) -> bool:
    if is_super(uid):
        return True
    return int(await db.fetchval("SELECT is_admin FROM users WHERE id=$1", int(uid)) or 0) == 1


async def admin_ids() -> list[int]:
    rows = await db.fetch("SELECT id FROM users WHERE is_admin = 1")
    return list(dict.fromkeys([*ADMIN_IDS, *(int(r["id"]) for r in rows)]))


async def list_admins() -> list[dict]:
    ids = await admin_ids()
    rows = {int(r["id"]): r for r in await db.fetch(
        "SELECT id, first_name, last_name, username, full_name FROM users WHERE id = ANY($1::bigint[])", ids)}
    out = []
    for i in ids:
        u = rows.get(i, {})
        name = u.get("full_name") or " ".join(x for x in [u.get("first_name"), u.get("last_name")] if x) or f"ID {i}"
        out.append({"id": i, "name": name, "username": u.get("username") or "", "super": is_super(i)})
    return out


async def find_user(query: str) -> dict | None:
    """"123456", "@username" yoki "t.me/username" bo'yicha botdan foydalangan odamni topadi."""
    q = str(query or "").strip()
    if re.fullmatch(r"\d{1,15}", q):
        return await db.fetchrow("SELECT * FROM users WHERE id=$1", int(q))
    name = re.sub(r"^(https?://)?t\.me/", "", q, flags=re.I).lstrip("@").lower()
    if not re.fullmatch(r"[a-z0-9_]{3,32}", name):
        return None
    return await db.fetchrow("SELECT * FROM users WHERE LOWER(username)=$1", name)


async def set_admin(uid: int, on: bool) -> None:
    await db.execute("UPDATE users SET is_admin=$1 WHERE id=$2", 1 if on else 0, int(uid))
    forget_user(uid)
