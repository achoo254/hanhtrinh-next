# hanhtrinh-next

**Hành Trình** (`hanhtrinh.hoandat.com`): kho trí nhớ sự nghiệp của bạn. Mỗi người lưu hành trình làm việc, thu
nhập từng năm, kỹ năng, roadmap và kế hoạch các năm tới ở một chỗ chỉ mình mình xem; AI của chính người dùng (Claude
Code qua MCP) ghi giúp và tư vấn. Đăng nhập bằng tài khoản hoandat.com; app nằm trong nhóm `tools` của hệ sinh thái
`*-next`.

Trạng thái: **khung đã đăng nhập** (phase 1). Trang chủ chào người dùng theo tên; dữ liệu sự nghiệp, mã hoá thu nhập,
MCP, ảnh AI, CV công khai và nhắc Telegram đến ở các phase sau (plan ở workspace `hoandat-app`,
`plans/dattqh/261128-2047-hanh-trinh-career-app/`).

## Cấu trúc

| Thư mục | Vai trò |
|---|---|
| `apps/web` (`@hanhtrinh/web`) | React 19 + Vite: trang chủ (khách: giới thiệu + thẻ đăng nhập; đã đăng nhập: "Chào <tên>"), `/login`, quyền riêng tư, điều khoản, 404. Khung chung `@achoo254/app-shell` (header, menu tài khoản, footer có đổi ngôn ngữ vi/en và sáng/tối, cookie chung `hd_lang`/`hd_theme`); màu riêng ở `src/styles/tokens.css`, font Be Vietnam Pro tự host |
| `apps/server` (`@hanhtrinh/server`) | Express 5: đăng nhập BFF với auth-next (client `hanhtrinh-web`, Code + PKCE, `client_secret_basic`, scope `openid profile email`; tên, ảnh, email lấy từ userinfo mỗi lần đăng nhập), phiên `__Host-hanhtrinh_session` (token opaque, chỉ lưu sha256), `GET /api/me`, `POST /auth/logout`, `POST /api/idp/account-deleted`, `/healthz`. Migration chạy khi server mở Postgres |
| `packages/db` (`@hanhtrinh/db`) | Schema Drizzle (`accounts`, `sessions`), migration, xoá dữ liệu theo tài khoản, dọn phiên hết hạn |
| `infra/` | nginx, systemd (server, timer backup DB), `activate-incoming.sh`, `setup-deploy-user.sh`, `deploy.sh`, `pack-release.sh`, `backup-hanhtrinh-db.sh` |

Mọi bảng thêm sau tham chiếu `accounts` với `ON DELETE CASCADE`: khi IdP báo xoá tài khoản
(`POST /api/idp/account-deleted`, SET ký ES256, auth-next ADR 0018), server xoá dòng `accounts` và mọi thứ của tài
khoản đi theo trong cùng transaction.

## Chạy ở máy dev

Cần Node ≥ 22.12 và pnpm 11.9 (`packageManager`).

```bash
pnpm install
pnpm dev          # server 127.0.0.1:5336 + web http://localhost:5337 (Vite proxy /api, /auth)
```

Không có `DATABASE_URL` thì server dùng PGlite ở `.data/pglite`. Đăng nhập cần `AUTH_CLIENT_SECRET` của client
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
