# Ảnh và clip AI: hàng đợi và agent PC

Mỗi job có một **engine** (`art_jobs.engine`) quyết định ai làm ra file:

| Engine | Ai | Cho ai |
|---|---|---|
| `pc` | **Agent PC** (`apps/pc-agent`) kéo job về, vẽ bằng ComfyUI trên GPU ở PC của chủ sở hữu, tải kết quả lên. PC tắt thì job nằm chờ | Chỉ các tài khoản trong `ART_PC_ACCOUNT_IDS` ([`deployment-guide.md`](deployment-guide.md)); thiếu hay rỗng thì không ai |
| `openai`, `gemini` | **Worker AI** trong tiến trình server, vẽ bằng khoá API của chính người dùng; tiền do tài khoản AI của họ trả | Tài khoản ngoài danh sách đã thêm khoá |
| `upload` | Người dùng tự tải ảnh lên; job `done` ngay | Mọi tài khoản |

Tài khoản ngoài danh sách không bao giờ có job `pc`; agent PC chỉ claim job `pc` của tài khoản trong danh sách (job
`pc` đang chờ của tài khoản khác, xếp trước khi danh sách hẹp lại, bị bỏ với lỗi `pc-not-allowed`). Server không bao
giờ gọi vào PC. Chưa có ảnh thì timeline hiện ảnh mặc định.

## Luồng

1. Người dùng tải ảnh chân dung lên (`PUT /api/art/portrait`). Ảnh nằm trong `ART_DIR/<account>/`, không công khai.
2. Người dùng (web hoặc tool MCP `request_artwork`) yêu cầu ảnh cho một công việc hay một năm, hoặc clip recap của một
   năm. Server chọn engine theo tài khoản (`pc`, hoặc provider của khoá; chưa có khoá: 409 `ai-key-required`; clip
   chỉ có trên PC: 409 `clip-pc-only`), kiểm hạn mức (PC) hay giới hạn tốc độ (khoá riêng), rồi tạo job `pending`.
3. Agent PC (job `pc`) hay worker AI (job `openai`/`gemini`) claim job, vẽ từ ảnh đầu vào, lưu kết quả. Job `done`.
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
| `done` | Có kết quả; kết quả mới của cùng chủ đề (vẽ lại hay tải lên) thay kết quả cũ |
| `failed` | Hỏng 3 lần (agent báo lỗi hoặc hết hạn thuê; job `openai`/`gemini` hết hạn thuê: 2 lần), hoặc hỏng hẳn ngay với mã rõ (xem worker AI); không tính vào hạn mức |
| `replaced` | Từng `done`, bị kết quả mới hơn của cùng chủ đề thay: file đã xoá, dòng giữ lại để hạn mức PC vẫn đếm lần vẽ đó; không hiện trong `GET /api/art` |

Hết hạn thuê mà chưa có kết quả (PC tắt, agent chết) thì lần claim kế tiếp đưa job về `pending`, hoặc `failed` với
`lease-expired` khi đã đủ 3 lần. Job `openai`/`gemini` chỉ được lấy lại một lần (`failed` khi đủ 2 lần): server dừng
giữa lúc vẽ thì dịch vụ có thể đã vẽ và tính tiền khoá của người dùng.

Hai kết quả cùng chủ đề (vẽ xong hay tải lên) được lưu lần lượt dưới khoá `pg_advisory_xact_lock` theo (tài khoản, loại,
công việc hay năm), nên kết quả sau luôn thay kết quả trước. Bước đếm hạn mức (hay giới hạn tốc độ) và tạo job chạy
trong một giao dịch dưới khoá theo tài khoản, nên hai yêu cầu cùng lúc không cùng lấy được chỗ cuối.

## Hạn mức

Chỉ job engine `pc`: 20 ảnh mỗi tháng và 1 clip mỗi năm cho mỗi tài khoản (tháng, năm theo giờ Việt Nam). Đếm **mọi
lần vẽ đã yêu cầu** trong kỳ: job `pending`, `working`, `done` và `replaced` (vẽ lại cùng một công việc hai lần tính
hai); job `failed` không tính. (Trước bản có trạng thái `replaced`, job bị thay bị xoá hẳn nên không còn được đếm.) Xoá
một công việc thì các job của nó đi theo (cascade) và không còn được đếm.

Khoá riêng (`openai`/`gemini`): người dùng tự trả tiền, không hạn mức, chỉ giới hạn 30 ảnh mỗi giờ chống vòng lặp
(429 `art-rate-limited` kèm `limit`, `retryAt`). Ảnh tải lên không tính ở đâu. Mỗi chủ đề chỉ có một job đang chờ hoặc
đang vẽ.

## Khoá AI riêng

Mỗi tài khoản một khoá (bảng `art_ai_keys`): provider (`openai` hoặc `gemini`), khoá mã hoá bằng `SecretCipher` của
`packages/crypto` (cùng keyring `MONEY_KEYS` với tiền, AES-256-GCM, khoá con HKDF theo tài khoản với info riêng, AAD
gồm tài khoản + bảng + cột; dạng `s1.kid.iv.tag.ciphertext`), 4 ký tự cuối và thời điểm thêm. Khi lưu, server kiểm
khoá bằng lệnh gọi rẻ nhất (liệt kê model); bị từ chối thì 422 `ai-key-invalid`, hết hạn mức 422 `ai-key-quota`, dịch
vụ không trả lời 502 `ai-key-check-failed`, không lưu gì. API, MCP và log không bao giờ trả hay ghi khoá (lỗi của dịch
vụ chỉ được ghi bằng provider, mã và HTTP status, vì câu lỗi 401 của OpenAI trích một phần khoá). Chỉ nhập khoá trên
web; MCP chỉ xoá được.

## Worker AI

Chạy trong tiến trình server (`apps/server/src/art/ai-art-worker.ts`, như job nhắc nhở), cứ 15 giây một lượt, mỗi lượt
lấy tối đa 2 job `openai`/`gemini` `pending` bằng `FOR UPDATE SKIP LOCKED` với hạn thuê 5 phút (một lần vẽ tối đa
180 giây), nên server dừng giữa chừng thì job quay lại hàng đợi một lần rồi hỏng (`lease-expired`), không kẹt. Một
lượt chỉ kết thúc khi mọi job của nó đã xong (`Promise.allSettled`), kể cả khi một job ném lỗi, nên không có hai lượt
chạy chồng nhau. Ảnh đầu vào giống PC
(ảnh nhân vật, không có thì chân dung), cùng lời nhắc; kết quả lưu như job PC (ảnh đầu tiên thành ảnh nhân vật).

| Dịch vụ | Gọi | Model (hằng số trong `ai-image-providers.ts`) |
|---|---|---|
| OpenAI | `POST https://api.openai.com/v1/images/edits` (JSON, ảnh đầu vào là data URL base64), `size` `1024x640`, `quality` `medium`, `output_format` `webp`; [tài liệu](https://developers.openai.com/api/reference/resources/images/methods/edit) | `gpt-image-2.5-sunburst` |
| Gemini | `POST https://generativelanguage.googleapis.com/v1beta/interactions` (Interactions API, `Api-Revision: 2026-05-20`), `response_format` ảnh PNG `16:9` `1K` (không có 16:10), `store: false`; [tài liệu](https://ai.google.dev/gemini-api/docs/image-generation), [API](https://ai.google.dev/api/interactions-api) | `gemini-nano-banana-2.1` |

Phản hồi đọc tối đa 32 MB; chỉ nhận ảnh PNG, JPEG, WebP (kiểm byte đầu). Mỗi lần gọi có thể tính tiền khoá của người
dùng, nên chỉ thử lại khi chắc dịch vụ chưa vẽ: chưa nhận được phản hồi nào (không kết nối được, mất kết nối trước khi
có phản hồi) hoặc 5xx. Lỗi:

| Mã lỗi của job | Khi | Thử lại |
|---|---|---|
| `ai-key-rejected` | 401/403 (Gemini: 400 `API_KEY_INVALID`) | Không, `failed` ngay |
| `ai-quota` | 429 (hết hạn mức hay hết tiền) | Không |
| `ai-refused` | Dịch vụ chặn nội dung (OpenAI 400 an toàn; Gemini trả lời xong mà không có ảnh) | Không |
| `ai-bad-request` | 4xx khác (400, 404, 422…): gửi lại vẫn bị từ chối | Không |
| `ai-timeout` | Đã gửi yêu cầu mà quá 180 giây chưa nhận đủ phản hồi (có thể đã bị tính tiền) | Không |
| `ai-bad-response` | Phản hồi bị cắt giữa chừng, quá 32 MB, hay không có ảnh dùng được (có thể đã bị tính tiền) | Không |
| `ai-key-missing` | Khoá bị xoá, hay đổi sang dịch vụ khác, sau khi xếp job | Không |
| `ai-error` | Chưa nhận được phản hồi (lỗi mạng trước phản hồi) hoặc 5xx | Có, tới 3 lần |

Ảnh đã vẽ mà server không lưu được thì job hỏng hẳn (`store-failed`, không vẽ lại để khỏi tính tiền hai lần). Khi lưu
khoá, mọi lỗi khác 401/403/429 (kể cả phản hồi bị cắt giữa chừng) là 502 `ai-key-check-failed`.

`GET /api/art` trả `error` của job `failed` (chỉ các mã trên, `pc-not-allowed`, `input-missing`); web nói lý do bằng
ba ngôn ngữ (với `ai-timeout`, `ai-bad-response` thì nhắc xem tài khoản AI trước khi vẽ lại).

## API của người dùng (phiên đăng nhập)

| Route | Việc |
|---|---|
| `GET /api/art` | `engine` (`pc`/`openai`/`gemini`/`none`), `aiKey` (`provider`, `last4`, `createdAt` hoặc `null`), chân dung (`present`, `keep`), có ảnh tham chiếu chưa, hạn mức PC đã dùng, các job gần đây (kèm `engine`, `error`, `fileUrl` khi `done`) |
| `PUT /api/art/portrait` | Thân là ảnh `image/jpeg`, `image/png` hoặc `image/webp` (≤ 8 MB, kiểm byte đầu); thay ảnh cũ, bỏ ảnh tham chiếu |
| `PATCH /api/art/portrait` | `{"keep": true}` giữ ảnh chân dung sau khi vẽ xong |
| `DELETE /api/art/portrait` | Xoá ảnh chân dung |
| `POST /api/art/jobs` | `{"kind":"image","positionId":"…"}`, `{"kind":"image","year":2024}` hoặc `{"kind":"clip","year":2024}` |
| `PUT /api/art/ai-key` | `{"provider":"openai"\|"gemini","key":"…"}` (20–256 ký tự in được), kiểm rồi lưu mã hoá, thay khoá cũ; `{aiKey}` không có khoá |
| `DELETE /api/art/ai-key` | Xoá khoá; job đang chờ khoá đó hỏng với `ai-key-missing` |
| `POST /api/art/uploads` | `multipart/form-data`: `file` (JPEG, PNG, WebP ≤ 8 MB, kiểm byte đầu) và `positionId` hoặc `year`; 201 job `done` engine `upload`, thay ảnh cũ của chủ đề đó. 415 `unsupported-media`, 413 `payload-too-large`, 404 `position-not-found`. MCP không nhận upload (body tối đa 64 KB) |
| `GET /api/art/files/:jobId` | Ảnh hay clip của một job `done` của chính mình |

Lỗi của `POST /api/art/jobs`: 409 `portrait-required` (chưa có chân dung lẫn ảnh tham chiếu), 409 `art-job-pending`
(chủ đề đó đang có job chờ), 409 `clip-needs-image` (năm đó chưa có ảnh nào đã vẽ để làm clip), 409 `ai-key-required`
(không vẽ trên PC và chưa có khoá), 409 `clip-pc-only`, 429 `art-quota` kèm `limit` và `resetAt` (PC), 429
`art-rate-limited` (khoá riêng), 404 `position-not-found`.

## API của agent (`Authorization: Bearer <AGENT_TOKEN>`)

`AGENT_TOKEN` (≥ 32 ký tự) đặt trong env của server; chưa đặt thì các route này trả 503 `agent-disabled`. Token sai trả
401. Mọi route trả `Cache-Control: no-store`. Token agent chỉ chạm được job engine `pc` của tài khoản trong
`ART_PC_ACCOUNT_IDS`: với job khác (job `openai`/`gemini` worker AI đang vẽ, job `pc` của tài khoản đã ra khỏi danh
sách), `inputs` trả 404 và `heartbeat`, `result`, `fail` trả 409 `lease-lost`.

### `POST /api/agent/claim`

Chỉ trao job engine `pc` của tài khoản trong `ART_PC_ACCOUNT_IDS` (job `openai`/`gemini` do worker AI vẽ, job
`upload` không bao giờ chờ). Không có job thì `204`. Có thì `200`:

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
(`HANHTRINH_URL`, `HANHTRINH_AGENT_TOKEN`, `COMFY_URL` mặc định `http://127.0.0.1:8188`); bản gốc của token trên ổ mã hoá
`/Volumes/ENV-PROD/hanhtrinh-next/`. Agent:

- cứ 30 giây kiểm ComfyUI (`/system_stats` có GPU CUDA, `/queue` trống) rồi mới claim; ComfyUI tắt, không có GPU hay
  đang bận việc khác thì không claim, job nằm chờ;
- tải ảnh đầu vào lên ComfyUI (`/upload/image`), chạy workflow, đợi `/history`, tải kết quả lên server;
- tải kết quả thành công thì xoá file kết quả của chính prompt trong `ComfyUI\output\artgen` và ảnh đầu vào vừa upload
  trong `ComfyUI\input` (thư mục cố định, đúng tên ComfyUI trả về; chi tiết ở README của agent). Job hỏng cũng xoá ảnh
  đầu vào, và file kết quả nào `/history` của prompt đã liệt kê; mất lease (`lease-lost`) chỉ xoá ảnh đầu vào;
- gửi heartbeat mỗi 5 phút khi đang vẽ;
- kéo việc cả từ Tiểu Đệ khi env có `TIEUDE_URL` và `TIEUDE_AGENT_TOKEN` (cùng API agent, ảnh bài đăng; tieu-de-next `docs/pc-art-queue.md`), hai server thay phiên được hỏi trước;
- trả lời `GET http://127.0.0.1:8190/health` cho tray (trạng thái, lần kéo cuối, job đang làm).
