import { Bot, InlineKeyboard, Keyboard, webhookCallback } from 'grammy';
import { BOT_TOKEN, PUBLIC_URL } from './config.js';
import { db } from './db.js';
import { ensureUser } from './auth.js';
import { setBotApi, setBotUsername } from './notify.js';
import { setBookingStatus, CATEGORIES, isOpen } from './api.js';

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const appUrl = (hash = '') => `${PUBLIC_URL}/${hash ? '#' + hash : ''}`;
const canWebApp = () => PUBLIC_URL.startsWith('https://');

export function createBot() {
  if (!BOT_TOKEN) {
    console.warn('⚠️  BOT_TOKEN berilmagan — bot ishga tushmaydi (faqat Mini App serveri ishlaydi).');
    return null;
  }
  const bot = new Bot(BOT_TOKEN);
  setBotApi(bot.api);

  bot.use(async (ctx, next) => {
    if (ctx.from && !ctx.from.is_bot) await ensureUser(ctx.from);
    await next();
  });

  const openKb = (text = '📍 DUOVEL ni ochish', hash = '') =>
    canWebApp() ? new InlineKeyboard().webApp(text, appUrl(hash)) : undefined;

  bot.command('start', async (ctx) => {
    const payload = ctx.match?.trim();
    const hash = /^place_\d+$/.test(payload || '') ? `/place/${payload.split('_')[1]}` : '';
    await ctx.reply(
      `Assalomu alaykum, <b>${esc(ctx.from.first_name)}</b>! 👋\n\n` +
      `<b>DUOVEL</b> — barcha manzillar bitta platformada:\n` +
      `🔍 Toifalar bo'yicha qidiruv va filtrlar\n🗺 Interaktiv xarita\n⭐ Reyting va izohlar\n🏨 Mehmonxona, restoran va boshqa joylarni bron qilish\n\n` +
      `Pastdagi tugma orqali ilovani oching yoki shunchaki joy nomini yozing.`,
      { parse_mode: 'HTML', reply_markup: openKb('📍 DUOVEL ni ochish', hash) },
    );
    const u = await db.get('SELECT phone FROM users WHERE id=?', [ctx.from.id]);
    if (!u?.phone) {
      await ctx.reply("Bron qilishda bog'lanish uchun telefon raqamingizni ulashing (ixtiyoriy):", {
        reply_markup: new Keyboard().requestContact('📱 Raqamni ulashish').resized().oneTime(),
      });
    }
  });

  bot.command('help', (ctx) => ctx.reply(
    '/start — ilovani ochish\n/joylar — toifalar\n/bronlarim — bronlarim\nJoy nomini yozing — qidiruv natijalari chiqadi.',
  ));

  bot.command('joylar', async (ctx) => {
    const kb = new InlineKeyboard();
    CATEGORIES.forEach((c, i) => {
      if (canWebApp()) kb.webApp(`${c.icon} ${c.name}`, appUrl(`/category/${c.id}`));
      else kb.text(`${c.icon} ${c.name}`, `cat:${c.id}`);
      if (i % 2 === 1) kb.row();
    });
    await ctx.reply('Toifani tanlang:', { reply_markup: kb });
  });

  bot.command('bronlarim', async (ctx) => {
    const rows = await db.all('SELECT b.*, p.name FROM bookings b JOIN places p ON p.id=b.place_id WHERE b.user_id=? ORDER BY b.id DESC LIMIT 10', [ctx.from.id]);
    if (!rows.length) return ctx.reply("Sizda hali bronlar yo'q.", { reply_markup: openKb() });
    const st = { pending: '⏳', confirmed: '✅', rejected: '❌', cancelled: '🚫' };
    await ctx.reply(rows.map((b) => `${st[b.status]} #${b.id} <b>${esc(b.name)}</b> — ${b.date} ${b.time}, ${b.people} kishi`).join('\n'),
      { parse_mode: 'HTML', reply_markup: openKb('📋 Barcha bronlar', '/bookings') });
  });

  bot.on('message:contact', async (ctx) => {
    const c = ctx.message.contact;
    if (c.user_id !== ctx.from.id) return ctx.reply("Iltimos, o'zingizning raqamingizni ulashing.");
    const phone = c.phone_number.startsWith('+') ? c.phone_number : `+${c.phone_number}`;
    await db.run('UPDATE users SET phone=? WHERE id=?', [phone, ctx.from.id]);
    await ctx.reply(`✅ Raqam saqlandi: ${phone}`, { reply_markup: { remove_keyboard: true } });
  });

  // Bron tasdiqlash / rad etish (biznes egasi uchun)
  bot.callbackQuery(/^bk:(confirmed|rejected):(\d+)$/, async (ctx) => {
    const [, status, id] = ctx.match;
    const r = await setBookingStatus(Number(id), status, ctx.from.id);
    if (r.error) return ctx.answerCallbackQuery({ text: r.error, show_alert: true });
    await ctx.answerCallbackQuery({ text: status === 'confirmed' ? 'Tasdiqlandi' : 'Rad etildi' });
    const mark = status === 'confirmed' ? '\n\n✅ <b>Tasdiqlandi</b>' : '\n\n❌ <b>Rad etildi</b>';
    await ctx.editMessageText((ctx.callbackQuery.message?.text ? esc(ctx.callbackQuery.message.text) : `Bron #${id}`) + mark, { parse_mode: 'HTML' }).catch(() => {});
  });

  bot.callbackQuery(/^cat:(\w+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const rows = await db.all('SELECT * FROM places WHERE category=? ORDER BY featured DESC, id LIMIT 10', [ctx.match[1]]);
    await ctx.reply(rows.length ? rows.map(placeLine).join('\n\n') : "Bu toifada hozircha joy yo'q.", { parse_mode: 'HTML' });
  });

  // Oddiy matn — joy qidirish
  bot.on('message:text', async (ctx) => {
    const q = ctx.message.text.trim();
    if (q.startsWith('/')) return;
    const l = `%${q.slice(0, 60).toLowerCase()}%`;
    const rows = await db.all('SELECT * FROM places WHERE LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(address) LIKE ? LIMIT 5', [l, l, l]);
    if (!rows.length) return ctx.reply(`"${q}" bo'yicha hech narsa topilmadi. Ilovada toifalar bo'yicha qidirib ko'ring.`, { reply_markup: openKb() });
    const kb = new InlineKeyboard();
    if (canWebApp()) rows.forEach((p) => kb.webApp(`📍 ${p.name}`, appUrl(`/place/${p.id}`)).row());
    await ctx.reply(rows.map(placeLine).join('\n\n'), { parse_mode: 'HTML', reply_markup: canWebApp() ? kb : undefined });
  });

  bot.catch((err) => console.error('Bot xatosi:', err.error?.description || err.error || err));
  return bot;
}

function placeLine(p) {
  const hours = p.is_24h ? '24/7' : `${p.open_time} – ${p.close_time}`;
  return `<b>${esc(p.name)}</b> ${isOpen(p) ? '🟢 ochiq' : '🔴 yopiq'}\n🕒 ${hours}${p.address ? `\n📍 ${esc(p.address)}` : ''}${p.phone ? `\n📞 ${esc(p.phone)}` : ''}`;
}

/** Botni ishga tushiradi: HTTPS manzil bo'lsa webhook, aks holda long polling. */
export async function startBot(bot, app) {
  if (!bot) return;
  await bot.init();
  setBotUsername(bot.botInfo.username);
  console.log(`🤖 Bot: @${bot.botInfo.username}`);
  await bot.api.setMyCommands([
    { command: 'start', description: 'Ilovani ochish' },
    { command: 'joylar', description: 'Toifalar' },
    { command: 'bronlarim', description: 'Mening bronlarim' },
    { command: 'help', description: 'Yordam' },
  ]).catch(() => {});
  if (canWebApp()) {
    await bot.api.setChatMenuButton({ menu_button: { type: 'web_app', text: 'DUOVEL', web_app: { url: appUrl() } } }).catch((e) => console.warn('Menu button:', e.message));
    const secret = BOT_TOKEN.split(':')[1].replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    const path = '/tg/webhook';
    app.post(path, webhookCallback(bot, 'express', { secretToken: secret }));
    await bot.api.setWebhook(`${PUBLIC_URL}${path}`, { secret_token: secret, allowed_updates: ['message', 'callback_query'] });
    console.log(`🔗 Webhook: ${PUBLIC_URL}${path}`);
  } else {
    await bot.api.deleteWebhook().catch(() => {});
    bot.start({ allowed_updates: ['message', 'callback_query'] });
    console.log("🔄 Bot long polling rejimida (PUBLIC_URL https emas — Mini App tugmalari o'chirilgan).");
  }
}
