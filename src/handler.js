/**
 * Telegram'dan kelgan xabarlar, buyruqlar, ovoz va media fayllarni qayta ishlash
 */

import { GEMINI_INLINE_MIMES, MAX_HISTORY_MESSAGES } from "./config.js";
import { loadHistory, saveHistory, clearHistory } from "./utils.js";
import {
  extractMediaFromMessage,
  sendChatAction,
  sendTelegramMessage,
  sendLongTelegramMessage,
  downloadTelegramFileAsBase64,
} from "./telegram.js";
import { getBriefingConfig, buildMorningBriefingText } from "./calendar.js";
import { runGeminiAgent } from "./gemini.js";
import { buildHealthReport } from "./setup.js";

export async function processTelegramUpdate(update, env) {
  const message = update?.message;
  if (!message || !message.chat) return;

  const chatId = message.chat.id;
  const userId = String(message.from?.id || "");
  const text = (message.text || "").trim();

  // /myid buyrug'i
  if (text === "/myid") {
    const allowedId = String(env.MY_TELEGRAM_ID || "").trim();
    if (!allowedId || allowedId === userId) {
      await sendTelegramMessage(
        env,
        chatId,
        `🆔 Sizning Telegram ID raqamingiz:\n<code>${userId}</code>\n\nShu raqamni Cloudflare Workers ichidagi <b>MY_TELEGRAM_ID</b> o'zgaruvchisiga yozib saqlang.`,
        true
      );
    }
    return;
  }

  // XAVFSIZLIK QULFI: Faqat egasining Telegram ID'siga ruxsat beramiz
  const allowedId = String(env.MY_TELEGRAM_ID || "").trim();
  if (!allowedId) {
    await sendTelegramMessage(
      env,
      chatId,
      `⚠️ Xavfsizlik qulfi hali o'rnatilmagan!\n\nSizning Telegram ID raqamingiz: <code>${userId}</code>\nCloudflare Workers -> Settings -> Variables bo'limiga <b>MY_TELEGRAM_ID</b> = <code>${userId}</code> deb qo'shing.`,
      true
    );
    return;
  }

  if (userId !== allowedId) {
    return;
  }

  // Maxsus tezkor buyruqlar
  if (text === "/start" || text === "/help") {
    await sendTelegramMessage(
      env,
      chatId,
      "👋 <b>Salom! Shaxsiy AI yordamchingiz 24/7 tayyor.</b>\n\n" +
        "Menga matn, 🎙 <b>ovozli xabar</b>, 📸 <b>rasm</b> yoki 📄 <b>fayl (PDF, PPTX, DOCX)</b> yuborishingiz mumkin:\n" +
        "• <i>«Slaydlar papkasida qanday slaydlar bor? Ibn Sino slaydini tashlab ber»</i>\n" +
        "• <i>«Shu rasmni / PDF'ni o'qib, Notion'ga konspekt qilib yozib qo'y»</i>\n" +
        "• <i>«Yuborgan faylimni Slaydlar (yoki D:\\N\\docs) papkasiga saqlab qo'y»</i>\n" +
        "• <i>«Xarajatlar jadvalimga bugun tushlik 35000 so'm deb qo'shib qo'y»</i>\n" +
        "• <i>«Internetdan ... haqida qidirib ber» yoki maqola linkini tashlang</i>\n" +
        "• <i>«Kompyuter holati qanday / skrinshot tashla / uxlatib qo'y»</i>\n\n" +
        "<b>Buyruqlar:</b>\n" +
        "/bugun — Bugungi va ertangi rejalar\n" +
        "/brifing — Kunlik ertalabki brifing (vaqtni sozlash: <code>/brifing 07:30</code> yoki <code>/brifing off</code>)\n" +
        "/pro yoki /flash — AI tahlil rejimini almashtirish\n" +
        "/holat — Barcha ulanishlarni tekshirish\n" +
        "/reset — Suhbat xotirasini tozalash",
      true
    );
    return;
  }

  if (text === "/reset") {
    await clearHistory(env, userId);
    await sendTelegramMessage(env, chatId, "🧹 Suhbat xotirasi tozalandi. Yangi mavzuda gaplashishimiz mumkin!", true);
    return;
  }

  if (text === "/pro" || text === "/flash") {
    const mode = text === "/pro" ? "pro" : "flash";
    if (env.BOT_KV) await env.BOT_KV.put(`model_mode:${userId}`, mode);
    await sendTelegramMessage(
      env,
      chatId,
      mode === "pro"
        ? "🧠 <b>Kuchli rejim (Gemini Pro)</b> yoqildi! Chuqur tahlil qiladi (limiti tugasa avtomatik Flash'ga tushadi)."
        : "⚡ <b>Tezkor rejim (Gemini 3.5 Flash)</b> yoqildi! Tez va keng limit bilan ishlaydi.",
      true
    );
    return;
  }

  if (text === "/holat") {
    await sendChatAction(env, chatId, "typing");
    const statusText = await buildHealthReport(env);
    await sendTelegramMessage(env, chatId, statusText, true);
    return;
  }

  if (text === "/brifing" || text.startsWith("/brifing ")) {
    await sendChatAction(env, chatId, "typing");
    const arg = text.slice("/brifing".length).trim().toLowerCase();
    if (arg === "off" || arg === "ochir" || arg === "o'chir") {
      if (env.BOT_KV) {
        const cur = (await getBriefingConfig(env)) || {};
        await env.BOT_KV.put("briefing_config", JSON.stringify({ ...cur, enabled: false }));
      }
      await sendTelegramMessage(env, chatId, "🔕 Har kungi avtomatik ertalabki brifing o'chirildi. Yoqish uchun: <code>/brifing on</code> yoki <code>/brifing 07:30</code>", true);
      return;
    }
    if (arg === "on" || /^\d{1,2}:\d{2}$/.test(arg)) {
      let hour = 7;
      let minute = 30;
      if (/^\d{1,2}:\d{2}$/.test(arg)) {
        const [h, m] = arg.split(":").map(Number);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          hour = h;
          minute = m;
        }
      } else {
        const cur = await getBriefingConfig(env);
        hour = cur.hour;
        minute = cur.minute;
      }
      if (env.BOT_KV) {
        await env.BOT_KV.put("briefing_config", JSON.stringify({ enabled: true, hour, minute }));
      }
      const hh = String(hour).padStart(2, "0");
      const mm = String(minute).padStart(2, "0");
      await sendTelegramMessage(env, chatId, `☀️ Ertalabki avtomatik brifing yoqildi! Har kuni Toshkent vaqti bilan soat <b>${hh}:${mm}</b> da yuboriladi.`, true);
      return;
    }

    const briefingMsg = await buildMorningBriefingText(env);
    await sendTelegramMessage(env, chatId, briefingMsg, true);
    return;
  }

  // "Yozyapti..." indikatorini yoqamiz
  await sendChatAction(env, chatId, "typing");

  let userParts = [];
  let historyUserSummary = "";
  const directMedia = extractMediaFromMessage(message);
  const repliedMedia = !directMedia && message.reply_to_message ? extractMediaFromMessage(message.reply_to_message) : null;
  const activeMedia = directMedia || repliedMedia;

  // Foydalanuvchi rasm yoki hujjat yuborgan bo'lsa, oxirgi fayl sifatida KV'ga eslab qolamiz (keyingi xabarda "buni saqlab qo'y" desa ishlashi uchun)
  if (directMedia && (directMedia.kind === "photo" || directMedia.kind === "document") && env.BOT_KV) {
    await env.BOT_KV.put(
      `last_telegram_file:${userId}`,
      JSON.stringify({
        file_id: directMedia.file_id,
        file_name: directMedia.file_name,
        mime_type: directMedia.mime_type,
        file_size: directMedia.file_size,
        saved_at: new Date().toISOString(),
      }),
      { expirationTtl: 86400 }
    ).catch(() => {});
  }

  if (directMedia && directMedia.kind === "audio") {
    if (directMedia.file_size > 10 * 1024 * 1024) {
      await sendTelegramMessage(env, chatId, "⚠️ Ovozli xabar hajmi juda katta (10 MB dan kichik yuboring).", false);
      return;
    }
    try {
      const audioData = await downloadTelegramFileAsBase64(env, directMedia.file_id);
      userParts.push({
        inlineData: {
          mimeType: directMedia.mime_type || "audio/ogg",
          data: audioData,
        },
      });
      const caption = message.caption ? `\nQo'shimcha izoh: ${message.caption}` : "";
      userParts.push({
        text: `Foydalanuvchi ovozli xabar yubordi. Uni diqqat bilan tinglab, so'ralgan vazifani (Notion, Kalendar, Internet qidiruv yoki Kompyuter D:\\N va Slaydlar papkalari bilan ishlash) bajar.${caption}`,
      });
      historyUserSummary = "[Ovozli xabar yuborildi]";
    } catch (err) {
      console.error("Ovoz yuklash xatosi:", err);
      await sendTelegramMessage(env, chatId, "⚠️ Ovozli xabarni yuklab olishda xatolik yuz berdi.", false);
      return;
    }
  } else if (activeMedia && (activeMedia.kind === "photo" || activeMedia.kind === "document")) {
    const userInstruction = (message.caption || text || "").trim();
    const sizeKb = Math.round((activeMedia.file_size || 0) / 1024);
    const canInlineRead =
      GEMINI_INLINE_MIMES.has(activeMedia.mime_type) &&
      (!activeMedia.file_size || activeMedia.file_size <= 12 * 1024 * 1024);

    if (activeMedia.file_size && activeMedia.file_size > 20 * 1024 * 1024) {
      await sendTelegramMessage(
        env,
        chatId,
        "⚠️ Fayl hajmi 20 MB dan katta (Telegram Bot API yuklab olish limiti 20 MB).",
        false
      );
      return;
    }

    if (canInlineRead) {
      try {
        const b64 = await downloadTelegramFileAsBase64(env, activeMedia.file_id);
        userParts.push({
          inlineData: {
            mimeType: activeMedia.mime_type,
            data: b64,
          },
        });
      } catch (err) {
        console.error("Media yuklash xatosi:", err);
      }
    }

    const promptLines = [
      `[Telegram fayl ma'lumoti: nomi="${activeMedia.file_name}", turi="${activeMedia.mime_type}", hajmi=${sizeKb} KB, file_id="${activeMedia.file_id}"]`,
    ];
    if (userInstruction) {
      promptLines.push(`Foydalanuvchi topshirig'i: ${userInstruction}`);
    } else if (canInlineRead) {
      promptLines.push(
        "Foydalanuvchi ushbu rasm/hujjatni izohsiz yubordi. Uning ichidagi ma'lumotni diqqat bilan o'qib, qisqa va aniq xulosa ber hamda kerak bo'lsa Notion'ga yoki kompyuterdagi D:\\N / Slaydlar papkasiga saqlab qo'yishni taklif qil."
      );
    } else {
      promptLines.push(
        "Foydalanuvchi ushbu faylni izohsiz yubordi. Fayl qabul qilinganini ayt va uni kompyuterdagi D:\\N (masalan 'docs') yoki asosiy ekrandagi 'Slaydlar' papkasiga saqlab qo'yish kerakmi deb so'ra."
      );
    }
    userParts.push({ text: promptLines.join("\n") });
    historyUserSummary = `[Fayl: ${activeMedia.file_name}] ${userInstruction}`.trim();
  } else if (text === "/bugun") {
    const prompt = "Kalendarimdan bugungi va ertangi barcha rejalarni tekshirib, chiroyli ro'yxat qilib aytib ber.";
    userParts.push({ text: prompt });
    historyUserSummary = prompt;
  } else if (text) {
    userParts.push({ text });
    historyUserSummary = text;
  } else {
    await sendTelegramMessage(env, chatId, "Matn, ovozli xabar, rasm yoki fayl yuboring 😊", false);
    return;
  }

  if (!env.GEMINI_API_KEY) {
    await sendTelegramMessage(
      env,
      chatId,
      "⚠️ <b>GEMINI_API_KEY</b> hali kiritilmagan.\nCloudflare Workers -> Settings -> Variables bo'limiga Gemini API kalitingizni qo'shing.",
      true
    );
    return;
  }

  const history = await loadHistory(env, userId);

  try {
    const modelMode = env.BOT_KV ? (await env.BOT_KV.get(`model_mode:${userId}`)) || "flash" : "flash";
    const toolContext = { userId, chatId, activeMedia };
    const replyText = await Promise.race([
      runGeminiAgent(env, history, userParts, modelMode, toolContext),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("AI javob kutish vaqti tugadi (42s)")), 42000)
      ),
    ]);

    const updatedHistory = [
      ...history,
      { role: "user", parts: [{ text: historyUserSummary }] },
      { role: "model", parts: [{ text: replyText }] },
    ].slice(-MAX_HISTORY_MESSAGES);
    await saveHistory(env, userId, updatedHistory);

    await sendLongTelegramMessage(env, chatId, replyText);
  } catch (err) {
    console.error("Gemini Agent xatosi:", err);
    await sendTelegramMessage(
      env,
      chatId,
      "⚠️ Javob tayyorlashda vaqtinchalik xatolik yuz berdi. Kalitlar to'g'riligini /holat orqali tekshiring yoki birozdan so'ng qayta urinib ko'ring.",
      false
    );
  }
}
