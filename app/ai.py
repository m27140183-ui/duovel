"""Neon AI Gateway (OpenAI-mos): biznes kabinetida joy tavsifini yozib beradi."""
import aiohttp

from .config import env

BASE = env("NEON_AI_GATEWAY_BASE_URL").rstrip("/")
TOKEN = env("NEON_AI_GATEWAY_TOKEN")
AI_MODEL = env("AI_MODEL") or "gpt-5-mini"
ai_enabled = bool(BASE and TOKEN)


class AiError(Exception):
    def __init__(self, message: str, status: int, reason: str = ""):
        super().__init__(message)
        self.status, self.reason = status, reason


async def describe_place(name: str, category: str, address: str, extra: str, price: str) -> str:
    if not ai_enabled:
        raise AiError("AI Gateway sozlanmagan", 503)
    prompt = ("Quyidagi joy uchun o'zbek tilida (lotin yozuvida) 2–3 gaplik jozibali, aniq tavsif yoz. "
              "Faqat berilgan ma'lumotlarga tayan, yo'q narsani o'ylab topma. Emoji ishlatma.\n"
              f"Nomi: {name}\nToifa: {category}\nManzil: {address or '-'}\nNarx: {price or '-'}\nQo'shimcha: {extra or '-'}")
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60)) as s:
        async with s.post(f"{BASE}/v1/chat/completions", headers={"Authorization": f"Bearer {TOKEN}"},
                          json={"model": AI_MODEL, "messages": [{"role": "user", "content": prompt}], "max_tokens": 300}) as r:
            try:
                data = await r.json(content_type=None)
            except Exception:  # noqa: BLE001
                data = {}
            if r.status >= 400:
                err = data.get("error") if isinstance(data.get("error"), dict) else {}
                reason = err.get("unavailable_reason") or data.get("unavailable_reason") or err.get("code") or err.get("type") or ""
                msg = ("AI hozircha yoqilmagan: Neon hisobiga AI Gateway kreditlari qo'shilishi kerak"
                       if reason == "paid_plan_required" else f"AI xatosi ({r.status})")
                raise AiError(msg, r.status, reason or str(data)[:300])
            return str(((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
