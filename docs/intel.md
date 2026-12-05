# Tình báo (tin an ninh từ các nhóm của chủ tài khoản)

Mục `/intel` ("Tình báo") giữ tin an ninh mạng mà **máy tunelo của chính chủ** đọc được trong các nhóm chủ đã chọn,
đã lọc theo điều liên quan đến công việc. Riêng tư như số liệu thu nhập: chỉ chủ xem, không bao giờ có trên CV công
khai. Chỉ để xem: không tự chặn IP, không mở ticket, không gửi gì cho ai. Thiết kế và quyết định gốc nằm ở plan của
workspace `hoandat-app` (`plans/dattqh/261204-1129-threat-intel-from-telegram/`).

## Đường đi của một tin

1. Ứng dụng Chat: chủ bật "Nguồn tình báo" cho từng nhóm (chỉ nhóm đã bật mới được đọc).
2. Máy tunelo của chủ đọc tin mới, so với danh sách theo dõi nằm trên máy, hỏi Jev (không kèm tên miền, IP, thương
   hiệu, sản phẩm của chủ), phân loại và gộp trùng. Máy chạy AI, server không bao giờ chạy AI.
3. Tin đạt ngưỡng được máy gửi sang đây bằng tool MCP `add_intel_items`, với access token của IdP mang scope
   **`ht:intel`**. Scope này có khi chủ chạy `tunelo config hanhtrinh on` trên máy rồi `tunelo login`; mức `on` mang đủ `ht:read ht:write ht:money ht:intel`.
4. Web đọc, đánh dấu đã xem, xoá. Tin nóng hiện banner ở trang tổng quan và gửi một tin nhắn Telegram chung (xem dưới).

## Ngưỡng và bậc

Server tự quyết bậc, không tin máy:

| Điều kiện | Kết quả |
|---|---|
| điểm dưới 0,6 | không lưu, đếm vào `rejected` |
| loại `own` (liên quan tên của chủ), `sourced` (có nguồn gốc), điểm từ 0,9 | `hot` |
| còn lại, điểm từ 0,6 | `digest` (tóm tắt) |

Tin `unverified` (chưa kiểm chứng) không bao giờ `hot` (cả ràng buộc CHECK của database). Loại `trend` luôn là tóm tắt.

## Scope `ht:intel`

- Token chỉ có `ht:intel` (không `ht:read`, `ht:write`) chỉ thấy và gọi được `add_intel_items`; mọi tool và prompt
  khác trả JSON-RPC `-32001`.
- Token có `ht:read`/`ht:write` mà không có `ht:intel` gọi `add_intel_items` thì nhận lỗi tool `intel_scope_required`.
- Không có tool nào đọc tin ngược ra qua MCP: tin do người lạ viết, không được đi vào AI của chủ như chỉ dẫn. Trên
  web tin hiện dưới dạng chữ thường, không liên kết, kèm lời nhắc.
- Metadata `/.well-known/oauth-protected-resource/mcp` cố ý không quảng bá `ht:intel`, như `ht:money`.

## Dữ liệu

Bảng `intel_items` (cascade theo tài khoản). Văn bản được mã hoá như nhật ký (`TextCipher`, gắn bảng, cột, dòng);
phần còn lại là metadata (loại, bậc, bậc tin cậy, điểm 0–100, mã CVE, tên thực thể, tên miền liên kết, số nhóm,
thời điểm thấy đầu và cuối). `item_key` là mã tin do máy đặt: gửi lại cùng mã thì cập nhật dòng, không thêm. Giữ 30
ngày kể từ lần cuối có nhóm nhắc tới, tối đa 500 tin mỗi tài khoản (cũ nhất đi trước).

## API cho web (cần phiên đăng nhập)

| Route | Việc |
|---|---|
| `GET /api/intel?band=hot\|digest&category=own\|trend&unread=1` | `{items}`, nhắc gần nhất trước |
| `POST /api/intel/read` | đánh dấu mọi tin chưa xem là đã xem |
| `POST /api/intel/:id/read` | đã xem một tin |
| `DELETE /api/intel/:id` | xoá một tin |

Tin của tài khoản khác trả 404 như tin không có.

## Thông báo

- Banner `intel-hot` ở trang tổng quan khi còn tin nóng chưa xem. Đóng banner = đánh dấu mọi tin nóng đã xem (không
  lưu "đã đóng"), nên tin nóng kế tiếp hiện lại.
- Telegram (bot nhắc nhở sẵn có, [`reminders.md`](reminders.md)): một tin nhắn chung "có tin an ninh cần xem" kèm nút
  mở `/intel`, **không bao giờ** nội dung, tên, khách hàng hay chỉ dấu. Mỗi tin nóng chỉ báo một lần (`notified_at`).
