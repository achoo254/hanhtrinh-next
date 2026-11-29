# @hanhtrinh/pc-agent

Agent chạy trên PC có GPU: kéo job vẽ ảnh, clip của timeline từ server, vẽ bằng ComfyUI ngay trên PC rồi tải kết quả
lên. Server không bao giờ gọi vào PC; PC tắt thì job nằm chờ. Hợp đồng API: [`docs/art-queue.md`](../../docs/art-queue.md).

## Việc agent làm

- Cứ 30 giây kiểm ComfyUI: `GET /system_stats` phải trả lời và có thiết bị CUDA (chỉ GPU, không bao giờ chạy CPU),
  `GET /queue` phải trống. ComfyUI tắt, không có GPU hay đang bận việc khác thì không claim.
- `POST /api/agent/claim`; `204` thì ngủ tới lượt sau. Có job thì tải ảnh đầu vào bằng URL ký sẵn (không gửi token,
  URL phải cùng origin với `HANHTRINH_URL`), đưa lên ComfyUI (`/upload/image`), điền workflow (`workflows/klein-edit`
  cho ảnh, `workflows/wan-i2v` cho clip, chép từ `tools/artgen` của workspace và đóng gói vào bundle), chạy, đợi
  `/history` (tối đa 10 phút với ảnh, 30 phút với clip), lấy kết quả qua `/view` rồi tải lên `/result`.
- Heartbeat mỗi 5 phút khi đang vẽ. Server trả `409 lease-lost` thì bỏ việc, dừng prompt trong ComfyUI, không gửi kết
  quả. Hỏng thì gửi `/fail` với một dòng lỗi ngắn (giai đoạn + loại lỗi, không có prompt hay dữ liệu người dùng; chi
  tiết chỉ ghi vào log trên PC). Mỗi lúc một job.
- `GET http://127.0.0.1:8190/health` cho tray:
  `{ok, configured, comfy: "up"|"down"|"busy"|"no-gpu", lastPollAt, job: {id, kind, startedAt}|null, lastError}`.
- Log mỗi sự kiện một dòng, có giờ ISO, ra stdout/stderr. Không bao giờ ghi token.
- `SIGTERM`/`SIGINT` thì thoát ngay; job đang dở hết hạn thuê và server trao lại.

## Cấu hình

File `C:\AI\hanhtrinh-agent.env` (đổi đường dẫn bằng biến `HANHTRINH_AGENT_ENV`), mỗi dòng `KEY=VALUE`; biến môi
trường cùng tên đè lên file:

| Biến | Nghĩa |
|---|---|
| `HANHTRINH_URL` | Địa chỉ server, `https://…` |
| `HANHTRINH_AGENT_TOKEN` | Token agent (≥ 32 ký tự), bản gốc ở iCloud `ENV production/hanhtrinh-next/` |
| `COMFY_URL` | ComfyUI, mặc định `http://127.0.0.1:8188` |

Thiếu cấu hình thì agent vẫn chạy, `/health` báo `configured: false` và lý do trong `lastError`; mỗi vòng agent đọc lại
file nên sửa file xong không cần khởi động lại.

## Build

```bash
pnpm --filter @hanhtrinh/pc-agent build      # dist/hanhtrinh-agent.cjs (esbuild, chỉ dùng module có sẵn của Node)
pnpm --filter @hanhtrinh/pc-agent build:exe  # thêm dist/hanhtrinh-agent.exe (Node SEA)
```

`build:exe` chép một `node.exe` rồi chèn bundle vào bằng `postject`. Trên Windows (PowerShell) nó dùng chính `node.exe`
đang chạy. Từ macOS hay Linux thì đưa đường dẫn một `node.exe` Windows **cùng phiên bản** với Node đang chạy lệnh build
(blob SEA gắn với phiên bản Node):

```bash
pnpm --filter @hanhtrinh/pc-agent build:exe -- /đường/dẫn/node.exe   # hoặc NODE_EXE=/đường/dẫn/node.exe
```

File exe giữ chữ ký của `node.exe` gốc, nay không còn khớp (`postject` báo "signature seems corrupted"); Windows vẫn
chạy được. `pnpm build` ở gốc repo chỉ tạo bundle, không tạo exe.

## Chạy trên PC

Tray `tools/ai-tray` của workspace chạy `C:\AI\hanhtrinh-agent.exe` như service thứ ba (cổng 8190), ghi log ra
`C:\AI\hanhtrinh-agent.log`, tự bật lại khi agent chết và hiện trạng thái từ `/health` (đang vẽ, ComfyUI tắt, chưa cấu
hình…). Cài: chép exe vào `C:\AI`, tạo `C:\AI\hanhtrinh-agent.env`, rồi bật service trong menu tray.

Chạy thử không cần exe: `pnpm --filter @hanhtrinh/pc-agent start`.
