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
| Lưu | bảng `personal_tokens`: sha256 của token, 4 ký tự cuối, tên, quyền, `can_read_money`, `expires_at`, `created_at`, `last_used_at`, `revoked_at`; không bao giờ lưu hay log token |
| Quyền | `read` (chỉ đọc) hoặc `read_write` (đọc và ghi), cộng thêm [quyền tiền](#quyền-tiền) khi tick "Cho xem và sửa số tiền" (mặc định tắt) |
| Hạn | 30, 90 (mặc định) hoặc 365 ngày, hoặc không hết hạn; quá hạn thì `/mcp` trả 401 như token không có, và token không còn trong danh sách. Token tạo trước khi có hạn không hết hạn và không có quyền tiền |
| Giới hạn | tối đa 20 token còn hiệu lực mỗi tài khoản (409 `too-many-tokens`); `last_used_at` cập nhật tối đa mỗi phút một lần |
| Thu hồi | có hiệu lực ngay, không mở lại được; tài khoản bị xoá thì token đi theo (cascade) |

API cho trang web (cần phiên đăng nhập, cùng origin, `Cache-Control: no-store`):

| Route | Việc |
|---|---|
| `GET /api/tokens` | `{items}`: token còn hiệu lực, mới nhất trước (`id`, `name`, `scope`, `money`, `last4`, `createdAt`, `lastUsedAt`, `expiresAt`) |
| `POST /api/tokens` | `{name (1–60 ký tự), scope, money? (mặc định false), lifetimeDays? (30, 90 mặc định, 365 hoặc null = không hết hạn)}` → 201 `{token, info}`; `token` chỉ có trong câu trả lời này |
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
`goal_achieved`, `goal_not_due`, `already_accepted`,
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
| Scope | `ht:read` = quyền `read`; `ht:write` (có hay không kèm `ht:read`) = quyền `read_write`; `ht:money` thêm [quyền tiền](#quyền-tiền) (Tunelo xin cùng `ht:read ht:write` khi chủ máy chạy `tunelo config hanhtrinh on`); scope `ht:*` khác bị bỏ qua |

Token phải là JWT ES256 `typ: at+jwt`, chữ ký khớp JWKS của IdP (lấy qua discovery, cùng bộ khoá với thông báo xoá
tài khoản), `iss` = `AUTH_ISSUER`, `aud` chứa tài nguyên, chưa hết hạn, có `sub`. Bearer bắt đầu bằng `ht_` luôn đi
đường token cá nhân; mọi bearer khác được thử như access token của IdP.

`sub` của token là tài khoản Hành Trình mà phiên web của cùng tài khoản IdP dùng (bảng `accounts`, cột `sub`). Tài
khoản IdP chưa từng đăng nhập web (hay đã xoá): `initialize`, `ping`, `tools/list`, `prompts/list` vẫn trả lời, còn
`tools/call` trả kết quả tool lỗi `hanhtrinh_account_required` (đăng nhập web một lần rồi thử lại); MCP không bao giờ
tự tạo tài khoản.

Không cần biến env mới: tài nguyên suy từ `PUBLIC_URL`, issuer từ `AUTH_ISSUER`. Máy đã `tunelo login` trước khi
auth-next có tài nguyên này phải `tunelo login` lại để token mang `ht:*`.

## Quyền tiền

Số tiền (thu nhập từng năm, lương, ngưỡng của mục tiêu thu nhập) qua MCP cần quyền tiền, ngoài `read` hay `read_write`:
token cá nhân có tick "Cho xem và sửa số tiền", hoặc access token IdP mang `ht:money` (`apps/server/src/mcp/money-access.ts`).
Thiếu quyền thì:

- tool lỗi `money_scope_required` (message nói cách bật): `get_profile_summary` và `get_assessment_context` với `include_income: true`,
  `compare_income_years`, `list_records` loại `income_years` và `salary_changes`, `set_income_year`, `add_salary_change`,
  `update_salary_change`, `delete_salary_change`, `delete_income_year`, `upsert_goal` khi đặt `kind: "income"`, `incomeField` hay `incomeThreshold`;
- `get_plan_progress`, `list_records` loại `goals`, `get_assessment_context`, `upsert_goal`, `carry_over_goal` trả mục tiêu thu nhập
  không có `incomeThreshold` và `progress` (tiến độ là thu nhập chia ngưỡng nên cũng lộ thu nhập), kèm `amountsHidden: true`;
  `achieved` và `canCarryOver` cố ý giữ (chỉ nói đã đạt hay chưa, không lộ số);
- `upsert_goal` đổi `kind` của mục tiêu thu nhập, và `delete_goal` của mục tiêu thu nhập, cũng lỗi `money_scope_required` (cả hai xoá ngưỡng tiền).

Số tiền người dùng tự gõ vào chữ (tiêu đề, mô tả, nhật ký) không bị lọc; mô tả `upsert_goal` dặn AI để số tiền trong
`incomeThreshold`, không ghi vào tiêu đề. Metadata `/.well-known/oauth-protected-resource/mcp` cố ý không quảng bá `ht:money`:
client MCP chung không xin được nó, chỉ Tunelo xin khi chủ máy bật.

## Tool

Mọi tool gọi đúng repository của API web (`apps/server/src/career/`, lọc theo tài khoản của token) với cùng schema zod
(`career/schemas.ts`, `career/goals-schemas.ts`); tiến độ mục tiêu do server tính từ dữ liệu đã ghi: AI ghi, sửa, xoá được đúng thứ web
làm được (MCP là lối nhập chính, xem [Web và MCP](#web-và-mcp)). Số tiền là số
nguyên VND ("600 triệu" = `600000000`); `estimated: true` đánh dấu số hoặc ngày chỉ nhớ đại khái; ngày dạng
`YYYY-MM-DD`. Mô tả từng tool (đọc được qua `tools/list`) có ví dụ cho AI.

| Tool | Quyền | Đầu vào | Trả về |
|---|---|---|---|
| `get_profile_summary` | `read` | `include_income?` (mặc định `false`) | `profile` (kèm `headlineTranslations`, `bioTranslations`: `{en?, zh-CN?}` hoặc `null`), `positions[]` (kèm `industry`, `achievements`, `id`, `translations`; mỗi dự án/thành tích cũng kèm `translations`), `incomeSeries[]`, `salarySteps[]`, `skills[]` (kèm `translations`), `counts` (công việc, kỹ năng, chứng chỉ, nhật ký). Mặc định không có số tiền: `incomeSeries[]` chỉ có `year`, `estimated`; `salarySteps[]` chỉ có `id`, `effectiveOn`, `reason`, `positionId`, `estimated`; kèm `amountsHidden: true`. `include_income: true` (chỉ khi người dùng hỏi về thu nhập) thêm thực tế + mục tiêu từng năm, lương tháng từng bước và `currency` |
| `compare_income_years` | `read` | `yearA`, `yearB` | `yearA`, `yearB` (hoặc `null`), `changes` (mỗi khoản cả hai năm có: `from`, `to`, `difference`, `percent`), `missingYears` |
| `search_history` | `read` | `query` (1–200), `limit?` (1–50, mặc định 20) | `{query, total, results[]}`: công việc, dự án/thành tích, nhật ký chứa mọi từ của `query` (không phân biệt hoa thường, bỏ dấu), mới nhất trước |
| `list_records` | `read` | `kind` (`certifications`/`journal`/`salary_changes`/`income_years`/`goals`), `limit?` (1–200, mặc định 50), `offset?` | `{kind, total, offset, items}`: bản ghi đầy đủ kèm `id` (chứng chỉ kèm `translations`; mục tiêu mọi năm kèm tiến độ, mốc, lịch sử dời). Nhật ký không giải mã được có `content: null`, `unreadable: true`; ghi chú mốc lương không giải mã được có `note: null`, `noteUnreadable: true` |
| `upsert_position` | `read_write` | `id?` + trường công việc (`company`, `title`, `startDate`, `endDate?`, `industry?` ngành ≤ 80 ký tự, `description?`, `leaveReason?`, `estimated?`, `translations?` cho `title`/`description`, `cvShown?`, `cvText?` (bản nháp CV, [`public-cv.md`](public-cv.md))) | thêm (cần `company`, `title`, `startDate`) hoặc sửa theo `id`; `{position, action}`. `industry` và `description` làm bối cảnh cho ảnh AI của công việc ([`art-queue.md`](art-queue.md)) |
| `add_achievement` | `read_write` | `positionId`, `kind` (`project`/`achievement`), `title`, `description?`, `achievedOn?`, `translations?` (`title`/`description`), `cvShown?`, `cvText?` | `{achievement}` |
| `update_achievement` | `read_write` | `id`, `positionId?` (chuyển sang công việc khác), `kind?`, `title?`, `description?`, `achievedOn?`, `translations?`, `cvShown?`, `cvText?` | `{achievement}`; web chưa chuyển được, MCP chuyển được |
| `set_income_year` | `read_write` | `year` + khoản `grossActual`, `grossTarget`, `netActual`, `netTarget`, `bonusActual`, `bonusTarget`, `sideActual`, `sideTarget`, `estimated` | `{incomeYear}`; khoản không gửi giữ nguyên, `null` xoá |
| `add_salary_change` | `read_write` | `effectiveOn`, `monthlySalary`, `reason` (`joined`/`raise`/`promotion`/`other`), `note?`, `positionId?`, `estimated?` | `{salaryChange}` |
| `update_salary_change` | `read_write` | `id` + trường bất kỳ của mốc lương (`positionId: null` bỏ liên kết) | `{salaryChange}`; `positionId` không phải của mình → `position_not_found` |
| `upsert_skill` | `read_write` | `id?`, `name`, `level` (1–5; bắt buộc khi thêm mới), `startedYear?`, `translations?` (`name`) | sửa theo `id`, không có `id` thì sửa kỹ năng cùng tên gốc (không phân biệt hoa thường; bản dịch không tham gia việc khớp tên) hoặc thêm; `{skill, action}` |
| `add_certification` | `read_write` | `name`, `issuer?`, `issuedOn?`, `translations?` (`name`/`issuer`) | `{certification}` |
| `update_certification` | `read_write` | `id`, `name?`, `issuer?`, `issuedOn?`, `translations?` | `{certification}` |
| `add_journal_entry` | `read_write` | `happenedOn`, `content`, `tags?`, `showOnTimeline?` (mặc định `true`; `false` cho ghi chú tham khảo, chỉ nằm trong Nhật ký) | `{journalEntry}` |
| `update_journal_entry` | `read_write` | `id`, `happenedOn?`, `content?`, `tags?` (thay cả danh sách), `showOnTimeline?` | `{journalEntry}` |
| `list_work_items` | `read` | `status?` (mảng `doing`/`paused`/`done`; mặc định `doing` và `paused`) | `{status, total, items}`: việc đang làm, đang làm trước rồi tạm dừng rồi đã xong (mới nhất trước), mỗi việc kèm `id`, `title`, `note`, `project`, `status`, `positionId`, `startedOn`, `dueOn`, `focusOn`, `blocker`, `doneOn`, `achievementId`; việc không giải mã được có `title`/`note` null, `unreadable: true` |
| `add_work_item` | `read_write` | `title`, `note?`, `project?`, `status?` (mặc định `doing`), `positionId?`, `startedOn?`, `dueOn?`, `focusOn?` (hôm nay = tập trung hôm nay), `blocker?`, `doneOn?` | `{workItem}` |
| `update_work_item` | `read_write` | `id`, các trường như `add_work_item` (`null` xoá trường tuỳ chọn; `blocker: null` là hết kẹt) | `{workItem}`; chuyển sang `done` mà không có `doneOn` thì lấy hôm nay (giờ Việt Nam), rời `done` thì `doneOn` về null |
| `promote_work_item` | `read_write` | `id`, `kind` (`project`/`achievement`) | `{workItem, achievement}`: tạo dự án hoặc thành tích trong công việc của việc đó, ngày là `doneOn`, chỉ chép tên việc (ghi chú giữ riêng tư); việc chưa xong, không gắn công việc hay đã chuyển rồi trả lỗi `work-item-not-done`, `work-item-no-position`, `work-item-promoted` |
| `delete_work_item` | `read_write` | `id` | `{deleted: id}`; dự án hay thành tích đã tạo từ việc đó vẫn giữ |
| `list_work_time` | `read` | `from?` (YYYY-MM-DD) | `{total, minutes, entries}`: thời gian một năm gần nhất, mới trước, mỗi mục `id`, `workItemId`, `spentOn`, `minutes` |
| `log_work_time` | `read_write` | `workItemId`, `spentOn`, `minutes` (1–1440) | `{entry}`; chỉ ghi thời gian người dùng nói hoặc độ dài phiên làm việc AI tham gia, không đoán |
| `delete_work_time` | `read_write` | `id` | `{deleted: id}` |
| `list_follow_ups` | `read` | `open?` (mặc định `true`: chỉ đang mở) | `{total, items}`: đang mở trước, hạn gần trước; mỗi mục `id`, `kind`, `title`, `note`, `workItemId`, `happenedOn`, `dueOn`, `doneOn` |
| `add_follow_up` | `read_write` | `kind` (`decision`/`meeting`/`task`), `title`, `happenedOn`, `note?`, `workItemId?`, `dueOn?`, `doneOn?` | `{followUp}` |
| `update_follow_up` | `read_write` | `id`, các trường như `add_follow_up` (`doneOn` là đã xử lý, `null` mở lại) | `{followUp}` |
| `delete_follow_up` | `read_write` | `id` | `{deleted: id}` |
| `get_work_sync_settings` | `read` | (không có) | `{settings, defaults, limits, skipFolders}`: cách script tự ghi giờ từ Claude Code đang tính (xem mục dưới) |
| `set_work_sync_settings` | `read_write` | `idleGapMinutes?`, `settledAfterMinutes?`, `scanDays?`, `minLogMinutes?` (số nguyên trong `limits`; `null` về mặc định), `skipFolders?` (cả danh sách mới; `null` hay `[]` làm trống) | `{settings, defaults, limits, skipFolders}` |
| `update_profile` | `read_write` | `displayName`, `headline`, `bio`, `headlineTranslations`, `bioTranslations`, `slug`, `cvPublic` (chỉ nhận `false`: AI tắt được CV, không bật hay duyệt được), `showBio`, `showPositions`, `showAchievements`, `showSkills`, `showCertifications`, `showArt`, `cvTheme` (`paper`/`ink`), `cvIndexable` (đều tuỳ chọn). `headlineTranslations`/`bioTranslations`: object chỉ khoá `en`, `zh-CN` (bản dịch cho CV công khai, [`public-cv.md`](public-cv.md)); chuỗi thì đặt, `null` xoá một ngôn ngữ, ngôn ngữ không nêu giữ nguyên, `null` cả object xoá hết; khoá khác bị từ chối | `{profile}` |
| `get_plan_progress` | `read` | không | kế hoạch (giờ Việt Nam, như `GET /api/plan`): `today`, `year`, `thisYear[]` (mục tiêu năm nay kèm `progress` 0–1, `achieved`, mốc), `nextYears[]` (mục tiêu các năm sau, năm gần trước, kèm tiến độ và mốc), `upcoming[]` (mốc chưa xong của mọi mục tiêu đến hạn trong 30 ngày), `goalCount`, `achievedCount` |
| `upsert_goal` | `read_write` | `id?`, `horizon` (1/3/5), `targetYear`, `title`, `kind` + tiêu chí của loại (`income`: `incomeField` `net`/`gross`, `incomeThreshold`; `position`: `positionTitle`; `skill`: `skillName`, `skillLevel`; `other`: không), `description?`, `milestones?` (≤ 20, mỗi mốc `title`, `dueOn`) | thêm hoặc sửa theo `id`, rồi thêm các mốc; `{goal, action}` |
| `upsert_milestone` | `read_write` | thêm: `goalId`, `title`, `dueOn`, `status?`, `note?`; sửa: `id` + trường bất kỳ (không `goalId`) | `{milestone, action}` |
| `set_milestone_status` | `read_write` | `milestoneId`, `status` (`todo`/`done`/`dropped`) | `{milestone}` |
| `carry_over_goal` | `read_write` | `id`, `reason` | `{goal}` dời sang năm sau, lý do vào lịch sử; lỗi `goal_achieved`, `goal_not_due` |
| `request_artwork` | `read_write` | `kind` (`image`/`clip`) + `positionId` (ảnh của một công việc) hoặc `year` (ảnh hay clip recap của một năm); tuỳ chọn `scene` (chỉ ảnh, nên có): câu tả bối cảnh và hành động bằng tiếng Anh cụ thể, 10–400 ký tự, AI viết từ ngành và mô tả công việc; server bỏ số, URL, email, tên công ty như với mô tả. Không có thì cảnh lấy từ ngành và mô tả, thường mờ nhạt hơn | `{job, note}`: job `pending` (kèm `engine`), server tự chọn engine theo tài khoản: `pc` (vẽ sau trên PC) cho tài khoản trong `ART_PC_ACCOUNT_IDS`, `openai`/`gemini` (worker của server vẽ bằng khoá của người dùng) cho tài khoản khác ([`art-queue.md`](art-queue.md)). Lỗi `portrait_required`, `ai_key_required` (chưa có khoá: thêm ở trang Hồ sơ hoặc tự tải ảnh lên), `clip_pc_only`, `quota_exceeded` (chỉ PC: 20 ảnh mỗi tháng, 1 clip mỗi năm, kèm ngày có lượt mới), `rate_limited` (khoá riêng: 30 ảnh mỗi giờ), `already_queued`, `clip_needs_image`, `not_found`; `scene` kèm clip bị từ chối |
| `get_assessment_context` | `read` | `include_income?` | ngữ cảnh cho bản đánh giá năng lực (kỹ năng kèm `translations`), không số tiền trừ khi `include_income: true` ([`assessments.md`](assessments.md)) |
| `save_assessment` | `read_write` | `model`, `role`, `summary`, `domains`, `points`, `trends` (mỗi xu hướng ≥ 1 nguồn kèm ngày), `recommendations` | `{id, createdAt, recommendations, url}`; lỗi `unknown_evidence` khi dẫn id không phải của người đó |
| `get_public_cv_link` | `read` | không | `enabled` (người khác mở được), `approved` (đã duyệt cho địa chỉ này), `url` (`/@slug`), `printUrl` (`/@slug?print=1`, mở rồi in ra PDF), `sections` (mục nào đang bật), `theme`, `indexable` |
| `get_artwork_status` | `read` | không | `engine` (`pc`/`openai`/`gemini`/`none`), `hasKey`, `provider`, `last4` (không bao giờ có khoá), `portrait` (`present`, `keep`), `hasReference`, `quota` (PC), 20 job gần nhất (`engine`, `status`: `pending`/`working`/`done`/`failed`, `error` khi `failed`: `ai-key-rejected`, `ai-quota`, `ai-refused`, …) |
| `set_portrait_keep` | `read_write` | `keep` | `{keep}`: giữ ảnh chân dung sau khi vẽ hay để server xoá |
| `list_assessments` | `read` | không | `{items}`: các bản đánh giá, mới nhất trước (như `GET /api/assessments`) |
| `get_assessment` | `read` | `id` | `{assessment}` đủ điểm, xu hướng, đề xuất |
| `list_recommendations` | `read` | `status?` (`new`/`accepted`/`dismissed`/`done`) | `{items}` kèm `id` |
| `accept_recommendation` | `read_write` | `id` | `{recommendation, goal}`: thành mục tiêu như nút trên web; lỗi `already_accepted` |
| `dismiss_recommendation` | `read_write` | `id`, `reason` (bắt buộc, ≤ 500) | `{recommendation}` |
| `set_recommendation_status` | `read_write` | `id`, `status` (`done`/`new`) | `{recommendation}`; `new` = mở lại, xoá lý do bỏ qua |
| `get_reminders` | `read` | không | `{items}`: nhắc nhở đang hiện thành banner (`quarter-review`, `new-year`, `telegram-lost`) |
| `dismiss_reminder` | `read_write` | `id` (vd `2026-Q4`) | `{dismissed}`: đóng banner như nút trên web |
| `delete_position`, `delete_achievement`, `delete_salary_change`, `delete_skill`, `delete_certification`, `delete_journal_entry`, `delete_goal`, `delete_milestone` | `read_write` | `id` | `{deleted: id}`; xoá công việc thì dự án, thành tích của nó đi theo (mốc lương giữ, mất liên kết); xoá mục tiêu thì mốc và lịch sử dời đi theo |
| `delete_income_year` | `read_write` | `year` | `{deleted: year}`: xoá mọi khoản của năm (xoá một khoản: `set_income_year` với `null`) |
| `delete_portrait` | `read_write` | không | `{deleted: "portrait"}`: xoá ảnh chân dung và ảnh tham chiếu nhân vật; ảnh đã vẽ giữ |
| `delete_ai_key` | `read_write` | không | `{deleted: "ai_key"\|"nothing"}`: xoá khoá OpenAI/Gemini của người dùng; ảnh đã vẽ giữ, ảnh đang chờ hỏng (`ai-key-missing`) |

`translations` của công việc, dự án/thành tích, chứng chỉ và kỹ năng (bản dịch cho CV công khai, [`public-cv.md`](public-cv.md)):
`{"en"?: {field?}, "zh-CN"?: {field?}}`, field là `title`/`description` (công việc, dự án/thành tích) hoặc
`name`/`issuer` (chứng chỉ) hoặc `name` (kỹ năng). Chuỗi thì đặt, `null` hay `""` xoá field đó, field hay ngôn ngữ không nêu thì giữ; `null`
cho một ngôn ngữ xoá ngôn ngữ đó, `null` cho cả object xoá hết. Khoá hay field khác bị từ chối (`invalid_arguments`).
Ví dụ: `update_certification` `{"id":"…","translations":{"en":{"name":"JLPT N2"},"zh-CN":{"name":"日语能力考试 N2"}}}`.

Annotation: tool đọc `readOnlyHint: true`; tool đặt giá trị (`set_*`, `update_*`, `upsert_skill`, `dismiss_*`) `idempotentHint: true`;
chỉ các tool xoá (`delete_*`) có `destructiveHint: true` (kèm `idempotentHint`). Mô tả mỗi tool xoá nói rõ xoá vĩnh viễn, không
hoàn tác, AI phải nêu thứ sẽ xoá và hỏi người dùng trước; `instructions` của server nhắc điều đó và hỏi trước khi ghi đè.

### Web và MCP

MCP làm được mọi việc web làm với dữ liệu sự nghiệp (thêm, sửa, xoá từng loại bản ghi, mục tiêu và mốc, đề xuất từ
đánh giá, nhắc nhở, ảnh chân dung), và hơn ở vài chỗ (chuyển dự án sang công việc khác; `save_assessment` chỉ có qua
MCP). Cố ý **không** có qua MCP:

| Việc | Vì sao |
|---|---|
| Tạo, thu hồi token cá nhân (`/api/tokens`) | Một token không được tự sinh hay thu hồi token: lộ một token không được thành quyền lâu dài |
| Xoá tài khoản | Do IdP (auth-next) quyết; Hành Trình chỉ nhận thông báo xoá |
| Tải ảnh chân dung (`PUT /api/art/portrait`) hay ảnh tự chọn cho công việc, năm (`POST /api/art/uploads`) lên | Ảnh tới 8 MB, quá trần body 64 KB của `/mcp`; client AI hiếm khi giữ ảnh của người dùng dưới dạng byte |
| Nhập khoá AI để vẽ ảnh (`PUT /api/art/ai-key`) | Khoá gõ vào hội thoại sẽ đi qua dịch vụ AI và nằm trong lịch sử chat; như token cá nhân, khoá chỉ nhập trên web. MCP chỉ xem có khoá chưa và xoá được (`delete_ai_key`) |
| Liên kết, gỡ Telegram | Liên kết là một chạm trong Telegram bằng mã dùng một lần; mã không nên đi qua AI của bên thứ ba |

Giới hạn: mỗi lần gọi tool tính vào trần 60 request một phút mỗi token (chặt hơn trần 120 lần ghi một phút mỗi tài
khoản của web); trần số bản ghi (500 mỗi loại, nhật ký 5000) do cùng repository kiểm.

Prompt: `danh-gia-nang-luc` (tiếng Việt) và `skill-review` (tiếng Anh), tham số `focus` tuỳ chọn: dẫn AI qua bản đánh giá năng lực ([`assessments.md`](assessments.md)).

## Tự ghi thời gian và tập trung hôm nay từ Claude Code

`scripts/claude-work-sync.ts` (Node 24 chạy thẳng file TS, không cần cài gì) đọc transcript Claude Code trong `~/.claude/projects` của mấy ngày gần nhất. Phiên nào đã gọi `add_work_item`, `update_work_item` hay `promote_work_item` thì:

- thời gian hoạt động của phiên (bỏ các quãng nghỉ dài, tính theo ngày giờ Việt Nam) được ghi bằng `log_work_time`, mỗi ngày chia đều cho các việc phiên đã đụng tới trong ngày đó (ngày phiên không đụng việc nào thì tính cho các việc của ngày gần nhất trước đó). Chỉ ghi khi phiên đã im một lúc hoặc đã sang ngày khác: còn phiên chưa im đủ lâu thì lần chạy đó chờ tới lúc phiên im đủ rồi chạy lại (lần chạy sau, như hook của lượt kế tiếp, nhận việc chờ và lần trước thoát trong nửa phút; ai đang chờ ghi ở `~/.config/hanhtrinh/claude-work-sync.waiter`), nên lượt cuối của phiên cũng được ghi mà không cần lượt nào khác kết thúc; phần đã ghi lưu ở `~/.config/hanhtrinh/claude-work-sync.json` (kèm mã các dòng thời gian đã ghi), chạy lại chỉ ghi phần mới; phần chia cho một việc giảm đi (phiên đụng thêm việc khác sau lần ghi) thì script xoá các dòng nó đã ghi cho việc đó và ghi lại đúng số mới, còn phần ghi từ trước khi có mã dòng thì để nguyên;
- việc đang làm hay tạm dừng mà phiên hôm nay đã đụng tới được đặt `focusOn` là hôm nay.

Bốn con số và danh sách thư mục không tính là cài đặt của tài khoản, sửa ở thẻ "Tự ghi giờ từ Claude Code" trên trang Nối AI (`GET`/`PUT /api/work-sync-settings`) hay bằng `set_work_sync_settings`; mọi máy dùng chung, script đọc lại bằng `get_work_sync_settings` mỗi lần chạy. Chỉ phần người dùng đổi được lưu (cột `profiles.work_sync`), phần còn lại theo mặc định:

| Cài đặt | Mặc định | Khoảng | Nghĩa |
|---|---|---|---|
| `idleGapMinutes` | 10 | 1–120 | Quãng nghỉ giữa hai sự kiện dài hơn thì không tính |
| `settledAfterMinutes` | 20 | 5–240 | Phiên im chừng này (hoặc đã sang ngày khác) mới ghi giờ |
| `scanDays` | 3 | 1–30 | Chỉ đọc transcript sửa trong chừng này ngày; giờ chưa ghi của phiên cũ hơn bị bỏ |
| `minLogMinutes` | 5 | 1–60 | Phần thời gian nhỏ hơn chờ tới khi đủ |
| `skipFolders` | trống | tối đa 20 đoạn, mỗi đoạn 200 ký tự | Phiên chạy trong thư mục có chứa một đoạn thì không tính |

Endpoint và token lấy từ `HANHTRINH_MCP_URL` + `HANHTRINH_MCP_TOKEN`, nếu không có thì từ server `hanhtrinh` trong `~/.claude.json`. Phiên chạy trong thư mục có chứa một đoạn của `skipFolders` (cài đặt tài khoản) hay của `HANHTRINH_SYNC_SKIP_CWD` (biến trên từng máy, phân cách bằng dấu phẩy) không bao giờ được tính; cả hai cùng có hiệu lực. Chạy tay: `node scripts/claude-work-sync.ts --dry-run`. Chạy tự động: gắn vào hook `Stop` của Claude Code, cho chạy nền để không làm chậm lượt. Trên macOS/Linux dùng `nohup … &` trong lệnh hook; trên Windows cho hook gọi một tệp Node nhỏ chạy `spawn(process.execPath, [script], { detached: true, stdio: ['ignore', log, log] }).unref()` rồi thoát. Đường dẫn Windows được so với `skipFolders` sau khi đổi `\` thành `/`, nên `/hoandat-app` khớp cả `D:\…\hoandat-app`.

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
