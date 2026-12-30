/**
 * Gemini AI agent, tizim yo'riqnomasi, 25 ta Function Calling quroli va zaxira (fallback) modellar zanjiri
 */

import { FLASH_MODELS, PRO_MODELS, MAX_TOOL_ITERATIONS } from "./config.js";
import { getTashkentTimeInfo } from "./utils.js";
import {
  toolNotionSearch,
  toolNotionReadPage,
  toolNotionReadDatabase,
  toolNotionAddDatabaseRow,
  toolNotionUpdateDatabaseRow,
  toolNotionToggleTodo,
  toolNotionArchiveItem,
  toolNotionAppendToPage,
  toolNotionCreatePage,
} from "./notion.js";
import {
  getCalendarDbId,
  toolCalendarListEvents,
  toolCalendarAddEvent,
  toolCalendarUpdateEvent,
  toolBriefingConfigure,
} from "./calendar.js";
import { toolWebSearch, toolWebReadUrl } from "./web.js";
import {
  toolPcStatus,
  toolPcDispatch,
  toolPcSendFile,
  toolPcSaveTelegramFile,
  toolPcScreenshot,
} from "./pc-bridge.js";

export function buildSystemInstruction(env) {
  const now = getTashkentTimeInfo();
  const calendarDbId = getCalendarDbId(env);

  return [
    `Sen ${env?.OWNER_NAME ? `${env.OWNER_NAME}ning` : "foydalanuvchining"} shaxsiy 24/7 AI yordamchisisan (Telegram orqali muloqot qilyapsan).`,
    "Qisqa, aniq, samimiy va tushunarli tilda javob ber. Agar boshqa tilda so'ralmasa, o'zbek tilida yoz.",
    `Hozirgi aniq Toshkent vaqti (UTC+05:00): ${now.fullStr} (${now.weekdayUz}). Bugungi sana: ${now.dateISO}. Ertangi sana: ${now.tomorrowISO}.`,
    "",
    "Senda quyidagi kuchli qurollar (tools) bor:",
    "1. NOTION SAHIFALARI VA JADVALLARI (DATABASE):",
    "   - Sahifa yoki jadvalni topish uchun `notion_search` ni chaqir.",
    "   - Sahifani o'qish uchun `notion_read_page`, jadvalni (database) va uning ustunlari sxemasini o'qish uchun `notion_read_database` ni chaqir.",
    "   - Har qanday Notion jadvaliga (masalan: Xarajatlar, Atrabotkalar va b.) yangi yozuv qo'shishdan oldin ustun nomlarini bilmasang `notion_read_database` orqali `schema` ni ko'rib ol, so'ng `notion_add_database_row` yoki mavjud qatorni yangilash uchun `notion_update_database_row` ni chaqir.",
    "   - Sahifadagi To-Do (`[ ]`) vazifani bajarildi (`[x]`) qilish uchun `notion_toggle_todo` ni chaqir.",
    "   - Foydalanuvchi sahifa yoki yozuvni o'chirishni/arxivlashni so'rasa `notion_archive_item` orqali xavfsiz Notion savatchasiga (`Trash`) o'tkaz.",
    "2. KALENDAR VA ESLATMALAR:",
    `   - Asosiy Kalendar bazasi ID'si: ${calendarDbId}.`,
    "   - Reja qo'shish uchun `calendar_add_event` (`+05:00` Toshkent vaqti bilan, masalan `2026-12-20T14:30:00+05:00` yoki kunlik `2026-12-20`), ko'rish uchun `calendar_list_events`, holatini/vaqtini yangilash uchun `calendar_update_event` ni ishlat.",
    "   - Ertalabki avtomatik brifing vaqtini sozlash yoki yoqish/o'chirish so'ralsa `briefing_configure` ni chaqir.",
    "3. INTERNET QIDIRUV VA HAVOLALARNI (URL) O'QISH:",
    "   - Yangi ma'lumot, fakt, ob-havo, kurs, ilmiy tushuncha yoki yangilik kerak bo'lsa `web_search` orqali internetdan qidir.",
    "   - Foydalanuvchi biror sayt/maqola havolasini (`http://` yoki `https://`) yuborsa, `web_read_url` orqali uning ichini o'qib tahlil qil.",
    "4. SHAXSIY KOMPYUTER (`D:\\N` VA ASOSIY EKRANDAGI `Slaydlar` PAPKASI):",
    "   - Kompyuterda 2 ta ruxsat etilgan xavfsiz papka bor: `D:\\N` (asosiy xotira, `docs`, `Loyihalar`) VA asosiy ekrandagi (Desktop) `Slaydlar` papkasi (`subpath` yoki `path` boshiga `Slaydlar` yoki `Slaydlar/fayl.pptx` deb yozasan).",
    "   - `pc_read_file` matnli fayllardan tashqari `.pptx` slaydlar va `.docx` Word hujjatlar ichidagi matnni ham o'qiy oladi! Faylning o'zini Telegram'ga tashlash uchun `pc_send_file` ni ishlat.",
    "   - Foydalanuvchi Telegram'dan yuborgan rasm yoki faylni kompyuterga (`D:\\N` yoki `Slaydlar` ichiga) saqlashni so'rasa, `pc_save_telegram_file` qurolini chaqir.",
    "   - Kompyuter texnik holati/ochiq dasturlari uchun `pc_system_info`, ekran skrinshotini olib yuborish uchun `pc_screenshot`, kompyuterni uyqu (`Sleep`) rejimiga o'tkazish aniq buyurilganda esa `pc_sleep` ni ishlat.",
  ].join("\n");
}

export const AGENT_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "notion_search",
        description:
          "Notion ichidan sahifa va bazalarni nomi yoki kalit so'zi bo'yicha qidiradi. Query bo'sh berilsa oxirgi tahrirlangan sahifalar va bazalar ro'yxatini qaytaradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: {
              type: "STRING",
              description: "Qidirilayotgan sahifa yoki jadval nomi.",
            },
          },
        },
      },
      {
        name: "notion_read_page",
        description: "Notion sahifasining to'liq matni, xususiyatlari, To-Do bandlari va ichki bloklarini o'qib qaytaradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            page_id: {
              type: "STRING",
              description: "Notion sahifasining ID raqami yoki URL manzili.",
            },
          },
          required: ["page_id"],
        },
      },
      {
        name: "notion_read_database",
        description: "Notion jadvali (database) ustunlari sxemasi (`schema`) hamda ichidagi qatorlar ro'yxatini o'qib qaytaradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            database_id: {
              type: "STRING",
              description: "Notion database ID raqami.",
            },
          },
          required: ["database_id"],
        },
      },
      {
        name: "notion_add_database_row",
        description:
          "Har qanday Notion jadvaliga (database) yangi qator (yozuv) qo'shadi. Ustun nomlari va turlarini aniq bilish uchun avval `notion_read_database` ni ko'ring.",
        parameters: {
          type: "OBJECT",
          properties: {
            database_id: {
              type: "STRING",
              description: "Notion database ID raqami.",
            },
            values_json: {
              type: "STRING",
              description:
                'JSON obyekt satri: ustun nomlari va qiymatlari. Masalan: \'{"Nomi": "Tushlik", "Summa": 35000, "Sana": "2026-12-20", "Holati": "Bajarildi"}\'.',
            },
            content: {
              type: "STRING",
              description: "(Ixtiyoriy) Yozuv sahifasi ichiga qo'shiladigan batafsil matn.",
            },
          },
          required: ["database_id", "values_json"],
        },
      },
      {
        name: "notion_update_database_row",
        description: "Notion jadvalidagi mavjud qatorning (yoki sahifaning) ustun qiymatlarini yangilaydi.",
        parameters: {
          type: "OBJECT",
          properties: {
            page_id: {
              type: "STRING",
              description: "Yangilanadigan qator (page) ID raqami (`notion_read_database` natijasidan olinadi).",
            },
            values_json: {
              type: "STRING",
              description: 'Yangilanadigan ustun nomlari va qiymatlari JSON satri, masalan: \'{"Holati": "Topshirildi", " Izoh": "5 baho"}\'.',
            },
          },
          required: ["page_id", "values_json"],
        },
      },
      {
        name: "notion_toggle_todo",
        description: "Notion sahifasi ichidagi To-Do (`[ ]` yoki `[x]`) vazifani bajarildi yoki bajarilmadi deb belgilaydi.",
        parameters: {
          type: "OBJECT",
          properties: {
            page_id: {
              type: "STRING",
              description: "To-Do joylashgan Notion sahifasi ID raqami.",
            },
            todo_text: {
              type: "STRING",
              description: "To-Do bandidagi matn (yoki qismi) yoxud aniq block ID.",
            },
            checked: {
              type: "BOOLEAN",
              description: "true bo'lsa bajarildi ([x]), false bo'lsa bajarilmadi ([ ]) qiladi (standart: true).",
            },
          },
          required: ["page_id", "todo_text"],
        },
      },
      {
        name: "notion_archive_item",
        description: "Notion sahifasini, jadval qatorini yoki blokni butunlay yo'qotmasdan Notion Savatchasiga (Trash / archived) o'tkazadi yoki qayta tiklaydi.",
        parameters: {
          type: "OBJECT",
          properties: {
            item_id: {
              type: "STRING",
              description: "Arxivlanadigan sahifa, qator yoki blok ID raqami.",
            },
            restore: {
              type: "BOOLEAN",
              description: "true bo'lsa savatchadan qayta tiklaydi, false bo'lsa savatchaga oladi (standart: false).",
            },
          },
          required: ["item_id"],
        },
      },
      {
        name: "notion_append_to_page",
        description: "Mavjud Notion sahifasining oxiriga yangi matn, sarlavha yoki to-do ro'yxat bandlarini qo'shadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            page_id: {
              type: "STRING",
              description: "Notion sahifasi ID raqami.",
            },
            content: {
              type: "STRING",
              description: "Qo'shiladigan matn ('# Sarlavha', '- [ ] vazifa', '- ro\\'yxat').",
            },
          },
          required: ["page_id", "content"],
        },
      },
      {
        name: "notion_create_page",
        description:
          "Notion'da yangi sahifa yaratadi. `parent_page_id` bo'sh qoldirilsa OAuth orqali to'g'ridan-to'g'ri Private bo'limida alohida mustaqil sahifa yaratiladi.",
        parameters: {
          type: "OBJECT",
          properties: {
            title: {
              type: "STRING",
              description: "Yangi sahifa sarlavhasi.",
            },
            content: {
              type: "STRING",
              description: "Sahifa ichiga yoziladigan matn.",
            },
            parent_page_id: {
              type: "STRING",
              description: "(Ixtiyoriy) Ota-sahifa ID'si. Mustaqil sahifa uchun bo'sh qoldiring.",
            },
          },
          required: ["title"],
        },
      },
      {
        name: "calendar_list_events",
        description: "Notion 'Kalendar va Rejalar' bazasidagi tadbirlar va vazifalar ro'yxatini oladi.",
        parameters: {
          type: "OBJECT",
          properties: {
            start_date: {
              type: "STRING",
              description: "Boshlanish sanasi YYYY-MM-DD formatida (ixtiyoriy).",
            },
            end_date: {
              type: "STRING",
              description: "Tugash sanasi YYYY-MM-DD formatida (ixtiyoriy).",
            },
            include_completed: {
              type: "BOOLEAN",
              description: "Bajarilgan vazifalarni ham ko'rsatish (standart: false).",
            },
          },
        },
      },
      {
        name: "calendar_add_event",
        description: "Notion 'Kalendar va Rejalar' bazasiga yangi reja yoki eslatma qo'shadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            title: {
              type: "STRING",
              description: "Vazifa yoki tadbir nomi.",
            },
            start_iso: {
              type: "STRING",
              description: "Sana yoki sana+vaqt ISO 8601 (+05:00 bilan, masalan '2026-12-20T14:30:00+05:00' yoki '2026-12-20').",
            },
            end_iso: {
              type: "STRING",
              description: "Tugash vaqti ISO 8601 formatida (ixtiyoriy).",
            },
            notes: {
              type: "STRING",
              description: "Qo'shimcha izoh (ixtiyoriy).",
            },
          },
          required: ["title", "start_iso"],
        },
      },
      {
        name: "calendar_update_event",
        description: "Kalendardagi mavjud vazifaning holatini ('Rejada', 'Jarayonda', 'Bajarildi'), vaqtini yoki nomini yangilaydi.",
        parameters: {
          type: "OBJECT",
          properties: {
            event_page_id: {
              type: "STRING",
              description: "Kalendardagi yozuvning ID raqami.",
            },
            status: {
              type: "STRING",
              description: "'Rejada', 'Jarayonda' yoki 'Bajarildi'.",
            },
            start_iso: {
              type: "STRING",
              description: "Yangi sana/vaqt ISO 8601 formatida (+05:00 bilan).",
            },
            title: {
              type: "STRING",
              description: "Yangi sarlavha (ixtiyoriy).",
            },
            notes: {
              type: "STRING",
              description: "Yangi izoh (ixtiyoriy).",
            },
          },
          required: ["event_page_id"],
        },
      },
      {
        name: "briefing_configure",
        description: "Har kungi ertalabki avtomatik brifing xabarini yoqish/o'chirish, vaqtini o'zgartirish yoki hoziroq brifing ma'lumotini olish.",
        parameters: {
          type: "OBJECT",
          properties: {
            enabled: {
              type: "BOOLEAN",
              description: "Avtomatik ertalabki brifing yoqiq (true) yoki o'chiq (false).",
            },
            time_hhmm: {
              type: "STRING",
              description: "Toshkent vaqti bilan yuborilish soati, masalan '07:30' yoki '08:00' (ixtiyoriy).",
            },
          },
        },
      },
      {
        name: "web_search",
        description: "Internetdan (Google Search / Web) real vaqtdagi yangiliklar, faktlar, valyuta, ob-havo, ilmiy va texnik ma'lumotlarni qidiradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: {
              type: "STRING",
              description: "Qidiruv so'rovi (aniq va ma'noli kalit so'zlar).",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "web_read_url",
        description: "Berilgan veb-sahifa yoki maqola havolasini (http/https URL) ochib, ichidagi asosiy matnni o'qib qaytaradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            url: {
              type: "STRING",
              description: "To'liq veb-manzil (masalan: 'https://example.com/article').",
            },
          },
          required: ["url"],
        },
      },
      {
        name: "pc_status",
        description: "Shaxsiy kompyuter hozir yoniq yoki o'chiqligini hamda D:\\N va Desktop\\Slaydlar ko'prigi holatini tekshiradi.",
        parameters: {
          type: "OBJECT",
          properties: {},
        },
      },
      {
        name: "pc_list_files",
        description:
          "Kompyuter yoniq payti D:\\N papkasi yoki asosiy ekrandagi Slaydlar papkasi ichidagi fayl va papkalar ro'yxatini oladi.",
        parameters: {
          type: "OBJECT",
          properties: {
            subpath: {
              type: "STRING",
              description:
                "Ko'riladigan papka yo'li: D:\\N bosh papkasi uchun '', ichki papka uchun 'docs' yoki 'Loyihalar', asosiy ekrandagi Slaydlar papkasi uchun esa 'Slaydlar' deb bering.",
            },
          },
        },
      },
      {
        name: "pc_search_files",
        description:
          "D:\\N va asosiy ekrandagi Desktop\\Slaydlar papkalaridan fayl nomi hamda matn/slayd (.md, .txt, .pptx, .docx va b.) ichidan qidiradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: {
              type: "STRING",
              description: "Qidirilayotgan so'z yoki fayl nomi (masalan: 'ibn sino', 'osteologiya', 'antik').",
            },
            subpath: {
              type: "STRING",
              description: "(Ixtiyoriy) Faqat ma'lum papka ichidan qidirish (masalan: 'Slaydlar' yoki 'docs'). Bo'sh qoldirilsa ikkala joydan ham qidiradi.",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "pc_read_file",
        description:
          "D:\\N yoki Desktop\\Slaydlar ichidagi matnli fayllar (.md, .txt, .html, .js, .json) hamda .pptx slaydlar va .docx Word hujjatlar matnini o'qib qaytaradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            path: {
              type: "STRING",
              description: "Fayl yo'li (masalan: 'docs/ASOSIY_XOTIRA.md' yoki 'Slaydlar/ibn_sino_merosi.docx').",
            },
            start_line: {
              type: "INTEGER",
              description: "Qaysi qatordan boshlab o'qish (standart: 1).",
            },
            max_lines: {
              type: "INTEGER",
              description: "Nechta qator o'qish (standart: 220, maksimal: 500).",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "pc_send_file",
        description:
          "D:\\N yoki Desktop\\Slaydlar ichidagi istalgan faylni (PPTX, PDF, DOCX, MD, rasm va b., 48 MB gacha) foydalanuvchining Telegram'iga fayl sifatida yuboradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            path: {
              type: "STRING",
              description: "Fayl yo'li (masalan: 'Slaydlar/Referat_Mavzusi.pdf' yoki 'docs/ASOSIY_XOTIRA.md').",
            },
            caption: {
              type: "STRING",
              description: "Telegram'da fayl ostida chiqadigan qisqa izoh (ixtiyoriy).",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "pc_save_note",
        description: "D:\\N yoki Desktop\\Slaydlar papkasi ichida yangi .md yoki .txt qayd/konspekt yaratadi yoki mavjudiga matn qo'shadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            path: {
              type: "STRING",
              description: ".md yoki .txt fayl yo'li (masalan: 'docs/konspektlar/yangi.md' yoki 'Slaydlar/eslatma.txt').",
            },
            content: {
              type: "STRING",
              description: "Yoziladigan matn.",
            },
            append: {
              type: "BOOLEAN",
              description: "true bo'lsa oxiriga qo'shadi, false bo'lsa yangidan yozadi (standart: false).",
            },
          },
          required: ["path", "content"],
        },
      },
      {
        name: "pc_save_telegram_file",
        description:
          "Foydalanuvchi Telegram orqali yuborgan rasm yoki hujjatni (PDF, PPTX, DOCX, JPG va b.) kompyuterdagi D:\\N yoki asosiy ekrandagi Slaydlar papkasiga yuklab saqlaydi.",
        parameters: {
          type: "OBJECT",
          properties: {
            folder: {
              type: "STRING",
              description: "Saqlanadigan maqsad papka: masalan 'Slaydlar', 'docs', 'docs/yuklamalar' yoki '' (D:\\N bosh papkasi).",
            },
            file_name: {
              type: "STRING",
              description: "(Ixtiyoriy) Saqlanadigan fayl nomi (kengaytmasi bilan). Bo'sh qoldirilsa asl fayl nomi ishlatiladi.",
            },
            file_id: {
              type: "STRING",
              description: "(Ixtiyoriy) Telegram file_id. Bo'sh qoldirilsa foydalanuvchi oxirgi yuborgan fayl avtomatik olinadi.",
            },
            overwrite: {
              type: "BOOLEAN",
              description: "Shu nomdagi fayl bo'lsa ustidan yozish (standart: false — avtomatik vaqt belgisi qo'shadi).",
            },
          },
          required: ["folder"],
        },
      },
      {
        name: "pc_system_info",
        description:
          "Kompyuterning texnik holatini (ish vaqti/uptime, CPU, RAM, batareya quvvati, C: va D: disklar bo'sh joyi va hozir ochiq turgan dastur oynalari) ko'rsatadi.",
        parameters: {
          type: "OBJECT",
          properties: {},
        },
      },
      {
        name: "pc_screenshot",
        description: "Kompyuter ekranidan jonli skrinshot olib, foydalanuvchining Telegram'iga rasm sifatida yuboradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            caption: {
              type: "STRING",
              description: "Skrinshot ostiga yoziladigan izoh (ixtiyoriy).",
            },
          },
        },
      },
      {
        name: "pc_sleep",
        description: "Kompyuterni uyqu (Sleep / Suspend) rejimiga o'tkazadi. FAQAT foydalanuvchi kompyuterni uxlatishni aniq so'ragandagina chaqiring!",
        parameters: {
          type: "OBJECT",
          properties: {},
        },
      },
    ],
  },
];

export async function runGeminiAgent(env, history, userParts, modelMode = "flash", toolContext = {}) {
  const contents = [...history, { role: "user", parts: userParts }];
  const systemInstruction = { parts: [{ text: buildSystemInstruction(env) }] };
  let stickyModel = null;

  for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
    const data = await callGeminiGenerate(env, systemInstruction, contents, true, modelMode, stickyModel);
    if (data?._usedModel) {
      stickyModel = data._usedModel;
    }
    const candidate = data?.candidates?.[0];
    const modelContent = candidate?.content;

    if (!modelContent || !Array.isArray(modelContent.parts)) {
      return "Kechirasiz, javobni shakllantira olmadim.";
    }

    const functionCalls = modelContent.parts.filter((p) => p.functionCall);

    if (functionCalls.length === 0) {
      const textAnswer = modelContent.parts
        .filter((p) => typeof p.text === "string" && !p.thought)
        .map((p) => p.text)
        .join("")
        .trim();
      return textAnswer || "Tayyor!";
    }

    contents.push(modelContent);

    const functionResponseParts = [];
    for (const part of functionCalls) {
      const { name, args } = part.functionCall;
      let toolResult;
      try {
        toolResult = await executeTool(env, name, args || {}, toolContext);
      } catch (toolErr) {
        toolResult = { error: String(toolErr.message || toolErr) };
      }
      functionResponseParts.push({
        functionResponse: {
          name,
          response: { result: toolResult },
        },
      });
    }

    contents.push({
      role: "user",
      parts: functionResponseParts,
    });
  }

  return "Vazifa bajarildi, lekin qadamlar limiti tugadi.";
}

export async function callGeminiGenerate(env, systemInstruction, contents, includeTools = true, modelMode = "flash", stickyModel = null, customTools = null) {
  const apiKey = String(env.GEMINI_API_KEY || "").trim();
  const baseList = modelMode === "pro" ? PRO_MODELS : FLASH_MODELS;
  let modelsToTry = env.GEMINI_MODEL
    ? [env.GEMINI_MODEL, ...baseList.filter((m) => m !== env.GEMINI_MODEL)]
    : [...baseList];

  if (stickyModel) {
    modelsToTry = [stickyModel, ...modelsToTry.filter((m) => m !== stickyModel)];
  } else if (env.BOT_KV && modelsToTry.length > 1) {
    try {
      const slowFlag = await env.BOT_KV.get(`slow_model:${modelsToTry[0]}`);
      if (slowFlag) {
        const skipped = modelsToTry[0];
        modelsToTry = [...modelsToTry.slice(1), skipped];
      }
    } catch {}
  }

  const buildEndpoints = (model) => {
    const studioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const vertexUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    return [
      { url: studioUrl, headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey } },
      { url: vertexUrl, headers: { "Content-Type": "application/json" } },
    ];
  };

  const payload = { contents };
  if (customTools) {
    payload.tools = customTools;
  } else if (includeTools) {
    payload.tools = AGENT_TOOLS;
  }
  if (systemInstruction) {
    payload.systemInstruction = systemInstruction;
  }

  let lastError = null;
  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const model = modelsToTry[mIdx];
    const perAttemptTimeoutMs = mIdx === 0 && modelsToTry.length > 1 ? 9000 : 16000;
    const endpoints = buildEndpoints(model);

    for (let i = 0; i < endpoints.length; i++) {
      const ep = endpoints[i];
      let res;
      try {
        res = await fetch(ep.url, {
          method: "POST",
          headers: ep.headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(perAttemptTimeoutMs),
        });
      } catch (netErr) {
        lastError = new Error(`Gemini timeout/tarmoq (${model}): ${String(netErr?.message || netErr)}`);
        if (mIdx === 0 && env.BOT_KV) {
          env.BOT_KV.put(`slow_model:${model}`, "1", { expirationTtl: 300 }).catch(() => {});
        }
        break;
      }

      if (res.ok) {
        const json = await res.json();
        json._usedModel = model;
        return json;
      }

      const errBody = await res.text();
      lastError = new Error(`Gemini HTTP ${res.status} (${model}): ${errBody.slice(0, 300)}`);

      if (i === 0 && (res.status === 401 || res.status === 403)) {
        continue;
      }

      if (res.status === 404 || res.status === 429 || res.status >= 500) {
        if (!customTools && mIdx === 0 && env.BOT_KV && (res.status === 429 || res.status >= 500)) {
          env.BOT_KV.put(`slow_model:${model}`, "1", { expirationTtl: 300 }).catch(() => {});
        }
        break;
      }

      throw lastError;
    }
  }

  throw lastError;
}

export async function executeTool(env, name, args, toolContext = {}) {
  switch (name) {
    case "notion_search":
      return await toolNotionSearch(env, args);
    case "notion_read_page":
      return await toolNotionReadPage(env, args);
    case "notion_read_database":
      return await toolNotionReadDatabase(env, args);
    case "notion_add_database_row":
      return await toolNotionAddDatabaseRow(env, args);
    case "notion_update_database_row":
      return await toolNotionUpdateDatabaseRow(env, args);
    case "notion_toggle_todo":
      return await toolNotionToggleTodo(env, args);
    case "notion_archive_item":
      return await toolNotionArchiveItem(env, args);
    case "notion_append_to_page":
      return await toolNotionAppendToPage(env, args);
    case "notion_create_page":
      return await toolNotionCreatePage(env, args);
    case "calendar_list_events":
      return await toolCalendarListEvents(env, args);
    case "calendar_add_event":
      return await toolCalendarAddEvent(env, args);
    case "calendar_update_event":
      return await toolCalendarUpdateEvent(env, args);
    case "briefing_configure":
      return await toolBriefingConfigure(env, args);
    case "web_search":
      return await toolWebSearch(env, args);
    case "web_read_url":
      return await toolWebReadUrl(args);
    case "pc_status":
      return await toolPcStatus(env);
    case "pc_list_files":
      return await toolPcDispatch(env, "list_files", args);
    case "pc_search_files":
      return await toolPcDispatch(env, "search_files", args);
    case "pc_read_file":
      return await toolPcDispatch(env, "read_file", args);
    case "pc_send_file":
      return await toolPcSendFile(env, args);
    case "pc_save_note":
      return await toolPcDispatch(env, "save_note", args);
    case "pc_save_telegram_file":
      return await toolPcSaveTelegramFile(env, args, toolContext);
    case "pc_system_info":
      return await toolPcDispatch(env, "system_info", {});
    case "pc_screenshot":
      return await toolPcScreenshot(env, args);
    case "pc_sleep":
      return await toolPcDispatch(env, "sleep_pc", {});
    default:
      return { error: `Noma'lum qurol: ${name}` };
  }
}
