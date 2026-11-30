# CV công khai (`/@slug`)

Mỗi tài khoản có một trang CV ở `https://hanhtrinh.hoandat.com/@<slug>`, **tắt mặc định**. Người dùng bật trang và từng
mục ở trang Hồ sơ (hoặc nhờ AI qua `update_profile`). Trang tắt hay slug không có thì trả 404 như nhau, nên địa chỉ
không lộ gì.

## Duyệt trước khi công khai

Trang chỉ hiện **bản chủ CV đã duyệt** ở `/cv-review`, kể cả bản in PDF và thẻ xem trước link. Bảng `cv_reviews` giữ
bản đó (`approved`, có id nội bộ, không gửi ra ngoài) cùng danh sách từ cấm riêng của chủ CV.

- **Chọn từng mục:** công việc và dự án có cờ `cvShown`, mặc định ẩn; dự án chỉ hiện khi công việc của nó cũng hiện.
  `cvText` (`{title, description, translations}`) thay **toàn bộ** tên, mô tả và bản dịch của mục trên CV, nên không
  trộn với nội dung riêng ở ngôn ngữ nào. Mỗi lần ghi `cvText` là thay cả object; `null` là bỏ.
- **Kiểm tra** (`cv-check.ts`, chạy trên server, không gửi nội dung đi đâu), mọi nội dung chữ và mọi ngôn ngữ:
  - Chặn: IP, tên miền nội bộ, khoá/token/mật khẩu, từ cấm (không phân biệt hoa thường, dấu, ký tự ẩn).
  - Phải sửa hoặc xác nhận từng mục, chỉ với giới thiệu, công việc và dự án: công nghệ, kiến trúc, số liệu, công cụ
    nội bộ. Kỹ năng và chứng chỉ không gắn với công ty nên chỉ qua phần chặn.
  - Bộ kiểm tra dò theo mẫu nên **có thể bỏ sót**; bước chủ CV tự đọc và duyệt là bắt buộc.
- **Duyệt đúng bản đã xem:** `POST /api/cv-review/approve` nhận `version` (hash của bản nháp) và `confirmed` (id cảnh
  báo, gắn với đúng đoạn chữ). Bản nháp đã đổi → 409 `cv-changed`; còn mục chặn → `cv-blocked`; còn mục chưa xác nhận →
  `cv-unconfirmed`. Server tự kiểm tra lại, không tin kết quả của web.
- **Sửa, thêm:** chờ duyệt lại. **Gỡ** (tắt mục, bỏ chọn, xoá, chuyển dự án sang công việc khác, xoá trống một đoạn
  chữ hoặc bản dịch, vẽ lại ảnh): ẩn ngay với mọi lượt đọc mới. Bỏ `cvText` của một mục đã
  duyệt thì cả mục bị gỡ. `withoutRemoved` chỉ bớt, không thêm; `changeCv` khoá bản duyệt, ghi thay đổi rồi xoá phần
  đã gỡ khỏi bản duyệt, tất cả trong một transaction, nên đưa lại cũng phải duyệt lại. Riêng ảnh vẽ lại
  chỉ bị ẩn khi đọc.
- **Đổi slug:** huỷ duyệt, kể cả khi đổi về địa chỉ cũ; chưa duyệt lại thì trang trả 404. **Thêm từ cấm** có trong bản đã duyệt: huỷ duyệt.
- **Giới hạn:** tối đa 100.000 ký tự cho cả ba ngôn ngữ (dài hơn thì chặn cả CV, không kiểm tra một phần) và 30 lượt gọi
  `/api/cv-review` mỗi phút mỗi tài khoản.
- **Quay về bản cũ:** công tắc là cột `cv_published`. Cột `cv_public` mà bản phát hành trước bước duyệt đọc luôn tắt và
  không bao giờ được ghi, nên quay về bản đó thì không CV nào hiện.
- **Form web** chỉ gửi những gì vừa sửa ở form đó, nên tab mở lâu không bật lại trang hay trả lại thứ đã gỡ.
- **MCP:** AI chỉ soạn nháp (`cvShown`, `cvText`, các cờ mục) và tắt trang. `update_profile` chỉ nhận
  `cvPublic: false`; không có tool nào để duyệt, và `/api/cv-review` chỉ nhận phiên web.
- Bật trang khi chưa duyệt cho slug hiện tại → 409 `cv-not-approved`. Nếu công tắc trang đang bật thì duyệt xong là
  hiện ngay. Bản duyệt không đọc được (cấu trúc lạ) coi như chưa duyệt.

## Mục bật được

| Cờ | Mục |
|---|---|
| `cvPublic` | Cả trang |
| `showBio` | Dòng giới thiệu (`headline`) và đoạn giới thiệu (`bio`), kèm bản dịch của chúng |
| `showPositions` | Các công việc: chức danh, công ty, thời gian, mô tả, kèm bản dịch |
| `showAchievements` | Dự án, thành tích của các công việc đang hiện, kèm bản dịch |
| `showSkills`, `showCertifications` | Kỹ năng (kèm mức 1–5), chứng chỉ, cả hai kèm bản dịch |
| `showArt` | Ảnh AI đã vẽ của các công việc đang hiện; ảnh mới nhất làm ảnh xem trước khi chia sẻ link |
| `cvTheme` | `paper` (giấy sáng) hoặc `ink` (mực tối) |
| `cvIndexable` | Tắt thì trang và API gửi `noindex, nofollow` |

## Bản dịch giới thiệu

`headline` và `bio` là bản gốc, coi là tiếng Việt. Cột jsonb `headline_translations`, `bio_translations` của
`profiles` giữ bản tiếng Anh và tiếng Trung giản thể: `{"en"?: string, "zh-CN"?: string}`, `null` khi chưa có. Zod chỉ
nhận hai khoá đó, cùng giới hạn độ dài với bản gốc (200 và 5000 ký tự).

- **Ghi:** form Hồ sơ (nhóm "Bản dịch cho CV công khai") hoặc `update_profile`. Bản vá gộp theo từng ngôn ngữ: chuỗi
  thì đặt, `null` (hay chuỗi trống) thì xoá ngôn ngữ đó, ngôn ngữ không nêu thì giữ; `null` cho cả object xoá hết.
- **Đọc:** `GET /api/public/:slug` gửi `headlineTranslations`, `bioTranslations` cùng cờ `showBio` với bản gốc, đã lọc
  chỉ còn `en`/`zh-CN` (`readTranslations` của `@hanhtrinh/db`). Trang chọn theo ngôn ngữ người xem đang chọn ở
  app-shell (vi / en / zh-CN); thiếu bản dịch thì hiện bản gốc. `<title>` và `og:description` do server chèn vẫn dùng
  bản gốc.

## Bản dịch từng mục

Công việc (`title`, `description`), dự án/thành tích (`title`, `description`), chứng chỉ (`name`, `issuer`) và kỹ năng
(`name`) có cột jsonb `translations` (migration `0012_record-translations`, kỹ năng `0013_skill-translations`):
`{"en"?: {field?: string}, "zh-CN"?: {field?: string}}`, `null` khi chưa có. Zod chỉ nhận hai khoá ngôn ngữ, trong mỗi
ngôn ngữ chỉ đúng field của loại đó, cùng giới hạn độ dài với bản gốc (công việc 200/5000, dự án 300/5000, chứng chỉ
200/200, kỹ năng 100 ký tự).

- **Ghi:** nhóm gập "Bản dịch (English, 中文)" trong form sửa công việc, dự án, chứng chỉ, kỹ năng (mở sẵn khi mục đã
  có bản dịch), hoặc `upsert_position`, `add_achievement`/`update_achievement`, `add_certification`/`update_certification`,
  `upsert_skill` (khớp kỹ năng theo tên gốc, không theo bản dịch). Bản
  vá gộp theo từng ngôn ngữ, từng field: chuỗi thì đặt, `null` (hay chuỗi trống) xoá field đó, không nêu thì giữ;
  `null` cho một ngôn ngữ xoá ngôn ngữ đó, `translations: null` xoá hết (`apps/server/src/career/translations-merge.ts`).
- **Đọc:** `GET /api/public/:slug` gửi `translations` cùng từng mục đang hiện, đã lọc chỉ còn khoá và field hợp lệ
  (`readFieldTranslations` của `@hanhtrinh/db`). Trang thay từng field theo ngôn ngữ người xem, thiếu thì hiện bản gốc,
  không bao giờ để trống (`apps/web/src/public-cv/localize-cv.ts`); bản in dùng cùng nội dung. Kỹ năng trong mỗi nhóm
  mức xếp theo tên đang hiển thị, theo quy tắc so sánh của ngôn ngữ người xem.

Thu nhập, mốc lương, roadmap, nhật ký, lý do nghỉ việc và cờ ước lượng **không bao giờ** công khai, dù bật mục nào.

## Cách làm

- **Danh sách trắng ở tầng dữ liệu:** `apps/server/src/public/public-cv.ts` là chỗ duy nhất cho người khác xem dữ
  liệu của một tài khoản; phần dựng nội dung nằm ở `cv-content.ts`. File đó chỉ import các bảng `profiles`, `positions`, `position_achievements`, `skills`,
  `certifications`, `art_jobs` và chọn từng cột; không import repository nào của phần sự nghiệp. `public-cv.test.ts`
  kiểm điều đó ở mã nguồn, và kiểm bật mọi mục mà JSON lẫn HTML vẫn không có số tiền, mục tiêu, nhật ký.
- **Không SSR:** nginx chuyển `/@…` cho server; server gửi `index.html` của bản build với `<title>`, mô tả, `og:*`,
  `og:image`, `canonical` và `robots` của CV đó (giá trị đều được escape, script theme giữ nguyên để khớp hash CSP).
  SPA rồi đọc `GET /api/public/:slug`.
- **Ảnh:** `GET /api/public/:slug/art/:jobId` chỉ trả ảnh đã vẽ của một công việc thuộc tài khoản đó, khi ảnh
  nằm trong bản đã duyệt và vẫn là ảnh hiện tại của công việc đang hiện.
- **PDF:** stylesheet in của trang dựng bản trơn một cột cho ATS (chữ thật, không ảnh) kèm mã QR về trang. Nút "Tải PDF"
  gọi `window.print()`; `/@slug?print=1` tự mở hộp thoại in. Tool MCP `get_public_cv_link` trả cả hai link.

| Route | Cache |
|---|---|
| `GET /api/public/:slug` | `public, max-age=60` (tắt trang thì tối đa 1 phút sau là hết); 404 `no-store` |
| `GET /api/public/:slug/art/:jobId` | `public, max-age=3600`, `X-Robots-Tag: noindex` |
| `GET /@:slug` | `no-cache`; 404 khi trang tắt |

Giới hạn 300 lượt mỗi phút mỗi IP cho cả ba.
