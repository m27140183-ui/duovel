import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT, PUBLIC_URL } from './config.js';
import { initDb, db } from './db.js';
import api from './api.js';
import { createBot, startBot } from './bot.js';
import { storageEnabled, getObject } from './storage.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api', api);

// Yuklangan rasmlar: Neon Object Storage (`/uploads/places/<fayl>`) yoki bazadagi `uploads` jadvali (`/uploads/<id>`)
const IMMUTABLE = 'public, max-age=2592000, immutable';
app.get('/uploads/places/:file', async (req, res, next) => {
  try {
    if (!storageEnabled || !/^[\w.-]+$/.test(req.params.file)) return res.status(404).end();
    const obj = await getObject(`places/${req.params.file}`);
    if (!obj) return res.status(404).end();
    res.set('Content-Type', obj.contentType).set('Cache-Control', IMMUTABLE).send(obj.body);
  } catch (e) { next(e); }
});
app.get('/uploads/:id', async (req, res, next) => {
  try {
    const f = await db.get('SELECT mime, data FROM uploads WHERE id=?', [req.params.id]);
    if (!f) return res.status(404).end();
    res.set('Content-Type', f.mime).set('Cache-Control', IMMUTABLE).send(Buffer.from(f.data));
  } catch (e) { next(e); }
});

app.use('/img', express.static(path.join(root, 'public', 'img'), { maxAge: '7d' }));
// HTML/CSS/JS keshlanmaydi (ETag orqali tekshiriladi) — yangi deploy darhol ko'rinadi
app.use(express.static(path.join(root, 'public'), { maxAge: 0, index: 'index.html' }));

async function main() {
  await initDb();
  const bot = createBot();
  try { await startBot(bot, app); } catch (e) { console.error('Botni ishga tushirishda xato:', e.message); }
  // SPA fallback (webhook marshrutidan keyin)
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(root, 'public', 'index.html')) : next()));
  app.listen(PORT, () => console.log(`🚀 DUOVEL server: http://localhost:${PORT}  ${PUBLIC_URL ? `(${PUBLIC_URL})` : ''}`));
}

main().catch((e) => { console.error('Ishga tushmadi:', e); process.exit(1); });
