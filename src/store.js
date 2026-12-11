import { readFile } from "node:fs/promises";
import { MongoClient } from "mongodb";
import { CASHBACK_RATE, calculateCashback } from "./cashback.js";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const dataFile = join(dataDir, "ledger.json");

async function readLegacyLedger() {
  try {
    const parsed = JSON.parse(await readFile(dataFile, "utf8"));
    return { records: parsed.records ?? [], banks: parsed.banks ?? {}, withdrawals: parsed.withdrawals ?? [] };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { records: [], banks: {}, withdrawals: [] };
  }
}

const ledgerId = "ledger";
let collection;

export async function initializeStore() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("Thêm MONGODB_URI vào tệp .env trước khi chạy bot.");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const dbName = process.env.MONGODB_DB?.trim() || "shopee_zalo_bot";
    const target = client.db(dbName).collection("ledger");
    if (!await target.findOne({ _id: ledgerId }, { projection: { _id: 1 } })) {
      const legacy = await readLegacyLedger();
      try {
        await target.insertOne({ _id: ledgerId, revision: 0, ...legacy });
      } catch (error) {
        if (error.code !== 11000 || !await target.findOne({ _id: ledgerId })) throw error;
      }
    }
    collection = target;
  } catch (error) {
    await client.close();
    throw error;
  }
}

async function readLedger() {
  const ledger = await collection.findOne({ _id: ledgerId });
  if (!ledger) throw new Error("Không tìm thấy sổ dữ liệu trong MongoDB.");
  return ledger;
}

async function changeLedger(change) {
  // Compare the revision so concurrent requests cannot reserve the same balance.
  for (let attempt = 0; attempt < 12; attempt++) {
    const ledger = await readLedger();
    const result = change(ledger);
    const revision = ledger.revision;
    const write = await collection.replaceOne(
      { _id: ledgerId, revision },
      { ...ledger, revision: revision + 1 },
    );
    if (write.matchedCount) return result;
  }
  throw new Error("Dữ liệu đang được cập nhật. Vui lòng thử lại.");
}

export function addRecord(record) {
  return changeLedger(ledger => ledger.records.unshift(record));
}

export async function getTikTokSyncTime(creator) {
  const entry = await collection.findOne({ _id: `tiktok-sync:${creator}` });
  return entry?.time;
}

export async function saveTikTokSyncTime(creator, time) {
  await collection.updateOne({ _id: `tiktok-sync:${creator}` }, { $max: { time } }, { upsert: true });
}

export function applyTikTokOrders(creator, orders) {
  return changeLedger(ledger => {
    const links = new Map(ledger.records.filter(row => row.source === "tiktok-link" && row.creator === creator)
      .map(row => [row.tag, row]));
    const records = new Map(ledger.records.map(row => [row.id, row]));
    for (const order of orders) {
      const link = links.get(order.sub_id);
      if (!link || !order.order_id || !order.sku_id || order.currency !== "VND") continue;
      const id = `tt-${order.order_id}-${order.sku_id}`;
      const old = records.get(id);
      if (old?.payoutStatus === "paid" || (old?.updatedAt ?? -1) > Number(order.update_time)) continue;
      const cancelled = Number(order.status) === 3 || Number(order.fully_refunded) === 1;
      if (!cancelled && ![1, 2].includes(Number(order.status))) continue;
      const actual = Number(order.actual_commission);
      const settled = Number(order.status) === 2 && order.actual_commission != null && Number.isFinite(actual);
      const raw = cancelled ? 0 : settled ? actual : Number(order.est_commission);
      const amount = Number.isFinite(raw) ? Math.max(0, raw) : 0;
      const cashbackRate = old?.cashbackRate ?? (old?.orderStatus === "confirmed" ? 0.5 : CASHBACK_RATE);
      const share = calculateCashback(amount, cashbackRate);
      const state = cancelled ? "cancelled" : settled ? "confirmed" : "ordered";
      if (old && (old.shareEstimate !== share || state !== "confirmed")) {
        for (const request of ledger.withdrawals) {
          if (isActiveWithdrawal(request) && request.recordIds.includes(id)) {
            request.cancelledAt = new Date().toISOString();
          }
        }
      }
      const row = {
        ...link, id, source: "tiktok-order", orderStatus: state, commissionEstimate: amount,
        cashbackRate, shareEstimate: share, updatedAt: Number(order.update_time),
        productName: order.product_name || link.productName,
        createdAt: order.time_created_iso || link.createdAt,
        confirmedAt: state === "confirmed" ? order.settled_at_iso || old?.confirmedAt || new Date().toISOString() : null,
      };
      if (old) Object.assign(old, row);
      else { ledger.records.unshift(row); records.set(id, row); }
    }
  });
}

export async function getShopeeSyncStart() {
  const { records } = await readLedger();
  let oldest = Infinity;
  for (const row of records) {
    if (row.source !== "shopee-link") continue;
    const time = Date.parse(row.createdAt);
    if (Number.isFinite(time)) oldest = Math.min(oldest, time);
  }
  return Number.isFinite(oldest) ? Math.floor(oldest / 1000) - 60 : null;
}

export function applyShopeeOrders(orders) {
  return changeLedger(ledger => {
    const links = new Map(ledger.records.filter(row => row.source === "shopee-link").map(row => [row.tag, row]));
    const records = new Map(ledger.records.map(row => [row.id, row]));
    let updated = 0;
    for (const order of orders) {
      const [origin, flow, memberKey, tag] = String(order.utm_content ?? "").split("-");
      const link = links.get(tag);
      const checkoutId = String(order.checkout_id ?? "");
      if (origin !== "zalo" || flow !== "zalowallet" || !link || link.memberKey !== memberKey || !/^\d+$/.test(checkoutId)) continue;

      const id = `sp-${checkoutId}`;
      const old = records.get(id);
      if (old && (old.payoutStatus === "paid" || old.memberKey !== memberKey)) continue;
      const raw = String(order.affiliate_net_commission ?? "").trim();
      const amount = /^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)) ? Number(raw) : null;
      const cancelled = order.status_code === "cancelled" || Number(order.conversion_status) === 3;
      const labels = [order.commission_status, order.checkout_status].map(value => String(value ?? "").trim().normalize("NFC").toLowerCase());
      const pendingLabels = ["chưa chốt", "pending", "unsettled", "chờ đối soát", "đang đối soát", "awaiting payment"];
      const finalLabels = ["đã chốt", "đã đối soát", "đã thanh toán", "settled", "paid", "validated"];
      const settled = order.status_code === "completed" && Number(order.complete_time) > 0 && amount !== null &&
        !labels.some(label => pendingLabels.includes(label)) && labels.some(label => finalLabels.includes(label));
      const state = cancelled ? "cancelled" : settled ? "confirmed" : "ordered";
      const commission = cancelled ? 0 : amount;
      const share = calculateCashback(commission);
      if (old?.orderStatus === state && old.commissionEstimate === commission) continue;
      if (old && (state !== "confirmed" || old.shareEstimate !== share)) {
        for (const withdrawal of ledger.withdrawals) {
          if (isActiveWithdrawal(withdrawal) && withdrawal.recordIds.includes(id)) {
            withdrawal.cancelledAt = new Date().toISOString();
          }
        }
      }
      const row = {
        ...link, id, source: "shopee-order", checkoutId,
        productName: `Đơn Shopee #${checkoutId}`, orderStatus: state, commissionEstimate: commission,
        shareEstimate: share,
        createdAt: Number(order.purchase_time) > 0 ? new Date(Number(order.purchase_time) * 1000).toISOString() : link.createdAt,
        confirmedAt: state === "confirmed" ? old?.confirmedAt || new Date().toISOString() : null,
      };
      if (old) Object.assign(old, row);
      else { ledger.records.unshift(row); records.set(id, row); }
      updated++;
    }
    return updated;
  });
}

function isActiveWithdrawal(item) {
  return !item.paidAt && !item.cancelledAt;
}

export function saveBank(memberKey, bank) {
  return changeLedger(ledger => { ledger.banks[memberKey] = bank; });
}

export function requestWithdrawal(memberKey, userName) {
  return changeLedger(ledger => {
    const bank = ledger.banks[memberKey];
    if (!bank) return "missing-bank";
    if (ledger.withdrawals.some(item => item.memberKey === memberKey && isActiveWithdrawal(item))) return "pending";
    const records = ledger.records.filter(record => record.memberKey === memberKey &&
      record.orderStatus === "confirmed" && record.payoutStatus !== "paid" && Number(record.shareEstimate) > 0);
    if (!records.length) return "no-balance";
    const amount = records.reduce((sum, record) => sum + Number(record.shareEstimate), 0);
    if (amount <= 5_000) return "below-minimum";
    ledger.withdrawals.unshift({
      id: randomUUID(), memberKey, userName, bank, createdAt: new Date().toISOString(),
      amount,
      recordIds: records.map(record => record.id),
    });
    return "created";
  });
}

export function completeWithdrawal(id) {
  return changeLedger(ledger => {
    const request = ledger.withdrawals.find(item => item.id === id);
    if (!request || !isActiveWithdrawal(request)) return false;
    request.paidAt = new Date().toISOString();
    for (const record of ledger.records) {
      if (request.recordIds.includes(record.id)) {
        record.payoutStatus = "paid";
        record.paidAt = request.paidAt;
      }
    }
    return true;
  });
}

export function updateRecordStatus(id, action) {
  return changeLedger(ledger => {
  const record = ledger.records.find((item) => item.id === id);
  if (!record) return null;
  if (record.source?.startsWith("tiktok-") || record.source?.startsWith("shopee-")) return null;
  if (action === "ordered" && record.orderStatus === "pending") {
    record.orderStatus = "ordered";
  } else if (action === "confirm") {
    if (record.orderStatus !== "confirmed") {
      record.shareEstimate = calculateCashback(record.commissionEstimate);
    }
    record.orderStatus = "confirmed";
    record.confirmedAt ??= new Date().toISOString();
  } else if (action === "paid" && record.orderStatus === "confirmed") {
    if (ledger.withdrawals.some(item => isActiveWithdrawal(item) && item.recordIds.includes(id))) return null;
    record.payoutStatus = "paid";
    record.paidAt ??= new Date().toISOString();
  } else {
    return null;
  }
  return record;
  });
}

export async function getReplyTemplate(platform = "shopee") {
  const settings = await collection.findOne({ _id: templateId(platform) });
  return settings?.text;
}

export async function saveReplyTemplate(text, platform = "shopee") {
  await collection.updateOne({ _id: templateId(platform) }, { $set: { text } }, { upsert: true });
}

function templateId(platform) {
  return platform === "tiktok" ? "reply-template-tiktok" : "reply-template";
}

export async function getOpenOrders(memberKey) {
  const { records } = await readLedger();
  return records.filter(record => record.memberKey === memberKey && record.orderStatus === "ordered");
}

export async function getWalletTotals(memberKey) {
  const { records, withdrawals } = await readLedger();
  const active = withdrawals.filter(item => item.memberKey === memberKey && isActiveWithdrawal(item));
  const reserved = new Set(active.flatMap(item => item.recordIds));
  const totals = {
    reconciling: 0,
    balance: 0,
    withdrawing: active.reduce((sum, item) => sum + item.amount, 0),
  };
  for (const record of records) {
    if (record.memberKey !== memberKey || record.payoutStatus === "paid" || reserved.has(record.id)) continue;
    const amount = Number(record.shareEstimate);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (record.orderStatus === "confirmed") totals.balance += amount;
    else if (record.orderStatus === "ordered") totals.reconciling += amount;
  }
  return totals;
}

export async function getDashboardData() {
  const { records, withdrawals } = await readLedger();
  const confirmed = records.filter((record) => record.orderStatus === "confirmed");
  const commissionTotal = confirmed.reduce((sum, record) => sum + (Number(record.commissionEstimate) || 0), 0);
  const shareTotal = confirmed.reduce((sum, record) => sum + (Number(record.shareEstimate) || 0), 0);
  const paidTotal = confirmed.reduce((sum, record) => sum + (record.payoutStatus === "paid" ? Number(record.shareEstimate) || 0 : 0), 0);
  const people = new Set(records.map((record) => record.memberKey).filter(Boolean));
  // Shift to UTC+7 so UTC calendar operations use Vietnam's local dates.
  const offset = 7 * 60 * 60 * 1000;
  const local = new Date(Date.now() + offset);
  const dayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset;
  const weekStart = dayStart - ((local.getUTCDay() + 6) % 7) * 86_400_000;
  const monthStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - offset;
  const commissionSince = (start) => confirmed.reduce((sum, record) => {
    const confirmedAt = Date.parse(record.confirmedAt);
    return confirmedAt >= start && confirmedAt <= Date.now()
      ? sum + (Number(record.commissionEstimate) || 0)
      : sum;
  }, 0);
  return {
    stats: {
      linksSent: records.length,
      referredPeople: people.size,
      commissionEstimate: commissionTotal,
      commissionToday: commissionSince(dayStart),
      commissionWeek: commissionSince(weekStart),
      commissionMonth: commissionSince(monthStart),
      shareDueEstimate: Math.max(0, shareTotal - paidTotal),
      sharePaidEstimate: paidTotal,
    },
    records: records.slice(0, 100),
    withdrawals,
    payouts: confirmed.filter((record) => record.payoutStatus === "paid").map(
      ({ id, userName, shareEstimate, paidAt }) => ({ id, userName, shareEstimate, paidAt }),
    ),
  };
}
