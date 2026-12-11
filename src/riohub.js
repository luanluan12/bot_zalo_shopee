import { randomUUID } from "node:crypto";
import { addRecord, applyTikTokOrders, getReplyTemplate, getTikTokSyncTime, saveTikTokSyncTime } from "./store.js";
import { DEFAULT_TIKTOK_REPLY_TEMPLATE, formatEstimatedCommission, renderReplyTemplate } from "./reply-template.js";

const base = "https://riohub.vn/api/v1/partner/tiktok/affiliate";
const hosts = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vt.tiktok.com", "vm.tiktok.com", "shop.tiktok.com"]);

export function extractTikTokUrl(text) {
  for (const raw of text.match(/https?:\/\/[^\s<>]+/gi) ?? []) {
    try {
      const url = new URL(raw.replace(/[),.!?\]}>'"，。！？]+$/u, ""));
      if (url.protocol === "https:" && hosts.has(url.hostname) && !url.username && !url.password && !url.port) {
        if (["vt.tiktok.com", "vm.tiktok.com", "shop.tiktok.com"].includes(url.hostname) ||
            /^\/(?:t\/|view\/product\/|shop\/pdp\/)/.test(url.pathname)) return url.href;
      }
    } catch { /* Ignore malformed links. */ }
  }
  return null;
}

function creator() {
  return process.env.RIOHUB_CREATOR_USERNAME?.trim().replace(/^@/, "");
}

async function request(path, options = {}) {
  const key = process.env.RIOHUB_API_KEY?.trim();
  if (!key || !creator()) throw new Error("Chưa cấu hình RioHub API Key hoặc TikTok creator.");
  const response = await fetch(base + path, {
    ...options,
    redirect: "error",
    headers: { "X-Riohub-Api-Key": key, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(response.status === 422
    ? "Sản phẩm TikTok Shop chưa đủ điều kiện tạo link affiliate."
    : `RioHub trả HTTP ${response.status}.`);
  return response.json();
}

export async function createTikTokReply(productUrl, referral) {
  const id = randomUUID();
  const tag = `zalo_${id.replaceAll("-", "")}`;
  const result = await request("/product-links", {
    method: "POST",
    body: JSON.stringify({ creator_username: creator(), product_url: productUrl, sub_id: tag }),
  });
  const link = extractTikTokUrl(result.affiliate_link ?? "");
  if (!link || result.sub_id !== tag) throw new Error("RioHub không trả link affiliate có mã theo dõi hợp lệ.");
  let product = result.product;
  let estimate = estimateProductCommission(product);
  const productId = result.product_id ?? product?.id;
  if ((!estimate || !product?.title) && /^\d+$/.test(String(productId))) {
    try {
      const query = new URLSearchParams({ creator_username: creator(), product_id: String(productId) });
      const details = await request(`/products?${query}`);
      const match = details.products?.find(item => String(item.id) === String(productId));
      if (match) {
        product = { ...product, ...match };
        estimate = estimateProductCommission(match) ?? estimate;
      }
    } catch (error) {
      console.warn("RioHub không lấy được chi tiết sản phẩm TikTok:", error.message);
    }
  }
  const title = String(product?.title || "Sản phẩm TikTok Shop").replace(/[\r\n]/g, " ").slice(0, 180);
  await addRecord({
    ...referral, id, source: "tiktok-link", creator: creator(), tag,
    createdAt: new Date().toISOString(), productName: title, affiliateUrl: link,
    originalUrl: productUrl, orderStatus: "pending", payoutStatus: "pending",
  });
  const template = await getReplyTemplate("tiktok") ?? DEFAULT_TIKTOK_REPLY_TEMPLATE;
  return renderReplyTemplate(template, {
    khach: `@${referral.userName}`, san_pham: title, link,
    hoa_hong: estimate ?? "chưa có dữ liệu",
  });
}

function estimateProductCommission(product) {
  const commission = product?.commission;
  const amounts = String(commission?.amount ?? "").trim().split(/\s*[-–]\s*/u);
  if (!/^[A-Z]{3}$/.test(commission?.currency ?? "") || amounts.length > 2 ||
      amounts.some(amount => !/^\d+(?:\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount)))) return null;
  return [...new Set(amounts.map(amount => formatEstimatedCommission(amount, commission.currency)))].join(" – ");
}

export function startTikTokSync() {
  const username = creator();
  if (!username || !process.env.RIOHUB_API_KEY?.trim()) return;
  let syncing = false;
  async function sync() {
    if (syncing) return;
    syncing = true;
    try {
      const end = Math.floor(Date.now() / 1000) - 30;
      const last = await getTikTokSyncTime(username);
      const start = last == null ? end - 60 * 86_400 : last - 300;
      const pageSize = 200;
      for (let page = 1; ; page++) {
        const query = new URLSearchParams({
          creator_username: username, update_time_start: String(start), update_time_end: String(end),
          page: String(page), page_size: String(pageSize),
        });
        const result = await request(`/orders?${query}`);
        if (!Array.isArray(result.orders)) throw new Error("RioHub trả danh sách đơn không hợp lệ.");
        if (result.orders.length) await applyTikTokOrders(username, result.orders);
        if (!result.orders.length || page * Number(result.page_size || pageSize) >= Number(result.total)) break;
        if (page >= 150) throw new Error("RioHub vượt giới hạn trang trong một lượt đồng bộ.");
      }
      await saveTikTokSyncTime(username, end);
    } catch (error) {
      console.error("Đồng bộ TikTok Shop:", error.message);
    } finally {
      syncing = false;
    }
  }
  void sync();
  setInterval(sync, 5 * 60_000).unref();
}
