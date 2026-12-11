import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity, Bot, Check, ChevronRight, ClipboardList,
  LayoutDashboard, Link2, LoaderCircle, LockKeyhole, Menu, MoreHorizontal,
  RefreshCw, Search, Settings, Users, Wallet, X,
} from "lucide-react";
import "./styles.css";
import { DEFAULT_REPLY_TEMPLATE, DEFAULT_TIKTOK_REPLY_TEMPLATE, formatEstimatedCommission, renderReplyTemplate } from "./reply-template.js";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function App() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState("Dashboard");
  const [query, setQuery] = useState("");
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [groups, setGroups] = useState([]);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState([]);

  const refresh = async () => {
    try {
      const response = await fetch("/api/status", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Không tải được dữ liệu");
      setData(body);
    } catch (error) { notify(error.message || "Không kết nối được bot."); }
  };

  const loadGroups = async () => {
    setGroupsLoading(true);
    try {
      const response = await fetch("/api/groups", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Không tải được danh sách nhóm.");
      setGroups(body.groups ?? []); setGroupsLoaded(true);
    } catch (error) { notify(error.message || "Không tải được nhóm Zalo."); setGroupsLoaded(true); }
    finally { setGroupsLoading(false); }
  };

  const saveGroups = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/groups/selection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupIds: selectedGroupIds }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Không lưu được nhóm đã chọn.");
      await refresh(); notify(`Đã lưu ${body.selectedGroupIds.length} nhóm.`);
    } catch (error) { notify(error.message || "Không lưu được nhóm đã chọn."); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 12000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (data?.config?.selectedGroupIds) setSelectedGroupIds(data.config.selectedGroupIds);
  }, [data?.config?.selectedGroupIds?.join(",")]);

  useEffect(() => {
    if (data?.bot?.state === "running" && !groupsLoaded && !groupsLoading) loadGroups();
    if (data?.bot?.state !== "running") { setGroupsLoaded(false); setGroups([]); }
  }, [data?.bot?.state, groupsLoaded, groupsLoading]);

  const notify = (message) => { setToast(message); setTimeout(() => setToast(""), 3000); };
  const post = async (url, message) => {
    setBusy(true);
    try {
      const response = await fetch(url, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Thao tác không thành công");
      notify(message); await refresh();
    } catch (error) { notify(error.message || "Thao tác không thành công"); }
    finally { setBusy(false); }
  };

  const saveConfig = async (event) => {
    event.preventDefault(); setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/config", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key, affiliateId: form.get("affiliateId"), replyInGroups: form.has("groups") ? form.get("groups") === "on" : cfg.replyInGroups !== false }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Không lưu được cấu hình");
      setKey(""); await refresh(); notify("Đã lưu cấu hình trên máy này.");
    } catch (error) { notify(error.message || "Không lưu được cấu hình"); }
    finally { setBusy(false); }
  };

  const actionRecord = async (record, action) => {
    await post(`/api/records/${encodeURIComponent(record.id)}/${action}`, action === "ordered" ? "Đã ghi nhận đơn đang đối soát." : action === "confirm" ? "Đã cộng tiền hoàn vào số dư." : "Đã đánh dấu chia hoa hồng.");
  };

  const records = data?.records ?? [];
  const filtered = records.filter((r) => `${r.productName} ${r.userName}`.toLowerCase().includes(query.toLowerCase()));
  const bot = data?.bot ?? { state: "stopped" };
  const cfg = data?.config ?? {};
  const stats = data?.stats ?? {};
  const today = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const nav = [
    ["Dashboard", LayoutDashboard], ["Bot Zalo", Bot], ["Thống kê", Activity],
  ];

  return <div className="min-h-screen bg-[#f4f6f8] text-[#1d2b43]">
    <aside className={`sidebar fixed inset-y-0 left-0 z-30 flex w-[270px] flex-col border-r border-slate-200 bg-white px-5 py-7 transition-transform lg:translate-x-0 ${mobileNav ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="mb-12 flex items-center gap-3 px-2">
        <div className="brand-icon"><Link2 size={24}/></div>
        <div><div className="font-extrabold tracking-tight text-[19px]">Link<span className="text-orange-500">Mate</span></div><div className="text-[9px] font-bold tracking-[.18em] text-slate-400">SHOPEE PARTNER DESK</div></div>
        <button className="ml-auto rounded-lg p-2 lg:hidden" onClick={() => setMobileNav(false)}><X size={18}/></button>
      </div>
      <div className="mb-3 px-3 text-[10px] font-bold tracking-[.16em] text-slate-400">MENU CHÍNH</div>
      <nav className="space-y-1">{nav.map(([label, Icon]) => <button key={label} onClick={() => {setPage(label);setMobileNav(false);}} className={`nav-link ${page===label?"nav-active":""}`}><Icon size={19}/><span>{label}</span></button>)}</nav>
      <div className="mt-auto">
        <div className="mt-4 flex items-center gap-3 border-t border-slate-100 px-2 pt-4"><div className="admin-avatar">AD</div><div><div className="text-[13px] font-semibold">Admin</div><div className="text-[11px] text-slate-400">Quản lý link affiliate</div></div><button className="ml-auto text-slate-400" onClick={()=>setPage("Bot Zalo")} aria-label="Cấu hình"><Settings size={17}/></button></div>
      </div>
    </aside>
    {mobileNav && <button className="fixed inset-0 z-20 bg-slate-900/30 lg:hidden" aria-label="Đóng menu" onClick={()=>setMobileNav(false)}/>}

    <main className="min-h-screen lg:ml-[270px]">
      <header className="topbar flex h-[72px] items-center justify-between border-b border-slate-200 bg-white px-5 md:px-8">
        <div className="flex items-center gap-3"><button className="rounded-md p-2 lg:hidden" onClick={()=>setMobileNav(true)}><Menu size={20}/></button><span className="text-[13px] text-slate-400">LinkMate</span><ChevronRight size={14} className="text-slate-300"/><strong className="text-[13px] font-semibold">{page}</strong></div>
        <div className="flex items-center gap-4"><div className="hidden text-[13px] text-slate-500 sm:flex sm:items-center sm:gap-2"><span className="h-2 w-2 rounded-full bg-orange-500"/>{today}</div><button onClick={refresh} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50" title="Cập nhật"><RefreshCw size={16}/></button><div className="admin-avatar">AD</div></div>
      </header>

      <div className="mx-auto max-w-[1700px] px-5 py-8 md:px-8 xl:px-10">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 text-[10px] font-bold tracking-[.18em] text-slate-400">TRUNG TÂM ĐIỀU KHIỂN</div><h1 className="text-[32px] font-extrabold tracking-tight">{page}<span className="text-orange-500">.</span></h1><p className="mt-1 text-[14px] text-slate-400">{page === "Dashboard" ? "Hoa hồng affiliate và tiền hoàn đã chi." : page === "Bot Zalo" ? "Kết nối Zalo và cấu hình AddLiveTag." : "Lịch sử tiền hoàn theo từng người dùng."}</p></div><div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-500"><LockKeyhole className="mr-2 inline" size={14}/>Local dashboard</div></div>

        {page === "Bot Zalo" && <>
        <section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <div className="flex items-center gap-4"><div className={`bot-icon ${bot.state === "running" ? "bot-online" : ""}`}><Bot size={23}/></div><div><div className="text-[10px] font-bold tracking-[.14em] text-slate-400">ZALO LINK BOT</div><div className="mt-0.5 text-[17px] font-bold">{botLabel(bot.state)}</div><div className="text-[12px] text-slate-400">{bot.state === "connecting" ? "Quét mã QR hiển thị bên dưới để kết nối." : bot.state === "running" ? (bot.lastMessageNote || "Đang chờ link sản phẩm Shopee.") : bot.lastError || "Bật bot để bắt đầu nhận link."}</div></div></div>
          <div className="flex gap-2">{bot.state === "running" || bot.state === "connecting" ? <button disabled={busy} onClick={()=>post("/api/bot/stop","Đã gửi yêu cầu dừng bot.")} className="btn-outline">Dừng bot</button> : <button disabled={busy} onClick={()=>post("/api/bot/start","Đang khởi chạy bot…")} className="btn-orange">{busy?<LoaderCircle className="mr-2 inline animate-spin" size={16}/>:<Bot className="mr-2 inline" size={16}/>}Chạy bot</button>}</div>
        </section>

        {bot.state === "connecting" && <section className="mb-5 flex flex-col items-center gap-4 rounded-xl border border-orange-200 bg-white px-5 py-6 text-center shadow-sm sm:flex-row sm:text-left">
          <div className="flex h-[230px] w-[230px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            {bot.login?.image ? <img src={bot.login.image} alt="Mã QR đăng nhập Zalo" className="h-full w-full object-contain"/> : <LoaderCircle className="animate-spin text-orange-500" size={30}/>}
          </div>
          <div className="max-w-lg"><div className="mb-2 text-[10px] font-bold tracking-[.16em] text-orange-600">ĐĂNG NHẬP ZALO</div><h2 className="text-[18px] font-bold">{bot.login?.state === "scanned" ? "Đã quét QR — xác nhận trên điện thoại" : "Quét mã QR bằng Zalo"}</h2><p className="mt-2 text-[13px] leading-6 text-slate-500">Mở Zalo trên điện thoại, chọn chức năng quét QR và quét mã này. Hãy xác nhận đăng nhập trên điện thoại nếu Zalo yêu cầu. Mã QR đổi khi hết hạn.</p><div className="mt-3 inline-flex items-center gap-2 rounded-lg bg-orange-50 px-3 py-2 text-[11px] font-medium text-orange-700"><LockKeyhole size={14}/>Mã đăng nhập riêng tư — đừng chia sẻ ảnh này.</div></div>
        </section>}

        {bot.state === "running" && <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><div className="mb-1 text-[10px] font-bold tracking-[.15em] text-orange-600">BOT ĐÃ ĐĂNG NHẬP</div><h2 className="text-[17px] font-bold">Chọn nhóm để chạy bot</h2><p className="mt-1 text-[12px] text-slate-500">Bot chỉ trả lời link Shopee trong những nhóm bạn tích chọn. Tin nhắn riêng vẫn hoạt động theo cấu hình.</p></div><div className="flex gap-2"><button className="btn-outline" onClick={loadGroups} disabled={groupsLoading}><RefreshCw className={`mr-2 inline ${groupsLoading?"animate-spin":""}`} size={14}/>Tải lại nhóm</button><button className="btn-orange" onClick={saveGroups} disabled={busy || groupsLoading}><Check className="mr-2 inline" size={15}/>Lưu nhóm đã chọn ({selectedGroupIds.length})</button></div></div>
          {!cfg.replyInGroups && <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800">Trả lời trong nhóm đang tắt. Bật mục “Trả lời link trong nhóm” ở Cấu hình Bot Zalo để bot phản hồi các nhóm đã chọn.</div>}
          {groupsLoading ? <div className="flex items-center gap-2 py-8 text-[13px] text-slate-400"><LoaderCircle className="animate-spin" size={17}/>Đang tải nhóm Zalo…</div> : groups.length ? <div className="grid max-h-[340px] gap-2 overflow-y-auto rounded-lg border border-slate-100 p-2 sm:grid-cols-2">{groups.map(group=><label key={group.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 hover:border-slate-200 hover:bg-slate-50"><input className="h-4 w-4 accent-orange-500" type="checkbox" checked={selectedGroupIds.includes(group.id)} onChange={e=>setSelectedGroupIds(current=>e.target.checked?[...new Set([...current,group.id])]:current.filter(id=>id!==group.id))}/><span className="min-w-0 flex-1"><strong className="block truncate text-[13px] font-semibold text-slate-700">{group.name}</strong><small className="text-[11px] text-slate-400">{group.totalMember} thành viên</small></span></label>)}</div> : <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-[13px] text-slate-400">{groupsLoaded?"Không tìm thấy nhóm Zalo nào.":"Đang chờ đăng nhập hoàn tất."}</div>}
          {groups.length>0 && <div className="mt-3 text-[11px] text-slate-400">Đang chọn {selectedGroupIds.length} / {groups.length} nhóm. Bỏ chọn tất cả để bot không trả lời trong nhóm nào.</div>}
        </section>}

        {!cfg.keyConfigured && <section className="mb-5 rounded-xl border border-orange-200 bg-white p-5 shadow-sm md:p-6">
          <div className="mb-4 flex items-start gap-3"><div className="bot-icon h-10 w-10 shrink-0 rounded-xl"><Link2 size={19}/></div><div><h2 className="text-[16px] font-bold">Kết nối AddLiveTag</h2><p className="mt-1 text-[12px] text-slate-500">Nhập API Key để bot tra thông tin sản phẩm và tạo link affiliate của bạn.</p></div></div>
          <form onSubmit={saveConfig} className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_minmax(180px,.7fr)_auto] md:items-end">
            <label className="field-wrap">AddLiveTag API Key<input className="field-input mt-2" type="password" value={key} onChange={e=>setKey(e.target.value)} placeholder="Dán API Key tại đây" autoComplete="new-password" required/></label>
            <label className="field-wrap">Affiliate ID <span className="font-normal text-slate-400">(tuỳ chọn)</span><input className="field-input mt-2" name="affiliateId" placeholder="Nếu có nhiều tài khoản"/></label>
            <button disabled={busy} className="btn-orange h-10 whitespace-nowrap" type="submit">{busy?<LoaderCircle className="mr-2 inline animate-spin" size={15}/>:<Check className="mr-2 inline" size={15}/>}Lưu API Key</button>
          </form>
          <p className="mt-3 text-[11px] text-slate-400">API Key được lưu trong tệp `.env` trên máy chạy bot, không hiển thị lại trong trang.</p>
        </section>}

        </>}

        {page === "Dashboard" && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={Wallet} color="orange" label="HOA HỒNG HÔM NAY" value={money.format(stats.commissionToday ?? 0)} hint="Ước tính từ đơn xác nhận hôm nay"/>
          <Stat icon={Wallet} color="green" label="HOA HỒNG TUẦN NÀY" value={money.format(stats.commissionWeek ?? 0)} hint="Tính từ thứ Hai"/>
          <Stat icon={Wallet} color="blue" label="HOA HỒNG THÁNG NÀY" value={money.format(stats.commissionMonth ?? 0)} hint="Tính từ đầu tháng"/>
          <Stat icon={Users} color="green" label="TỔNG TIỀN HOÀN ĐÃ RÚT" value={money.format(stats.sharePaidEstimate ?? 0)} hint="Các khoản đã đánh dấu chi"/>
        </div>}

        {page === "Thống kê" && <>
          <WithdrawalTable requests={data?.withdrawals ?? []} busy={busy}
            onPaid={id => post(`/api/withdrawals/${id}/paid`, "Đã ghi nhận chuyển tiền.")}/>
          <PayoutTable records={data?.payouts ?? []}/>
          <details className="mt-5">
            <summary className="mb-3 cursor-pointer font-semibold">Đối soát đơn và ghi nhận tiền hoàn</summary>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" id="orders">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-7">
            <div><div className="flex items-center gap-2"><h2 className="text-[18px] font-semibold">Danh sách đơn</h2><span className="count-pill">{filtered.length}</span></div><p className="mt-1 text-[13px] text-slate-400">Chi tiết từng lượt link và trạng thái đối soát / chia hoa hồng.</p></div>
            <div className="search-box"><Search size={16} className="text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Tìm người nhận hoặc món…"/><span className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 sm:inline">⌘ K</span></div>
          </div>
          <div className="overflow-x-auto"><table className="w-full min-w-[900px] border-collapse text-left"><thead><tr><Th>NGƯỜI NHẬN</Th><Th>KÊNH</Th><Th>MÓN ĐẶT</Th><Th>HH ƯỚC TÍNH</Th><Th>TIỀN HOÀN</Th><Th>TRẠNG THÁI</Th><Th/></tr></thead><tbody>
            {filtered.length ? filtered.map((r)=><tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50/70"><td className="px-5 py-3"><div className="flex items-center gap-2.5"><div className="person-avatar">{(r.userName||"?").slice(0,1).toUpperCase()}</div><div className="font-semibold text-slate-700">{r.userName||"Khách"}<div className="text-[10px] font-normal text-slate-400">{r.createdAt?dateFmt.format(new Date(r.createdAt)):""}</div></div></div></td><td className="px-3 py-3 text-[12px] text-slate-500">{r.messageType === "group" ? "Nhóm Zalo" : "Tin nhắn riêng"}</td><td className="max-w-[220px] truncate px-3 py-3 text-[12px] font-medium text-slate-700" title={r.productName}>{r.productName}</td><td className="px-3 py-3 text-[12px] text-slate-600">{r.commissionEstimate==null?"—":money.format(r.commissionEstimate)}</td><td className="px-3 py-3 text-[12px] font-semibold text-emerald-700">{r.shareEstimate==null?"—":money.format(r.shareEstimate)}</td><td className="px-3 py-3"><Status record={r}/></td><td className="px-4 py-3 text-right">{(r.source?.startsWith("tiktok-") || r.source?.startsWith("shopee-")) ? <span className="text-xs text-slate-500">{r.source.startsWith("tiktok-") ? "TikTok Shop" : "Shopee"} · Tự đồng bộ</span> : r.payoutStatus!=="paid"?<button className="action-link" onClick={()=>actionRecord(r,r.orderStatus==="confirmed"?"paid":r.orderStatus==="ordered"?"confirm":"ordered")}>{r.orderStatus==="confirmed"?"Đã chia":r.orderStatus==="ordered"?"Cộng vào số dư":"Ghi nhận đã đặt"}</button>:<Check size={17} className="ml-auto text-emerald-600"/>}</td></tr>) : <tr><td colSpan="7" className="py-20 text-center"><div className="empty-icon"><ClipboardList size={21}/></div><div className="mt-3 text-[13px] font-medium text-slate-600">{query?"Không tìm thấy kết quả":"Chưa có đơn nào hôm nay"}</div><p className="mt-1 text-[11px] text-slate-400">Khi bot gửi link, thông tin sẽ xuất hiện ở đây.</p></td></tr>}
          </tbody></table></div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400 md:px-7"><span>Đang hiển thị {filtered.length} trên {records.length} dòng link</span><button className="flex items-center gap-1.5 font-medium text-orange-600" onClick={refresh}>Cập nhật danh sách <RefreshCw size={13}/></button></div>
        </section>

          </details>
        </>}

        {page === "Bot Zalo" && <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-7">
          <div className="mb-5"><h2 className="text-[18px] font-semibold">{page === "Bot Zalo" ? "Cấu hình Bot Zalo" : "Thống kê chia hoa hồng"}</h2><p className="mt-1 text-[13px] text-slate-400">{page === "Bot Zalo" ? "Thông tin kết nối được lưu cục bộ trên máy đang chạy bot." : "Các khoản tiền chỉ tính sau khi bạn xác nhận đơn hợp lệ."}</p></div>
          <form onSubmit={saveConfig} className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <label className="field-wrap sm:col-span-2">AddLiveTag API Key <div className="mt-2 flex"><input className="field-input rounded-r-none" type={showKey?"text":"password"} value={key} onChange={e=>setKey(e.target.value)} placeholder={cfg.keyConfigured?"Đã lưu · để trống để giữ nguyên":"Nhập API Key"}/><button className="field-toggle" type="button" onClick={()=>setShowKey(!showKey)}>{showKey?"Ẩn":"Hiện"}</button></div></label>
            <label className="field-wrap">Affiliate ID (tuỳ chọn)<input key={cfg.affiliateId||"empty"} className="field-input mt-2" name="affiliateId" defaultValue={cfg.affiliateId||""} placeholder="ID tài khoản affiliate"/></label>
            <label className="flex items-center gap-3 self-end pb-3 text-sm"><input className="h-4 w-4 accent-orange-500" type="checkbox" name="groups" defaultChecked={cfg.replyInGroups!==false}/>Trả lời link trong nhóm</label>
            <div className="sm:col-span-2"><button disabled={busy} className="btn-orange" type="submit">Lưu cấu hình</button></div>
          </form>
        </section>}
        {page === "Bot Zalo" && <>
          <ReplyTemplateEditor platform="shopee" notify={notify}/>
          <ReplyTemplateEditor platform="tiktok" notify={notify}/>
        </>}
      </div>
    </main>
    {toast && <div className="toast fixed bottom-5 right-5 z-50 rounded-lg bg-slate-900 px-4 py-3 text-[13px] text-white shadow-xl">{toast}</div>}
  </div>;
}

function ReplyTemplateEditor({platform, notify}) {
  const isTikTok = platform === "tiktok";
  const name = isTikTok ? "TikTok Shop" : "Shopee";
  const endpoint = isTikTok ? "/api/reply-template/tiktok" : "/api/reply-template";
  const defaultTemplate = isTikTok ? DEFAULT_TIKTOK_REPLY_TEMPLATE : DEFAULT_REPLY_TEMPLATE;
  const fieldId = `reply-template-${platform}`;
  const [template, setTemplate] = useState(defaultTemplate);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Không tải được mẫu tin nhắn.");
        const data = await response.json();
        setTemplate(data.template);
        setReady(true);
      })
      .catch(error => { if (error.name !== "AbortError") setError(error.message); });
    return () => controller.abort();
  }, [endpoint]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Không lưu được mẫu.");
      notify("Đã lưu mẫu tin nhắn.");
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={save} className="mt-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <label htmlFor={fieldId} className="text-lg font-semibold">Mẫu trả lời link {name}</label>
    <p className="my-2 text-sm text-slate-500">Bot tự điền các biến {"{khach}, {san_pham}, {link}, {hoa_hong}"} khi gửi tin. Giữ {"{link}"} để chèn link affiliate.</p>
    <p className="mb-2 text-sm text-slate-500">{"{hoa_hong}"} hiển thị số tiền bằng 90% hoa hồng ước tính. Bot tự thêm dòng này nếu mẫu chưa có biến.</p>
    <div className="grid gap-4 lg:grid-cols-2">
      <textarea id={fieldId} className="field-input min-h-64 resize-y" rows={12} maxLength={2000}
        value={template} onChange={event => setTemplate(event.target.value)} disabled={!ready || saving} />
      <div className="min-w-0 rounded-lg bg-slate-50 p-4">
        <h3 className="mb-2 text-sm font-semibold">Xem trước</h3>
        <p className="whitespace-pre-wrap break-words text-sm">{renderReplyTemplate(template, {
          khach: "@Khách hàng", san_pham: `Sản phẩm ${name}`,
          link: isTikTok ? "https://www.tiktok.com/t/link-mau/" : "https://s.shopee.vn/link-mau",
          hoa_hong: formatEstimatedCommission(20_000),
        })}</p>
      </div>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button className="btn-orange" disabled={!ready || saving || !template.includes("{link}")}>Lưu mẫu</button>
      <button type="button" className="btn-outline" disabled={!ready || saving}
        onClick={() => setTemplate(defaultTemplate)}>Dùng mẫu mặc định</button>
    </div>
  </form>;
}

function WithdrawalTable({requests, busy, onPaid}) {
  return <section className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <h2 className="px-5 py-5 text-lg font-semibold">Yêu cầu rút tiền</h2>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] text-left">
        <thead><tr><Th>NGƯỜI DÙNG</Th><Th>SỐ TIỀN</Th><Th>TÀI KHOẢN NHẬN</Th><Th>NGÀY YÊU CẦU</Th><Th>TRẠNG THÁI</Th></tr></thead>
        <tbody>
          {requests.map(request => <tr key={request.id} className="border-t border-slate-100 text-sm">
            <td className="px-5 py-4 font-medium">{request.userName}</td>
            <td className="px-3 py-4 font-semibold">{money.format(request.amount)}</td>
            <td className="px-3 py-4">{request.bank.name} · {request.bank.number}<br/>{request.bank.holder}</td>
            <td className="px-3 py-4">{dateFmt.format(new Date(request.createdAt))}</td>
            <td className="px-3 py-4">{request.paidAt ? "Đã chuyển tiền" : request.cancelledAt ? "Đã hủy do hoa hồng thay đổi" : <>
              <div>Chờ chuyển tiền</div>
              <button className="action-link" disabled={busy} onClick={() => {
                if (window.confirm("Bạn đã chuyển tiền cho yêu cầu này?")) onPaid(request.id);
              }}>Ghi nhận đã chuyển</button>
            </>}</td>
          </tr>)}
          {!requests.length && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-500">Chưa có yêu cầu rút tiền.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

function PayoutTable({records}) {
  const payouts = [...records]
    .sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? ""));
  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <h2 className="px-5 py-5 text-lg font-semibold">Lịch sử rút tiền hoàn</h2>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[540px] text-left">
        <thead><tr><Th>NGƯỜI DÙNG</Th><Th>SỐ TIỀN ĐÃ RÚT</Th><Th>THỜI ĐIỂM GHI NHẬN</Th></tr></thead>
        <tbody>
          {payouts.map(record => <tr key={record.id} className="border-t border-slate-100 text-sm">
            <td className="px-5 py-4 font-medium">{record.userName || "Khách hàng"}</td>
            <td className="px-3 py-4 font-semibold text-emerald-700">{record.shareEstimate == null ? "—" : money.format(record.shareEstimate)}</td>
            <td className="px-3 py-4">{record.paidAt ? dateFmt.format(new Date(record.paidAt)) : "—"}</td>
          </tr>)}
          {!payouts.length && <tr><td colSpan={3} className="py-12 text-center text-sm text-slate-500">Chưa ghi nhận khoản rút tiền hoàn nào.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

function Stat({icon:Icon,color,label,value,hint}) { return <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><div className="flex items-center gap-2.5"><span className={`stat-icon stat-${color}`}><Icon size={17}/></span><span className="text-[10px] font-bold tracking-[.12em] text-slate-400">{label}</span></div><MoreHorizontal size={18} className="text-slate-400"/></div><div className="mt-4 text-[31px] font-bold leading-none tracking-tight">{value}</div><div className="mt-3 text-[11px] text-slate-400">{hint}</div></div>; }
function Th({children}) { return <th className="whitespace-nowrap bg-[#fafbfc] px-3 py-3 text-[10px] font-bold tracking-[.12em] text-slate-400 first:pl-5">{children}</th>; }
function Status({record}) { const paid=record.payoutStatus==="paid", confirmed=record.orderStatus==="confirmed"; return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold ${paid?"bg-emerald-50 text-emerald-700":confirmed?"bg-blue-50 text-blue-700":"bg-orange-50 text-orange-700"}`}>{paid?"Đã chia":confirmed?"Đã cộng số dư":record.orderStatus==="cancelled"?"Đã hủy / hoàn":record.orderStatus==="ordered"?"Đang đối soát":"Đã gửi link"}</span>; }
function botLabel(state) { return ({running:"Bot đang hoạt động",connecting:"Đang kết nối Zalo…",needs_config:"Cần cấu hình API Key",error:"Bot đang gặp lỗi",stopped:"Bot đang dừng"})[state]||"Bot đang dừng"; }

createRoot(document.getElementById("root")).render(<React.StrictMode><App/></React.StrictMode>);
