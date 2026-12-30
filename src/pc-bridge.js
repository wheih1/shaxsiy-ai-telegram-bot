/**
 * Shaxsiy kompyuter ko'prigi (Durable Object — D:\N va Desktop\Slaydlar) va mahalliy PC qurollari
 */

import { DurableObject } from "cloudflare:workers";
import { getPcBridgeName, verifySecretTimingSafe } from "./config.js";
import { getTelegramFileDownloadInfo } from "./telegram.js";

export async function handlePcBridgeHttp(request, url, env) {
  if (!env.PC_BRIDGE_SECRET || !env.PC_BRIDGE) {
    return Response.json({ ok: false, error: "PC_BRIDGE sozlanmagan" }, { status: 503 });
  }

  const provided = request.headers.get("X-PC-Bridge-Secret") || "";
  const valid = await verifySecretTimingSafe(provided, env.PC_BRIDGE_SECRET);
  if (!valid) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));

  if (request.method === "GET" && url.pathname === "/pc/ping") {
    const st = await stub.recordHeartbeat();
    return Response.json({ ok: true, ...st });
  }

  if (request.method === "GET" && url.pathname === "/pc/poll") {
    const res = await stub.waitForCommand(24000);
    return Response.json(res);
  }

  if (request.method === "POST" && url.pathname === "/pc/result") {
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ ok: false, error: "Bad JSON" }, { status: 400 });
    }
    const res = await stub.submitResult(String(body?.id || ""), body?.result ?? null);
    return Response.json(res);
  }

  return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
}

export async function toolPcStatus(env) {
  if (!env.PC_BRIDGE) return { online: false, error: "PC_BRIDGE ulanmagan." };
  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
  return await stub.getStatus();
}

export async function toolPcDispatch(env, action, params, timeoutMs = 18000) {
  if (!env.PC_BRIDGE) return { ok: false, online: false, error: "PC_BRIDGE ulanmagan." };
  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
  return await stub.dispatchCommand(action, params || {}, timeoutMs);
}

export async function toolPcSendFile(env, { path, caption = "" }) {
  if (!env.PC_BRIDGE) return { ok: false, online: false, error: "PC_BRIDGE ulanmagan." };
  if (!env.TELEGRAM_BOT_TOKEN || !env.MY_TELEGRAM_ID) {
    return { ok: false, error: "Telegram sozlamalari to'liq emas." };
  }
  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
  return await stub.dispatchCommand(
    "send_file",
    {
      path,
      caption,
      telegram_upload_url: `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`,
      chat_id: String(env.MY_TELEGRAM_ID),
    },
    25000
  );
}

export async function toolPcSaveTelegramFile(env, { folder = "docs", file_name = "", file_id = "", overwrite = false }, toolContext = {}) {
  if (!env.PC_BRIDGE) return { ok: false, online: false, error: "PC_BRIDGE ulanmagan." };
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, error: "TELEGRAM_BOT_TOKEN topilmadi." };

  let resolvedFileId = String(file_id || "").trim();
  let resolvedFileName = String(file_name || "").trim();

  if (!resolvedFileId && toolContext?.activeMedia?.file_id) {
    resolvedFileId = toolContext.activeMedia.file_id;
    if (!resolvedFileName) resolvedFileName = toolContext.activeMedia.file_name || "";
  }

  if (!resolvedFileId && env.BOT_KV && toolContext?.userId) {
    try {
      const last = await env.BOT_KV.get(`last_telegram_file:${toolContext.userId}`, "json");
      if (last?.file_id) {
        resolvedFileId = last.file_id;
        if (!resolvedFileName) resolvedFileName = last.file_name || "";
      }
    } catch {}
  }

  if (!resolvedFileId) {
    return {
      ok: false,
      error: "Saqlanadigan Telegram fayl topilmadi. Avval Telegram'dan rasm yoki hujjat yuboring (yoki o'sha faylga reply qilib yozing).",
    };
  }

  const dlInfo = await getTelegramFileDownloadInfo(env, resolvedFileId);
  if (!resolvedFileName) {
    const segs = dlInfo.file_path.split("/");
    resolvedFileName = segs[segs.length - 1] || `fayl_${Date.now()}`;
  }

  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
  return await stub.dispatchCommand(
    "save_telegram_file",
    {
      download_url: dlInfo.download_url,
      folder,
      file_name: resolvedFileName,
      overwrite: Boolean(overwrite),
    },
    30000
  );
}

export async function toolPcScreenshot(env, { caption = "🖥️ Kompyuter ekrani skrinshoti" }) {
  if (!env.PC_BRIDGE) return { ok: false, online: false, error: "PC_BRIDGE ulanmagan." };
  if (!env.TELEGRAM_BOT_TOKEN || !env.MY_TELEGRAM_ID) {
    return { ok: false, error: "Telegram sozlamalari to'liq emas." };
  }
  const stub = env.PC_BRIDGE.getByName(getPcBridgeName(env));
  return await stub.dispatchCommand(
    "screenshot",
    {
      caption,
      telegram_photo_url: `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`,
      chat_id: String(env.MY_TELEGRAM_ID),
    },
    25000
  );
}

export class PcBridgeDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.commandQueue = [];
    this.pollWaiters = [];
    this.resultWaiters = new Map();
    this.lastSeenMs = 0;

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS bridge_meta (key TEXT PRIMARY KEY, val TEXT NOT NULL)"
      );
      const rows = this.ctx.storage.sql
        .exec("SELECT val FROM bridge_meta WHERE key = 'last_seen_ms'")
        .toArray();
      if (rows.length > 0) {
        this.lastSeenMs = Number(rows[0].val) || 0;
      }
    });
  }

  saveHeartbeat() {
    this.lastSeenMs = Date.now();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO bridge_meta (key, val) VALUES ('last_seen_ms', ?)",
      String(this.lastSeenMs)
    );
  }

  async recordHeartbeat() {
    this.saveHeartbeat();
    return await this.getStatus();
  }

  async getStatus() {
    const now = Date.now();
    const ageSec = this.lastSeenMs > 0 ? Math.max(0, Math.round((now - this.lastSeenMs) / 1000)) : null;
    const online = this.pollWaiters.length > 0 || (ageSec !== null && ageSec <= 40);
    return {
      online,
      live_long_poll: this.pollWaiters.length > 0,
      last_seen_seconds_ago: ageSec,
      allowed_folders: ["D:\\N", "Desktop\\Slaydlar"],
    };
  }

  async waitForCommand(timeoutMs = 24000) {
    this.saveHeartbeat();

    const now = Date.now();
    while (this.commandQueue.length > 0 && now - this.commandQueue[0].createdAt > 30000) {
      this.commandQueue.shift();
    }

    if (this.commandQueue.length > 0) {
      const nextCmd = this.commandQueue.shift();
      return { ok: true, command: nextCmd };
    }

    return await new Promise((resolve) => {
      const waiter = {
        resolve: (cmd) => {
          clearTimeout(waiter.timer);
          resolve({ ok: true, command: cmd });
        },
        timer: null,
      };
      waiter.timer = setTimeout(() => {
        const idx = this.pollWaiters.indexOf(waiter);
        if (idx !== -1) this.pollWaiters.splice(idx, 1);
        resolve({ ok: true, command: null });
      }, timeoutMs);
      this.pollWaiters.push(waiter);
    });
  }

  async dispatchCommand(action, params, timeoutMs = 18000) {
    const st = await this.getStatus();
    if (!st.online) {
      return {
        ok: false,
        online: false,
        error: "Kompyuter hozir o'chiq (yoki ko'prik dasturi ishga tushmagan). Kompyuter yoqilganda avtomatik ulanadi.",
      };
    }

    const cmd = {
      id: crypto.randomUUID(),
      action,
      params: params || {},
      createdAt: Date.now(),
    };

    const resultPromise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.resultWaiters.delete(cmd.id);
        resolve({
          ok: false,
          online: false,
          error: "Kompyuterdan belgilangan vaqtda javob kelmadi (kompyuter o'chirilgan bo'lishi mumkin).",
        });
      }, timeoutMs);

      this.resultWaiters.set(cmd.id, {
        resolve: (res) => {
          clearTimeout(timer);
          this.resultWaiters.delete(cmd.id);
          resolve(res);
        },
      });
    });

    if (this.pollWaiters.length > 0) {
      const waiter = this.pollWaiters.shift();
      waiter.resolve(cmd);
    } else {
      this.commandQueue.push(cmd);
    }

    return await resultPromise;
  }

  async submitResult(commandId, resultPayload) {
    this.saveHeartbeat();
    const waiter = this.resultWaiters.get(commandId);
    if (waiter) {
      waiter.resolve(resultPayload);
      return { ok: true, delivered: true };
    }
    return { ok: true, delivered: false };
  }
}
