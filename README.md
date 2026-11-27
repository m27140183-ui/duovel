# DUOVEL — Telegram bot + Mini App

**DUOVEL** — barcha manzillar bitta platformada: taksi, restoran va kafe, mehmonxona, game club,
shifoxona, bozor va do'kon, bog' va parklar, bank va bankomatlar. Qidiruv, filtrlar, interaktiv xarita,
reyting va izohlar, bron qilish hamda biznes egalari uchun kabinet.

## Imkoniyatlar

| Ekran | Nima bor |
|---|---|
| **Ro'yxatdan o'tish** | Shaxsiy / Biznes. Telefon raqam (Telegram orqali ulashish), F.I.SH, biznes uchun STIR va nom. Parol kerak emas — kirish Telegram imzosi (initData) orqali tekshiriladi |
| **Bosh sahifa** | Qidiruv, tavsiya etilgan joylar karuseli, 8 ta toifa, interaktiv xarita, tavsiyalar |
| **Ro'yxat / qidiruv** | Reyting, yaqinlik (geolokatsiya), nom, yangi bo'yicha saralash; "Hozir ochiq", "Parkovka", "Bo'sh joy bor" filtrlari |
| **Joy sahifasi** | Rasmlar, manzil, mini-xarita, yulduzcha reyting, ish vaqti (ochiq/yopiq), narx, parkovka, bo'sh joylar, qo'shimcha ma'lumot, izohlar, qo'ng'iroq, yo'nalish, ulashish, sevimlilarga qo'shish, **bron qilish** |
| **Xarita** | Barcha joylar toifa bo'yicha, joylashuvim tugmasi |
| **Sevimli / Buyurtma** | Saqlangan joylar va bronlar (bekor qilish mumkin) |
| **Biznes kabinet** | Joy qo'shish/tahrirlash (rasm yuklash, xaritadan nuqta tanlash), bo'sh joylarni +/− qilish, kelgan bronlarni tasdiqlash/rad etish |
| **Bot** | `/start`, `/joylar`, `/bronlarim`, matn yozsangiz — qidiruv. Yangi bron haqida biznes egasiga tugmali xabar, mijozga holat xabari |

## Texnologiyalar

- Node.js 22.13+ (o'rnatilgan `node:sqlite`), Express, [grammY](https://grammy.dev)
- Frontend: build'siz vanilla JS SPA, Telegram WebApp SDK, Leaflet + OpenStreetMap
- Ma'lumotlar: `DATABASE_URL` berilsa — PostgreSQL (masalan, Neon), aks holda lokal SQLite fayl
  (`DATA_DIR/duovel.db`). Yuklangan rasmlar ham bazada saqlanadi.

## Lokal ishga tushirish

```bash
npm install
cp .env.example .env      # ALLOW_DEV_AUTH=1 — brauzerda Telegramsiz sinash uchun
npm run dev               # http://localhost:3000
```

## Render + Neon'ga deploy (bepul)

1. **Neon** (https://neon.tech) — bepul loyiha yarating, *Connection string* ni nusxalang
   (`postgresql://...neon.tech/neondb?sslmode=require`).
2. **Render** (https://render.com) — GitHub bilan kiring → **New → Blueprint** → `duovel` reposini tanlang.
   `render.yaml` hamma narsani o'zi sozlaydi. So'ralganda kiriting:
   - `BOT_TOKEN` — @BotFather dan olingan token
   - `DATABASE_URL` — Neon connection string
   - `ADMIN_IDS` — (ixtiyoriy) adminlarning Telegram ID lari, vergul bilan
3. Deploy tugagach bot `RENDER_EXTERNAL_URL` bo'yicha webhook va `DUOVEL` menyu tugmasini o'zi o'rnatadi.
   Telegram'da botga `/start` yozing.

> Bepul Render instansiyasi 15 daqiqa ishlatilmasa uxlaydi; birinchi ochilishda ~30–50 soniya kutiladi.
> Ma'lumotlar Neon'da saqlangani uchun yo'qolmaydi.

## Railway'ga deploy (muqobil)

1. Railway'da yangi project → **Deploy from GitHub repo** → `duovel` reposini tanlang
   (yoki lokal papkadan: `railway up`). Start buyrug'i `npm start` avtomatik aniqlanadi.
2. **Volume** qo'shing va uni `/data` ga mount qiling (baza va rasmlar o'chib ketmasligi uchun).
   Kod `RAILWAY_VOLUME_MOUNT_PATH` ni avtomatik ishlatadi.
3. **Settings → Networking → Generate Domain** — ommaviy HTTPS manzil oling.
4. **Variables** bo'limiga qo'shing:
   - `BOT_TOKEN` — @BotFather dan olingan token
   - `ADMIN_IDS` — (ixtiyoriy) adminlarning Telegram ID lari, vergul bilan
   - `PUBLIC_URL` — shart emas, `RAILWAY_PUBLIC_DOMAIN` avtomatik olinadi
5. Deploy tugagach bot o'zi webhook va menyu tugmasini (`DUOVEL`) o'rnatadi.
   Telegram'da botga `/start` yozing.

> Ixtiyoriy: @BotFather → `/newapp` orqali Mini App yarating (URL — Railway domeningiz),
> shunda `t.me/<bot>/<app>` havolasi ham ishlaydi.

## API (qisqacha)

Barcha so'rovlar `X-Telegram-Init-Data` sarlavhasi bilan.

`GET /api/me` · `POST /api/register` · `GET /api/places?category=&q=&sort=&open=1&parking=1&free=1&lat=&lng=` ·
`GET /api/places/:id` · `POST /api/places/:id/reviews` · `POST /api/places/:id/favorite` · `GET /api/favorites` ·
`POST /api/places/:id/bookings` · `GET /api/bookings` · `POST /api/bookings/:id/cancel` ·
`GET|POST /api/my/places` · `PUT|DELETE /api/my/places/:id` · `PATCH /api/my/places/:id/seats` ·
`GET /api/my/bookings` · `POST /api/my/bookings/:id/status` · `POST /api/upload`

## Biznes model (taqdimotdan)

- Bronlardan tranzaksiya: har biridan 10%
- Reklama: $2 CPM
- Dasturga manzil kiritish: $3 / oy
