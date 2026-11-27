// Neon AI Gateway: biznes egasi uchun joy tavsifini yozib beradi.
// NEON_AI_GATEWAY_BASE_URL — faqat host; OpenAI-mos Chat Completions yo'li `/v1/chat/completions`.
import './config.js'; // .env avval yuklansin
const BASE = (process.env.NEON_AI_GATEWAY_BASE_URL || '').replace(/\/$/, '');
const TOKEN = process.env.NEON_AI_GATEWAY_TOKEN || '';
export const AI_MODEL = process.env.AI_MODEL || 'gpt-5-mini';
export const aiEnabled = !!(BASE && TOKEN);

export class AiError extends Error {
  constructor(message, status, reason) { super(message); this.status = status; this.reason = reason; }
}

export async function describePlace({ name, category, address, extra, price }) {
  if (!aiEnabled) throw new AiError('AI Gateway sozlanmagan', 503);
  const prompt = `Quyidagi joy uchun o'zbek tilida (lotin yozuvida) 2–3 gaplik jozibali, aniq tavsif yoz. ` +
    `Faqat berilgan ma'lumotlarga tayan, yo'q narsani o'ylab topma. Emoji ishlatma.\n` +
    `Nomi: ${name}\nToifa: ${category}\nManzil: ${address || '-'}\nNarx: ${price || '-'}\nQo'shimcha: ${extra || '-'}`;
  const res = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: AI_MODEL, messages: [{ role: 'user', content: prompt }], max_tokens: 300 }),
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.unavailable_reason || data?.unavailable_reason || data?.error?.code || data?.error?.type || '';
    const msg = reason === 'paid_plan_required'
      ? "AI hozircha yoqilmagan: Neon hisobiga AI Gateway kreditlari qo'shilishi kerak"
      : `AI xatosi (${res.status})`;
    throw new AiError(msg, res.status, reason || JSON.stringify(data).slice(0, 300));
  }
  return String(data?.choices?.[0]?.message?.content || '').trim();
}
