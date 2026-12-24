# @hanhtrinh/pc-agent

Agent chạy trên PC có GPU: kéo job vẽ ảnh, clip của timeline từ server, vẽ bằng ComfyUI ngay trên PC rồi tải kết quả
lên. Server không bao giờ gọi vào PC; PC tắt thì job nằm chờ. Hợp đồng API: [`docs/art-queue.md`](../../docs/art-queue.md).

## Việc agent làm

- Cứ 30 giây kiểm ComfyUI: `GET /system_stats` phải trả lời và có thiết bị CUDA (chỉ GPU, không bao giờ chạy CPU),
  `GET /queue` phải trống. ComfyUI tắt, không có GPU hay đang bận việc khác thì không claim.
- `POST /api/agent/claim` lần lượt từng server đã cấu hình (Hành Trình, rồi Tiểu Đệ nếu có; mỗi vòng đổi server hỏi trước, để hàng chờ của app này không chặn app kia); mọi server `204` thì ngủ tới lượt sau. Một server lỗi không chặn server còn lại. Có job thì tải ảnh đầu vào bằng URL ký sẵn (không gửi token,
  URL phải cùng origin với `HANHTRINH_URL`), đưa lên ComfyUI (`/upload/image`), điền workflow (`workflows/klein-edit`
  cho ảnh, `workflows/wan-i2v` cho clip: hai đoạn 81 khung 720p, đoạn sau vẽ tiếp từ khung cuối đoạn trước, nội suy FILM
  lên 32 fps, khoảng 10 giây; chép từ `tools/artgen` của workspace và đóng gói vào bundle), chạy, đợi
  `/history` (tối đa 10 phút với ảnh, 30 phút với clip), lấy kết quả qua `/view` rồi tải lên `/result`.
- Tải kết quả lên server thành công thì xoá ngay file của chính job đó trên PC: các file `/history` của prompt liệt kê
  trong `output\artgen` (tên `klein-edit_NNNNN_.*` hay `wan_NNNNN_.*`, thư mục con đúng `artgen`) và ảnh chân dung
  đã upload vào `input` (đúng tên ComfyUI trả về, dạng `<hanhtrinh|tieude>-<id job>-<lần>.<đuôi>`, không có thư mục con). Hai
  thư mục là đường dẫn tuyệt đối cố định `C:\AI\ComfyUI_windows_portable\ComfyUI\output\artgen` và `...\ComfyUI\input`;
  chỉ xoá từng file thường bằng `unlink` (không symlink, không thư mục, không xoá đệ quy hay theo mẫu), file khác
  trong thư mục (của công cụ khác dùng cùng tiền tố) không bị đụng. Mỗi file xoá ghi một dòng `đã xoá <đường dẫn>`;
  xoá lỗi chỉ ghi log, job vẫn xong.
- Job hỏng (kể cả tải kết quả lỗi) cũng xoá ảnh đầu vào của nó và các file kết quả mà `/history` của prompt đã liệt kê
  lúc đó; job mất lease (`lease-lost`) chỉ xoá ảnh đầu vào (tên có số lần claim, lần claim khác không dùng tới), không
  đụng output. ComfyUI chưa trả tên ảnh đầu vào (upload hỏng) thì không xoá gì. Cùng các kiểm tra an toàn ở trên.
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
| `HANHTRINH_AGENT_TOKEN` | Token agent (≥ 32 ký tự), bản gốc trên ổ mã hoá `/Volumes/ENV-PROD/hanhtrinh-next/` |
| `TIEUDE_URL` | Tuỳ chọn: server Tiểu Đệ (`https://tieude.hoandat.com`), có cùng API agent; ảnh bài đăng của Tiểu Đệ (tieu-de-next `docs/pc-art-queue.md`) |
| `TIEUDE_AGENT_TOKEN` | Token agent của Tiểu Đệ (≥ 32 ký tự, `PC_AGENT_TOKEN` của server đó), bản gốc trên ổ mã hoá `/Volumes/ENV-PROD/tieu-de/`. Đặt một trong hai biến `TIEUDE_*` thì phải đặt đủ cả hai |
| `COMFY_URL` | ComfyUI, mặc định `http://127.0.0.1:8188` |
| `COMFY_OUTPUT_DIR` | Chỉ để test hay máy khác: thư mục `output\artgen` của ComfyUI cần dọn. Chỉ đọc từ biến môi trường, lúc khởi động |
| `COMFY_INPUT_DIR` | Như trên, cho thư mục `input` |

Hai biến `COMFY_*_DIR` khi đặt phải là đường dẫn tuyệt đối tới thư mục có thật (không phải symlink/junction), kết thúc
bằng `\output\artgen` và `\input`. Sai hay rỗng thì agent tắt dọn dẹp cho cả lượt chạy và ghi một dòng
`tắt dọn file ComfyUI: …`, không bao giờ lùi về thư mục khác.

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
