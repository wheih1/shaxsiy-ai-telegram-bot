/**
 * 1-bosishda sozlash (/setup) va tizim ulanishlari diagnostikasi (/holat)
 */

import { getPcBridgeName, verifySecretTimingSafe } from "./config.js";
import { escapeHtml } from "./utils.js";
import { registerTelegramWebhook } from "./telegram.js";
import { callGeminiGenerate } from "./gemini.js";
import { getBriefingConfig, getCalendarDbId } from "./calendar.js";
import { getActiveNotionAuth, notionFetch, extractEntityTitle } from "./notion.js";

export async function handleSetupPage(url, env) {
  const secretParam = url.searchParams.get("secret") || "";

  if (!env.WEBHOOK_SECRET) {
    return new Response(
      "⚠️ Avval Cloudflare Workers -> Settings -> Variables bo'limiga WEBHOOK_SECRET o'zgaruvchisini qo'shing.",
      { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  const isValidSecret = await verifySecretTimingSafe(secretParam, env.WEBHOOK_SECRET);
  if (!isValidSecret) {
    return new Response(
      "❌ Maxfiy kalit noto'g'ri. Manzil oxiriga ?secret=SIZNING_WEBHOOK_SECRET deb yozing.",
      { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  if (!env.TELEGRAM_BOT_TOKEN) {
    return new Response("❌ TELEGRAM_BOT_TOKEN kiritilmagan!", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const webhookUrl = `${url.origin}/webhook`;
  const whData = await registerTelegramWebhook(env, url.origin);

  const health = await buildHealthReport(env);
  const plainHealth = health.replace(/<[^>]+>/g, "");

  const output = [
    "==========================================",
    "✅ TELEGRAM WEBHOOK SOZLANDI!",
    "==========================================",
    `Webhook manzili: ${webhookUrl}`,
    `Telegram javobi: ${whData.ok ? "Muvaffaqiyatli (OK)" : JSON.stringify(whData)}`,
    "",
    plainHealth,
    "",
    "Endi Telegram botingizga kirib /start yoki /brifing deb yozing!",
  ].join("\n");

  return new Response(output, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function buildHealthReport(env) {
  const lines = ["📊 <b>Tizim ulanish holati:</b>", ""];

  if (!env.TELEGRAM_BOT_TOKEN) {
    lines.push("❌ Telegram Token: Yo'q");
  } else {
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
      const me = await meRes.json();
      if (me.ok) {
        lines.push(`✅ Telegram Bot: @${escapeHtml(me.result.username)} (${escapeHtml(me.result.first_name)})`);
      } else {
        lines.push(`❌ Telegram Token xato: ${escapeHtml(me.description || "Noma'lum")}`);
      }
    } catch {
      lines.push("⚠️ Telegram API tekshirib bo'lmadi");
    }
  }

  if (!env.GEMINI_API_KEY) {
    lines.push("❌ Gemini API Key: Yo'q");
  } else {
    try {
      const ping = await callGeminiGenerate(env, null, [{ role: "user", parts: [{ text: "Faqat OK deb javob ber." }] }], false);
      const okTxt = (ping?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      lines.push(`✅ Gemini AI (Vision + Web): Ishlayapti (${okTxt ? escapeHtml(okTxt.slice(0, 20)) : "ulangan"})`);
    } catch (e) {
      lines.push(`❌ Gemini AI xatosi: ${escapeHtml(String(e.message || e).slice(0, 160))}`);
    }
  }

  lines.push(env.MY_TELEGRAM_ID ? `✅ Xavfsizlik ID: <code>${env.MY_TELEGRAM_ID}</code>` : "⚠️ MY_TELEGRAM_ID: Hali qulflanmagan");
  lines.push(env.BOT_KV ? "✅ KV Xotira (BOT_KV): Doimiy rejimda" : "ℹ️ KV Xotira: Vaqtinchalik rejimda");

  const briefCfg = await getBriefingConfig(env);
  const hh = String(briefCfg.hour).padStart(2, "0");
  const mm = String(briefCfg.minute).padStart(2, "0");
  lines.push(
    briefCfg.enabled
      ? `☀️ Ertalabki brifing: Yoqiq (har kuni soat <code>${hh}:${mm}</code> da)`
      : "🔕 Ertalabki brifing: O'chiq (<code>/brifing on</code> bilan yoqiladi)"
  );

  if (env.PC_BRIDGE) {
    try {
      const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
      const st = await stub.getStatus();
      lines.push(
        st.online
          ? `✅ Kompyuter (<code>D:\\N</code> + <code>Desktop\\Slaydlar</code>): 🟢 <b>Yoniq va ulangan</b>`
          : `ℹ️ Kompyuter (<code>D:\\N</code> + <code>Desktop\\Slaydlar</code>): ⚪ Hozir o'chiq${st.last_seen_seconds_ago !== null ? ` (${Math.round(st.last_seen_seconds_ago / 60)} daq. oldin ko'rilgan)` : ""}`
      );
    } catch {
      lines.push("⚠️ Kompyuter ko'prigi: Tekshirib bo'lmadi");
    }
  }

  let hasNotionAuth = false;
  let notionModeLabel = "";
  try {
    const auth = await getActiveNotionAuth(env);
    hasNotionAuth = true;
    notionModeLabel = auth.isOAuth
      ? `✅ Notion Rejimi: <b>To'liq OAuth</b> (${escapeHtml(auth.workspaceName || "Workspace")} — sahifa va jadvallarga yoza oladi)`
      : "ℹ️ Notion Rejimi: Internal Token (faqat ulangan sahifalar)";
  } catch {
    lines.push("❌ Notion: Ulanmagan");
  }

  if (hasNotionAuth) {
    lines.push(notionModeLabel);
    try {
      const searchRes = await notionFetch(env, "/search", "POST", { page_size: 20 });
      const count = (searchRes.results || []).length;
      lines.push(`✅ Notion Sahifalari/Jadvallari: ${count >= 20 ? "20+" : count} ta ko'rinyapti`);
    } catch (e) {
      lines.push(`❌ Notion so'rov xatosi: ${escapeHtml(String(e.message || e).slice(0, 140))}`);
    }

    try {
      const dbId = getCalendarDbId(env);
      const db = await notionFetch(env, `/databases/${dbId}`, "GET");
      lines.push(`✅ Notion Kalendar bazasi: Ulangan (<b>${escapeHtml(extractEntityTitle(db))}</b>)`);
    } catch {
      lines.push("⚠️ <b>📅 Kalendar va Rejalar</b> bazasiga hali ruxsat berilmagan.");
    }
  }

  return lines.join("\n");
}
