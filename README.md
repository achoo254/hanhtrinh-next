# hanhtrinh-next

**Hành Trình** (`hanhtrinh.hoandat.com`): kho trí nhớ sự nghiệp của bạn. Mỗi người lưu hành trình làm việc, thu
nhập từng năm, kỹ năng, roadmap và kế hoạch các năm tới ở một chỗ chỉ mình mình xem; AI của chính người dùng (Claude
Code qua MCP) ghi giúp và tư vấn. Đăng nhập bằng tài khoản hoandat.com; app nằm trong nhóm `tools` của hệ sinh thái
`*-next`.

Trạng thái: **ảnh AI qua agent PC** (phase 6). Đã đăng nhập thì trang chủ là bảng tổng quan (biểu đồ thu nhập net
thực tế so với mục tiêu, bậc lương tháng, thẻ năm nay), kế hoạch năm nay và timeline hành trình theo năm; mỗi nhóm dữ
liệu có trang thêm, sửa, xoá. AI của người dùng nối qua MCP bằng token cá nhân (trang "Nối AI") hoặc, với AI Agent của Tunelo, bằng access token của IdP. Timeline có ảnh màu
nước vẽ từ ảnh chân dung (tải ở trang Hồ sơ) trên GPU của PC chủ app; chưa có ảnh thì hiện ảnh mặc định. CV công khai `/@slug`
(mặc định tắt, chỉ hiện bản chủ CV đã duyệt ở `/cv-review`) in ra PDF được. Nhắc nhở cuối quý và đầu năm qua bot Telegram (liên kết ở trang Hồ sơ) hoặc banner ở
trang tổng quan, không bao giờ kèm số tiền ([docs/reminders.md](docs/reminders.md)); plan ở workspace `hoandat-app`,
`plans/dattqh/261128-2047-hanh-trinh-career-app/`.

## Cấu trúc

| Thư mục | Vai trò |
|---|---|
| `apps/web` (`@hanhtrinh/web`) | React 19 + Vite: trang chủ (khách: giới thiệu + thẻ đăng nhập; đã đăng nhập: tổng quan + timeline, hoặc hai lối bắt đầu khi kho còn trống), `/work` (tổng quan công việc: dự án đang phụ trách, việc đang triển khai, tập trung hôm nay, việc chậm hoặc bị kẹt, thời gian theo vai trò và dự án trong 7/30/90 ngày, việc cần theo dõi; nút xuất báo cáo HTML tự đủ, không script, màu hệ thống), `/work/items` (danh sách việc: dự án, hạn chót, tập trung hôm nay, blocker; một bấm để xong, tạm dừng, làm tiếp; ghi thời gian; việc đã xong có gắn công việc thì lưu thành dự án hay thành tích được), `/work/follow-ups` (cần theo dõi: quyết định, cuộc họp, đầu việc cần theo dõi tiếp; một bấm để xử lý hay mở lại), `/positions` (công việc + dự án, thành tích), `/income`, `/salary`, `/skills`, `/certifications`, `/journal`, `/profile` (hồ sơ, cài đặt CV công khai, nhắc nhở Telegram, ảnh chân dung), `/@slug` (CV công khai), `/connect-ai` (token cá nhân cho MCP: tạo, hiện một lần kèm lệnh `claude mcp add`, thu hồi), `/assessment` (Năng lực: bản đánh giá do AI của người dùng ghi qua MCP, radar các mảng, điểm mạnh và lỗ hổng, đề xuất biến thành mục tiêu, xu hướng kèm nguồn; [docs/assessments.md](docs/assessments.md)), `/login`, quyền riêng tư, điều khoản, 404. Trang tổng quan hiện banner nhắc nhở đến kỳ ([docs/reminders.md](docs/reminders.md)) và thẻ việc đang làm. Số tiền mặc định làm mờ (cả với trình đọc màn hình: "đã ẩn"), nút hiện chỉ nhớ trong phiên (`sessionStorage`); số tiền viết trong nhật ký và ghi chú mốc lương cũng bị che (`src/money-text.ts`, không nhận số viết bằng chữ); ô tiền nhận "35tr", "1,2 tỷ", "500k" (`src/money.ts`); khoản server không giải mã được hiện "không đọc được". Khung chung `@achoo254/app-shell` (header, menu tài khoản, footer có đổi ngôn ngữ vi/en và sáng/tối, cookie chung `hd_lang`/`hd_theme`); màu riêng ở `src/styles/tokens.css`, font Be Vietnam Pro tự host |
| `apps/server` (`@hanhtrinh/server`) | Express 5: đăng nhập BFF với auth-next (client `hanhtrinh-web`, Code + PKCE, `client_secret_basic`, scope `openid profile email`; tên, ảnh, email lấy từ userinfo mỗi lần đăng nhập), phiên `__Host-hanhtrinh_session` (token opaque, chỉ lưu sha256), `GET /api/me`, `POST /auth/logout`, `POST /api/idp/account-deleted`, `/healthz`. Migration chạy khi server mở Postgres |
| `apps/server/src/career` | API sự nghiệp (xem dưới): schema zod dùng chung (`schemas.ts`, cho cả MCP), repository lọc theo tài khoản (route không gọi drizzle), tổng hợp cho dashboard |
| `apps/server/src/art` | Ảnh và clip AI ([`docs/art-queue.md`](docs/art-queue.md)): ảnh chân dung, hàng đợi job (`FOR UPDATE SKIP LOCKED`, hạn thuê 15 phút, thử tối đa 3 lần), hạn mức 20 ảnh mỗi tháng và 1 clip mỗi năm, API cho agent PC (`/api/agent/*`, token `AGENT_TOKEN`, URL ký sẵn cho ảnh đầu vào), file riêng tư dưới `ART_DIR`, dọn file mồ côi mỗi giờ |
| `apps/server/src/public` | CV công khai ([`docs/public-cv.md`](docs/public-cv.md)): `GET /api/public/:slug` qua hàm danh sách trắng (chỉ hồ sơ, công việc, thành tích, kỹ năng, chứng chỉ, ảnh đã vẽ; không bao giờ thu nhập, lương, roadmap, nhật ký), ảnh công khai, và `/@slug` là `index.html` có chèn title, mô tả, ảnh xem trước, `robots` |
| `apps/server/src/mcp` | Token cá nhân (`/api/tokens`) và MCP server `POST /mcp` cho AI của chính người dùng (token cá nhân `ht_…` hoặc access token của IdP cho AI Agent của Tunelo, metadata `/.well-known/oauth-protected-resource/mcp`): xem [`docs/mcp.md`](docs/mcp.md) |
| `apps/pc-agent` (`@hanhtrinh/pc-agent`) | Agent trên PC có GPU: kéo job ảnh, clip AI từ `/api/agent`, vẽ bằng ComfyUI cục bộ, tải kết quả lên; `/health` ở `127.0.0.1:8190` cho tray; đóng gói thành một `.exe` (Node SEA). Xem [`apps/pc-agent/README.md`](apps/pc-agent/README.md) |
| `packages/db` (`@hanhtrinh/db`) | Schema Drizzle (`accounts`, `sessions`, `profiles`, `positions`, `position_achievements`, `income_years`, `salary_changes`, `skills`, `certifications`, `journal_entries`, `work_items`, `work_time_entries`, `work_follow_ups`, `personal_tokens`), migration, xoá dữ liệu theo tài khoản, dọn phiên hết hạn |
| `packages/crypto` (`@hanhtrinh/crypto`) | Mã hoá số tiền, khoá AI và chữ riêng tư (`MoneyCipher`, `SecretCipher`, `TextCipher`, lõi chung `sealed-box.ts`): AES-256-GCM, keyring `MONEY_KEYS` (xoay được), khoá con HKDF theo tài khoản, associated data gắn tài khoản + bảng + cột (+ dòng, trừ khoá AI) |
| `infra/` | nginx, systemd (server, timer backup DB), `activate-incoming.sh`, `setup-deploy-user.sh`, `deploy.sh`, `pack-release.sh`, `backup-hanhtrinh-db.sh` |

Mọi bảng tham chiếu `accounts` với `ON DELETE CASCADE` (`schema-cascade.test.ts` bắt bảng nào thiếu): khi IdP báo xoá tài khoản
(`POST /api/idp/account-deleted`, SET ký ES256, auth-next ADR 0018), server xoá dòng `accounts` và mọi thứ của tài
khoản đi theo trong cùng transaction.

## API sự nghiệp

Mọi route cần phiên đăng nhập, trả `Cache-Control: no-store`, nhận JSON. Id của người khác trả 404 y như id không có.
Số tiền là số nguyên VND (≥ 0), gửi và nhận dạng số; trong database chỉ có ciphertext `v2.kid.iv.tag.ciphertext`
(phiên bản định dạng đứng đầu; bản rõ luôn 16 chữ số đệm 0 nên độ dài ciphertext không lộ số chữ số). Số tiền không
giải mã được (hỏng, khoá đã bỏ) trả `null` và mục đó có `unreadable: true` (chỉ có mặt khi đúng); log ghi bảng, cột,
dòng, `kid`, không ghi giá trị; `/api/summary` bỏ qua số đó. Ngày nằm trong 1900-01-01..2100-12-31.

| Route | Việc |
|---|---|
| `GET`, `PUT /api/profile` | Hồ sơ; tạo lần đầu với slug từ tên (bỏ dấu, thêm hậu tố nếu trùng). `PUT` đổi trường được gửi; slug `[a-z0-9-]` 3–30 ký tự, tên dành riêng → 400 `slug-reserved`, trùng → 409 `slug-taken` |
| `/api/positions` (+ `/:id`) | Công việc, kèm `achievements`; `GET`, `POST`, `PATCH`, `DELETE` |
| `/api/positions/:id/achievements` (+ `/:achievementId`) | Dự án, thành tích của một công việc |
| `GET /api/income-years`, `GET`, `PUT`, `DELETE /api/income-years/:year` | Thu nhập năm (gross, net, thưởng, phụ; thực tế và mục tiêu). `PUT` tạo hoặc sửa: trường bỏ trống giữ nguyên, `null` xoá |
| `/api/salary-changes`, `/api/skills`, `/api/certifications`, `/api/journal` (+ `/:id`) | Mốc lương tháng, kỹ năng (mức 1–5), chứng chỉ, nhật ký |
| `/api/work-items` (+ `/:id`) | Việc đang làm: tên việc, ghi chú, dự án, blocker (bốn chữ này mã hoá như nhật ký), `status` `doing`/`paused`/`done`, công việc, ngày bắt đầu, hạn chót (`dueOn`), ngày chọn tập trung (`focusOn`, là hôm nay thì thuộc "tập trung hôm nay"), ngày xong (chuyển sang `done` mà không gửi thì lấy hôm nay giờ Việt Nam; rời `done` thì về null). Danh sách: đang làm, tạm dừng, đã xong. Tối đa 5000 việc |
| `/api/work-time` (+ `/:id`) | Thời gian đã dành cho một việc trong một ngày: `workItemId`, `spentOn`, `minutes` (1–1440). Danh sách chỉ gồm một năm gần nhất. Xoá việc thì xoá luôn thời gian của nó. Việc của tài khoản khác hay không còn: 404 `work-item-not-found`. Tối đa 20000 mục |
| `/api/work-follow-ups` (+ `/:id`) | Việc cần theo dõi: `kind` `decision`/`meeting`/`task`, nội dung và ghi chú (mã hoá), `workItemId` tuỳ chọn, `happenedOn`, `dueOn`, `doneOn` (có là đã xử lý). Danh sách: đang mở trước (hạn gần trước). Xoá việc thì mục cần theo dõi giữ lại, chỉ bỏ liên kết. Tối đa 5000 |
| `GET`, `PUT /api/work-sync-settings` | Cách script tự ghi giờ từ Claude Code tính thời gian (`idleGapMinutes`, `settledAfterMinutes`, `scanDays`, `minLogMinutes`, `skipFolders`): trả `{settings, defaults, limits, skipFolders}`; `PUT` đặt giá trị gửi, `null` về mặc định, `skipFolders` thay cả danh sách. Sửa ở trang Nối AI ([docs/mcp.md](docs/mcp.md)) |
| `POST /api/work-items/:id/promote` | `{kind}`: việc đã xong có gắn công việc thành dự án hay thành tích của công việc đó, ngày là ngày xong, chỉ chép tên việc; mỗi việc một lần. 409 `work-item-not-done`, `work-item-no-position`, `work-item-promoted` |
| `GET /api/summary` | Chuỗi thu nhập theo năm (thực tế và mục tiêu), các mốc lương, số kỹ năng |

Cờ `estimated` (ước lượng) có ở công việc, thu nhập năm và mốc lương. Lỗi: 400 `invalid-input` (kèm `field`) hoặc
`invalid-json`, 401 `sign-in-required`, 403 `forbidden-origin`, 404 `not-found` / `position-not-found`, 409
`too-many-records` (kèm `limit`: tối đa 500 bản ghi mỗi loại mỗi tài khoản, nhật ký 5000), 413, 429 `too-many-writes`
(quá 120 lần ghi `POST`/`PUT`/`PATCH`/`DELETE` mỗi phút mỗi tài khoản). Database cũng tự kiểm (CHECK ngày kết thúc ≥
bắt đầu, mức kỹ năng 1–5, `kind`/`reason` hợp lệ; khoá ngoại ghép `(account_id, position_id)` nên không bản ghi nào trỏ
được tới công việc của tài khoản khác); vi phạm trả 400/404 thay vì 500.

## CV công khai

`/@slug` là trang CV ai có link cũng xem được, kể cả chưa đăng nhập; SPA đọc `GET /api/public/:slug` (404 khi trang tắt
hay slug không có, hai trường hợp trả giống nhau). Trang chỉ hiện **bản chủ CV đã duyệt** ở `/cv-review` (xem trước,
kết quả kiểm tra, từ cấm; chi tiết ở [`docs/public-cv.md`](docs/public-cv.md)); chưa duyệt thì không bật được (409
`cv-not-approved`) và trang trả 404. Chủ trang cài ở `/profile#public-cv`: bật hoặc tắt trang, chọn từng
mục (giới thiệu, hành trình, thành tích, kỹ năng, chứng chỉ, ảnh AI), theme `paper` (sáng ấm) hoặc `ink` (tối), cho máy
tìm kiếm thấy hay không; cả phần cài đặt lưu bằng một `PUT /api/profile`. Thu nhập, lương, roadmap và nhật ký không bao
giờ có trên trang. Nút "Tải PDF" (hoặc mở `/@slug?print=1`) gọi `window.print()`: bản in một cột, chữ thật, đen trên
trắng, khổ A4, không ảnh, có mã QR dẫn về trang. Màu hai theme và màu in ở `src/styles/tokens.css` (khối 4, 5), độ
tương phản kiểm bằng `apps/web/cv-theme-contrast.test.ts`.

## Chạy ở máy dev

Cần Node ≥ 22.12 và pnpm 11.9 (`packageManager`).

```bash
pnpm install
pnpm dev          # server 127.0.0.1:5336 + web http://localhost:5337 (Vite proxy /api, /auth)
```

Không có `DATABASE_URL` thì server dùng PGlite ở `.data/pglite`. Không đặt `MONEY_KEYS` thì khoá chỉ sống tới khi
server tắt: số tiền, nhật ký và ghi chú lương ghi lúc đó không đọc lại được sau khi khởi động lại. Đăng nhập cần `AUTH_CLIENT_SECRET` của client
`hanhtrinh-web` (xem `.env.example`); không có thì app chạy ở chế độ chưa đăng nhập được.

## Cổng kiểm

```bash
pnpm lint         # eslint + check:brand (không ghi cứng tên app) + check:tokens (màu sáng/tối, tương phản WCAG)
pnpm typecheck
pnpm test         # vitest (PGlite, jsdom), --maxWorkers=2
pnpm build        # web (Vite), bundle server (esbuild)
pnpm brand:gen    # sinh icon PNG, favicon, manifest từ brand/icon.svg và brand/icon-maskable.svg (cần Google Chrome)
```

Đổi phiên bản `@achoo254/app-shell` có thể đổi script theme inline: `apps/web/theme-bootstrap.test.ts` sẽ đỏ và in
hash mới để thay trong `script-src` của `infra/nginx/hanhtrinh.hoandat.com.conf`.

## Triển khai

Xem [`docs/deployment-guide.md`](docs/deployment-guide.md).

## Giấy phép

Mã nguồn: MIT ([`LICENSE`](LICENSE)). Biểu tượng hiện tại (`brand/icon*.svg`) là bản tạm, sẽ thay bằng logo vẽ bằng
AI của hệ sinh thái.
