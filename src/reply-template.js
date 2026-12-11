export const DEFAULT_REPLY_TEMPLATE = `Dạ {khach}, mình gửi link mua nha! 🥰

✨ Sản phẩm: {san_pham}
👉 Link chuẩn: {link}
💸 Hoa hồng khoảng: {hoa_hong}

💡 Lưu ý nhỏ:
- Tuyệt đối không chốt trên LiveStream.
- Tránh click linh tinh sau khi bấm link.
- Nhớ xoá sp khỏi giỏ TRƯỚC KHI bấm link nhé ạ!
Khách yêu muốn #checkdon đã mua thì nhắn em, em sẽ gửi link liền nha!`;

export const DEFAULT_TIKTOK_REPLY_TEMPLATE = `Dạ {khach}, mình gửi link mua TikTok Shop nha! 🥰

✨ Sản phẩm: {san_pham}
👉 Link affiliate: {link}
💸 Bạn nhận 50% hoa hồng thực nhận sau khi đơn được quyết toán.
Nhắn /donhang để xem đơn đang đối soát hoặc /vitien để xem số dư.`;

export function renderReplyTemplate(template, fields) {
  return template.replace(/\{(khach|san_pham|link|hoa_hong)\}/g, (_, key) => fields[key]);
}
