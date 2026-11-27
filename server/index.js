import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT, DATA_DIR, PUBLIC_URL } from './config.js';
import './db.js';
import api from './api.js';
import { createBot, startBot } from './bot.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api', api);
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads'), { maxAge: '30d', immutable: true }));
app.use('/img', express.static(path.join(root, 'public', 'img'), { maxAge: '7d' }));
// HTML/CSS/JS keshlanmaydi (ETag orqali tekshiriladi) — yangi deploy darhol ko'rinadi
app.use(express.static(path.join(root, 'public'), { maxAge: 0, index: 'index.html' }));

const bot = createBot();
// Webhook marshruti listen'dan oldin ro'yxatdan o'tishi kerak emas — express dinamik qo'shadi,
// lekin SPA fallback undan keyin turishi uchun startBot'ni kutamiz.
startBot(bot, app)
  .catch((e) => console.error('Botni ishga tushirishda xato:', e.message))
  .finally(() => {
    app.get('*', (_req, res) => res.sendFile(path.join(root, 'public', 'index.html')));
    app.listen(PORT, () => console.log(`🚀 DUOVEL server: http://localhost:${PORT}  ${PUBLIC_URL ? `(${PUBLIC_URL})` : ''}`));
  });
