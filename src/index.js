import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startBot, stopBot, getBotStatus, getZaloGroups } from "./bot.js";
import { loadEnvFile, getConfig, saveConfig } from "./config.js";
import { completeWithdrawal, getDashboardData, initializeStore, updateRecordStatus } from "./store.js";

await loadEnvFile();
await initializeStore();

const host = "127.0.0.1";
const port = Number(process.env.ADMIN_PORT || 4173);
const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");

const server = createServer(async (req, res) => {
  setSecurityHeaders(res);
  if (!isLocalRequest(req)) return sendJson(res, 403, { error: "Local access only" });

  const pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? `${host}:${port}`}`).pathname;
  try {
    if (req.method === "GET" && pathname === "/api/status") {
      const config = getConfig();
      const data = await getDashboardData();
      return sendJson(res, 200, {
        bot: getBotStatus(),
        config: {
          keyConfigured: Boolean(config.apiKey),
          affiliateId: config.affiliateId,
          replyInGroups: config.replyInGroups,
          selectedGroupIds: config.selectedGroupIds,
        },
        ...data,
      });
    }
    if (req.method === "POST" && pathname === "/api/bot/start") {
      void startBot();
      return sendJson(res, 202, { bot: getBotStatus() });
    }
    if (req.method === "POST" && pathname === "/api/bot/stop") {
      await stopBot();
      return sendJson(res, 200, { bot: getBotStatus() });
    }
    if (req.method === "POST" && pathname === "/api/config") {
      const body = await readJson(req);
      await saveConfig(body);
      return sendJson(res, 200, { config: publicConfig() });
    }
    if (req.method === "GET" && pathname === "/api/groups") {
      const groups = await getZaloGroups();
      return sendJson(res, 200, { groups });
    }
    if (req.method === "POST" && pathname === "/api/groups/selection") {
      const body = await readJson(req);
      if (!Array.isArray(body.groupIds) || body.groupIds.some((id) => typeof id !== "string" || !/^\d+$/.test(id))) {
        return sendJson(res, 400, { error: "Danh sách nhóm không hợp lệ." });
      }
      await saveConfig({ selectedGroupIds: [...new Set(body.groupIds)] });
      return sendJson(res, 200, { selectedGroupIds: getConfig().selectedGroupIds });
    }
    const withdrawalAction = pathname.match(/^\/api\/withdrawals\/([a-zA-Z0-9_-]+)\/paid$/);
    if (req.method === "POST" && withdrawalAction) {
      return await completeWithdrawal(withdrawalAction[1])
        ? sendJson(res, 200, { ok: true })
        : sendJson(res, 409, { error: "Lệnh rút đã được xử lý hoặc không tồn tại." });
    }
    const recordAction = pathname.match(/^\/api\/records\/([a-zA-Z0-9_-]+)\/(ordered|confirm|paid)$/);
    if (req.method === "POST" && recordAction) {
      const record = await updateRecordStatus(recordAction[1], recordAction[2]);
      return record
        ? sendJson(res, 200, { record })
        : sendJson(res, 409, { error: "Không tìm thấy lượt giới thiệu hoặc trạng thái đơn không hợp lệ." });
    }
    if (req.method === "GET" && pathname === "/") {
      return sendFile(res, join(publicDir, "index.html"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && pathname.startsWith("/assets/")) {
      const asset = pathname.slice("/assets/".length);
      if (!/^[a-zA-Z0-9._-]+$/.test(asset)) return sendJson(res, 404, { error: "Not found" });
      const type = asset.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
      return sendFile(res, join(publicDir, "assets", asset), type);
    }
    return sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("Admin request error:", error?.message ?? error);
    return sendJson(res, 500, { error: error?.message ?? "Lỗi máy chủ" });
  }
});

server.listen(port, host, () => {
  console.log(`Trang quản trị: http://localhost:${port}`);
});

function publicConfig() {
  const config = getConfig();
  return { keyConfigured: Boolean(config.apiKey), affiliateId: config.affiliateId, replyInGroups: config.replyInGroups, selectedGroupIds: config.selectedGroupIds };
}

function isLocalRequest(req) {
  const allowedHost = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!allowedHost.has(String(req.headers.host ?? "").toLowerCase())) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(req.headers.host).toLowerCase();
  } catch {
    return false;
  }
}

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:");
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function sendFile(res, filePath, contentType) {
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_384) throw new Error("Dữ liệu gửi lên quá lớn.");
  }
  return raw ? JSON.parse(raw) : {};
}
