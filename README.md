# DUOVEL — Telegram bot + Mini App (Python)

**DUOVEL** — barcha manzillar bitta platformada: taksi, restoran va kafe, mehmonxona, game club,
shifoxona, bozor va do'kon, bog' va parklar, bank va bankomatlar. Xaritada qidiruv, reyting va izohlar,
bron qilish, admin panel va statistika.

## Imkoniyatlar

| Qism | Nima bor |
|---|---|
| **Kirish** | Ro'yxatdan o'tish yo'q — foydalanuvchi Telegram imzosi (initData) orqali avtomatik taniladi |
| **Asosiy** | Qidiruv, 8 ta toifa, "Sizga yaqin" (joylashuv bo'yicha), mashhur joylar, tavsiyalar |
| **Xarita** | Barcha joylar markerlar bilan, qidiruv (joy nomi / toifa / manzil), toifa filtrlari, "mening joylashuvim", ro'yxat ko'rinishi. Yandex Maps yoki Google Maps (kalit berilsa), aks holda OpenStreetMap |
| **Joy sahifasi** | Rasmlar, ish vaqti (ochiq/yopiq), manzil, narx, parkovka, bo'sh joylar, mini-xarita, izohlar, qo'ng'iroq, yo'nalish, ulashish, bron |
| **Bronlar** | Mijoz bronlari (har 10 soniyada avtomatik yangilanadi), bekor qilish |
| **Admin panel** (Mini App) | Kunlik/oylik statistika va grafiklar, joy qo'shish/tahrirlash, kelgan bronlar, foydalanuvchilar, adminlar |
| **Bot** | `/start` — rasmli xush kelibsiz xabari va toifalar; "📍 Yaqin joylar" (joylashuv yuborish); matn bilan qidiruv; `/bronlarim` |
| **Bot admin paneli** (`/admin`) | Kunlik va oylik statistika, adminlar qo'shish/o'chirish, barcha foydalanuvchilarga xabar yuborish, oxirgi foydalanuvchilar |
| **Xabarnomalar** | Botga yangi foydalanuvchi qo'shilsa — adminlarga xabar. Yangi joy qo'shilsa — barcha foydalanuvchilarga e'lon ("Sizga yaqin joyda yangi restoran qo'shildi!" — joylashuvi ma'lumlarga masofa bilan, tugma bilan) |

## Texnologiyalar

- **Python 3.13**: [FastAPI](https://fastapi.tiangolo.com) (Mini App + API), [aiogram 3](https://aiogram.dev) (bot, webhook), asyncpg, boto3
- **Neon**: Postgres (ma'lumotlar), Object Storage (rasmlar), Function `expire` (muddati o'tgan bronlar), AI Gateway (joy tavsifi)
- **Frontend**: build'siz vanilla JS SPA (`public/`), Telegram WebApp SDK, Google Maps JS API yoki Leaflet + OpenStreetMap

```
app/
  main.py       FastAPI ilova: statik fayllar, /api, /tg/webhook, /uploads
  api.py        Mini App API
  bot.py        aiogram bot: /start, yaqin joylar, qidiruv, admin panel
  broadcast.py  ommaviy xabarlar: yangi joy e'loni, admin xabari, yangi foydalanuvchi
  stats.py      kunlik/oylik statistika
  admins.py     adminlar (ADMIN_IDS — bosh adminlar)
  db.py         Neon Postgres (asyncpg), sxema va namuna ma'lumotlar
  storage.py    Neon Object Storage
  ai.py         Neon AI Gateway
functions/expire.ts   Neon Function (Neon'da ishlaydi)
public/               Mini App (index.html, app.js, styles.css)
```

## Lokal ishga tushirish

```bash
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # Linux/macOS: .venv/bin/pip
# .env: DATABASE_URL (Neon), ALLOW_DEV_AUTH=1 — brauzerda Telegramsiz sinash uchun
.venv/Scripts/uvicorn app.main:app --port 3000
```

Lokal sinov uchun Neon'da alohida branch oching (`npx neon@latest branches create --name dev`) va
`.env` dagi `DATABASE_URL` ni shu branch'ga yo'naltiring — production ma'lumotlariga tegmaysiz.

## Sozlamalar (muhit o'zgaruvchilari)

| O'zgaruvchi | Tavsif |
|---|---|
| `BOT_TOKEN` | @BotFather tokeni |
| `ADMIN_IDS` | Bosh adminlarning Telegram ID lari (vergul bilan). Ular botda `/admin` orqali boshqa adminlarni qo'shadi |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Neon Postgres (pooled / to'g'ridan-to'g'ri) |
| `AWS_*` | Neon Object Storage (rasmlar) |
| `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN` | AI tavsif (ixtiyoriy, Neon AI kreditlari kerak) |
| `YANDEX_MAPS_API_KEY` | Ixtiyoriy. Berilsa xarita Yandex Maps bo'ladi (birinchi o'rinda) |
| `GOOGLE_MAPS_API_KEY` | Ixtiyoriy. Yandex kaliti bo'lmasa Google Maps; ikkalasi ham bo'lmasa OpenStreetMap |
| `GOOGLE_MAP_ID` | Ixtiyoriy (Google Cloud → Map Management). Bo'sh bo'lsa `DEMO_MAP_ID` |

### Yandex Maps kaliti

https://developer.tech.yandex.ru → **JavaScript API va HTTP Geokoder** kaliti. Render → **Environment** → `YANDEX_MAPS_API_KEY`.
Kalitda geokoder yoqilmagan bo'lsa, manzil qidiruvi avtomatik OpenStreetMap orqali ishlaydi.

### Google Maps kaliti

1. https://console.cloud.google.com → loyiha → **APIs & Services → Library**: **Maps JavaScript API** va **Geocoding API** ni yoqing (billing hisobi kerak, oylik bepul limit bor).
2. **Credentials → Create credentials → API key**. Kalitni cheklang: *Application restrictions → Websites* —
   `https://<sizning-app>.onrender.com/*`; *API restrictions* — yuqoridagi ikkita API.
3. Render → servis → **Environment** → `GOOGLE_MAPS_API_KEY` ni qo'shing.

## Render'ga deploy

`render.yaml` — Python web servis (`pip install -r requirements.txt`, `uvicorn app.main:app`).
Render → **New → Blueprint** → repo. So'ralgan o'zgaruvchilarni kiriting (`ALLOW_DEV_AUTH` ni qo'shmang!).
Bot `RENDER_EXTERNAL_URL` bo'yicha webhook va `DUOVEL` menyu tugmasini o'zi o'rnatadi.

> Bepul Render instansiyasi 15 daqiqa ishlatilmasa uxlaydi; birinchi ochilishda ~30–50 soniya kutiladi.

## Biznes model (taqdimotdan)

- Bronlardan tranzaksiya: har biridan 10%
- Reklama: $2 CPM
- Dasturga manzil kiritish: $3 / oy
