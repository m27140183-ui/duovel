let api = null;
let username = '';

export function setBotApi(botApi) { api = botApi; }
export function setBotUsername(u) { username = u || ''; }
export function getBotUsername() { return username; }

/** Foydalanuvchiga bot orqali xabar yuboradi (xato bo'lsa jim o'tadi). */
export function notify(chatId, html, replyMarkup) {
  if (!api || !chatId) return;
  api.sendMessage(chatId, html, { parse_mode: 'HTML', reply_markup: replyMarkup, link_preview_options: { is_disabled: true } })
    .catch((e) => console.warn(`notify(${chatId}) xato:`, e.description || e.message));
}
