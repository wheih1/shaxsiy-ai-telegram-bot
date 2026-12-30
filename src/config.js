/**
 * Umumiy o'zgarmaslar (konstantalar), AI modellar ro'yxati va xavfsizlik yordamchisi
 */

export const DEFAULT_CALENDAR_DB_ID = "";
export const NOTION_VERSION = "2022-06-28";

export function getWorkerPublicOrigin(env, url = null) {
  const configured = String(env?.WORKER_PUBLIC_ORIGIN || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (url?.origin) return String(url.origin).replace(/\/+$/, "");
  return "";
}

export function getWorkerOAuthCallback(env, url = null) {
  const origin = getWorkerPublicOrigin(env, url);
  return origin ? `${origin}/notion/callback` : "/notion/callback";
}

export function getPcBridgeName(env) {
  return String(env?.PC_BRIDGE_NAME || "primary-pc").trim() || "primary-pc";
}

export const FLASH_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
];

export const PRO_MODELS = [
  "gemini-3.5-pro-preview",
  "gemini-3.1-pro-preview",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
];

export const GEMINI_INLINE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/html",
  "application/json",
]);

export const MAX_HISTORY_MESSAGES = 16;
export const MAX_TOOL_ITERATIONS = 8;

export async function verifySecretTimingSafe(provided, expected) {
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(provided || ""))),
    crypto.subtle.digest("SHA-256", enc.encode(String(expected || ""))),
  ]);
  return crypto.subtle.timingSafeEqual(h1, h2);
}
