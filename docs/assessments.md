# Đánh giá năng lực và đề xuất phát triển

AI của chính người dùng (Claude Code qua MCP) đọc hành trình, tự tìm xu hướng mới trên web rồi ghi vào app một bản đánh
giá có cấu trúc. App **không tự gọi LLM**: nó lưu, hiển thị ở trang "Năng lực" (`/assessment`) và biến đề xuất thành
mục tiêu. Bản đánh giá riêng tư như roadmap, không bao giờ lên CV công khai (`public-cv.test.ts` kiểm).

## Chạy

Trong Claude Code đã nối MCP (`docs/mcp.md`), gõ prompt `danh-gia-nang-luc` (tiếng Việt) hoặc `skill-review` (tiếng
Anh), có thể kèm `focus` (ví dụ "lên Staff"). Prompt dẫn AI:

1. gọi `get_assessment_context`;
2. tìm xu hướng bằng web search, mỗi xu hướng có nguồn kèm ngày;
3. đánh giá từng mảng mức 1–5, dẫn id bản ghi làm bằng chứng, không tâng bốc;
4. so với lần trước, tôn trọng đề xuất đã bị bỏ qua kèm lý do;
5. đưa 3–7 đề xuất có ưu tiên;
6. gọi `save_assessment`, rồi tóm tắt.

Lời nhắc cuối quý trên Telegram (`docs/reminders.md`) có dòng gợi ý chạy lại prompt.

## Dữ liệu

- `assessments`: `model`, `role`, `summary`, và ba cột JSON chỉ ghi qua schema zod (`apps/server/src/assessments/assessment-schemas.ts`):
  `domains` (`name`, `level` 1–5, `judgement`, `evidence[]` `{type: position|achievement|skill|certification, id}`),
  `points` (`type` `strength`/`gap`, `text`, `domain?`, `evidence?`), `trends` (`name`, `relevance` `high`/`medium`/`low`,
  `note`, `sources[]` ≥ 1 `{url, title, publishedOn}`). Các phần này không đổi sau khi lưu nên để JSON thay vì bảng riêng.
- `recommendations`: `kind` (`learn`/`change`/`try`), `title`, `reason`, `priority` 1–3, `resources[]` `{title, url}`,
  `goalSuggestion?` `{targetYear, skillName?, skillLevel?, milestones[]}`, `status` (`new`/`accepted`/`dismissed`/`done`),
  `dismissReason`, `goalId`.

Lưu bị từ chối khi xu hướng thiếu nguồn, hoặc bằng chứng trỏ tới bản ghi không phải của người đó (`unknown-evidence`).
Mỗi tài khoản giữ tối đa 200 bản đánh giá.

## MCP

| | Tên | Scope | Việc |
|---|---|---|---|
| Tool | `get_assessment_context` | `read` | Hồ sơ, công việc kèm thành tích và id, kỹ năng, chứng chỉ, mục tiêu kèm tiến độ, bản đánh giá gần nhất, lịch sử mức các mảng, đề xuất cũ kèm trạng thái và lý do bỏ qua. Không số tiền (bỏ cả ngưỡng của mục tiêu thu nhập); `include_income: true` thì thêm thu nhập từng năm |
| Tool | `save_assessment` | `read_write` | Lưu bản đánh giá như trên; trả `id`, số đề xuất, link trang |
| Tool | `list_assessments`, `get_assessment`, `list_recommendations` | `read` | Như `GET /api/assessments`, `/api/assessments/:id`, `/api/recommendations` dưới |
| Tool | `accept_recommendation`, `dismiss_recommendation` (`reason` bắt buộc), `set_recommendation_status` (`done`/`new`) | `read_write` | Như các nút trên trang Năng lực (các route `POST /api/recommendations/:id/*` dưới) |
| Prompt | `danh-gia-nang-luc`, `skill-review` | | Các bước ở trên; tham số `focus` tuỳ chọn |

## API web (cần phiên)

| Route | Việc |
|---|---|
| `GET /api/assessments` | `{items}`: mọi bản, mới nhất trước: `id`, `createdAt`, `model`, `role`, `summary`, `domains` (cho radar và lịch sử) |
| `GET /api/assessments/:id` | Một bản đủ `points`, `trends`, `recommendations` |
| `GET /api/recommendations?status=new` | `{items}`; bỏ `status` thì lấy hết |
| `POST /api/recommendations/:id/accept` | 201 `{recommendation, goal}`: tạo mục tiêu 1 năm (loại `skill` khi AI gợi ý kỹ năng và mức, còn lại `other`) kèm các mốc gợi ý chưa qua; 409 `already-accepted` khi đã có mục tiêu còn sống |
| `POST /api/recommendations/:id/dismiss` | `{reason}` bắt buộc (≤ 500 ký tự) |
| `POST /api/recommendations/:id/done` | Đánh dấu đã làm |
| `POST /api/recommendations/:id/reopen` | Về lại `new` |

Id của người khác trả 404 như id không có.
