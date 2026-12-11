export const DEFAULT_REPLY_TEMPLATE = `Dạ {khach}, mình gửi link mua nha! 🥰

✨ Sản phẩm: {san_pham}
👉 Link chuẩn: {link}
💸 Hoa hồng ước tính: {hoa_hong}

💡 Lưu ý nhỏ:
- Tuyệt đối không chốt trên LiveStream.
- Tránh click linh tinh sau khi bấm link.
- Nhớ xoá sp khỏi giỏ TRƯỚC KHI bấm link nhé ạ!
Khách yêu muốn #checkdon đã mua thì nhắn em, em sẽ gửi link liền nha!`;

export const DEFAULT_TIKTOK_REPLY_TEMPLATE = `Dạ {khach}, mình gửi link mua TikTok Shop nha! 🥰

✨ Sản phẩm: {san_pham}
👉 Link affiliate: {link}
💸 Hoa hồng ước tính: {hoa_hong}
Nhắn /donhang để xem đơn đang đối soát hoặc /vitien để xem số dư.`;

export function renderReplyTemplate(template, fields) {
  const source = template.includes("{hoa_hong}") ? template : `${template}\n💸 Hoa hồng ước tính: {hoa_hong}`;
  return source.replace(/\{(khach|san_pham|link|hoa_hong)\}/g, (_, key) => fields[key]);
}

export function formatEstimatedCommission(amount, currency = "VND") {
  if (amount == null || amount === "" || !/^[A-Z]{3}$/.test(currency)) return "chưa có dữ liệu";
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) return "chưa có dữ liệu";
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency }).format(value * 0.9);
}
