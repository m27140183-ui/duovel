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

## Neon xizmatlari

`neon.ts` Neon loyihasidagi xizmatlarni e'lon qiladi; `npx neon@latest deploy` ularni yaratadi va
o'zgaruvchilarni `.env` ga yozadi.

| Xizmat | Ilovada nima qiladi | Kod |
|---|---|---|
| **Postgres** | Barcha ma'lumotlar. Ilova — pooled `DATABASE_URL` (node-postgres Pool), sxema — `DATABASE_URL_UNPOOLED` | `server/db.js` |
| **Object Storage** | Joy rasmlari `uploads` bucketida (`places/<id>.jpg`), server `/uploads/places/...` orqali beradi | `server/storage.js` |
| **Realtime** | "Buyurtmalarim" va "Kelgan bronlar" jonli yangilanadi (muhrlangan SQL so'rovlar) | `server/realtime.js`, `public/app.js` |
| **Functions** | `expire` — har 15 daqiqada (schedule trigger) muddati o'tgan tasdiqlanmagan bronlarni yopadi | `functions/expire.ts` |
| **AI Gateway** | Biznes kabinetida "✨ AI bilan yozish" — joy tavsifi. Neon hisobida AI kreditlari kerak | `server/ai.js` |
| **Auth** | Yoqilgan; kirish esa Telegram imzosi (initData) orqali — Mini App uchun tabiiy identifikatsiya | — |

Realtime brauzer origin'ini ruxsat etish kerak (Render manzilingiz bilan):

```bash
npx neon@latest realtime enable --allowed-origin https://<sizning-app>.onrender.com --allowed-origin http://localhost:3000
```

## Render + Neon'ga deploy

1. **Render** (https://render.com) — GitHub bilan kiring → **New → Blueprint** → `duovel` reposini tanlang.
   `render.yaml` hamma narsani o'zi sozlaydi. So'ralganda kiriting:
   - `BOT_TOKEN` — @BotFather dan olingan token
   - `ADMIN_IDS` — (ixtiyoriy) adminlarning Telegram ID lari, vergul bilan
   - Neon o'zgaruvchilari — lokal `.env` dagi qiymatlar (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AWS_*`,
     `NEON_REALTIME_*`, `NEON_AI_GATEWAY_*`). Render'da **Environment → Add from .env** bilan bir yo'la qo'shish mumkin
     (`ALLOW_DEV_AUTH` ni qo'shmang!).
2. Deploy tugagach bot `RENDER_EXTERNAL_URL` bo'yicha webhook va `DUOVEL` menyu tugmasini o'zi o'rnatadi.
3. Realtime uchun Render manzilini ruxsat etilgan origin sifatida qo'shing (yuqoridagi buyruq).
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
