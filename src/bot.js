import { createHash, randomUUID } from "node:crypto";
import { Zalo, ThreadType, LoginQRCallbackEventType } from "zca-js";
import { getConfig } from "./config.js";
import { addRecord, getOpenOrders, getReplyTemplate, getWalletTotals, requestWithdrawal, saveBank } from "./store.js";
import { DEFAULT_REPLY_TEMPLATE, formatEstimatedCommission, renderReplyTemplate } from "./reply-template.js";
import { createTikTokReply, extractTikTokUrl } from "./riohub.js";
import { calculateCashback } from "./cashback.js";

const sentReplies = new Set();

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

let activeApi = null;
let status = { state: "stopped", since: null, lastError: null };
let generation = 0;
let startTask = null;
let loginProgress = { state: "idle", image: null };
let abortLogin = null;
const inFlight = new Set();

export function getBotStatus() {
  return { ...status, login: { ...loginProgress } };
}

export async function getZaloGroups() {
  if (!activeApi) throw new Error("Bot chưa đăng nhập Zalo.");
  const all = await activeApi.getAllGroups();
  const ids = Object.keys(all?.gridVerMap ?? {});
  const results = [];
  for (let index = 0; index < ids.length; index += 50) {
    const chunk = ids.slice(index, index + 50);
    const response = await activeApi.getGroupInfo(chunk);
    const map = response?.gridInfoMap ?? {};
    for (const id of chunk) {
      const group = map[id];
      if (group) results.push({ id, name: group.name || `Nhóm ${id}`, totalMember: Number(group.totalMember) || 0 });
    }
  }
  return results.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function startBot() {
  if (status.state === "running" || status.state === "connecting") return startTask ?? Promise.resolve(getBotStatus());
  const config = getConfig();
  if (!config.apiKey) {
    status = { state: "needs_config", since: null, lastError: "Chưa nhập AddLiveTag API Key." };
    return Promise.resolve(getBotStatus());
  }
  const myGeneration = ++generation;
  status = { state: "connecting", since: new Date().toISOString(), lastError: null };
  startTask = connect(myGeneration).finally(() => { startTask = null; });
  return startTask;
}

export async function stopBot() {
  generation += 1;
  try { abortLogin?.(); } catch { /* Login may already be complete. */ }
  abortLogin = null;
  loginProgress = { state: "idle", image: null };
  const api = activeApi;
  activeApi = null;
  try {
    await api?.listener?.stop?.();
  } finally {
    status = { state: "stopped", since: null, lastError: null };
  }
  return getBotStatus();
}

async function connect(myGeneration) {
  try {
    const zalo = new Zalo();
    const api = await zalo.loginQR({}, (event) => {
      switch (event.type) {
        case LoginQRCallbackEventType.QRCodeGenerated: {
          const image = event.data?.image;
          loginProgress = { state: "qr", image: image ? (image.startsWith("data:image/") ? image : `data:image/png;base64,${image}`) : null };
          abortLogin = () => event.actions?.abort?.();
          break;
        }
        case LoginQRCallbackEventType.QRCodeScanned:
          loginProgress = { ...loginProgress, state: "scanned" };
          break;
        case LoginQRCallbackEventType.QRCodeExpired:
          loginProgress = { state: "expired", image: null };
          void event.actions?.retry?.();
          break;
        case LoginQRCallbackEventType.QRCodeDeclined:
          loginProgress = { state: "declined", image: null };
          void event.actions?.retry?.();
          break;
        case LoginQRCallbackEventType.GotLoginInfo:
          loginProgress = { state: "success", image: null };
          abortLogin = null;
          break;
      }
    });
    if (myGeneration !== generation) {
      await api.listener?.stop?.();
      return getBotStatus();
    }
    activeApi = api;
    loginProgress = { state: "success", image: null };
    api.listener.on("message", (message) => {
      void handleMessage(api, message).catch((error) => console.error("Lỗi xử lý tin nhắn:", error?.message ?? error));
    });
    api.listener.onError((error) => {
      status = { ...status, lastError: String(error?.message ?? error) };
      console.error("Lỗi Zalo listener:", error);
    });
    api.listener.start();
    status = { state: "running", since: new Date().toISOString(), lastError: null };
  } catch (error) {
    status = { state: "error", since: null, lastError: String(error?.message ?? error) };
    console.error("Không thể khởi chạy bot:", error?.message ?? error);
  }
  return getBotStatus();
}

async function handleMessage(api, message) {
  if (message.type !== ThreadType.User && message.type !== ThreadType.Group) return;
  const config = getConfig();
  if (message.type === ThreadType.Group && !config.replyInGroups) {
    noteLastMessage("Bỏ qua link trong nhóm: chế độ trả lời nhóm đang tắt.");
    return;
  }
  if (message.type === ThreadType.Group && !config.selectedGroupIds.includes(String(message.threadId))) {
    noteLastMessage("Bỏ qua link: nhóm này chưa được chọn trong mục Chọn nhóm để chạy bot.");
    return;
  }
  const content = getMessageText(message.data?.content);
  if (!message.isSelf && typeof message.data?.content === "string") {
    const senderId = String(message.data.uidFrom ?? "");
    if (/^\d+$/.test(senderId) && senderId !== "0") {
      const command = content.trim().toLowerCase();
      if (command === "/donhang") {
        const orders = await getOpenOrders(getMemberKey(senderId));
        if (!orders.length) {
          await api.sendMessage("Bạn chưa có đơn hàng nào đang đối soát.", senderId, ThreadType.User);
          return;
        }
        const pageSize = 10;
        for (let start = 0; start < orders.length; start += pageSize) {
          const lines = orders.slice(start, start + pageSize).map((order, index) => {
            const refund = order.shareEstimate == null ? "chưa có số tiền" : money.format(order.shareEstimate);
            return `${start + index + 1}. ${cleanText(order.productName)}\n   Hoàn ước tính: ${refund}`;
          });
          await api.sendMessage(
            [`📦 Đơn hàng đang đối soát (${orders.length} đơn)`, "", ...lines].join("\n"),
            senderId,
            ThreadType.User,
          );
        }
        return;
      }
      if (command === "/ruttien") {
        const result = await requestWithdrawal(getMemberKey(senderId), safeSenderName(message.data.dName));
        const replies = {
          "missing-bank": "Bạn chưa thêm tài khoản ngân hàng, hãy thêm theo cú pháp Ngân hàng - Số tài khoản - Tên chủ tài khoản",
          "pending": "Bạn đã có lệnh rút tiền đang xử lý.",
          "no-balance": "Bạn chưa có tiền hoàn đã xác nhận để rút.",
          "below-minimum": "Số dư phải trên 5.000 đ mới tạo được lệnh rút tiền.",
          "created": "Tạo lệnh thành công, tiền về trong 4 - 6 ngày",
        };
        await api.sendMessage(replies[result], senderId, ThreadType.User);
        return;
      }
      const bank = message.type === ThreadType.User &&
        content.trim().match(/^([^\r\n]{2,80}?)\s+-\s+(\d{5,30})\s+-\s+([^\r\n]{2,100})$/u);
      if (bank) {
        await saveBank(getMemberKey(senderId), {
          name: bank[1].trim(), number: bank[2], holder: bank[3].trim(),
        });
        await api.sendMessage("Đã lưu tài khoản ngân hàng. Nhắn /ruttien để tạo lệnh rút tiền.", senderId, ThreadType.User);
        return;
      }
    }
  }
  if (typeof message.data?.content === "string" && content.trim().toLowerCase() === "/vitien") {
    if (message.isSelf) return;
    const senderId = String(message.data?.uidFrom ?? "").trim();
    if (!/^\d+$/.test(senderId) || senderId === "0") return;
    try {
      const { reconciling, balance, withdrawing } = await getWalletTotals(getMemberKey(senderId));
      await api.sendMessage([
        "👛 Ví tiền hoàn của bạn",
        "",
        `🔎 Hoa hồng đang đối soát (ước tính): ${money.format(reconciling)}`,
        `💰 Số dư: ${money.format(balance)}`,
        `⏳ Đang chờ rút: ${money.format(withdrawing)}`,
      ].join("\n"), senderId, ThreadType.User);
      noteLastMessage("Đã gửi thông tin ví qua tin nhắn riêng.");
    } catch {
      noteLastMessage("Không gửi được thông tin ví qua Zalo. Người dùng có thể thử nhắn /vitien trực tiếp cho bot.");
    }
    return;
  }
  if (!content) {
    noteLastMessage("Nhận tin nhắn nhưng nội dung không có dạng văn bản/link hỗ trợ.");
    return;
  }
  // Accept links posted by the account that runs the bot, but ignore our own generated replies to prevent loops.
  if (message.isSelf && (sentReplies.has(content) || message.data?.quote && extractShopeeUrl(message.data.quote.msg ?? ""))) {
    noteLastMessage("Bỏ qua tin phản hồi do bot gửi để tránh lặp.");
    return;
  }
  const tiktokUrl = extractTikTokUrl(content);
  const productUrl = tiktokUrl || extractShopeeUrl(content);
  if (!productUrl) {
    noteLastMessage("Đã nhận tin nhắn nhưng không tìm thấy link Shopee hoặc TikTok Shop được hỗ trợ.");
    return;
  }
  const messageKey = String(message.data?.msgId ?? message.data?.actionId ?? "");
  if (messageKey && inFlight.has(messageKey)) return;
  if (messageKey) inFlight.add(messageKey);
  noteLastMessage("Đang lấy thông tin sản phẩm và tạo link affiliate…");

  try {
    if (tiktokUrl) {
      const reply = await createTikTokReply(tiktokUrl, {
        userName: safeSenderName(message.data?.dName),
        memberKey: getMemberKey(message.data?.uidFrom ?? message.threadId),
        messageType: message.type === ThreadType.Group ? "group" : "direct",
      });
      sentReplies.add(reply);
      if (sentReplies.size > 500) sentReplies.delete(sentReplies.values().next().value);
      await api.sendMessage({ msg: reply, quote: message.data }, message.threadId, message.type);
      noteLastMessage("Đã gửi link affiliate TikTok Shop.");
      return;
    }
    const memberKey = getMemberKey(message.data?.uidFrom ?? message.threadId);
    const linkId = randomUUID();
    const tag = linkId.replaceAll("-", "");
    const [product, affiliateUrl] = await Promise.all([
      getProductInfo(productUrl, config),
      createAffiliateLink(productUrl, memberKey, tag, config),
    ]);
    const senderName = safeSenderName(message.data?.dName);
    const template = await getReplyTemplate() ?? DEFAULT_REPLY_TEMPLATE;
    const reply = formatReply(template, { name: senderName, product, affiliateUrl });
    sentReplies.add(reply);
    if (sentReplies.size > 500) sentReplies.delete(sentReplies.values().next().value);
    const mentionPosition = reply.indexOf(`@${senderName}`);
    const mentions = message.type === ThreadType.Group && message.data?.uidFrom && mentionPosition >= 0
      ? [{ pos: mentionPosition, uid: String(message.data.uidFrom), len: senderName.length + 1 }]
      : [];
    const commission = commissionAmount(product);
    await addRecord({
      id: linkId,
      source: "shopee-link",
      tag,
      createdAt: new Date().toISOString(),
      userName: senderName,
      memberKey,
      productName: cleanText(product.productName ?? product.name ?? "Sản phẩm Shopee"),
      affiliateUrl,
      originalUrl: productUrl,
      commissionEstimate: commission,
      shareEstimate: calculateCashback(commission),
      commissionRate: commissionPercent(product),
      orderStatus: "pending",
      payoutStatus: "pending",
      messageType: message.type === ThreadType.Group ? "group" : "direct",
    });
    await api.sendMessage({ msg: reply, quote: message.data, ...(mentions.length ? { mentions } : {}) }, message.threadId, message.type);
    status = { ...status, lastActivity: new Date().toISOString() };
    noteLastMessage("Đã gửi câu trả lời mẫu kèm link affiliate.");
  } catch (error) {
    console.error("Không thể xử lý link affiliate:", error?.message ?? error);
    noteLastMessage(`Lỗi khi xử lý link: ${String(error?.message ?? error).slice(0, 180)}`);
    await api.sendMessage({
      msg: "Shop chưa tạo được link affiliate lúc này. Bạn kiểm tra lại link sản phẩm hoặc thử lại sau nhé!",
      quote: message.data,
    }, message.threadId, message.type);
  } finally {
    if (messageKey) inFlight.delete(messageKey);
  }
}

function getMemberKey(userId) {
  return createHash("sha256").update(String(userId)).digest("hex").slice(0, 16);
}

function noteLastMessage(note) {
  status = { ...status, lastMessageNote: note, lastMessageAt: new Date().toISOString() };
}

function extractShopeeUrl(text) {
  const matches = text.match(/https?:\/\/[^\s<>]+/gi) ?? [];
  for (const raw of matches) {
    const candidate = raw.replace(/[),.!?\]}>'"，。！？]+$/u, "");
    try {
      const url = new URL(candidate);
      const host = url.hostname.toLowerCase();
      const allowed = host === "shopee.vn" || host === "www.shopee.vn" || host === "s.shopee.vn" || host === "vn.shp.ee" || host === "shp.ee";
      if (url.protocol === "https:" && allowed) return url.toString();
    } catch {
      // Ignore malformed URLs and continue to the next candidate.
    }
  }
  return null;
}

function getMessageText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(getMessageText).filter(Boolean).join("\n");
  if (!content || typeof content !== "object") return "";
  // Link previews are delivered by zca-js as attachment-like objects; the product URL is usually in `href`.
  return [content.href, content.url, content.link, content.text, content.content, content.title, content.description]
    .filter((value) => typeof value === "string")
    .join("\n");
}

async function getProductInfo(url, config) {
  const endpoint = new URL(config.productEndpoint);
  endpoint.searchParams.set("url", url);
  const response = await fetch(endpoint, { headers: { "X-API-Key": config.apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== "success" || !body.productInfo) throw new Error(body.error ?? `Product Data API trả HTTP ${response.status}`);
  return body.productInfo;
}

async function createAffiliateLink(url, memberKey, tag, config) {
  const accountId = process.env.ADDLIVETAG_CONVERSION_ACCOUNT_ID?.trim();
  const payload = { url, sub1: "zalo", sub2: "zalowallet", sub3: memberKey, sub4: tag,
    ...(accountId ? { account_id: accountId } : config.affiliateId ? { aff_id: config.affiliateId } : {}) };
  const response = await fetch(config.affiliateEndpoint, {
    method: "POST",
    headers: { "X-API-Key": config.apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  const link = body.data?.[0];
  if (!response.ok || !body.ok || !link?.ok || !link.short_link) throw new Error(link?.error || body.error || `Affiliate Link API trả HTTP ${response.status}`);
  return link.short_link;
}

function formatReply(template, { name, product, affiliateUrl }) {
  return renderReplyTemplate(template, {
    khach: `@${name}`,
    san_pham: cleanText(product.productName ?? product.name ?? "Sản phẩm Shopee"),
    link: affiliateUrl,
    hoa_hong: formatEstimatedCommission(commissionAmount(product)),
  });
}

function commissionAmount(product) {
  if ([product.commission, product.sellerComFinal, product.shopeeComFinal].every(value => value == null || value === "")) {
    return null;
  }
  const raw = product.commission ?? (Number(product.sellerComFinal ?? 0) + Number(product.shopeeComFinal ?? 0));
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function commissionPercent(product) {
  const price = Number(product.price);
  const amount = commissionAmount(product);
  return Number.isFinite(price) && price > 0 && amount !== null ? (amount / price) * 100 : null;
}

function cleanText(value) {
  return String(value).replace(/[\r\n]+/g, " ").trim().slice(0, 180) || "Sản phẩm Shopee";
}

function safeSenderName(value) {
  return cleanText(value ?? "Khách hàng").replace(/^@+/, "").slice(0, 40) || "Khách hàng";
}
