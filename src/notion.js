/**
 * Notion OAuth, Notion API so'rovlari, sahifa/jadval parserlari va Notion qurollari
 */

import { NOTION_VERSION, getWorkerOAuthCallback, verifySecretTimingSafe } from "./config.js";
import { normalizeTashkentIso } from "./utils.js";

export function extractNotionId(input) {
  if (!input) return "";
  const cleaned = String(input).trim().split("?")[0];
  const dashed = cleaned.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (dashed) return dashed[0].replace(/-/g, "").toLowerCase();
  const hex = cleaned.match(/[0-9a-fA-F]{32}/);
  if (hex) return hex[0].toLowerCase();
  return cleaned;
}

export function richTextToPlain(richArr) {
  if (!Array.isArray(richArr)) return "";
  return richArr.map((t) => t.plain_text || "").join("");
}

export function extractEntityTitle(entity) {
  if (!entity) return "Nomsiz";
  if (Array.isArray(entity.title)) {
    return richTextToPlain(entity.title) || "Nomsiz";
  }
  if (entity.properties) {
    for (const prop of Object.values(entity.properties)) {
      if (prop?.type === "title") {
        return richTextToPlain(prop.title) || "Nomsiz";
      }
    }
  }
  return "Nomsiz";
}

export function formatNotionProperties(properties) {
  if (!properties || typeof properties !== "object") return {};
  const out = {};
  for (const [key, prop] of Object.entries(properties)) {
    if (!prop) continue;
    switch (prop.type) {
      case "title":
        out[key] = richTextToPlain(prop.title);
        break;
      case "rich_text":
        out[key] = richTextToPlain(prop.rich_text);
        break;
      case "number":
        out[key] = prop.number;
        break;
      case "select":
        out[key] = prop.select?.name || null;
        break;
      case "multi_select":
        out[key] = (prop.multi_select || []).map((o) => o.name);
        break;
      case "status":
        out[key] = prop.status?.name || null;
        break;
      case "date":
        out[key] = prop.date
          ? prop.date.end
            ? `${prop.date.start} -> ${prop.date.end}`
            : prop.date.start
          : null;
        break;
      case "checkbox":
        out[key] = Boolean(prop.checkbox);
        break;
      case "url":
        out[key] = prop.url;
        break;
      case "email":
        out[key] = prop.email;
        break;
      case "phone_number":
        out[key] = prop.phone_number;
        break;
      default:
        break;
    }
  }
  return out;
}

export function formatNotionBlock(block, indentLevel = 0) {
  const pad = "  ".repeat(indentLevel);
  const type = block.type;
  const val = block[type];
  if (!val) return "";

  const txt = richTextToPlain(val.rich_text);

  switch (type) {
    case "heading_1":
      return `${pad}# ${txt}`;
    case "heading_2":
      return `${pad}## ${txt}`;
    case "heading_3":
      return `${pad}### ${txt}`;
    case "paragraph":
      return txt ? `${pad}${txt}` : "";
    case "bulleted_list_item":
      return `${pad}• ${txt}`;
    case "numbered_list_item":
      return `${pad}1. ${txt}`;
    case "to_do":
      return `${pad}${val.checked ? "[x]" : "[ ]"} ${txt}`;
    case "quote":
      return `${pad}> ${txt}`;
    case "callout":
      return `${pad}💡 ${txt}`;
    case "toggle":
      return `${pad}▸ ${txt}`;
    case "code":
      return `${pad}\`\`\`${val.language || ""}\n${txt}\n\`\`\``;
    case "divider":
      return `${pad}---`;
    case "child_page":
      return `${pad}📄 [Ichki sahifa]: ${val.title} (ID: ${block.id})`;
    case "child_database":
      return `${pad}🗂 [Ichki baza]: ${val.title} (ID: ${block.id})`;
    default:
      return txt ? `${pad}${txt}` : "";
  }
}

export function textToNotionBlocks(content) {
  const lines = String(content || "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const blocks = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (blocks.length >= 95) break;

    if (line.startsWith("### ")) {
      blocks.push({
        object: "block",
        type: "heading_3",
        heading_3: { rich_text: [{ text: { content: line.slice(4).slice(0, 1900) } }] },
      });
    } else if (line.startsWith("## ")) {
      blocks.push({
        object: "block",
        type: "heading_2",
        heading_2: { rich_text: [{ text: { content: line.slice(3).slice(0, 1900) } }] },
      });
    } else if (line.startsWith("# ")) {
      blocks.push({
        object: "block",
        type: "heading_1",
        heading_1: { rich_text: [{ text: { content: line.slice(2).slice(0, 1900) } }] },
      });
    } else if (/^-\s*\[([ xX])\]\s+/.test(line)) {
      const checked = /^-\s*\[[xX]\]/.test(line);
      const itemText = line.replace(/^-\s*\[[ xX]\]\s+/, "");
      blocks.push({
        object: "block",
        type: "to_do",
        to_do: {
          checked,
          rich_text: [{ text: { content: itemText.slice(0, 1900) } }],
        },
      });
    } else if (line.startsWith("- ") || line.startsWith("• ")) {
      blocks.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [{ text: { content: line.slice(2).slice(0, 1900) } }],
        },
      });
    } else {
      for (let i = 0; i < line.length && blocks.length < 95; i += 1900) {
        blocks.push({
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [{ text: { content: line.slice(i, i + 1900) } }],
          },
        });
      }
    }
  }
  return blocks;
}

export async function getActiveNotionAuth(env) {
  if (env.BOT_KV) {
    try {
      const oauthData = await env.BOT_KV.get("notion_oauth_tokens", "json");
      if (oauthData?.access_token) {
        return {
          token: oauthData.access_token,
          refreshToken: oauthData.refresh_token || null,
          isOAuth: true,
          workspaceName: oauthData.workspace_name || "",
        };
      }
    } catch {}
  }
  if (env.NOTION_API_KEY) {
    return { token: env.NOTION_API_KEY, refreshToken: null, isOAuth: false, workspaceName: "" };
  }
  throw new Error("Notion ulanmagan (NOTION_API_KEY yoki OAuth token yo'q).");
}

export async function refreshNotionOAuthToken(env, refreshToken) {
  if (!env.NOTION_OAUTH_CLIENT_ID || !env.NOTION_OAUTH_CLIENT_SECRET || !refreshToken) {
    return null;
  }
  const basic = btoa(`${env.NOTION_OAUTH_CLIENT_ID}:${env.NOTION_OAUTH_CLIENT_SECRET}`);
  const res = await fetch("https://api.notion.com/v1/oauth/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/json",
      "Notion-Version": NOTION_VERSION,
    },
    body: JSON.stringify({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data?.access_token && env.BOT_KV) {
    const record = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || refreshToken,
      workspace_name: data.workspace_name || "",
      updated_at: new Date().toISOString(),
    };
    await env.BOT_KV.put("notion_oauth_tokens", JSON.stringify(record));
    return record.access_token;
  }
  return null;
}

export async function notionFetch(env, path, method = "GET", body = undefined) {
  const auth = await getActiveNotionAuth(env);
  const doReq = (token) =>
    fetch(`https://api.notion.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });

  let res = await doReq(auth.token);
  if (res.status === 401 && auth.isOAuth && auth.refreshToken) {
    const refreshed = await refreshNotionOAuthToken(env, auth.refreshToken);
    if (refreshed) {
      res = await doReq(refreshed);
    }
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Notion xatosi (${res.status}): ${data?.message || JSON.stringify(data)}`);
  }
  return data;
}

export async function handleNotionOAuthStart(url, env) {
  const secretParam = url.searchParams.get("secret") || "";
  if (!env.WEBHOOK_SECRET || !(await verifySecretTimingSafe(secretParam, env.WEBHOOK_SECRET))) {
    return new Response("❌ Maxfiy kalit noto'g'ri.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (!env.NOTION_OAUTH_CLIENT_ID || !env.NOTION_OAUTH_CLIENT_SECRET) {
    return new Response(
      "⚠️ NOTION_OAUTH_CLIENT_ID va NOTION_OAUTH_CLIENT_SECRET hali kiritilmagan.",
      { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }
  const state = crypto.randomUUID();
  if (env.BOT_KV) {
    await env.BOT_KV.put(`notion_oauth_state:${state}`, "1", { expirationTtl: 900 });
  }
  const redirectUri = getWorkerOAuthCallback(env, url);
  const authUrl =
    `https://api.notion.com/v1/oauth/authorize?client_id=${encodeURIComponent(env.NOTION_OAUTH_CLIENT_ID)}` +
    `&response_type=code&owner=user&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`;
  return Response.redirect(authUrl, 302);
}

export async function handleNotionOAuthCallback(url, env) {
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const err = url.searchParams.get("error") || "";

  if (err) {
    return new Response(`❌ Notion ulanish rad etildi: ${err}`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (!code || !state || !env.BOT_KV) {
    return new Response("❌ Noto'g'ri OAuth javobi.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const validState = await env.BOT_KV.get(`notion_oauth_state:${state}`);
  if (!validState) {
    return new Response("❌ OAuth state eskirgan yoki noto'g'ri. Qaytadan /notion/auth havolasidan kiring.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  await env.BOT_KV.delete(`notion_oauth_state:${state}`);

  const basic = btoa(`${env.NOTION_OAUTH_CLIENT_ID}:${env.NOTION_OAUTH_CLIENT_SECRET}`);
  const tokenRes = await fetch("https://api.notion.com/v1/oauth/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/json",
      "Notion-Version": NOTION_VERSION,
    },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      redirect_uri: getWorkerOAuthCallback(env, url),
    }),
  });

  const data = await tokenRes.json();
  if (!tokenRes.ok || !data?.access_token) {
    return new Response(`❌ Token olishda xatolik: ${JSON.stringify(data)}`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  await env.BOT_KV.put(
    "notion_oauth_tokens",
    JSON.stringify({
      access_token: data.access_token,
      refresh_token: data.refresh_token || null,
      workspace_name: data.workspace_name || "",
      updated_at: new Date().toISOString(),
    })
  );

  return new Response(
    [
      "==========================================",
      "✅ NOTION OAUTH TO'LIQ ULANDI!",
      "==========================================",
      `Workspace: ${data.workspace_name || "Notion"}`,
      "",
      "Endi Telegram botingiz to'liq OAuth ruxsati bilan:",
      "1) Barcha belgilangan sahifalar va jadvallarni o'qiy va yoza oladi;",
      "2) Chap menyudagi Private bo'limiga to'g'ridan-to'g'ri yangi alohida sahifalar yarata oladi!",
    ].join("\n"),
    { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}

export async function toolNotionSearch(env, { query = "" }) {
  const payload = {
    page_size: 15,
    sort: { direction: "descending", timestamp: "last_edited_time" },
  };
  if (query && String(query).trim()) {
    payload.query = String(query).trim();
  }

  const data = await notionFetch(env, "/search", "POST", payload);
  const items = (data.results || []).map((item) => ({
    id: item.id,
    type: item.object,
    title: extractEntityTitle(item),
    url: item.url,
    last_edited_time: item.last_edited_time,
  }));

  if (items.length === 0) {
    return {
      items: [],
      hint: "Hech narsa topilmadi. Kerakli Notion sahifasini ochib, yuqori o'ng burchakdagi '...' -> 'Connections' menyusidan bot integratsiyasini ulang.",
    };
  }
  return { items };
}

export async function toolNotionReadPage(env, { page_id }) {
  const cleanId = extractNotionId(page_id);
  if (!cleanId) throw new Error("Noto'g'ri page_id.");

  let pageMeta;
  try {
    pageMeta = await notionFetch(env, `/pages/${cleanId}`, "GET");
  } catch (err) {
    if (String(err.message || "").includes("database")) {
      return await toolNotionReadDatabase(env, { database_id: cleanId });
    }
    throw err;
  }

  const blocksData = await notionFetch(env, `/blocks/${cleanId}/children?page_size=100`, "GET");

  const title = extractEntityTitle(pageMeta);
  const propertiesSummary = formatNotionProperties(pageMeta.properties);
  const blocks = blocksData.results || [];

  const expandable = blocks.filter((b) => b.has_children && b.type !== "child_page" && b.type !== "child_database").slice(0, 10);
  const childrenMap = new Map();
  if (expandable.length > 0) {
    await Promise.all(
      expandable.map(async (b) => {
        try {
          const childRes = await notionFetch(env, `/blocks/${b.id}/children?page_size=50`, "GET");
          childrenMap.set(b.id, childRes.results || []);
        } catch {}
      })
    );
  }

  const lines = [];
  for (const block of blocks) {
    const formatted = formatNotionBlock(block, 0);
    if (formatted) lines.push(formatted);

    const subBlocks = childrenMap.get(block.id);
    if (subBlocks) {
      for (const sub of subBlocks) {
        const subFormatted = formatNotionBlock(sub, 1);
        if (subFormatted) lines.push(subFormatted);
      }
    }
  }

  return {
    id: pageMeta.id,
    title,
    url: pageMeta.url,
    properties: propertiesSummary,
    content: lines.join("\n") || "(Sahifa ichi bo'sh)",
    truncated: Boolean(blocksData.has_more),
  };
}

export function summarizeDatabaseSchema(dbProperties) {
  const schema = {};
  if (!dbProperties || typeof dbProperties !== "object") return schema;
  for (const [colName, def] of Object.entries(dbProperties)) {
    if (!def) continue;
    const entry = { type: def.type };
    if (def.type === "select" && Array.isArray(def.select?.options)) {
      entry.options = def.select.options.map((o) => o.name);
    } else if (def.type === "multi_select" && Array.isArray(def.multi_select?.options)) {
      entry.options = def.multi_select.options.map((o) => o.name);
    } else if (def.type === "status" && Array.isArray(def.status?.options)) {
      entry.options = def.status.options.map((o) => o.name);
    }
    schema[colName] = entry;
  }
  return schema;
}

export function buildNotionPropertiesPayload(schemaProperties, rawValues) {
  let valuesObj = rawValues;
  if (typeof rawValues === "string") {
    try {
      valuesObj = JSON.parse(rawValues);
    } catch {
      throw new Error("values_json yaroqli JSON obyekt satri bo'lishi kerak.");
    }
  }
  if (!valuesObj || typeof valuesObj !== "object" || Array.isArray(valuesObj)) {
    throw new Error("values_json obyekt bo'lishi kerak.");
  }

  const propEntries = Object.entries(schemaProperties || {});
  const findSchemaEntry = (inputKey) => {
    const cleanKey = String(inputKey || "").trim();
    const exact = propEntries.find(([k]) => k === cleanKey);
    if (exact) return exact;
    const lower = cleanKey.toLowerCase();
    const ci = propEntries.find(([k]) => k.trim().toLowerCase() === lower);
    if (ci) return ci;
    if (lower === "title" || lower === "sarlavha" || lower === "nomi") {
      return propEntries.find(([, def]) => def?.type === "title") || null;
    }
    return null;
  };

  const out = {};
  const skipped = [];

  for (const [key, val] of Object.entries(valuesObj)) {
    const match = findSchemaEntry(key);
    if (!match) {
      skipped.push(key);
      continue;
    }
    const [realColName, colDef] = match;
    const type = colDef?.type;

    if (val === null || val === undefined || val === "") {
      continue;
    }

    switch (type) {
      case "title":
        out[realColName] = {
          title: [{ text: { content: String(val).slice(0, 2000) } }],
        };
        break;
      case "rich_text":
        out[realColName] = {
          rich_text: [{ text: { content: String(val).slice(0, 2000) } }],
        };
        break;
      case "number": {
        const num = typeof val === "number" ? val : Number(String(val).replace(/[^\d.-]/g, ""));
        if (!Number.isNaN(num)) {
          out[realColName] = { number: num };
        }
        break;
      }
      case "select":
        out[realColName] = { select: { name: String(val).trim() } };
        break;
      case "multi_select": {
        const arr = Array.isArray(val)
          ? val
          : String(val)
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
        out[realColName] = { multi_select: arr.map((name) => ({ name: String(name) })) };
        break;
      }
      case "status":
        out[realColName] = { status: { name: String(val).trim() } };
        break;
      case "date": {
        if (typeof val === "object" && val.start) {
          out[realColName] = {
            date: {
              start: normalizeTashkentIso(val.start),
              ...(val.end ? { end: normalizeTashkentIso(val.end) } : {}),
            },
          };
        } else {
          out[realColName] = { date: { start: normalizeTashkentIso(String(val)) } };
        }
        break;
      }
      case "checkbox": {
        const b = typeof val === "boolean" ? val : /^(true|1|ha|yes|checked)$/i.test(String(val).trim());
        out[realColName] = { checkbox: b };
        break;
      }
      case "url":
        out[realColName] = { url: String(val).trim() };
        break;
      case "email":
        out[realColName] = { email: String(val).trim() };
        break;
      case "phone_number":
        out[realColName] = { phone_number: String(val).trim() };
        break;
      default:
        skipped.push(`${realColName} (${type} avtomatik yozilmaydi)`);
        break;
    }
  }

  return { properties: out, skipped };
}

export async function toolNotionReadDatabase(env, { database_id }) {
  const cleanId = extractNotionId(database_id);
  if (!cleanId) throw new Error("Noto'g'ri database_id.");

  const [dbMeta, rowsData] = await Promise.all([
    notionFetch(env, `/databases/${cleanId}`, "GET"),
    notionFetch(env, `/databases/${cleanId}/query`, "POST", { page_size: 40 }),
  ]);

  const rows = (rowsData.results || []).map((row) => ({
    id: row.id,
    title: extractEntityTitle(row),
    properties: formatNotionProperties(row.properties),
    url: row.url,
  }));

  return {
    id: dbMeta.id,
    title: extractEntityTitle(dbMeta),
    schema: summarizeDatabaseSchema(dbMeta.properties),
    row_count: rows.length,
    rows,
    truncated: Boolean(rowsData.has_more),
  };
}

export async function toolNotionAddDatabaseRow(env, { database_id, values_json, values, content = "" }) {
  const cleanDbId = extractNotionId(database_id);
  if (!cleanDbId) throw new Error("Noto'g'ri database_id.");

  const dbMeta = await notionFetch(env, `/databases/${cleanDbId}`, "GET");
  const { properties, skipped } = buildNotionPropertiesPayload(dbMeta.properties, values_json ?? values);

  if (Object.keys(properties).length === 0) {
    return {
      ok: false,
      error: "Mos keluvchi ustun topilmadi. Jadvalning mavjud ustunlari quyida:",
      available_schema: summarizeDatabaseSchema(dbMeta.properties),
    };
  }

  const children = content ? textToNotionBlocks(content) : [];
  const created = await notionFetch(env, "/pages", "POST", {
    parent: { database_id: cleanDbId },
    properties,
    ...(children.length > 0 ? { children } : {}),
  });

  return {
    ok: true,
    id: created.id,
    database_title: extractEntityTitle(dbMeta),
    saved_properties: formatNotionProperties(created.properties),
    skipped_columns: skipped,
    url: created.url,
  };
}

export async function toolNotionUpdateDatabaseRow(env, { page_id, values_json, values }) {
  const cleanPageId = extractNotionId(page_id);
  if (!cleanPageId) throw new Error("Noto'g'ri page_id.");

  const pageMeta = await notionFetch(env, `/pages/${cleanPageId}`, "GET");
  const { properties, skipped } = buildNotionPropertiesPayload(pageMeta.properties, values_json ?? values);

  if (Object.keys(properties).length === 0) {
    return {
      ok: false,
      error: "Yangilash uchun mos ustun topilmadi.",
      available_columns: Object.keys(pageMeta.properties || {}),
    };
  }

  const updated = await notionFetch(env, `/pages/${cleanPageId}`, "PATCH", { properties });
  return {
    ok: true,
    id: updated.id,
    updated_properties: formatNotionProperties(updated.properties),
    skipped_columns: skipped,
    url: updated.url,
  };
}

export async function toolNotionToggleTodo(env, { page_id, todo_text, checked = true }) {
  const cleanPageId = extractNotionId(page_id);
  if (!cleanPageId) throw new Error("Noto'g'ri page_id.");

  const targetNeedle = String(todo_text || "").trim().toLowerCase();
  if (!targetNeedle) throw new Error("todo_text bo'sh bo'lmasligi kerak.");

  const blocksData = await notionFetch(env, `/blocks/${cleanPageId}/children?page_size=100`, "GET");
  const allBlocks = [...(blocksData.results || [])];

  const expandable = allBlocks.filter((b) => b.has_children && b.type !== "child_page" && b.type !== "child_database").slice(0, 10);
  for (const b of expandable) {
    try {
      const sub = await notionFetch(env, `/blocks/${b.id}/children?page_size=50`, "GET");
      allBlocks.push(...(sub.results || []));
    } catch {}
  }

  const todoBlocks = allBlocks.filter((b) => b.type === "to_do");
  const cleanTargetId = extractNotionId(todo_text);
  const matched = todoBlocks.find((b) => {
    const bIdClean = extractNotionId(b.id);
    if (cleanTargetId && cleanTargetId.length === 32 && bIdClean === cleanTargetId) return true;
    const plain = richTextToPlain(b.to_do?.rich_text).toLowerCase();
    return plain.includes(targetNeedle);
  });

  if (!matched) {
    return {
      ok: false,
      error: `"${todo_text}" matniga mos To-Do topilmadi.`,
      available_todos: todoBlocks.map((b) => ({
        text: richTextToPlain(b.to_do?.rich_text),
        checked: Boolean(b.to_do?.checked),
      })),
    };
  }

  await notionFetch(env, `/blocks/${matched.id}`, "PATCH", {
    to_do: {
      checked: Boolean(checked),
    },
  });

  return {
    ok: true,
    block_id: matched.id,
    todo_text: richTextToPlain(matched.to_do?.rich_text),
    checked: Boolean(checked),
  };
}

export async function toolNotionArchiveItem(env, { item_id, restore = false }) {
  const cleanId = extractNotionId(item_id);
  if (!cleanId) throw new Error("Noto'g'ri item_id.");

  try {
    const updated = await notionFetch(env, `/pages/${cleanId}`, "PATCH", {
      archived: !restore,
    });
    return {
      ok: true,
      id: updated.id,
      title: extractEntityTitle(updated),
      archived: Boolean(updated.archived),
      note: restore ? "Sahifa savatchadan qayta tiklandi." : "Sahifa Notion Savatchasiga (Trash) olindi.",
    };
  } catch (pageErr) {
    if (!restore) {
      await notionFetch(env, `/blocks/${cleanId}`, "DELETE");
      return {
        ok: true,
        id: cleanId,
        archived: true,
        note: "Blok Notion Savatchasiga olindi.",
      };
    }
    throw pageErr;
  }
}

export async function toolNotionAppendToPage(env, { page_id, content }) {
  const cleanId = extractNotionId(page_id);
  const children = textToNotionBlocks(content);
  if (children.length === 0) {
    return { error: "Qo'shiladigan matn bo'sh." };
  }
  await notionFetch(env, `/blocks/${cleanId}/children`, "PATCH", { children });
  return { ok: true, added_blocks: children.length };
}

export async function toolNotionCreatePage(env, { parent_page_id = "", title, content = "" }) {
  const cleanParentId = extractNotionId(parent_page_id);
  const children = content ? textToNotionBlocks(content) : [];
  const auth = await getActiveNotionAuth(env);

  let parentObj;
  if (cleanParentId) {
    parentObj = { page_id: cleanParentId };
  } else if (auth.isOAuth) {
    parentObj = { workspace: true };
  } else {
    const searchData = await notionFetch(env, "/search", "POST", {
      page_size: 10,
      filter: { property: "object", value: "page" },
    });
    const firstPage = (searchData.results || [])[0];
    if (!firstPage) {
      throw new Error(
        "Alohida sahifa yaratish uchun Notion OAuth ulanmagan va hech bir ota-sahifaga ruxsat berilmagan."
      );
    }
    parentObj = { page_id: firstPage.id };
  }

  const created = await notionFetch(env, "/pages", "POST", {
    parent: parentObj,
    properties: {
      title: {
        title: [{ text: { content: String(title).slice(0, 2000) } }],
      },
    },
    children,
  });

  return {
    ok: true,
    id: created.id,
    title,
    standalone_workspace_page: Boolean(parentObj.workspace),
    url: created.url,
  };
}
