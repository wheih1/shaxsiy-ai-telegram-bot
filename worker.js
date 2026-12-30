/**
 * ============================================================================
 * SHAXSIY AI YORDAMCHI — 24/7 TELEGRAM BOT (Cloudflare Workers)
 * Gemini AI (Matn + Ovoz + Rasm/PDF Vision) + Notion (OAuth, Sahifalar, Barcha Bazalar, To-Do)
 * + Kalendar & Ertalabki Brifing + Web Qidiruv/URL + Kompyuter Ko'prigi (D:\N va Desktop\Slaydlar)
 * ============================================================================
 */

import { verifySecretTimingSafe } from "./src/config.js";
import { autoEnsureWebhook } from "./src/telegram.js";
import { handleNotionOAuthStart, handleNotionOAuthCallback } from "./src/notion.js";
import { handlePcBridgeHttp, PcBridgeDO } from "./src/pc-bridge.js";
import { checkAndSendReminders, checkAndSendMorningBriefing } from "./src/calendar.js";
import { handleSetupPage } from "./src/setup.js";
import { processTelegramUpdate } from "./src/handler.js";

export { PcBridgeDO };

export default {
  /**
   * HTTP va Telegram Webhook so'rovlarini qabul qilish
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Brauzer orqali 1 bosishda Telegram Webhook'ni ulash sahifasi
    if (request.method === "GET" && url.pathname === "/setup") {
      return await handleSetupPage(url, env);
    }

    // 1b. Notion Public OAuth sahifalari
    if (request.method === "GET" && url.pathname === "/privacy") {
      return new Response(
        "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Privacy Policy</title></head><body><h1>Privacy Policy — Shaxsiy AI Bot</h1><p>This personal integration accesses only the owner's authorized Notion workspace data to read/create pages and manage calendar reminders via Telegram. No data is shared with third parties.</p></body></html>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
    if (request.method === "GET" && url.pathname === "/terms") {
      return new Response(
        "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Terms of Use</title></head><body><h1>Terms of Use — Shaxsiy AI Bot</h1><p>Personal AI assistant integration exclusively for the authorized workspace owner.</p></body></html>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
    if (request.method === "GET" && url.pathname === "/notion/auth") {
      return await handleNotionOAuthStart(url, env);
    }
    if (request.method === "GET" && url.pathname === "/notion/callback") {
      return await handleNotionOAuthCallback(url, env);
    }

    // 1c. Shaxsiy Kompyuter (D:\N va Desktop\Slaydlar) ko'prigi endpointlari
    if (url.pathname === "/pc/poll" || url.pathname === "/pc/result" || url.pathname === "/pc/ping") {
      return await handlePcBridgeHttp(request, url, env);
    }

    // 2. Oddiy tekshiruv sahifasi
    if (request.method === "GET") {
      return new Response(
        "✅ Shaxsiy AI Telegram Bot 24/7 ishlamoqda.\nWebhook ulash uchun: /setup?secret=SIZNING_WEBHOOK_SECRET",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }

    // 3. Telegram Webhook POST so'rovi
    if (request.method === "POST" && (url.pathname === "/webhook" || url.pathname === "/")) {
      if (env.WEBHOOK_SECRET) {
        const tgSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
        const valid = await verifySecretTimingSafe(tgSecret, env.WEBHOOK_SECRET);
        if (!valid) {
          return new Response("Unauthorized", { status: 401 });
        }
      }

      let update;
      try {
        update = await request.json();
      } catch {
        return new Response("Bad JSON", { status: 400 });
      }

      // Telegram qayta yuborgan dublikat so'rovlarni KV orqali o'tkazib yuborish
      if (update?.update_id && env.BOT_KV) {
        const dedupKey = `update:${update.update_id}`;
        const alreadySeen = await env.BOT_KV.get(dedupKey);
        if (alreadySeen) {
          return new Response("OK", { status: 200 });
        }
        await env.BOT_KV.put(dedupKey, "1", { expirationTtl: 3600 });
      }

      const workPromise = processTelegramUpdate(update, env).catch((err) => {
        console.error(JSON.stringify({ event: "update_error", error: String(err?.message || err) }));
      });
      ctx.waitUntil(workPromise);
      await Promise.race([
        workPromise,
        new Promise((resolve) => setTimeout(resolve, 18000)),
      ]);

      return new Response("OK", { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  },

  /**
   * Har 5 daqiqada ishga tushuvchi Avto-Eslatma va Ertalabki Brifing (Cloudflare Cron Trigger: *\/5 * * * *)
   */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        await autoEnsureWebhook(env);
        await checkAndSendReminders(env);
        await checkAndSendMorningBriefing(env);
      })().catch((err) => {
        console.error(JSON.stringify({ event: "cron_error", error: String(err?.message || err) }));
      })
    );
  },
};
