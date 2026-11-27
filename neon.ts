import { defineConfig } from "@neon/config/v1";

// DUOVEL uchun Neon xizmatlari (production branch).
export default defineConfig({
  preview: {
    // Bron holatlarini jonli kuzatish (server/realtime.js)
    realtime: true,
  },
  // Neon Auth yoqilgan, lekin ilovada kirish Telegram imzosi (initData) orqali — bu mavjud ishlaydigan identifikatsiya.
  auth: true,
  // Joy tavsifini AI bilan yozish (server/ai.js)
  aiGateway: true,
  functions: {
    // Muddati o'tgan bronlarni yopadi
    expire: { name: "Bron muddati", source: "./functions/expire.ts" },
  },
  triggers: {
    "expire-bookings": {
      type: "schedule",
      function: "expire",
      cron: "*/15 * * * *",
    },
  },
  buckets: {
    // Joy rasmlari; server orqali beriladi (private)
    uploads: { access: "private" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
