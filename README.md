# DUOVEL вЂ” Telegram bot + Mini App

**DUOVEL** вЂ” barcha manzillar bitta platformada: taksi, restoran va kafe, mehmonxona, game club,
shifoxona, bozor va do'kon, bog' va parklar, bank va bankomatlar. Qidiruv, filtrlar, interaktiv xarita,
reyting va izohlar, bron qilish hamda biznes egalari uchun kabinet.

## Imkoniyatlar

| Ekran | Nima bor |
|---|---|
| **Ro'yxatdan o'tish** | Shaxsiy / Biznes. Telefon raqam (Telegram orqali ulashish), F.I.SH, biznes uchun STIR va nom. Parol kerak emas вЂ” kirish Telegram imzosi (initData) orqali tekshiriladi |
| **Bosh sahifa** | Qidiruv, tavsiya etilgan joylar karuseli, 8 ta toifa, interaktiv xarita, tavsiyalar |
| **Ro'yxat / qidiruv** | Reyting, yaqinlik (geolokatsiya), nom, yangi bo'yicha saralash; "Hozir ochiq", "Parkovka", "Bo'sh joy bor" filtrlari |
| **Joy sahifasi** | Rasmlar, manzil, mini-xarita, yulduzcha reyting, ish vaqti (ochiq/yopiq), narx, parkovka, bo'sh joylar, qo'shimcha ma'lumot, izohlar, qo'ng'iroq, yo'nalish, ulashish, sevimlilarga qo'shish, **bron qilish** |
| **Xarita** | Barcha joylar toifa bo'yicha, joylashuvim tugmasi |
| **Sevimli / Buyurtma** | Saqlangan joylar va bronlar (bekor qilish mumkin) |
| **Biznes kabinet** | Joy qo'shish/tahrirlash (rasm yuklash, xaritadan nuqta tanlash), bo'sh joylarni +/в€’ qilish, kelgan bronlarni tasdiqlash/rad etish |
| **Bot** | `/start`, `/joylar`, `/bronlarim`, matn yozsangiz вЂ” qidiruv. Yangi bron haqida biznes egasiga tugmali xabar, mijozga holat xabari |

## Texnologiyalar

- Node.js 22.13+ (o'rnatilgan `node:sqlite`), Express, [grammY](https://grammy.dev)
- Frontend: build'siz vanilla JS SPA, Telegram WebApp SDK, Leaflet + OpenStreetMap
- Ma'lumotlar: SQLite fayl (`DATA_DIR/duovel.db`) va yuklangan rasmlar (`DATA_DIR/uploads`)

## Lokal ishga tushirish

```bash
npm install
cp .env.example .env      # ALLOW_DEV_AUTH=1 вЂ” brauzerda Telegramsiz sinash uchun
npm run dev               # http://localhost:3000
```

## Railway'ga deploy

1. Railway'da yangi project в†’ **Deploy from GitHub repo** в†’ `duovel` reposini tanlang
   (yoki lokal papkadan: `railway up`). Start buyrug'i `npm start` avtomatik aniqlanadi.
2. **Volume** qo'shing va uni `/data` ga mount qiling (baza va rasmlar o'chib ketmasligi uchun).
   Kod `RAILWAY_VOLUME_MOUNT_PATH` ni avtomatik ishlatadi.
3. **Settings в†’ Networking в†’ Generate Domain** вЂ” ommaviy HTTPS manzil oling.
4. **Variables** bo'limiga qo'shing:
   - `BOT_TOKEN` вЂ” @BotFather dan olingan token
   - `ADMIN_IDS` вЂ” (ixtiyoriy) adminlarning Telegram ID lari, vergul bilan
   - `PUBLIC_URL` вЂ” shart emas, `RAILWAY_PUBLIC_DOMAIN` avtomatik olinadi
5. Deploy tugagach bot o'zi webhook va menyu tugmasini (`DUOVEL`) o'rnatadi.
   Telegram'da botga `/start` yozing.

> Ixtiyoriy: @BotFather в†’ `/newapp` orqali Mini App yarating (URL вЂ” Railway domeningiz),
> shunda `t.me/<bot>/<app>` havolasi ham ishlaydi.

## API (qisqacha)

Barcha so'rovlar `X-Telegram-Init-Data` sarlavhasi bilan.

`GET /api/me` В· `POST /api/register` В· `GET /api/places?category=&q=&sort=&open=1&parking=1&free=1&lat=&lng=` В·
`GET /api/places/:id` В· `POST /api/places/:id/reviews` В· `POST /api/places/:id/favorite` В· `GET /api/favorites` В·
`POST /api/places/:id/bookings` В· `GET /api/bookings` В· `POST /api/bookings/:id/cancel` В·
`GET|POST /api/my/places` В· `PUT|DELETE /api/my/places/:id` В· `PATCH /api/my/places/:id/seats` В·
`GET /api/my/bookings` В· `POST /api/my/bookings/:id/status` В· `POST /api/upload`

## Biznes model (taqdimotdan)

- Bronlardan tranzaksiya: har biridan 10%
- Reklama: $2 CPM
- Dasturga manzil kiritish: $3 / oy
