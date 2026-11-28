"""DUOVEL server: FastAPI (Mini App + API) va aiogram bot (webhook)."""
import asyncio
import hmac
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import db
from .api import router as api_router
from .bot import WEBHOOK_PATH, WEBHOOK_SECRET, feed_webhook, start_bot, stop_bot
from .config import PUBLIC_DIR, PUBLIC_URL
from .storage import get_object, storage_enabled

_tasks: set = set()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.init_db()
    print("🗄  Baza: postgres")
    try:
        await start_bot()
    except Exception as e:  # noqa: BLE001
        print("Botni ishga tushirishda xato:", e)
    print(f"🚀 DUOVEL server tayyor {f'({PUBLIC_URL})' if PUBLIC_URL else ''}")
    yield
    await stop_bot()
    await db.close_db()


app = FastAPI(title="DUOVEL", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(HTTPException)
async def http_error(_req: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.exception_handler(Exception)
async def server_error(_req: Request, exc: Exception):
    print("Server xatosi:", repr(exc))
    return JSONResponse({"error": "Server xatosi"}, status_code=500)


@app.middleware("http")
async def no_cache_app_files(request: Request, call_next):
    """HTML/CSS/JS keshlanmaydi (ETag orqali tekshiriladi) — yangi deploy darhol ko'rinadi."""
    resp = await call_next(request)
    p = request.url.path
    if p == "/" or p.endswith((".html", ".js", ".css")):
        resp.headers["Cache-Control"] = "no-cache"
    elif p.startswith("/img/"):
        resp.headers["Cache-Control"] = "public, max-age=604800"
    return resp


@app.get("/health")
async def health():
    return {"ok": True}


@app.post(WEBHOOK_PATH)
async def telegram_webhook(request: Request):
    if not hmac.compare_digest(request.headers.get("X-Telegram-Bot-Api-Secret-Token", ""), WEBHOOK_SECRET):
        return Response(status_code=403)
    data = await request.json()
    # Telegram'ga darhol javob beramiz; uzoq ishlar (xabar tarqatish) fon rejimida
    t = asyncio.create_task(feed_webhook(data))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
    return {"ok": True}


app.include_router(api_router)

# Yuklangan rasmlar: Neon Object Storage (`/uploads/places/<fayl>`) yoki bazadagi `uploads` jadvali (`/uploads/<id>`)
IMMUTABLE = "public, max-age=2592000, immutable"


@app.get("/uploads/places/{name}")
async def upload_file(name: str):
    if not storage_enabled or not re.fullmatch(r"[\w.-]+", name):
        return Response(status_code=404)
    obj = await get_object(f"places/{name}")
    if not obj:
        return Response(status_code=404)
    return Response(obj[0], media_type=obj[1], headers={"Cache-Control": IMMUTABLE})


@app.get("/uploads/{fid}")
async def upload_db(fid: str):
    f = await db.fetchrow("SELECT mime, data FROM uploads WHERE id=$1", fid)
    if not f:
        return Response(status_code=404)
    return Response(bytes(f["data"]), media_type=f["mime"], headers={"Cache-Control": IMMUTABLE})


@app.get("/")
async def index():
    return FileResponse(PUBLIC_DIR / "index.html")


app.mount("/", StaticFiles(directory=PUBLIC_DIR), name="public")
