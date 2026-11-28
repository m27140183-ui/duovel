"""Bot obyektiga umumiy kirish va xabar yuborish yordamchisi."""
import asyncio

from aiogram import Bot

bot: Bot | None = None
bot_username = ""
_tasks: set = set()


def notify(chat_id: int, html: str, reply_markup=None) -> None:
    """Fon rejimida xabar yuboradi (xato bo'lsa jim o'tadi)."""
    if not bot or not chat_id:
        return

    async def _send():
        try:
            await bot.send_message(chat_id, html, reply_markup=reply_markup, disable_web_page_preview=True)
        except Exception as e:  # noqa: BLE001
            print(f"notify({chat_id}) xato:", e)
    t = asyncio.create_task(_send())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
