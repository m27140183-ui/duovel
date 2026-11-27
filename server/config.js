import fs from 'node:fs';
import path from 'node:path';

// Oddiy .env o'quvchi (lokal ishlash uchun; Railway o'zgaruvchilarni o'zi beradi)
const envFile = path.resolve('.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export const PORT = Number(process.env.PORT || 3000);
export const BOT_TOKEN = process.env.BOT_TOKEN || '';
export const DATA_DIR = path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || './data');
export const ALLOW_DEV_AUTH = process.env.ALLOW_DEV_AUTH === '1';
export const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map((s) => Number(s.trim())).filter(Boolean);

export const DATABASE_URL = process.env.DATABASE_URL || '';

// Ommaviy manzil: PUBLIC_URL > Render (RENDER_EXTERNAL_URL) > Railway (RAILWAY_PUBLIC_DOMAIN)
let publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '';
if (!publicUrl && process.env.RAILWAY_PUBLIC_DOMAIN) publicUrl = `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
export const PUBLIC_URL = publicUrl.replace(/\/$/, '');
