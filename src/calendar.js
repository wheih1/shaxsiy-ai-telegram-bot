/**
 * Notion Kalendar bazasi, avtomatik eslatmalar va kunlik ertalabki brifing (Cron + Qurollar)
 */

import { DEFAULT_CALENDAR_DB_ID, getPcBridgeName } from "./config.js";
import { normalizeTashkentIso, getTashkentTimeInfo, formatReadableDate, escapeHtml } from "./utils.js";
import { sendTelegramMessage } from "./telegram.js";
import {
  extractNotionId,
  richTextToPlain,
  extractEntityTitle,
  getActiveNotionAuth,
  notionFetch,
} from "./notion.js";

export function getCalendarDbId(env) {
  return extractNotionId(env.NOTION_CALENDAR_DB_ID || DEFAULT_CALENDAR_DB_ID);
}

export function parseCalendarRow(page) {
  const props = page.properties || {};
  return {
    id: page.id,
    title: extractEntityTitle(page),
    date_start: props.Sana?.date?.start || null,
    date_end: props.Sana?.date?.end || null,
    status: props.Holati?.status?.name || "Rejada",
    notes: richTextToPlain(props.Izoh?.rich_text),
    reminder_sent: Boolean(props["Eslatma yuborildi"]?.checkbox),
    url: page.url,
  };
}

export async function toolCalendarListEvents(env, { start_date, end_date, include_completed = false }) {
  const dbId = getCalendarDbId(env);
  const andFilters = [];

  if (!include_completed) {
    andFilters.push({
      property: "Holati",
      status: { does_not_equal: "Bajarildi" },
    });
  }
  if (start_date) {
    andFilters.push({
      property: "Sana",
      date: { on_or_after: start_date },
    });
  }
  if (end_date) {
    andFilters.push({
      property: "Sana",
      date: { on_or_before: `${end_date}T23:59:59+05:00` },
    });
  }

  const queryBody = {
    page_size: 30,
    sorts: [{ property: "Sana", direction: "ascending" }],
  };
  if (andFilters.length === 1) queryBody.filter = andFilters[0];
  else if (andFilters.length > 1) queryBody.filter = { and: andFilters };

  const data = await notionFetch(env, `/databases/${dbId}/query`, "POST", queryBody);
  const events = (data.results || []).map(parseCalendarRow);
  return { count: events.length, events };
}

export async function toolCalendarAddEvent(env, { title, start_iso, end_iso, notes = "" }) {
  const dbId = getCalendarDbId(env);
  const normalizedStart = normalizeTashkentIso(start_iso);
  const dateObj = { start: normalizedStart };
  if (end_iso) {
    dateObj.end = normalizeTashkentIso(end_iso);
  }

  const properties = {
    Vazifa: {
      title: [{ text: { content: String(title).slice(0, 2000) } }],
    },
    Sana: {
      date: dateObj,
    },
    Holati: {
      status: { name: "Rejada" },
    },
    "Eslatma yuborildi": {
      checkbox: false,
    },
  };

  if (notes) {
    properties.Izoh = {
      rich_text: [{ text: { content: String(notes).slice(0, 2000) } }],
    };
  }

  const created = await notionFetch(env, "/pages", "POST", {
    parent: { database_id: dbId },
    properties,
  });

  return {
    ok: true,
    id: created.id,
    title,
    start: normalizedStart,
    end: dateObj.end || null,
    url: created.url,
  };
}

export async function toolCalendarUpdateEvent(env, { event_page_id, status, start_iso, title, notes }) {
  const cleanId = extractNotionId(event_page_id);
  const properties = {};

  if (title) {
    properties.Vazifa = {
      title: [{ text: { content: String(title).slice(0, 2000) } }],
    };
  }
  if (status) {
    properties.Holati = {
      status: { name: status },
    };
  }
  if (start_iso) {
    properties.Sana = {
      date: { start: normalizeTashkentIso(start_iso) },
    };
    properties["Eslatma yuborildi"] = { checkbox: false };
  }
  if (notes !== undefined) {
    properties.Izoh = {
      rich_text: [{ text: { content: String(notes).slice(0, 2000) } }],
    };
  }

  const updated = await notionFetch(env, `/pages/${cleanId}`, "PATCH", { properties });
  return {
    ok: true,
    event: parseCalendarRow(updated),
  };
}

export async function getBriefingConfig(env) {
  const defaults = { enabled: true, hour: 7, minute: 30 };
  if (!env.BOT_KV) return defaults;
  try {
    const saved = await env.BOT_KV.get("briefing_config", "json");
    if (saved && typeof saved === "object") {
      return {
        enabled: saved.enabled !== false,
        hour: typeof saved.hour === "number" ? saved.hour : 7,
        minute: typeof saved.minute === "number" ? saved.minute : 30,
      };
    }
  } catch {}
  return defaults;
}

export async function toolBriefingConfigure(env, { enabled, time_hhmm }) {
  const cur = await getBriefingConfig(env);
  let nextEnabled = enabled !== undefined ? Boolean(enabled) : cur.enabled;
  let nextHour = cur.hour;
  let nextMinute = cur.minute;

  if (time_hhmm && /^\d{1,2}:\d{2}$/.test(String(time_hhmm).trim())) {
    const [h, m] = String(time_hhmm).trim().split(":").map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      nextHour = h;
      nextMinute = m;
    }
  }

  const updated = { enabled: nextEnabled, hour: nextHour, minute: nextMinute };
  if (env.BOT_KV) {
    await env.BOT_KV.put("briefing_config", JSON.stringify(updated));
  }
  return {
    ok: true,
    enabled: updated.enabled,
    time_tashkent: `${String(updated.hour).padStart(2, "0")}:${String(updated.minute).padStart(2, "0")}`,
  };
}

export async function checkAndSendReminders(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.MY_TELEGRAM_ID) {
    return;
  }
  try {
    await getActiveNotionAuth(env);
  } catch {
    return;
  }

  const dbId = getCalendarDbId(env);
  const data = await notionFetch(env, `/databases/${dbId}/query`, "POST", {
    page_size: 25,
    filter: {
      and: [
        { property: "Eslatma yuborildi", checkbox: { equals: false } },
        { property: "Holati", status: { does_not_equal: "Bajarildi" } },
        { property: "Sana", date: { is_not_empty: true } },
      ],
    },
    sorts: [{ property: "Sana", direction: "ascending" }],
  });

  const nowMs = Date.now();
  const tashkentNow = getTashkentTimeInfo();

  for (const row of data.results || []) {
    const item = parseCalendarRow(row);
    if (!item.date_start) continue;

    let shouldNotify = false;

    if (item.date_start.includes("T")) {
      const eventMs = Date.parse(item.date_start);
      if (!Number.isNaN(eventMs)) {
        const diffMinutes = (eventMs - nowMs) / 60000;
        if (diffMinutes <= 10 && diffMinutes >= -720) {
          shouldNotify = true;
        }
      }
    } else {
      if (item.date_start === tashkentNow.dateISO && tashkentNow.hour >= 8) {
        shouldNotify = true;
      }
    }

    if (shouldNotify) {
      const msgLines = [
        "🔔 <b>Kalendar eslatmasi!</b>",
        "",
        `📌 <b>${escapeHtml(item.title)}</b>`,
        `🕒 Vaqt: <code>${escapeHtml(formatReadableDate(item.date_start))}</code>`,
      ];
      if (item.notes) {
        msgLines.push(`📝 Izoh: ${escapeHtml(item.notes)}`);
      }

      await sendTelegramMessage(env, env.MY_TELEGRAM_ID, msgLines.join("\n"), true);

      await notionFetch(env, `/pages/${item.id}`, "PATCH", {
        properties: {
          "Eslatma yuborildi": { checkbox: true },
        },
      });
    }
  }
}

export async function buildMorningBriefingText(env) {
  const now = getTashkentTimeInfo();
  const ownerSuffix = env?.OWNER_NAME ? `, ${escapeHtml(env.OWNER_NAME)}` : "";
  const lines = [
    `☀️ <b>Xayrli tong${ownerSuffix}! Kunlik Brifing</b>`,
    `📅 <code>${now.dateISO}</code> (${now.weekdayUz})`,
    "",
  ];

  try {
    const dbId = getCalendarDbId(env);
    const data = await notionFetch(env, `/databases/${dbId}/query`, "POST", {
      page_size: 40,
      filter: {
        and: [
          { property: "Holati", status: { does_not_equal: "Bajarildi" } },
          { property: "Sana", date: { on_or_before: `${now.tomorrowISO}T23:59:59+05:00` } },
        ],
      },
      sorts: [{ property: "Sana", direction: "ascending" }],
    });

    const events = (data.results || []).map(parseCalendarRow);
    const todayItems = [];
    const overdueItems = [];
    const tomorrowItems = [];

    for (const ev of events) {
      const dayPart = String(ev.date_start || "").slice(0, 10);
      if (!dayPart) continue;
      if (dayPart === now.dateISO) todayItems.push(ev);
      else if (dayPart < now.dateISO) overdueItems.push(ev);
      else if (dayPart === now.tomorrowISO) tomorrowItems.push(ev);
    }

    if (todayItems.length > 0) {
      lines.push(`🎯 <b>Bugungi rejalar (${todayItems.length} ta):</b>`);
      for (const ev of todayItems) {
        const timePart = ev.date_start.includes("T") ? `⏰ <code>${ev.date_start.slice(11, 16)}</code> — ` : "• ";
        lines.push(`${timePart}<b>${escapeHtml(ev.title)}</b>${ev.notes ? ` <i>(${escapeHtml(ev.notes)})</i>` : ""}`);
      }
    } else {
      lines.push("✅ <b>Bugungi kalendarda belgilangan majburiy vazifa yo'q.</b>");
    }

    if (overdueItems.length > 0) {
      lines.push("");
      lines.push(`⚠️ <b>Oldingi kunlardan qolib ketgan ishlar (${overdueItems.length} ta):</b>`);
      for (const ev of overdueItems.slice(0, 6)) {
        lines.push(`• ${escapeHtml(ev.title)} (<code>${escapeHtml(ev.date_start.slice(0, 10))}</code>)`);
      }
    }

    if (tomorrowItems.length > 0) {
      lines.push("");
      lines.push(`🔜 <b>Ertaga (${tomorrowItems.length} ta):</b>`);
      for (const ev of tomorrowItems.slice(0, 5)) {
        const timePart = ev.date_start.includes("T") ? `${ev.date_start.slice(11, 16)} — ` : "";
        lines.push(`• ${escapeHtml(timePart + ev.title)}`);
      }
    }
  } catch (err) {
    lines.push(`⚠️ Kalendarni o'qishda xatolik: ${escapeHtml(String(err.message || err).slice(0, 120))}`);
  }

  if (env.PC_BRIDGE) {
    try {
      const st = await env.PC_BRIDGE.getByName(getPcBridgeName(env)).getStatus();
      lines.push("");
      lines.push(
        st.online
          ? "💻 Kompyuter ko'prigi (<code>D:\\N</code> + <code>Slaydlar</code>): 🟢 <b>Yoniq</b>"
          : "💻 Kompyuter ko'prigi: ⚪ Hozir o'chiq"
      );
    } catch {}
  }

  lines.push("");
  lines.push("🚀 <i>Kuningiz barakali va unumli o'tsin!</i>");
  return lines.join("\n");
}

export async function checkAndSendMorningBriefing(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.MY_TELEGRAM_ID || !env.BOT_KV) {
    return;
  }

  const cfg = await getBriefingConfig(env);
  if (!cfg.enabled) return;

  const now = getTashkentTimeInfo();
  const nowMinutes = now.hour * 60 + now.minute;
  const targetMinutes = cfg.hour * 60 + cfg.minute;

  // Belgilangan vaqtdan boshlab 2 soatlik oyna ichida kuniga faqat 1 marta yuboradi
  if (nowMinutes < targetMinutes || nowMinutes > targetMinutes + 120) {
    return;
  }

  const sentKey = `morning_briefing_sent:${now.dateISO}`;
  const alreadySent = await env.BOT_KV.get(sentKey);
  if (alreadySent) return;

  await env.BOT_KV.put(sentKey, "1", { expirationTtl: 172800 });
  const briefingHtml = await buildMorningBriefingText(env);
  await sendTelegramMessage(env, env.MY_TELEGRAM_ID, briefingHtml, true);
}
