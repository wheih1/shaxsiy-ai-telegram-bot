/**
 * Telegram Bot API bilan ishlash: xabar yuborish, media yuklash va Webhook ro'yxatdan o'tkazish
 */

import { getWorkerPublicOrigin } from "./config.js";
import { markdownToTelegramHtml } from "./utils.js";

export function extractMediaFromMessage(msg) {
  if (!msg) return null;
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    return {
      kind: "photo",
      file_id: largest.file_id,
      file_name: `rasm_${stamp}.jpg`,
      mime_type: "image/jpeg",
      file_size: largest.file_size || 0,
    };
  }
  if (msg.document) {
    const doc = msg.document;
    const fileName = doc.file_name || `hujjat_${Date.now()}`;
    const guessedMime = guessMimeFromExtension(fileName, doc.mime_type || "application/octet-stream");
    return {
      kind: "document",
      file_id: doc.file_id,
      file_name: fileName,
      mime_type: guessedMime,
      file_size: doc.file_size || 0,
    };
  }
  if (msg.voice || msg.audio) {
    const au = msg.voice || msg.audio;
    return {
      kind: "audio",
      file_id: au.file_id,
      file_name: au.file_name || `ovoz_${Date.now()}.ogg`,
      mime_type: au.mime_type || "audio/ogg",
      file_size: au.file_size || 0,
    };
  }
  return null;
}

export function guessMimeFromExtension(fileName, fallbackMime) {
  const lower = String(fileName || "").toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".md")) return "text/markdown";
  if (lower.endsWith(".txt")) return "text/plain";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
  if (lower.endsWith(".json")) return "application/json";
  return fallbackMime || "application/octet-stream";
}

export async function sendChatAction(env, chatId, action = "typing") {
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendChatAction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action }),
  }).catch(() => {});
}

export async function sendTelegramMessage(env, chatId, text, isRawHtml = false) {
  const htmlText = isRawHtml ? text : markdownToTelegramHtml(text);

  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  if (!res.ok) {
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: isRawHtml ? text.replace(/<[^>]+>/g, "") : text,
        disable_web_page_preview: true,
      }),
    });
  }
}

export async function sendLongTelegramMessage(env, chatId, text) {
  const clean = (text || "").trim() || "Tayyor!";
  const maxChunk = 3800;

  if (clean.length <= maxChunk) {
    await sendTelegramMessage(env, chatId, clean, false);
    return;
  }

  let remaining = clean;
  while (remaining.length > 0) {
    if (remaining.length <= maxChunk) {
      await sendTelegramMessage(env, chatId, remaining, false);
      break;
    }
    let splitIdx = remaining.lastIndexOf("\n", maxChunk);
    if (splitIdx < 1000) splitIdx = maxChunk;
    const chunk = remaining.slice(0, splitIdx);
    remaining = remaining.slice(splitIdx).trimStart();
    await sendTelegramMessage(env, chatId, chunk, false);
  }
}

export async function getTelegramFileDownloadInfo(env, fileId) {
  const infoRes = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const info = await infoRes.json();
  if (!info.ok || !info.result?.file_path) {
    throw new Error("Telegram fayl manzilini olib bo'lmadi (fayl 20 MB dan katta yoki eskirgan bo'lishi mumkin).");
  }
  return {
    file_path: info.result.file_path,
    file_size: info.result.file_size || 0,
    download_url: `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${info.result.file_path}`,
  };
}

export async function downloadTelegramFileAsBase64(env, fileId) {
  const { download_url } = await getTelegramFileDownloadInfo(env, fileId);
  const fileRes = await fetch(download_url);
  if (!fileRes.ok) {
    throw new Error("Telegram media faylini yuklab bo'lmadi.");
  }

  const buffer = await fileRes.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function autoEnsureWebhook(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.WEBHOOK_SECRET || !env.BOT_KV) return;
  const origin = getWorkerPublicOrigin(env);
  if (!origin) return;
  const already = await env.BOT_KV.get("webhook_registered_v2");
  if (already) return;
  const whRes = await registerTelegramWebhook(env, origin);
  if (whRes?.ok) {
    await env.BOT_KV.put("webhook_registered_v2", "1");
  }
}

export async function registerTelegramWebhook(env, origin) {
  const webhookUrl = `${origin}/webhook`;
  const whRes = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: env.WEBHOOK_SECRET,
      allowed_updates: ["message"],
      drop_pending_updates: false,
    }),
  });
  const whData = await whRes.json();

  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      commands: [
        { command: "bugun", description: "Bugungi va ertangi kalendar rejalari" },
        { command: "brifing", description: "Kunlik ertalabki brifing hisoboti" },
        { command: "holat", description: "Notion, AI va Kompyuter ulanish holati" },
        { command: "pro", description: "Kuchli tahlil rejimi (Gemini Pro)" },
        { command: "flash", description: "Tezkor rejim (Gemini Flash)" },
        { command: "reset", description: "Suhbat xotirasini tozalash" },
        { command: "myid", description: "Telegram ID raqamingizni ko'rish" },
      ],
    }),
  });

  if (whData?.ok && env.BOT_KV) {
    await env.BOT_KV.put("webhook_registered_v2", "1");
  }
  return whData;
}
