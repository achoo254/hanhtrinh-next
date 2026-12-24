# Nhắc nhở: Telegram và banner

Không gửi email. Người dùng tuỳ chọn liên kết Telegram với bot riêng của app; ai không liên kết thì thấy banner trong
app vào cùng các kỳ.

## Kỳ nhắc (giờ Việt Nam)

| Kỳ | Ngày, giờ gửi | Id | Banner hiện |
|---|---|---|---|
| Xem lại roadmap quý | Ngày cuối quý (31/3, 30/6, 30/9, 31/12), từ 20:00 | `YYYY-Qn` | 14 ngày kể từ ngày đó |
| Chốt năm cũ, đặt mục tiêu năm mới | 2/1, từ 20:00 | `YYYY-new-year` | 30 ngày kể từ ngày đó |

Server xét mỗi 10 phút (`apps/server/src/reminders/reminder-job.ts`). Mỗi kỳ, mỗi tài khoản chỉ gửi một lần (bảng
`reminder_sends`); gửi lỗi vì lý do khác thì trả lại kỳ để lần sau thử lại. Lỡ cả buổi tối của ngày đó (server tắt) thì
không gửi bù. Tin nhắn không bao giờ có số tiền: nhắc quý kèm số mốc còn `todo` hạn tới hết quý (cả mốc quá hạn), có
nút mở roadmap và dòng gợi ý chạy lại prompt `danh-gia-nang-luc` ([`assessments.md`](assessments.md)); nhắc đầu năm có nút mở trang thu nhập.

## Liên kết

1. Trang Hồ sơ → "Nhắc nhở Telegram" → "Liên kết Telegram": `POST /api/telegram/link` trả `{url, expiresAt}`, với
   `url` = `https://t.me/<bot>?start=<mã>`. Mã dùng một lần, hết hạn sau 10 phút, chỉ lưu sha256; tạo mã mới thì mã cũ
   hết dùng.
2. Người dùng bấm Start trong Telegram: webhook nhận `/start <mã>` ở chat riêng, lưu `chat_id` cho tài khoản, trả lời
   "Đã liên kết". Một chat chỉ thuộc một tài khoản.
3. Gỡ: nút trên web (`DELETE /api/telegram/link`) hoặc gõ `/stop` cho bot.
4. Bot bị chặn (Telegram trả 403 khi gửi nhắc): liên kết tự gỡ, hiện banner `telegram-lost` gợi ý liên kết lại.

Bot chỉ trả lời chat riêng; tin trong nhóm bị bỏ qua.

| Route (cần phiên) | Việc |
|---|---|
| `GET /api/telegram` | `{enabled, botUsername, linked, linkedAt, lost}`; `enabled` false khi server chưa có bot |
| `POST /api/telegram/link` | 201 `{url, expiresAt}`; 503 `telegram-disabled` khi chưa có bot |
| `DELETE /api/telegram/link` | 204 |
| `GET /api/banners` | `{items: [{id, kind, year, quarter}]}`; `kind` là `quarter-review`, `new-year` hoặc `telegram-lost` |
| `POST /api/banners/:id/dismiss` | 204, đóng hẳn banner đó; id lạ trả 404 |

`POST /api/telegram/webhook` không cần phiên: kiểm header `X-Telegram-Bot-Api-Secret-Token` (sai trả 401).

## Cài bot

Chủ sở hữu tạo bot bằng BotFather, rồi đặt vào `/etc/hanhtrinh/production.env` (bản gốc trên ổ mã hoá
`/Volumes/ENV-PROD/hanhtrinh-next/`):

```
TELEGRAM_BOT_TOKEN=<token BotFather đưa>
TELEGRAM_BOT_USERNAME=<tên bot, không có @>
TELEGRAM_WEBHOOK_SECRET=<32–256 ký tự [A-Za-z0-9_-]>
```

Ba biến đi cùng nhau: thiếu một thì server không khởi động. Không đặt thì chỉ có banner. Sau khi restart, đặt webhook
một lần:

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d url=https://hanhtrinh.hoandat.com/api/telegram/webhook \
  -d secret_token="$TELEGRAM_WEBHOOK_SECRET" -d 'allowed_updates=["message"]'
```

## Lệnh dev: gửi thử một kỳ cho một tài khoản

Chạy trên server, bằng env production, `remind.mjs` nằm cạnh `server.mjs` trong bản build của `apps/server`:

```bash
sudo -u hanhtrinh bash -c 'set -a; . /etc/hanhtrinh/production.env; set +a; cd /var/www/hanhtrinh/app && \
  /opt/node22/bin/node apps/server/dist/remind.mjs --account <uuid> --period 2026-Q4'
```

Chạy lại cùng kỳ thì in `sent 0`: cùng bảng `reminder_sends` với server.
