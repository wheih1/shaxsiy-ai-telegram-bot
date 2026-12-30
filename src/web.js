/**
 * Internetdan qidirish (DuckDuckGo, Wikipedia, Google News RSS, PC Bridge) va URL o'qish qurollari
 */

import { getPcBridgeName } from "./config.js";

function isPrivateOrBlockedHost(hostname) {
  const h = String(hostname || "").toLowerCase().trim();
  if (!h) return true;
  if (h === "localhost" || h === "0.0.0.0" || h === "[::1]" || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function stripHtmlToReadableText(rawHtml) {
  let title = "";
  const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    title = decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim());
  }

  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|canvas|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");

  cleaned = decodeHtmlEntities(cleaned)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();

  return { title, text: cleaned };
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : "";
    });
}

function cleanWikitext(rawWiki) {
  return String(rawWiki || "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, " ")
    .replace(/<ref[^/]*\/>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\[\[(?:Fayl|File|Image|Tasvir):[^\]]+\]\]/gi, " ")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/'''+/g, "")
    .replace(/''/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function searchWikipediaLang(lang, query) {
  const headers = {
    "User-Agent": "ShaxsiyAiTelegramBot/1.0 (https://github.com/wheih1/shaxsiy-ai-telegram-bot)",
    Accept: "application/json",
  };
  const searchUrl =
    `https://${lang}.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(query)}&srlimit=3&srprop=snippet&utf8=1&format=json`;

  const sRes = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(4000) });
  if (!sRes.ok) return [];
  const sData = await sRes.json();
  const hits = sData?.query?.search || [];
  if (hits.length === 0) return [];

  const out = hits.map((h) => ({
    source: `${lang}.wikipedia.org`,
    title: h.title,
    url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(h.title).replace(/ /g, "_"))}`,
    snippet: decodeHtmlEntities(String(h.snippet || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()),
  }));

  // Eng mos 1-maqolaning to'liq matni va infobox statistikasini ham olamiz
  try {
    const topTitle = hits[0].title;
    const pageUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|revisions` +
      `&explaintext=1&exchars=2600&rvprop=content&titles=${encodeURIComponent(topTitle)}&format=json&formatversion=2`;
    const pRes = await fetch(pageUrl, { headers, signal: AbortSignal.timeout(3500) });
    if (pRes.ok) {
      const pData = await pRes.json();
      const pg = pData?.query?.pages?.[0];
      const extract = String(pg?.extract || "").trim();
      const rawWiki = pg?.revisions?.[0]?.content || "";
      const cleanedWiki = rawWiki ? cleanWikitext(rawWiki.slice(0, 5000)).slice(0, 2600) : "";
      const bestSummary = extract.length >= 200 ? extract : cleanedWiki || extract;
      if (bestSummary) {
        out[0].article_excerpt = bestSummary;
      }
    }
  } catch {}

  return out;
}

async function searchGoogleNewsRss(query) {
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=uz&gl=UZ&ceid=UZ:uz`;
  const res = await fetch(rssUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; AntigravityPersonalBot/2.1)",
      Accept: "application/rss+xml, application/xml, text/xml",
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];
  const xml = (await res.text()).slice(0, 150000);
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xml)) !== null && items.length < 5) {
    const block = m[1];
    const title = decodeHtmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim());
    const link = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "").trim();
    const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || "").trim();
    if (title) {
      items.push({
        source: "Google News",
        title,
        url: link,
        published: pubDate,
      });
    }
  }
  return items;
}

async function searchDdgLiteDirect(query) {
  const res = await fetch("https://lite.duckduckgo.com/lite/", {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html",
    },
    body: `q=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return [];
  const html = (await res.text()).slice(0, 200000);
  const links = [...html.matchAll(/<a[^>]*rel="nofollow"[^>]*href="([^"]+)"[^>]*class='result-link'[^>]*>([\s\S]*?)<\/a>|<a[^>]*class='result-link'[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const snips = [...html.matchAll(/<td class='result-snippet'>([\s\S]*?)<\/td>/gi)];
  const out = [];
  const count = Math.min(8, Math.max(links.length, snips.length));
  for (let i = 0; i < count; i++) {
    const lm = links[i];
    const url = lm ? decodeHtmlEntities(lm[1] || lm[3] || "") : "";
    const title = lm ? decodeHtmlEntities(String(lm[2] || lm[4] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) : "";
    const snippet = snips[i] ? decodeHtmlEntities(String(snips[i][1] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) : "";
    if (title || snippet) {
      out.push({ title, url, snippet });
    }
  }
  return out;
}

async function searchViaPcBridgeIfOnline(env, query) {
  if (!env.PC_BRIDGE) return [];
  try {
    const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
    const st = await stub.getStatus();
    if (!st?.online) return [];
    const res = await stub.dispatchCommand("web_search", { query }, 6500);
    if (res?.ok && Array.isArray(res.results)) {
      return res.results;
    }
  } catch {}
  return [];
}

export async function toolWebSearch(env, { query }) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, error: "Qidiruv so'zi bo'sh." };

  // Barcha tezkor manbalarni parallel (bir vaqtning o'zida, ~1.5-2.5 soniyada) ishga tushiramiz!
  const [pcWebRes, ddgCloudRes, uzWikiRes, ruWikiRes, enWikiRes, newsRes] = await Promise.allSettled([
    searchViaPcBridgeIfOnline(env, q),
    searchDdgLiteDirect(q),
    searchWikipediaLang("uz", q),
    searchWikipediaLang("ru", q),
    searchWikipediaLang("en", q),
    searchGoogleNewsRss(q),
  ]);

  const webResults = [];
  const seenUrls = new Set();
  const pushUniqueWeb = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      const key = item.url || item.title;
      if (!key || seenUrls.has(key)) continue;
      seenUrls.add(key);
      webResults.push(item);
    }
  };

  if (pcWebRes.status === "fulfilled") pushUniqueWeb(pcWebRes.value);
  if (ddgCloudRes.status === "fulfilled") pushUniqueWeb(ddgCloudRes.value);

  const wikipedia = [
    ...(uzWikiRes.status === "fulfilled" ? uzWikiRes.value : []),
    ...(ruWikiRes.status === "fulfilled" ? ruWikiRes.value : []),
    ...(enWikiRes.status === "fulfilled" ? enWikiRes.value : []),
  ];

  const news = newsRes.status === "fulfilled" ? newsRes.value : [];

  if (webResults.length === 0 && wikipedia.length === 0 && news.length === 0) {
    return {
      ok: false,
      query: q,
      error: "Qidiruv bo'yicha ochiq veb-natijalar topilmadi. Boshqacharoq yoki qisqaroq kalit so'z bilan qayta urinib ko'ring.",
    };
  }

  return {
    ok: true,
    query: q,
    web_results: webResults.slice(0, 8),
    wikipedia_results: wikipedia.slice(0, 5),
    news_results: news.slice(0, 5),
  };
}

export async function toolWebReadUrl({ url }) {
  const raw = String(url || "").trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "Noto'g'ri URL format." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Faqat http:// va https:// havolalarga ruxsat berilgan." };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: "Xavfsizlik qoidasi: Ichki/mahalliy tarmoq manzillarini o'qish taqiqlangan." };
  }

  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AntigravityPersonalBot/2.0)",
        Accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });

    const finalHost = new URL(res.url).hostname;
    if (isPrivateOrBlockedHost(finalHost)) {
      return { ok: false, error: "Xavfsizlik qoidasi: Ichki manzilga yo'naltirish bloklandi." };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const rawBody = (await res.text()).slice(0, 350000);

    if (contentType.includes("application/json")) {
      return {
        ok: true,
        url: res.url,
        status: res.status,
        content_type: contentType,
        content: rawBody.slice(0, 18000),
      };
    }

    if (contentType.includes("text/html") || rawBody.trimStart().startsWith("<")) {
      const { title, text } = stripHtmlToReadableText(rawBody);
      return {
        ok: true,
        url: res.url,
        status: res.status,
        title,
        content: text.slice(0, 18000) || "(Sahifadan o'qiladigan matn topilmadi)",
        truncated: text.length > 18000,
      };
    }

    return {
      ok: true,
      url: res.url,
      status: res.status,
      content_type: contentType,
      content: rawBody.slice(0, 18000),
      truncated: rawBody.length > 18000,
    };
  } catch (err) {
    return { ok: false, error: `Havolani o'qishda xatolik: ${String(err.message || err)}` };
  }
}
