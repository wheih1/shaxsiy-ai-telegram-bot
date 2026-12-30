/**
 * Yordamchi funksiyalar: KV suhbat xotirasi, Toshkent vaqti (+05:00) va HTML/Markdown formatlash
 */

export async function loadHistory(env, userId) {
  const key = `chat_history:${userId}`;
  if (env.BOT_KV) {
    try {
      const stored = await env.BOT_KV.get(key, "json");
      if (Array.isArray(stored)) return stored;
    } catch {
      return [];
    }
  }
  return [];
}

export async function saveHistory(env, userId, history) {
  const key = `chat_history:${userId}`;
  if (env.BOT_KV) {
    try {
      await env.BOT_KV.put(key, JSON.stringify(history), { expirationTtl: 60 * 60 * 24 * 14 });
    } catch {}
  }
}

export async function clearHistory(env, userId) {
  const key = `chat_history:${userId}`;
  if (env.BOT_KV) {
    try {
      await env.BOT_KV.delete(key);
    } catch {}
  }
}

export function normalizeTashkentIso(isoStr) {
  const s = String(isoStr || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return `${s}:00+05:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) return `${s}+05:00`;
  return s;
}

export function getTashkentTimeInfo() {
  const now = new Date();
  const tashkentMs = now.getTime() + 5 * 60 * 60 * 1000;
  const tDate = new Date(tashkentMs);
  const tomorrowDate = new Date(tashkentMs + 24 * 60 * 60 * 1000);

  const pad = (n) => String(n).padStart(2, "0");
  const dateISO = `${tDate.getUTCFullYear()}-${pad(tDate.getUTCMonth() + 1)}-${pad(tDate.getUTCDate())}`;
  const tomorrowISO = `${tomorrowDate.getUTCFullYear()}-${pad(tomorrowDate.getUTCMonth() + 1)}-${pad(tomorrowDate.getUTCDate())}`;
  const timeStr = `${pad(tDate.getUTCHours())}:${pad(tDate.getUTCMinutes())}`;

  const weekdays = [
    "Yakshanba",
    "Dushanba",
    "Seshanba",
    "Chorshanba",
    "Payshanba",
    "Juma",
    "Shanba",
  ];

  return {
    dateISO,
    tomorrowISO,
    hour: tDate.getUTCHours(),
    minute: tDate.getUTCMinutes(),
    weekdayUz: weekdays[tDate.getUTCDay()],
    fullStr: `${dateISO} ${timeStr}`,
  };
}

export function formatReadableDate(iso) {
  if (!iso) return "Belgilanmagan";
  if (!iso.includes("T")) return iso;
  return iso.replace("T", " ").slice(0, 16);
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function markdownToTelegramHtml(md) {
  let html = escapeHtml(md);
  html = html.replace(/```(?:\w+)?\n([\s\S]*?)```/g, "<pre>$1</pre>");
  html = html.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
  return html;
}
