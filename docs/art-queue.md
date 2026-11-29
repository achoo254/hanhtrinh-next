# Ảnh và clip AI: hàng đợi và agent PC

Ảnh minh hoạ trên timeline được vẽ trên GPU ở PC của chủ sở hữu, không dùng dịch vụ trả phí. Server ở .65 chỉ giữ
hàng đợi; **agent PC** (`apps/pc-agent`) tự kéo job về, vẽ bằng ComfyUI ngay trên PC rồi tải kết quả lên. PC tắt thì job
nằm chờ, timeline hiện ảnh mặc định. Server không bao giờ gọi vào PC.

## Luồng

1. Người dùng tải ảnh chân dung lên (`PUT /api/art/portrait`). Ảnh nằm trong `ART_DIR/<account>/`, không công khai.
2. Người dùng (web hoặc tool MCP `request_artwork`) yêu cầu ảnh cho một công việc hay một năm, hoặc clip recap của một
   năm. Server tạo job `pending` sau khi kiểm hạn mức.
3. Agent claim job, tải ảnh đầu vào bằng URL ký sẵn, vẽ, tải kết quả lên. Job `done`.
4. Ảnh đã vẽ đầu tiên thành **ảnh nhân vật tham chiếu**: các lần sau vẽ từ ảnh đó để giữ cùng một gương mặt. Tải chân
   dung mới thì bỏ ảnh tham chiếu cũ.
5. Không còn job nào đang chờ cần chân dung và người dùng không chọn giữ: ảnh chân dung bị xoá.

## Lời nhắc vẽ

Lời nhắc (`apps/server/src/art/art-prompts.ts`) giữ một phong cách công nghệ chung, chỉ đổi bối cảnh. Ảnh một công việc
lấy bối cảnh từ **ngành** (`industry`) và **mô tả công việc** (`description`): nơi làm việc điển hình của ngành đó với
việc đã mô tả (kho dược, trung tâm tiêm chủng, trung tâm điều hành an ninh mạng…), vẽ lại cùng tông công nghệ. Không có
cả hai thì là một không gian làm việc công nghệ chung theo chức danh. Ảnh một năm nêu chức danh và ngành của các vai
trò trong năm. Trước khi vào lời nhắc, ngành bị cắt còn 60 ký tự, mô tả còn 200 ký tự; cả hai bỏ URL, email, mọi chữ
số (tiền, số điện thoại) và tên công ty. Thu nhập và tên công ty không bao giờ có trong lời nhắc.

## Trạng thái job

| Trạng thái | Nghĩa |
|---|---|
| `pending` | Chờ agent |
| `working` | Agent đã claim, có hạn thuê `leaseUntil` (15 phút, gia hạn bằng heartbeat) |
| `done` | Có kết quả; kết quả mới của cùng chủ đề thay kết quả cũ |
| `failed` | Hỏng 3 lần (agent báo lỗi hoặc hết hạn thuê); không tính vào hạn mức |

Hết hạn thuê mà chưa có kết quả (PC tắt, agent chết) thì lần claim kế tiếp đưa job về `pending`, hoặc `failed` khi đã
đủ 3 lần.

## Hạn mức

20 ảnh mỗi tháng và 1 clip mỗi năm cho mỗi tài khoản (tháng, năm theo giờ Việt Nam, tính job tạo trong kỳ, trừ job
`failed`). Mỗi chủ đề chỉ có một job đang chờ hoặc đang vẽ.

## API của người dùng (phiên đăng nhập)

| Route | Việc |
|---|---|
| `GET /api/art` | Chân dung (`present`, `keep`), có ảnh tham chiếu chưa, hạn mức đã dùng, các job gần đây (kèm `fileUrl` khi `done`) |
| `PUT /api/art/portrait` | Thân là ảnh `image/jpeg`, `image/png` hoặc `image/webp` (≤ 8 MB, kiểm byte đầu); thay ảnh cũ, bỏ ảnh tham chiếu |
| `PATCH /api/art/portrait` | `{"keep": true}` giữ ảnh chân dung sau khi vẽ xong |
| `DELETE /api/art/portrait` | Xoá ảnh chân dung |
| `POST /api/art/jobs` | `{"kind":"image","positionId":"…"}`, `{"kind":"image","year":2024}` hoặc `{"kind":"clip","year":2024}` |
| `GET /api/art/files/:jobId` | Ảnh hay clip của một job `done` của chính mình |

Lỗi của `POST /api/art/jobs`: 409 `portrait-required` (chưa có chân dung lẫn ảnh tham chiếu), 409 `art-job-pending`
(chủ đề đó đang có job chờ), 409 `clip-needs-image` (năm đó chưa có ảnh nào đã vẽ để làm clip), 429 `art-quota` kèm
`limit` và `resetAt`, 404 `position-not-found`.

## API của agent (`Authorization: Bearer <AGENT_TOKEN>`)

`AGENT_TOKEN` (≥ 32 ký tự) đặt trong env của server; chưa đặt thì các route này trả 503 `agent-disabled`. Token sai trả
401. Mọi route trả `Cache-Control: no-store`.

### `POST /api/agent/claim`

Không có job thì `204`. Có thì `200`:

```json
{
  "job": {
    "id": "uuid",
    "attempt": 1,
    "kind": "image",
    "workflow": "klein-edit",
    "prompt": "…",
    "seed": 123456,
    "width": 768,
    "height": 1024,
    "frames": null,
    "inputUrl": "https://hanhtrinh.hoandat.com/api/agent/inputs/<id>?attempt=1&exp=…&sig=…",
    "leaseUntil": "2026-11-29T10:15:00.000Z"
  }
}
```

- `workflow` là `klein-edit` (ảnh, vẽ lại theo ảnh đầu vào) hoặc `wan-i2v` (clip từ một ảnh, `frames` = 4n+1).
- `inputUrl` hết hạn sau 10 phút, chỉ đúng với lần claim này; tải bằng `GET` không cần header. 403 khi chữ ký sai hay
  hết hạn, 404 khi job không còn ở lần claim đó.

### `POST /api/agent/jobs/:id/heartbeat?attempt=N`

Gia hạn thuê thêm 15 phút: `200 {"leaseUntil": "…"}`. 409 `lease-lost` khi job không còn thuộc lần claim này (đã hết
hạn và trao cho lần khác): agent bỏ việc đang làm.

### `POST /api/agent/jobs/:id/result?attempt=N`

Thân là kết quả: `image/png`, `image/webp`, `image/jpeg` hoặc `video/mp4`, ≤ 25 MB. `204` khi nhận, 409 `lease-lost`,
415 `unsupported-media`.

### `POST /api/agent/jobs/:id/fail?attempt=N`

`{"error": "…"}` (≤ 500 ký tự, không chứa dữ liệu người dùng). `204`; job quay lại `pending`, hoặc `failed` khi đủ 3
lần. 409 `lease-lost`.

## Agent PC

Chạy như service thứ ba của `tools/ai-tray` trong workspace `hoandat-app`. Cấu hình ở `C:\AI\hanhtrinh-agent.env`
(`HANHTRINH_URL`, `HANHTRINH_AGENT_TOKEN`, `COMFY_URL` mặc định `http://127.0.0.1:8188`); bản gốc của token ở iCloud
`ENV production/hanhtrinh-next/`. Agent:

- cứ 30 giây kiểm ComfyUI (`/system_stats` có GPU CUDA, `/queue` trống) rồi mới claim; ComfyUI tắt, không có GPU hay
  đang bận việc khác thì không claim, job nằm chờ;
- tải ảnh đầu vào lên ComfyUI (`/upload/image`), chạy workflow, đợi `/history`, tải kết quả lên server;
- tải kết quả thành công thì xoá file kết quả của chính prompt trong `ComfyUI\output\artgen` và ảnh đầu vào vừa upload
  trong `ComfyUI\input` (thư mục cố định, đúng tên ComfyUI trả về; chi tiết ở README của agent); job hỏng thì giữ;
- gửi heartbeat mỗi 5 phút khi đang vẽ;
- trả lời `GET http://127.0.0.1:8190/health` cho tray (trạng thái, lần kéo cuối, job đang làm).
