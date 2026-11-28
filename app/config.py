"""Sozlamalar: muhit o'zgaruvchilari (lokalda .env faylidan ham o'qiladi)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT / "public"

_env = ROOT / ".env"
if _env.exists():
    for line in _env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k.isupper() and k not in os.environ:
            os.environ[k] = v.strip().strip("\"'")


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


PORT = int(env("PORT", "3000"))
BOT_TOKEN = env("BOT_TOKEN")
ALLOW_DEV_AUTH = env("ALLOW_DEV_AUTH") == "1"
ADMIN_IDS = [int(x) for x in env("ADMIN_IDS").replace(" ", "").split(",") if x.isdigit()]

DATABASE_URL = env("DATABASE_URL")
DATABASE_URL_UNPOOLED = env("DATABASE_URL_UNPOOLED") or DATABASE_URL

# Xarita: Yandex Maps (YANDEX_MAPS_API_KEY) > Google Maps (GOOGLE_MAPS_API_KEY) > OpenStreetMap (kalitsiz).
# Ikkalasi ham brauzer kaliti — saytingiz manzili bilan cheklang.
YANDEX_MAPS_API_KEY = env("YANDEX_MAPS_API_KEY")
GOOGLE_MAPS_API_KEY = env("GOOGLE_MAPS_API_KEY")
GOOGLE_MAP_ID = env("GOOGLE_MAP_ID") or "DEMO_MAP_ID"

# Ommaviy manzil: PUBLIC_URL > Render (RENDER_EXTERNAL_URL) > Railway
PUBLIC_URL = (env("PUBLIC_URL") or env("RENDER_EXTERNAL_URL")
              or (f"https://{env('RAILWAY_PUBLIC_DOMAIN')}" if env("RAILWAY_PUBLIC_DOMAIN") else "")).rstrip("/")
HTTPS_APP = PUBLIC_URL.startswith("https://")


def app_url(hash_: str = "") -> str:
    return f"{PUBLIC_URL}/" + (f"#{hash_}" if hash_ else "")
