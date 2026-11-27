// Neon Function "expire": har 15 daqiqada (Function Trigger, schedule) vaqti o'tib ketgan,
// hali tasdiqlanmagan ("pending") bronlarni "expired" holatiga o'tkazadi.
// GET / — faqat holatni ko'rsatadi (nechta bron muddati o'tgan), hech narsani o'zgartirmaydi.
import { Pool } from "pg";
import { attachDatabasePool } from "@neon/functions";
import { parseTriggerDelivery } from "@neon/functions/triggers";

// DATABASE_URL (pooled) Neon tomonidan avtomatik beriladi; pool isolate bo'yicha qayta ishlatiladi
// sslmode=require -> verify-full: pg hozir ham shunday ishlaydi, faqat ogohlantirish chiqmaydi
const pool = new Pool({ connectionString: process.env.DATABASE_URL?.replace(/sslmode=require\b/, "sslmode=verify-full"), max: 5 });
attachDatabasePool(pool);

// Bron sanasi/vaqti Toshkent vaqtida "YYYY-MM-DD" va "HH:MM" matn sifatida saqlanadi
const OVERDUE = `status = 'pending'
  AND (date || ' ' || time) < to_char(now() AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD HH24:MI')`;

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === "GET") {
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS overdue FROM bookings WHERE ${OVERDUE}`);
      return Response.json({ ok: true, overdue: rows[0].overdue });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

    // Faqat Neon Function Trigger yuborgan so'rovlar qabul qilinadi
    const parsed = await parseTriggerDelivery(request);
    if (!parsed.ok) {
      return new Response(parsed.error, { status: parsed.error === "invalid_body" ? 400 : 401 });
    }
    const { rows } = await pool.query(`UPDATE bookings SET status = 'expired' WHERE ${OVERDUE} RETURNING id`);
    console.log(`expire: ${rows.length} ta bron muddati o'tdi`, rows.map((r) => r.id));
    return Response.json({ ok: true, expired: rows.map((r) => r.id), invocationId: parsed.invocation.invocationId });
  },
};
