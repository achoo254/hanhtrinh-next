# Triển khai Hành Trình lên `.65`

Hành Trình chạy trên edge `.65` dùng chung sau Cloudflare và nginx. Repo public: không ghi IP, cổng SSH hay user máy
chủ vào đây; dùng placeholder `<SERVER_65_IP>`, `<SSH_PORT>`. Quy tắc chung: `docs/deploy-standard.md` của workspace
`hoandat-app`.

## Thành phần trên máy chủ

| Thứ | Ở đâu |
|---|---|
| Thư mục gốc | `/var/www/hanhtrinh` (751: user deploy đi qua được, không liệt kê được) |
| Bản phát hành | `/var/www/hanhtrinh/app` (bản trước: `app.prev`, bản hỏng gần nhất: `app.failed`), `root:hanhtrinh`, không cho người khác đọc |
| Web tĩnh | `/var/www/hanhtrinh/app/apps/web/dist`, nginx (thuộc nhóm `hanhtrinh`) phục vụ trực tiếp; `/RELEASE` là mã release |
| Server API | systemd `hanhtrinh-server`, user `hanhtrinh`, Node 22 ở `/opt/node22`, loopback `127.0.0.1:4880`, `MemoryMax=384M` |
| Database | Postgres đang chạy trên `.65`, database `hanhtrinh`, role `hanhtrinh` (không dựng instance mới). Migration (`packages/db/drizzle`) tự chạy khi `hanhtrinh-server` khởi động; cần Postgres ≥ 15 (migration 0002 dùng `ON DELETE SET NULL (position_id)`) |
| Backup DB | `hanhtrinh-db-backup.timer` 02:55 giờ Việt Nam chạy `infra/backup-hanhtrinh-db.sh` bằng user `hanhtrinh`: `pg_dump --format=custom` vào `/var/www/hanhtrinh/backups/hanhtrinh-<UTC>.dump` (640), giữ tối đa 14 bản mới nhất và không bản nào quá 14 ngày (xoá theo tuổi chạy cả khi `pg_dump` lỗi). Thư mục `backups/` 700. Không mã hoá thêm file dump: khi có dữ liệu thu nhập, các trường tiền được server mã hoá trước khi lưu nên trong dump chỉ là ciphertext |
| Env | `/etc/hanhtrinh/production.env` (640 `root:hanhtrinh`), nguồn ở thư mục env trên ổ mã hoá `/Volumes/ENV-PROD/hanhtrinh-next/` |
| nginx | `/etc/nginx/conf.d/hanhtrinh.hoandat.com.conf` (từ `infra/nginx/`), chỉ `deploy.sh setup` cài, `nginx -t` trước khi reload |
| User deploy | `hanhtrinh-deploy`: khoá ed25519 `restrict`, chỉ ghi `/var/www/hanhtrinh/ci-incoming`, sudo đúng một lệnh `/usr/local/sbin/hanhtrinh-activate-incoming` |

**Kết nối ra ngoài ưu tiên IPv4.** IPv6 đi ra từ .65 không chạy và kết nối IPv4 đôi khi mất hơn 2 giây, nên server
chạy với `NODE_OPTIONS=--dns-result-order=ipv4first --network-family-autoselection-attempt-timeout=2500`
(`Environment=` trong `infra/systemd/hanhtrinh-server.service`).

## Env (`/etc/hanhtrinh/production.env`)

`loadConfig` của server dừng ngay khi thiếu `DATABASE_URL`, `AUTH_CLIENT_SECRET`, `PUBLIC_URL`, `MONEY_KEYS` hay `ART_DIR` ở
production (`ART_DIR=/var/lib/hanhtrinh/art` đặt sẵn trong unit, không cần ghi vào env), khi `PUBLIC_URL` không phải https, và khi `MONEY_KEYS` sai dạng (thông báo lỗi không in giá trị khoá).
Có `DATABASE_URL` (Postgres) mà thiếu `MONEY_KEYS` thì dừng ở mọi `NODE_ENV`: khoá ngẫu nhiên chỉ dùng với PGlite.

```
NODE_ENV=production
PORT=4880
PUBLIC_URL=https://hanhtrinh.hoandat.com
AUTH_ISSUER=https://auth.hoandat.com
AUTH_CLIENT_ID=hanhtrinh-web
AUTH_CLIENT_SECRET=<bằng HANHTRINH_WEB_CLIENT_SECRET của auth-next, ≥ 32 ký tự>
DATABASE_URL=postgres://hanhtrinh:<mật khẩu>@127.0.0.1:5432/hanhtrinh
MONEY_KEYS=<kid>:<base64 của 32 byte ngẫu nhiên>
AGENT_TOKEN=<≥ 32 ký tự ngẫu nhiên, cùng giá trị với HANHTRINH_AGENT_TOKEN của agent PC>
ART_PC_ACCOUNT_IDS=<id tài khoản của chủ sở hữu (bảng accounts), nhiều id cách nhau dấu phẩy>
```

| Biến | Dạng | Ghi chú |
|---|---|---|
| `AGENT_TOKEN` | ≥ 32 ký tự, ví dụ `openssl rand -base64 36` | Token của agent PC vẽ ảnh ([`art-queue.md`](art-queue.md)). Bỏ trống thì `/api/agent/*` trả 503 và job ảnh nằm chờ. Bản gốc trên ổ mã hoá `/Volumes/ENV-PROD/hanhtrinh-next/`, agent đọc cùng giá trị từ `C:\AI\hanhtrinh-agent.env` |
| `ART_PC_ACCOUNT_IDS` | uuid tài khoản (`accounts.id`) cách nhau dấu phẩy, không bí mật | Tài khoản được vẽ trên PC của chủ sở hữu ([`art-queue.md`](art-queue.md)). Thiếu hoặc rỗng thì **không ai** dùng PC: mọi người vẽ bằng khoá OpenAI/Gemini của mình hoặc tự tải ảnh, và job `pc` còn chờ của tài khoản ngoài danh sách bị bỏ (`pc-not-allowed`) ở lần agent claim kế tiếp. Có mục không phải uuid thì server dừng. Khoá AI của người dùng mã hoá bằng `MONEY_KEYS`: mất `MONEY_KEYS` thì người dùng phải nhập lại khoá |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | token BotFather; tên bot không `@`; 32–256 ký tự `[A-Za-z0-9_-]` | Bot nhắc nhở ([`reminders.md`](reminders.md)). Ba biến đi cùng nhau, thiếu một thì server dừng; không đặt thì chỉ có banner. Đổi token thì đặt lại webhook |
| `ART_DIR` | đường dẫn | Ảnh chân dung, ảnh nhân vật và ảnh, clip đã vẽ, mỗi tài khoản một thư mục. Unit đặt `/var/lib/hanhtrinh/art` (`StateDirectory=hanhtrinh`, 0750), nằm ngoài thư mục app nên đổi bản phát hành không đụng tới. Không có trong backup DB |
| `MONEY_KEYS` | `kid:base64(32 byte)[,kid:base64(32 byte)…]`, `kid` gồm `[A-Za-z0-9_-]`, tối đa 32 ký tự | Khoá mã hoá số tiền (thu nhập năm, lương tháng), nội dung nhật ký, ghi chú mốc lương và khoá AI của người dùng, AES-256-GCM. Mục **đầu tiên** mã hoá, mọi mục giải mã. Mỗi tài khoản dùng khoá con HKDF-SHA256(khoá chính, salt = id tài khoản). Tạo khoá: `openssl rand -base64 32`, ví dụ `MONEY_KEYS=m1:<kết quả>`. Bản gốc lưu cùng env ở iCloud `ENV production/hanhtrinh-next/`: **mất khoá là mất mọi số tiền, nhật ký và ghi chú lương đã lưu** (backup DB chỉ có ciphertext) |

**Xoay khoá `MONEY_KEYS`.** Thêm khoá mới vào **đầu** danh sách, giữ nguyên các khoá cũ phía sau, ví dụ
`MONEY_KEYS=m2:<khoá mới>,m1:<khoá cũ>`, rồi restart `hanhtrinh-server`. Số tiền ghi sau đó dùng `m2`; số cũ vẫn
đọc bằng `m1` (mỗi bản mã mang `kid` của nó: `v2.kid.iv.tag.ciphertext`; nhật ký và ghi chú lương là `t1.…`, đọc hỏng thì ra `null`). Không bỏ khoá cũ chừng nào DB hay backup còn
bản mã dùng nó (hiện chưa có công cụ mã hoá lại, nên coi như giữ mãi): những số đó sẽ đọc ra `null` kèm `unreadable: true` (log ghi `kid`). Đổi
`kid` của một khoá đang dùng cũng làm hỏng y như vậy.

Mật khẩu trong `DATABASE_URL` chỉ nên gồm chữ, số và `-_.~` (hoặc percent-encode ký tự khác): `infra/pg-env.sh` tách
URL này cho `pg_dump`.

## Lần đầu

1. **IdP:** auth-next bật client `hanhtrinh-web` (thêm vào `SIGN_IN_ONLY_APPS`) bằng
   `HANHTRINH_WEB_URL=https://hanhtrinh.hoandat.com` và `HANHTRINH_WEB_CLIENT_SECRET`; redirect
   `https://hanhtrinh.hoandat.com/auth/callback`. Thêm `https://hanhtrinh.hoandat.com/api/idp/account-deleted` vào
   `ACCOUNT_DELETED_URLS` của auth-next để tài khoản xoá ở IdP thì dữ liệu ở đây bị xoá theo. Deploy auth-next trước.
2. **DNS:** bản ghi `hanhtrinh.hoandat.com` trên Cloudflare (proxied, SSL "full") trỏ về `.65`.
3. **Database** (trên `.65`, chạy từ `/tmp` để `sudo -u postgres` không kêu quyền thư mục):
   ```bash
   cd /tmp && sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE ROLE hanhtrinh LOGIN PASSWORD '<mật khẩu>'"
   cd /tmp && sudo -u postgres createdb -O hanhtrinh hanhtrinh
   ```
4. **Máy chủ:** `SSH_TARGET=<user>@<SERVER_65_IP> SSH_OPTS="-p <SSH_PORT> -i <key>" bash infra/deploy.sh setup`
   (user `hanhtrinh`, nginx vào nhóm `hanhtrinh`, thư mục, unit, timer backup, lệnh activate; không ghi secret).
5. **Env:** ghi `/etc/hanhtrinh/production.env` như trên (`install -m 640 -o root -g hanhtrinh`).
6. **User deploy cho CI:** chép `infra/` lên server rồi chạy `bash infra/setup-deploy-user.sh < hanhtrinh-deploy.pub`
   bằng root. Đặt secret `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` và environment
   `production` trên GitHub.
7. **Phát hành:** push `main`, rồi `tools/deploy-prod.sh hanhtrinh-next` (xem dưới).

## Phát hành

Push lên `main` chỉ chạy `ci` (lint, typecheck, test, build). Deploy bằng `tools/deploy-prod.sh` của workspace
`hoandat-app` (hoặc `gh workflow run deploy.yml`); mỗi tối **23:10 giờ Việt Nam** (`cron: "10 16 * * *"`) workflow tự
chạy nếu `main` đi trước lần deploy thành công gần nhất. Workflow lấy đầu `main` (không chờ `ci`), build, đóng gói
(`infra/pack-release.sh`: server bundle, web build, `packages/` có migration, `infra/`; không gửi `node_modules`),
upload bằng `hanhtrinh-deploy` vào `/var/www/hanhtrinh/ci-incoming/<id>` rồi chạy
`sudo /usr/local/sbin/hanhtrinh-activate-incoming <id>`, cuối cùng kiểm từ ngoài: trang chủ 200, `/healthz`, `/RELEASE`
trả đúng mã release.

`infra/activate-incoming.sh` (root, `flock` trên `/run/hanhtrinh-activate.lock`). Root **không bao giờ xử lý cây file
mà user khác còn chạm được** (đổi tên thư mục không đuổi được tiến trình đang giữ cwd trong đó):

1. Chép bản upload bằng `tar` đọc dưới quyền `hanhtrinh-deploy` vào thư mục mới `mktemp -d` chỉ root vào được
   (`--no-same-owner --no-same-permissions`, umask 077), rồi xoá `ci-incoming/<id>`. Từ chối nếu có link hay file đặc
   biệt, hoặc thiếu bundle, migration, script backup.
2. `pnpm install --prod` cho `@hanhtrinh/server` **bằng user `hanhtrinh`** (không bao giờ bằng root) trong bản sao
   scratch của user đó, qua `systemd-run --uid --gid --wait --pipe --collect -p PrivateTmp=yes`: xong là mọi tiến trình
   con bị dừng. Kết quả chép về root theo đúng cách ở bước 1. Link chỉ được nằm trong `node_modules` và phải trỏ vào
   trong cây.
3. Ghi `RELEASE`, đặt quyền `root:hanhtrinh`, thư mục 750, file 640 (không ai ngoài root ghi được); kiểm lại từng file
   (chủ root, không bit ghi nhóm/khác) rồi mới đổi `app/` (giữ `app.prev`).
4. Bật timer backup, restart `hanhtrinh-server` và đợi 20 giây tới khi `/healthz` trả lời **từ chính tiến trình của
   unit** (`MainPID` đang nghe cổng 4880; tiến trình lạ giữ cổng không làm xanh giả). Không lên thì tự đổi về
   `app.prev`, restart rồi thoát mã khác 0. Server không trả mã release; mã release kiểm từ ngoài qua `/RELEASE` (nginx).

Fd của khoá không truyền cho `runuser`/`systemd-run`. Lỗi giữa chừng thì thư mục tạm và bản upload đều bị xoá.
`bash infra/activate-incoming.test.sh` (chạy trong `ci`, Linux) kiểm bước chép và các bước kiểm cây: thư mục 0777, link
`RELEASE` ra ngoài, FIFO, archive dựng sẵn ghi xuyên link hay có `..`, link `node_modules` ra ngoài cây.

Bản upload **không đổi được máy chủ**: unit systemd, site nginx và chính lệnh activate chỉ cài bằng
`infra/deploy.sh setup` từ máy dev qua SSH admin. Activate chỉ so sánh: unit hay nginx của bản upload khác bản đang cài
thì in cảnh báo và vẫn kích hoạt code. Lý do: khoá deploy nằm trên GitHub; nếu lộ, bản upload không được là đường lên
root. Đổi unit hay nginx thì sau khi push chạy `deploy.sh setup`, rồi mới deploy.

**Dự phòng khi CI hỏng:** `SSH_TARGET=<root>@<SERVER_65_IP> SSH_OPTS=... bash infra/deploy.sh release`. Script từ chối
worktree chưa sạch và commit chưa lên `origin/main`, chạy gate và build ở máy dev, upload bằng `hanhtrinh-deploy` như CI
rồi chạy lệnh activate **đã cài**. Lệnh dự phòng không cài activate từ bản upload: đổi `infra/activate-incoming.sh` thì
chạy `deploy.sh setup` trước. `setup` giải nén `infra/` vào thư mục `mktemp -d` riêng, không dùng đường `/tmp` cố định.

**Quay lại bản trước bằng tay:** `cd /var/www/hanhtrinh && rm -rf app && mv app.prev app && systemctl restart hanhtrinh-server`.
Database chỉ nhận migration giữ được bản trước chạy tiếp. **Không quay về bản cũ hơn `160ff4f`**: các bản
trước `85c5a32` không đọc được nhật ký và ghi chú lương đã mã hoá, sẽ hiện chuỗi `t1.…` như nội dung thường; còn
`85c5a32` có thể ghi nội dung người dùng vào log khi lệnh ghi database lỗi.

**CSP.** Trang có đúng một script inline: script theme dùng chung của `@achoo254/app-shell` trong `<head>` (đặt
`data-theme` trước lần vẽ đầu để trang tối không loé sáng). `script-src` của `$hanhtrinh_csp` cho phép đúng script đó
bằng hash, cùng beacon Cloudflare. `apps/web/theme-bootstrap.test.ts` đỏ khi hash cũ (ví dụ sau khi nâng app-shell) và
in hash mới. `img-src` thêm `lh3.googleusercontent.com` và `avatars.githubusercontent.com` cho ảnh đại diện trong menu
tài khoản. Sau release, mở `https://hanhtrinh.hoandat.com/`: console không có lỗi CSP, đổi sáng/tối ở footer chạy.

## Kiểm sau phát hành

- `curl -fsS https://hanhtrinh.hoandat.com/healthz` → `ok`; `curl -fsS https://hanhtrinh.hoandat.com/RELEASE` → mã release.
- Đăng nhập, thấy "Chào <tên>" và menu tài khoản; đăng xuất về trang khách.
- Backup: `systemctl list-timers hanhtrinh-db-backup.timer`; chạy thử `systemctl start hanhtrinh-db-backup.service`
  rồi `ls -l /var/www/hanhtrinh/backups` (tệp 640, chủ `hanhtrinh`).
- Log: `journalctl -u hanhtrinh-server -u hanhtrinh-db-backup`. Log không ghi `sub`, token hay nội dung người dùng.

## Khôi phục từ backup

Ghi dữ liệu lên prod phải hỏi chủ sở hữu trước. Khi đã được duyệt: dừng `hanhtrinh-server`, rồi
`pg_restore --clean --if-exists --no-owner -d hanhtrinh <tệp .dump>` bằng role `hanhtrinh` (biến `PG*` lấy qua
`. /var/www/hanhtrinh/app/infra/pg-env.sh`), khởi động lại server.

**Chữ riêng tư (`journal_entries.content`, `salary_changes.note`).** Mỗi lần khởi động trên Postgres, trước khi nhận
request, server mã hoá mọi giá trị còn là chữ thường (`apps/server/src/career/seal-stored-texts.ts`), nên khôi phục
backup cũ xong là dữ liệu tự được mã hoá lại. Lỗi một dòng thì không dòng nào đổi và server không khởi động. Không sửa hai
cột này bằng SQL (bản mã gắn với tài khoản và id của dòng): sửa trên web hoặc qua MCP. Backup chỉ dùng được khi có đúng
`MONEY_KEYS` đã mã hoá nó.
