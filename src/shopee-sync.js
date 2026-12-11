import { setTimeout as delay } from "node:timers/promises";
import { getConfig } from "./config.js";
import { applyShopeeOrders, getShopeeSyncStart } from "./store.js";

const endpoint = "https://addlivetag.com/api/v1/conversions.php";

export function startShopeeSync() {
  let running = false;
  async function sync() {
    const { apiKey } = getConfig();
    if (running || !apiKey) return;
    running = true;
    try {
      const from = await getShopeeSyncStart();
      if (from == null) return;
      const to = Math.floor(Date.now() / 1000);
      const accountId = process.env.ADDLIVETAG_CONVERSION_ACCOUNT_ID?.trim();
      let updated = 0;
      for (let page = 1; ; page++) {
        const url = new URL(endpoint);
        url.search = new URLSearchParams({
          source: "shopee", type: "orders", format: "json", from: String(from), to: String(to),
          page: String(page), page_size: "200", sub_id: "zalowallet",
          ...(accountId ? { account_id: accountId } : {}),
        });
        const response = await fetch(url, {
          headers: { "X-API-Key": apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(20_000), redirect: "error",
        });
        if (!response.ok) throw new Error(`AddLiveTag trả HTTP ${response.status}.`);
        const body = await response.json();
        const size = Number(body.meta?.page_size);
        const total = Number(body.meta?.total);
        if (body.ok !== true || !Array.isArray(body.data) || !(size > 0) || !(total >= 0)) {
          throw new Error("AddLiveTag trả báo cáo đơn không đúng định dạng.");
        }
        if (body.data.length) updated += await applyShopeeOrders(body.data);
        if (!body.data.length || page * size >= total) break;
        await delay(1500);
      }
      if (updated) console.log(`Đồng bộ Shopee: đã cập nhật ${updated} đơn.`);
    } catch (error) {
      console.error("Đồng bộ Shopee:", error.message);
    } finally {
      running = false;
    }
  }
  void sync();
  setInterval(sync, 10 * 60_000).unref();
}
