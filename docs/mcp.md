# MCP cho AI của chính người dùng

Mỗi người nối Claude Code (hay client MCP khác) của họ vào kho sự nghiệp của mình bằng **token cá nhân**, hoặc nối
AI Agent của Tunelo bằng **access token của IdP** (auth-next, xem [dưới](#access-token-của-idp-ai-agent-của-tunelo)):
AI đọc, ghi hộ thông tin công việc, thu nhập, kỹ năng, nhật ký, đúng với quyền người đó có trên web, không hơn.

Mã nguồn: [`apps/server/src/mcp/`](../apps/server/src/mcp). Trang web: `/connect-ai` ("Nối AI").

## Nối trong một lệnh

Trên trang "Nối AI": đặt tên token (ví dụ tên máy), chọn quyền, bấm tạo. Token chỉ hiện **một lần**, kèm lệnh chép
sẵn:

```bash
claude mcp add --transport http hanhtrinh https://hanhtrinh.hoandat.com/mcp --header "Authorization: Bearer ht_…"
```

Rồi trong Claude Code cứ kể: "năm 2025 net 600 triệu", "so sánh 2024 với 2025", "đây là CV cũ của tôi, ghi vào giúp".

## Token cá nhân

| | |
|---|---|
| Dạng | `ht_` + 43 ký tự base64url (256 bit ngẫu nhiên) |
| Lưu | bảng `personal_tokens`: sha256 của token, 4 ký tự cuối, tên, quyền, `created_at`, `last_used_at`, `revoked_at`; không bao giờ lưu hay log token |
| Quyền | `read` (chỉ đọc) hoặc `read_write` (đọc và ghi) |
| Giới hạn | tối đa 20 token còn hiệu lực mỗi tài khoản (409 `too-many-tokens`); `last_used_at` cập nhật tối đa mỗi phút một lần |
| Thu hồi | có hiệu lực ngay, không mở lại được; tài khoản bị xoá thì token đi theo (cascade) |

API cho trang web (cần phiên đăng nhập, cùng origin, `Cache-Control: no-store`):

| Route | Việc |
|---|---|
| `GET /api/tokens` | `{items}`: token còn hiệu lực, mới nhất trước (`id`, `name`, `scope`, `last4`, `createdAt`, `lastUsedAt`) |
| `POST /api/tokens` | `{name (1–60 ký tự), scope}` → 201 `{token, info}`; `token` chỉ có trong câu trả lời này |
| `DELETE /api/tokens/:id` | 204; token không có, đã thu hồi hay của người khác → 404 |

Tối đa 30 lần tạo/thu hồi mỗi phút mỗi tài khoản (429 `too-many-writes`).

## Endpoint `/mcp`

| | |
|---|---|
| Giao thức | Streamable HTTP, **không trạng thái**: mỗi `POST /mcp` một thông điệp JSON-RPC 2.0, trả JSON; không SSE, không phiên (`GET`, `DELETE` → 405) |
| Phương thức | `initialize`, `ping`, `tools/list`, `tools/call`, `prompts/list`, `prompts/get`; notification (không `id`) → 202 |
| Xác thực | chỉ header `Authorization: Bearer …`: token cá nhân `ht_…`, hoặc access token của IdP khi đăng nhập đã bật; cookie phiên và kiểm `Origin` của web không áp dụng |
| Giới hạn | 60 request mỗi phút mỗi token cá nhân hay mỗi tài khoản IdP; body tối đa 64 KB |

| Trường hợp | Trả lời |
|---|---|
| Không có token | 401, `WWW-Authenticate: Bearer realm="hanhtrinh"`; khi đăng nhập đã bật thêm `scope="ht:read ht:write", resource_metadata="…/.well-known/oauth-protected-resource/mcp"` |
| Token sai dạng, không có, đã thu hồi; access token IdP sai (audience, issuer, loại, chữ ký, hết hạn, thiếu `sub`) | 401, challenge như trên kèm `error="invalid_token"` |
| Access token IdP không có `ht:read` hay `ht:write` | 403, `error="insufficient_scope"` |
| Không đọc được khoá của IdP | 503 `auth-unavailable`, `Retry-After: 5` |
| Quá 60 request một phút | 429 `rate-limited`, `Retry-After: 60` |
| Body không phải JSON | 400, JSON-RPC `-32700` (quá 64 KB: 413) |
| Lô (mảng) hay không phải JSON-RPC 2.0 | 400, JSON-RPC `-32600` |
| Phương thức không có | JSON-RPC `-32601` |
| Tool / prompt không có, tham số prompt sai | JSON-RPC `-32602` |
| Token `read` (hay access token chỉ `ht:read`) gọi tool ghi | JSON-RPC `-32001`, message bắt đầu `insufficient_scope:`; không ghi gì |
| Access token IdP của tài khoản chưa từng đăng nhập web gọi `prompts/get` | JSON-RPC `-32002`, message bắt đầu `hanhtrinh_account_required:` |

Tool chạy lỗi (tham số sai, không tìm thấy, vượt giới hạn) trả kết quả tool `isError: true` với
`{error: {code, message}}`, `code` là `invalid_arguments`, `not_found`, `position_not_found`, `too_many_records`,
`slug_taken`, `slug_reserved`, `invalid_input`, `hanhtrinh_account_required` hoặc `internal`, để model đọc và sửa.

## Access token của IdP (AI Agent của Tunelo)

AI Agent của Tunelo gọi `/mcp` bằng access token do auth-next cấp cho client `tunelo-agent` (cùng device login với
tunnel, Chat MCP, Localman MCP, kb MCP); trong tunelo nhóm tool này tên `hanhtrinh`. Chỉ chạy khi đăng nhập đã bật
(`AUTH_CLIENT_SECRET`); khi tắt, `/mcp` chỉ nhận token cá nhân như trước và không có metadata.

| | |
|---|---|
| Tài nguyên (`aud` của token) | `${PUBLIC_URL}/mcp`, production `https://hanhtrinh.hoandat.com/mcp` |
| Metadata (RFC 9728) | `GET /.well-known/oauth-protected-resource/mcp` (và `/.well-known/oauth-protected-resource`), công khai, CORS `*`: `resource`, `authorization_servers` (= `AUTH_ISSUER`), `scopes_supported`, `bearer_methods_supported: ["header"]` |
| Máy chủ uỷ quyền | `AUTH_ISSUER` (auth-next) |
| Scope | `ht:read` = quyền `read`; `ht:write` (có hay không kèm `ht:read`) = quyền `read_write` |

Token phải là JWT ES256 `typ: at+jwt`, chữ ký khớp JWKS của IdP (lấy qua discovery, cùng bộ khoá với thông báo xoá
tài khoản), `iss` = `AUTH_ISSUER`, `aud` chứa tài nguyên, chưa hết hạn, có `sub`. Bearer bắt đầu bằng `ht_` luôn đi
đường token cá nhân; mọi bearer khác được thử như access token của IdP.

`sub` của token là tài khoản Hành Trình mà phiên web của cùng tài khoản IdP dùng (bảng `accounts`, cột `sub`). Tài
khoản IdP chưa từng đăng nhập web (hay đã xoá): `initialize`, `ping`, `tools/list`, `prompts/list` vẫn trả lời, còn
`tools/call` trả kết quả tool lỗi `hanhtrinh_account_required` (đăng nhập web một lần rồi thử lại); MCP không bao giờ
tự tạo tài khoản.

Không cần biến env mới: tài nguyên suy từ `PUBLIC_URL`, issuer từ `AUTH_ISSUER`. Máy đã `tunelo login` trước khi
auth-next có tài nguyên này phải `tunelo login` lại để token mang `ht:*`.

## Tool

Mọi tool gọi đúng repository của API web (`apps/server/src/career/`, lọc theo tài khoản của token) với cùng schema zod
(`career/schemas.ts`, `career/goals-schemas.ts`); tiến độ mục tiêu do server tính từ dữ liệu đã ghi: AI ghi được đúng thứ form web ghi được, không hơn; không tool nào xoá dữ liệu. Số tiền là số
nguyên VND ("600 triệu" = `600000000`); `estimated: true` đánh dấu số hoặc ngày chỉ nhớ đại khái; ngày dạng
`YYYY-MM-DD`. Mô tả từng tool (đọc được qua `tools/list`) có ví dụ cho AI.

| Tool | Quyền | Đầu vào | Trả về |
|---|---|---|---|
| `get_profile_summary` | `read` | không | `profile`, `positions[]` (kèm `achievements`, `id`), `incomeSeries[]` (thực tế + mục tiêu), `salarySteps[]`, `skills[]`, `counts` (công việc, kỹ năng, chứng chỉ, nhật ký) |
| `compare_income_years` | `read` | `yearA`, `yearB` | `yearA`, `yearB` (hoặc `null`), `changes` (mỗi khoản cả hai năm có: `from`, `to`, `difference`, `percent`), `missingYears` |
| `search_history` | `read` | `query` (1–200), `limit?` (1–50, mặc định 20) | `{query, total, results[]}`: công việc, dự án/thành tích, nhật ký chứa mọi từ của `query` (không phân biệt hoa thường, bỏ dấu), mới nhất trước |
| `upsert_position` | `read_write` | `id?` + trường công việc | thêm (cần `company`, `title`, `startDate`) hoặc sửa theo `id`; `{position, action}` |
| `add_achievement` | `read_write` | `positionId`, `kind` (`project`/`achievement`), `title`, `description?`, `achievedOn?` | `{achievement}` |
| `set_income_year` | `read_write` | `year` + khoản `grossActual`, `grossTarget`, `netActual`, `netTarget`, `bonusActual`, `bonusTarget`, `sideActual`, `sideTarget`, `estimated` | `{incomeYear}`; khoản không gửi giữ nguyên, `null` xoá |
| `add_salary_change` | `read_write` | `effectiveOn`, `monthlySalary`, `reason` (`joined`/`raise`/`promotion`/`other`), `note?`, `positionId?`, `estimated?` | `{salaryChange}` |
| `upsert_skill` | `read_write` | `id?`, `name`, `level` (1–5), `startedYear?` | sửa theo `id`, không có `id` thì sửa kỹ năng cùng tên (không phân biệt hoa thường) hoặc thêm; `{skill, action}` |
| `add_certification` | `read_write` | `name`, `issuer?`, `issuedOn?` | `{certification}` |
| `add_journal_entry` | `read_write` | `happenedOn`, `content`, `tags?` | `{journalEntry}` |
| `update_profile` | `read_write` | `displayName`, `headline`, `bio`, `slug`, `cvPublic`, `showBio`, `showPositions`, `showAchievements`, `showSkills`, `showCertifications`, `showArt`, `cvTheme` (`paper`/`ink`), `cvIndexable` (đều tuỳ chọn) | `{profile}` |
| `get_plan_progress` | `read` | không | kế hoạch năm nay (giờ Việt Nam): `today`, `year`, `thisYear[]` (mục tiêu kèm `progress` 0–1, `achieved`, mốc), `upcoming[]` (mốc chưa xong đến hạn trong 30 ngày), `goalCount`, `achievedCount` |
| `upsert_goal` | `read_write` | `id?`, `horizon` (1/3/5), `targetYear`, `title`, `kind` + tiêu chí của loại (`income`: `incomeField` `net`/`gross`, `incomeThreshold`; `position`: `positionTitle`; `skill`: `skillName`, `skillLevel`; `other`: không), `description?`, `milestones?` (≤ 20, mỗi mốc `title`, `dueOn`) | thêm hoặc sửa theo `id`, rồi thêm các mốc; `{goal, action}` |
| `set_milestone_status` | `read_write` | `milestoneId`, `status` (`todo`/`done`/`dropped`) | `{milestone}` |
| `request_artwork` | `read_write` | `kind` (`image`/`clip`) + `positionId` (ảnh của một công việc) hoặc `year` (ảnh hay clip recap của một năm) | `{job, note}`: job `pending`, vẽ sau trên PC ([`art-queue.md`](art-queue.md)). Lỗi `portrait_required`, `quota_exceeded` (20 ảnh mỗi tháng, 1 clip mỗi năm, kèm ngày có lượt mới), `already_queued`, `clip_needs_image`, `not_found` |
| `get_assessment_context` | `read` | `include_income?` | ngữ cảnh cho bản đánh giá năng lực, không số tiền trừ khi `include_income: true` ([`assessments.md`](assessments.md)) |
| `save_assessment` | `read_write` | `model`, `role`, `summary`, `domains`, `points`, `trends` (mỗi xu hướng ≥ 1 nguồn kèm ngày), `recommendations` | `{id, createdAt, recommendations, url}`; lỗi `unknown_evidence` khi dẫn id không phải của người đó |
| `get_public_cv_link` | `read` | không | `enabled`, `url` (`/@slug`), `printUrl` (`/@slug?print=1`, mở rồi in ra PDF), `sections` (mục nào đang bật), `theme`, `indexable` |
| `get_artwork_status` | `read` | không | `portrait` (`present`, `keep`), `hasReference`, `quota`, 20 job gần nhất (`status`: `pending`/`working`/`done`/`failed`) |

Annotation: tool đọc `readOnlyHint: true`; `set_income_year`, `upsert_skill`, `update_profile`, `set_milestone_status` `idempotentHint: true`;
không tool nào `destructiveHint`.

Prompt: `danh-gia-nang-luc` (tiếng Việt) và `skill-review` (tiếng Anh), tham số `focus` tuỳ chọn: dẫn AI qua bản đánh giá năng lực ([`assessments.md`](assessments.md)).

## Ví dụ

```bash
TOKEN=ht_…
curl -s https://hanhtrinh.hoandat.com/mcp -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"set_income_year","arguments":{"year":2025,"netActual":600000000}}}'

curl -s https://hanhtrinh.hoandat.com/mcp -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"compare_income_years","arguments":{"yearA":2024,"yearB":2025}}}'
```

## Hạ tầng

nginx chuyển `/mcp` và hai đường metadata `/.well-known/oauth-protected-resource[/mcp]` vào server
([`infra/nginx/hanhtrinh.hoandat.com.conf`](../infra/nginx/hanhtrinh.hoandat.com.conf)); ở máy dev Vite proxy chúng
như `/api`. Không cần biến env mới.
