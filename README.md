# Sổ Chi Tiêu

Ứng dụng theo dõi thu chi cá nhân. Phạm vi và các task nằm trong [PROJECT.md](PROJECT.md).

Yêu cầu: Node.js 22 (từ 22.19, tương thích Lighthouse 13.8) và pnpm 10. Phiên bản pnpm được cố định trong `package.json`.

Kiểm tra truy cập (5.3): `pnpm --filter web audit:a11y baseline` ghi nhận trước sửa; `pnpm --filter web audit:a11y final` kiểm tra lại trên web local port 5173 và API thật port 3001. Có thể thay web origin loopback bằng `A11Y_WEB_ORIGIN`. Script dùng Lighthouse 13.8.0 snapshot, một profile Chromium tạm, `disableStorageReset` và người dùng kiểm thử riêng; tạo dữ liệu mẫu qua API, giữ đăng nhập trong 24 trường hợp (6 route × mobile/desktop × sáng/tối). Không lưu cookie, token hoặc báo cáo Lighthouse thô. Summary đã lọc nằm trong `apps/web/node_modules/a11y/`, không đưa vào Git. Lượt final thất bại nếu điểm dưới 90 hoặc còn bất kỳ lỗi audit, kể cả lỗi không tính điểm. Đây là kiểm tra accessibility, không thay thế đo performance hoặc nghiệm thu cài đặt thiết bị thật.

Baseline trước sửa: 24 trường hợp, điểm 96–100; phát hiện nhãn biểu đồ thiếu role và tên truy cập không chứa đầy đủ nhãn nhìn thấy của ngày/giao dịch. Không có lỗi tương phản màu trong 24 snapshot. Kiểm tra bàn phím riêng bằng `pnpm --filter web exec playwright test e2e/accessibility.spec.ts` với API local thật: skip link, focus trong modal/khôi phục sau Escape, outline sáng/tối, nhập giao dịch, sắp xếp danh mục và tooltip biểu đồ 12 tháng bằng phím mũi tên. Lượt Lighthouse production cuối được reviewer chạy sau full build.

Nghiệm thu 11/12/2026: `audit:a11y production-final` trên build production đạt 100/100 ở đủ 24 trường hợp, không còn lỗi audit. 12 kiểm tra production và 3 kiểm tra focus cuối đều đạt; biểu đồ/tooltip trên điện thoại nằm phía trên bottom nav và FAB. Script chờ dữ liệu DOM thành công, font và hai frame thay cho chờ mạng rảnh; summary chỉ giữ route/viewport/theme/điểm/lỗi đã lọc. Logger thực đã xác minh không ghi sentinel query, header, cookie, body hoặc lỗi nội bộ; chỉ ghi phương thức, route template và trạng thái.

```sh
pnpm install
# Chuẩn bị DB dev/test theo mục PostgreSQL và Prisma bên dưới trước khi chạy test.
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Workspace gồm `apps/api`, `apps/web` và `packages/shared`. API Fastify hiện có health endpoint
`http://127.0.0.1:3001/api/v1/health`; web React/Vite chạy tại `http://localhost:5173`.
`pnpm dev` build shared trước rồi chạy watcher của shared cùng hai app và khởi động API.
API dev/start dùng Node.js đọc `.env` ở root; biến đã có trong môi trường được ưu tiên hơn file.
Các lệnh lint/typecheck/test cũng build shared trước để chạy được từ checkout sạch.

```sh
pnpm dev
# Sau khi pnpm build, có thể chỉ chạy API đã biên dịch:
pnpm --filter api start
```

`pnpm test` chạy các test nền tảng API và cấu hình môi trường; lệnh thất bại nếu không tìm thấy test.
Test đặt cạnh mã nguồn theo quy tắc trong [CLAUDE.md](CLAUDE.md).

Husky dùng `pnpm exec lint-staged` trước mỗi commit; hook được kích hoạt bằng script
`prepare` khi cài dependencies trong Git repository. Không tạo tài nguyên cloud trong giai đoạn local.

## PostgreSQL local

Luồng mặc định dùng Docker Compose và PostgreSQL 16:

```sh
cp .env.example .env
docker compose up -d --wait
docker compose exec postgres psql -U expense_tracker -d expense_tracker -c 'SELECT 1 AS connected;'
docker compose stop
```

DB chỉ mở trên `127.0.0.1`; dữ liệu nằm trong named volume `postgres_data` và được giữ khi
dừng container. Mật khẩu trong `.env.example` chỉ là mẫu local. Khi đổi user/password/port/DB,
cập nhật đồng thời `DATABASE_URL` và `DIRECT_URL` trong `.env`. Không dùng `docker compose down -v`
nếu cần giữ dữ liệu.

Nếu máy chưa cài Docker nhưng đã có PostgreSQL 16, có thể dùng một cluster riêng mà không
thay đổi dịch vụ PostgreSQL đang có. Ví dụ trên macOS/Homebrew, chạy trong cùng một terminal:

```sh
task_pg_bin=/opt/homebrew/opt/postgresql@16/bin
task_pg_dir=$(mktemp -d /private/tmp/expense-tracker-pg16.XXXXXX)
"$task_pg_bin/initdb" -D "$task_pg_dir/data" -U expense_tracker --encoding=UTF8 --locale=C --auth-local=trust --auth-host=scram-sha-256 --pwprompt
"$task_pg_bin/pg_ctl" -D "$task_pg_dir/data" -l "$task_pg_dir/server.log" -o "-h 127.0.0.1 -p 55432 -k $task_pg_dir" -w start
"$task_pg_bin/createdb" -h 127.0.0.1 -p 55432 -U expense_tracker -W expense_tracker
"$task_pg_bin/psql" -h 127.0.0.1 -p 55432 -U expense_tracker -W -d expense_tracker -c 'SELECT 1 AS connected;'
```

Chọn mật khẩu local ở bước `initdb`, nhập lại khi được hỏi; cập nhật `.env` với mật khẩu này
và port `55432` cho cả hai URL. Nếu mật khẩu có ký tự đặc biệt, URL-encode phần mật khẩu trong
URL kết nối. Nếu port đã được dùng, chọn port riêng khác và cập nhật mọi lệnh/URL tương ứng.
Ghi lại đường dẫn `$task_pg_dir` để có thể dừng đúng cluster:

```sh
"$task_pg_bin/pg_ctl" -D "$task_pg_dir/data" -m fast -w stop
```

Cluster trong `/private/tmp` dùng cho phát triển/kiểm chứng, có thể bị hệ điều hành dọn;
không lưu dữ liệu cần giữ lâu dài ở đó. Không chạy Docker và fallback trên cùng port.

## Prisma và database test

Prisma 7 dùng adapter `pg` cho DB local. Prisma Client được generate vào
`apps/api/src/generated/prisma` và không commit; các root scripts tự generate trước khi chạy.
CLI config nằm trong `apps/api/src/config/` và đọc `.env` root bằng Node.js, không in credentials.

Tạo thêm database `expense_tracker_test` riêng trên cùng PostgreSQL instance. Với Docker:

```sh
docker compose exec postgres createdb -U expense_tracker expense_tracker_test
```

Với fallback Homebrew, dùng lại `task_pg_bin` từ phần trên:

```sh
"$task_pg_bin/createdb" -h 127.0.0.1 -p 55432 -U expense_tracker -W expense_tracker_test
```

Đặt `TEST_DATABASE_URL` trong `.env` trỏ vào database này (cùng port/user/password với DB dev,
tên DB kết thúc bằng `_test`). Sau đó:

```sh
pnpm --filter api db:validate
pnpm --filter api db:migrate
pnpm --filter api db:migrate:test
pnpm test
```

`db:migrate` dành cho phát triển; `db:migrate:test` chỉ apply các migration đã có vào DB test.
Guard từ chối test URL ngoài loopback, tên DB không kết thúc `_test`, schema khác `public` hoặc
query override host/database. Khi không có `TEST_DATABASE_URL`, chỉ được dùng `DATABASE_URL`
nếu chính URL đó vượt qua guard (CI dùng DB test riêng). Test files chạy tuần tự; trước mỗi
DB test chỉ truncate các bảng ứng dụng trong DB test đã được kiểm tra, không truncate DB dev.
SQL CHECK bổ sung trong migration bảo vệ số tiền > 0 và chuyển giữa hai ví khác nhau;
composite foreign keys bảo vệ cùng chủ sở hữu và đúng loại danh mục. Không sửa migration đã merge.

## Shared contracts

`@expense-tracker/shared` export Zod schemas v1 cho auth/user/session, ví, danh mục, giao dịch,
chuyển tiền, lịch và report filters; các type được suy ra từ schema. Tiền trong API luôn là
chuỗi số nguyên, amount ghi DB là số dương trong signed BIGINT; số dư ban đầu cho phép âm.
`money.ts` parse/format VND hoàn toàn bằng bigint, `dates.ts` kiểm tra ngày thực và tính khoảng
tháng mà không suy ra ngày hiện tại trên server. Các module backend/frontend sẽ dùng các schema
này khi triển khai từng tính năng, thay vì định nghĩa lại type/validation.

## Đăng nhập và phiên

Đặt trong `.env`: `JWT_SECRET` (bắt buộc, ≥ 32 ký tự, ví dụ `openssl rand -base64 48`) và
`GOOGLE_CLIENT_IDS` (danh sách client ID Google cách nhau bằng dấu phẩy; bắt buộc ở production).
Local không cần Google: `POST /api/v1/auth/dev-login` (chỉ dev/test) với header
`Origin: http://localhost:5173`, `X-Client: web` (cookie) hoặc `X-Client: native` (token JSON).
Lần đăng nhập đầu tạo ví "Chi tiêu" và các danh mục mặc định. Web dùng cookie httpOnly
`access_token`/`refresh_token`; native gửi `Authorization: Bearer` và refresh token trong body.
Quy tắc CSRF, mã lỗi và rate-limit xem `PROJECT.md` mục 9.1. Test API dùng verifier Google giả
và DB test thật; helper chung ở `apps/api/src/lib/test-app.ts`.

## CI

GitHub Actions chạy khi push, mở/cập nhật PR hoặc chạy thủ công. Job dùng Node.js 22,
pnpm theo `packageManager` và PostgreSQL 16 service riêng với database `expense_tracker_test`.
Credentials trong workflow là giá trị giả dành riêng cho container CI tạm; không đọc `.env`
hoặc secrets local/production. Sau khi kiểm tra kết nối DB, job chạy lần lượt:
lint/format → typecheck → migration DB test → test → build. Workflow không deploy và không chạy migration production.

## Giao diện web

Web dùng React 19, TanStack Router/Query, Tailwind CSS v4 và shadcn/ui (Radix Nova).
Chạy `pnpm --filter web dev` hoặc `pnpm dev`; `pnpm --filter web build` tạo SPA trong
`apps/web/dist`. Vite đọc biến môi trường từ `.env` ở root. Route chuẩn `/`, `/login`,
`/wallets`, `/reports`, `/settings` mở trực tiếp và reload được qua Vite. Theme sáng/tối
được giữ trong React giữa các route trong phiên giao diện. Lớp nền tảng, API client và đăng nhập
được tích hợp trong các task 3.3–3.5.

AppShell dùng BottomNav + nút thêm trên điện thoại, NavRail trên tablet và Sidebar từ 1280px.
`ResponsiveSheet` dùng Drawer dưới 768px, Dialog từ 768px; form tính năng chỉ dùng wrapper này.
Các màn chưa kết nối dữ liệu hiện trạng thái rỗng rõ ràng, không hiển thị số liệu giả.
Kiểm tra shell bằng `pnpm --filter web test:e2e` (cần API local đang chạy và `pnpm --filter web exec playwright install chromium`; lưu ý rate-limit bên dưới).
Playwright chụp màn sáng/tối và popup ở 390×844, 820×1180, 1440×900; kiểm tra focus trap,
Escape, trả focus, reload URL và điện thoại xoay ngang. Ảnh nằm trong `apps/web/test-results/`.

`src/platform/` là nơi dùng API trình duyệt/native: web không đọc hoặc lưu refresh token trong JS,
`authStorage.getRefreshToken()` luôn trả null và thao tác ghi token bị từ chối; logout thực hiện qua server.
`authCoordinator.runExclusive()` dùng Web Locks trên cùng origin. Trình duyệt không hỗ trợ Web Locks
trả lỗi rõ ràng thay vì giả lập bảo đảm đồng bộ nhiều tab. BroadcastChannel chỉ gửi tín hiệu hoàn tất,
không gửi token; tín hiệu là gợi ý, không tự kích hoạt refresh. Client chờ khoá phải kiểm tra phiên lại
trong khoá trước khi refresh (task 3.4).

`platform.googleSignIn({ container, clientId, signal })` tải Google Identity Services một lần,
render nút Google chính thức với popup và trả ID token từ callback ứng với nút đó. Không tự đăng nhập
hoặc dựa vào One Tap. Component huỷ AbortController khi unmount để dọn nút và bỏ callback cũ;
lỗi tải SDK cho phép thử lại, popup chưa hoàn tất sau 120 giây trả lỗi có thể thử lại. Client ID
được truyền từ cấu hình frontend ở bước đăng nhập 3.5. `saveFile` tải Blob và thu hồi object URL;
haptics web là no-op, `isNative` là false.

ESLint chặn browser storage, `window`/`navigator`/Google API, thuộc tính download (kể cả computed
và JSX), cùng import Capacitor/Capgo ngoài platform. Test files được phép mock browser; DOM bootstrap
và focus qua ref của React vẫn dùng được.

API client JSON dùng `VITE_API_URL` tuyệt đối, ví dụ `http://localhost:3001/api/v1`.
Dev mặc định URL này khi chưa có `.env`; build production yêu cầu cấu hình URL rõ ràng và từ chối
URL tương đối, có credentials/query/fragment. CI chỉ dùng URL localhost cho bước build, không deploy.
`VITE_GOOGLE_CLIENT_ID` là ID công khai, có thể để trống khi kiểm tra local bằng dev-login.

`apiClient.request(path, { method, body, schema, headers, signal, notify })` gửi cookie, `X-Client: web`
và JSON body. Mỗi thao tác POST giao dịch/chuyển tiền tạo một Idempotency-Key nếu caller chưa truyền;
retry giữ nguyên key và chuỗi body. Request không được thoát khỏi origin/base path API đã cấu hình.
401 được gom về một recovery trong cùng client; trong Web Lock client kiểm tra `/me` trước, chỉ gọi
`/auth/refresh` nếu phiên vẫn 401, sau đó retry request gốc đúng một lần. Auth endpoints không tự refresh.
TanStack Query không retry lỗi 401 hoặc abort. `authSession` thông báo hết phiên một lần, khôi phục sau
đăng nhập thành công; lỗi mạng/503 không tự kết luận phiên đã hết hạn.

Mỗi lần fetch và đọc JSON có timeout 15 giây; recovery/đợi khoá tối đa 45 giây. Abort của một caller
không huỷ refresh chung mà caller khác đang cần. `ApiError` giữ status/code/details từ contract lỗi
shared, thông báo an toàn bằng ToastRegion tiếng Việt; dùng `notify: false` cho kiểm tra phiên yên lặng.
Playwright `auth-coordination.spec.ts` mở hai tab thật, giữ refresh đến khi cả hai nhận 401 đầu tiên,
kiểm chứng chỉ một refresh và hai request đều retry thành công nhờ Web Locks.

## Đăng nhập giao diện và kiểm tra local

Các route `/`, `/wallets`, `/reports`, `/settings` kiểm tra `/me` trước khi hiển thị. Khi phiên
hết hạn, client huỷ query đang chạy, xoá toàn bộ cache người dùng và chuyển về `/login`; đường dẫn
trở lại chỉ nhận bốn route nội bộ này. Lỗi mạng giữ màn thử lại, không tự coi là đăng xuất.
Trang Cài đặt hiển thị tên/email của user thật và nút đăng xuất; lỗi đăng xuất cho phép thử lại.

Để dùng nút Google thật, cấu hình `VITE_GOOGLE_CLIENT_ID` bằng ID OAuth công khai đã có,
thêm đúng origin local của web vào cấu hình Google và để `GOOGLE_CLIENT_IDS` của API chứa ID đó.
Nút Google chính thức mở popup; server xác minh ID token trước khi cấp cookie. Thiếu cấu hình
hoặc lỗi tải SDK hiện thông báo có thể thử lại, không có nút dev-login trong giao diện sản phẩm.
Test React dùng SDK giả để kiểm chứng callback, trao đổi token, retry và điều hướng; đây không phải
bằng chứng đăng nhập với tài khoản Google thật. Cần kiểm tra thủ công bước nhấn nút Google và
đăng nhập bằng tài khoản được cho phép khi có cấu hình thực tế.

Playwright local dùng API thật và `/auth/dev-login` để tạo cookie thông qua request fixture,
sau đó kiểm tra guard, reload URL, shell và đăng xuất. Dùng DB dev riêng (không dùng DB `*_test`
đang bị các test tích hợp truncate). Chạy API với `WEB_ORIGIN=http://127.0.0.1:5173`; chạy Vite với
`VITE_API_URL=http://127.0.0.1:3001/api/v1`. Các test dùng origin này để cookie và CSRF khớp nhau.

Giới hạn auth vẫn là 10 request/phút. Khi chạy toàn suite nhiều viewport, cần chia nhóm và đợi hết
cửa sổ rate-limit hoặc khởi động lại riêng API local giữa nhóm; không giảm giới hạn trong ứng dụng.
Các lệnh nghiệm thu được chia như sau, với API local mới khởi động trước mỗi nhóm:

```sh
pnpm --filter web exec playwright test e2e/login.spec.ts --project=phone --project=tablet
# Đợi hết cửa sổ rate-limit hoặc khởi động lại API local, rồi:
pnpm --filter web exec playwright test e2e/login.spec.ts --project=desktop
pnpm --filter web exec playwright test e2e/shell.spec.ts e2e/auth-coordination.spec.ts
```

Nhóm đầu sử dụng 8 request auth, nhóm sau sử dụng 8; test phối hợp hai tab mock API để chỉ kiểm tra
Web Locks, không truy cập DB và không tốn request auth của API local. Business E2E đầy đủ sẽ được
bổ sung ở task 5.2.

## Lịch thu chi

`CalendarMonth` hiển thị tuần từ thứ Hai, ngày cuối tuần màu đỏ và đánh dấu hôm nay theo timezone
của người dùng qua `platform/today`. Hook cập nhật mốc hôm nay khi lấy lại focus hoặc qua kiểm tra
định kỳ trong adapter web; backend không suy ra ngày hiện tại. Điều hướng tháng/năm giới hạn từ
`0001-01` đến `9999-12`; phím mũi tên/Home/End hỗ trợ chọn ngày. Vuốt ngang đủ xa chuyển tháng,
vuốt dọc vẫn cuộn trang; thao tác vuốt không tự chọn ô ngày bên dưới.

`features/stats/api.ts` dùng key `['stats', 'calendar', { month }]` và giữ dữ liệu tháng trước khi
đang tải. Mỗi snapshot mang tháng tương ứng: giao diện ghi rõ tháng đang hiển thị và tháng đang tải,
không gắn tổng cũ vào tiêu đề mới. Lỗi tháng mới giữ snapshot cũ có nhãn và nút thử lại. Chọn ngày
trong lưới cũ sẽ quay lại tháng đó và huỷ request tháng đang chờ. Lỗi tải đầu tiên chỉ hiện lỗi/thử lại,
không tự dựng các tổng 0. Tháng đã tải thành công nhưng rỗng vẫn có lịch và tổng 0.

Tổng chi/thu dùng chuỗi số nguyên từ API và format bằng `bigint` của shared; ô ngày dùng số rút gọn,
có dấu Chi/Thu, nhãn truy cập gồm số tiền đầy đủ. Panel ngày hiện ngày đã chọn, tổng ngày và danh sách ghi chép phân trang cursor. Calendar có vùng chạm tối thiểu 44px, kiểm tra
ba viewport và touch input thật trong Playwright qua:

```sh
pnpm --filter web exec playwright test e2e/calendar.spec.ts
```

Spec lịch mock API/phiên để kiểm tra loading, lỗi, rỗng, snapshot cũ, tiền lớn, dark mode và vuốt;
không dùng request auth thật và không ảnh hưởng rate-limit của các nhóm E2E đăng nhập.

Danh sách ngày dùng `features/transactions/api.ts`, key `['transactions', {from, to}]`. Khi đổi ngày, dữ liệu cũ có nhãn và không thể mở sửa; lỗi tải trang tiếp theo giữ các hàng đã tải. Chạm hàng mở `EditTransaction` trong `ResponsiveSheet`, sửa số tiền/ngày/loại/ví/danh mục/ghi chú; tham chiếu đã ẩn chỉ được giữ nguyên. Xoá có xác nhận và trả focus về tiêu đề ngày. Sau sửa/xoá, query transactions/stats/wallets/reports được invalidate; tiền luôn giữ nguyên độ chính xác bigint. Form tạo ghi chép và CategoryGrid thuộc task 4.3.

Kiểm chứng giao diện danh sách ở ba viewport (mock API, không tiêu thụ quota đăng nhập):

```sh
pnpm --filter web test:e2e day-transactions.spec.ts
```

Form tạo ghi chép dùng `TransactionForm`, `AmountInput` và `CategoryGrid` trong `ResponsiveSheet`. Ngày mặc định lấy lúc mở theo timezone hồ sơ; grid chỉ có danh mục đang hoạt động đúng loại và ví đang hoạt động. AmountInput nhóm hàng nghìn khi gõ, giữ nguyên văn bản sai định dạng để báo lỗi, không chuyển tiền qua Number. Session của form nằm trên popup, giữ bản nháp và Idempotency-Key khi chuyển Drawer/Dialog hoặc lưu lỗi với cùng payload; payload mới hoặc lần tạo thành công kế tiếp có khoá mới. Lưu thành công invalidate transactions/stats/wallets/reports.

Máy tính từ 1280px: phím N mở form, Escape đóng và trả focus về nút thêm. N bị bỏ qua khi đang nhập liệu, có modifier/composition/repeat hoặc đang mở modal; listener nằm trong `platform/keyboard.ts`. Form React state dùng shared createTransactionSchema để tránh thêm thư viện form cho luồng nhỏ. Kiểm tra mock API ba viewport bằng `pnpm --filter web test:e2e transaction-form.spec.ts`; kiểm chứng API thật ở local tách riêng.

Quản lý danh mục ở `/categories` từ Cài đặt: tab Chi/Thu, thêm/sửa tên–biểu tượng–màu và ẩn có xác nhận. Ẩn chỉ loại khỏi bộ chọn; lịch sử vẫn giữ tham chiếu. Type của danh mục đã có được giữ nguyên khi sửa. Registry Lucide dùng chung với CategoryGrid; màu từ API chỉ áp dụng vào style khi là hex6. Form controller nằm trên ResponsiveSheet để giữ bản nháp khi đổi Drawer/Dialog.

Kéo tay nắm hoặc dùng Space, phím mũi tên và Space để đổi thứ tự. Dùng classic `@dnd-kit/core`, `sortable`, `utilities` với Mouse/Touch/Keyboard sensors; chỉ tay nắm tắt touch-action để phần còn lại vẫn cuộn bình thường. Mỗi lần order hoàn tất mới cho thao tác ghi tiếp; nếu lỗi, tải lại thứ tự từ máy chủ, không báo lưu thành công giả. PUT chỉ gửi các danh mục trong tab đang chọn. Kiểm chứng keyboard, mouse, CDP touch và reload qua `pnpm --filter web test:e2e categories.spec.ts`.

Trang Ví (`/wallets`) dùng tổng và số dư hiện tại từ API; số dư âm được giữ chính xác bằng bigint, thẻ ví thành lưới trên máy tính và danh sách trên điện thoại/tablet. `WalletSheet` thêm/sửa tên, số dư ban đầu, biểu tượng/màu và ẩn có xác nhận; bản nháp không mất khi chuyển Drawer/Dialog. Sửa số dư ban đầu chỉ điều chỉnh số dư ví, không tạo ghi chép hay thay đổi tổng Thu/Chi. Ẩn ví loại ví khỏi tổng và bộ chọn nhưng giữ lịch sử.

AmountInput có chế độ signed cho số dư ban đầu, giữ mặc định số dương cho ghi chép. Nút ± cho phép nhập âm với bàn phím numeric trên điện thoại; giới hạn signed BIGINT được kiểm tra bằng shared schema, -0 chuẩn hoá thành 0. Metadata null/legacy được giữ khi không chọn thay đổi. Lưu/ẩn invalidate wallets, transactions, stats (gồm overview) và reports; panel overview được nối ở task 4.8. Kiểm chứng ba viewport với fixture API strict bằng `pnpm --filter web test:e2e wallets.spec.ts`.

Chuyển ví (task 4.6) mở từ toolbar trang Ví khi có ít nhất hai ví đang hoạt động. TransferForm hiển thị số dư nguồn/đích từ API, cho đổi hai ví, chọn ngày mặc định theo timezone và ghi chú. Số tiền luôn dương; ví nhận khác ví gửi; không chặn nguồn có số dư âm hoặc thấp hơn số tiền chuyển. Tổng số dư và tổng Thu/Chi không đổi vì chuyển nội bộ.

Controller/mutation nằm trên ResponsiveSheet; mỗi payload giữ Idempotency-Key khi mất phản hồi hoặc đổi Drawer/Dialog, lần chuyển thành công hoặc payload mới dùng khoá mới. Lưu thành công invalidate transfers, wallets, stats (gồm overview), transactions và reports; số dư hiển thị lại từ API. Khi đóng lúc đang lưu, focus về tiêu đề trang nếu nút mở đang disabled. Test ba viewport/lost response/resize bằng `pnpm --filter web test:e2e transfers.spec.ts`.

Báo cáo (`/reports`) lọc Chi/Thu, năm 0001–9999 và tháng hoặc cả năm. Năm chỉ được áp dụng khi gửi bộ lọc; cả năm bỏ month khỏi request. Snapshot luôn kèm type/year/month; tải hoặc lỗi bộ lọc mới giữ dữ liệu cũ có nhãn phạm vi, không gắn số tiền cũ cho năm/tháng mới. Biểu đồ cột luôn là 12 tháng của năm hiển thị, độc lập bộ lọc tháng của biểu đồ tròn.

ReportChart dùng shadcn ChartContainer được thêm bằng CLI và Recharts 3.8.0. Hình học chỉ chuyển Number sau khi tính tỷ lệ BigInt giới hạn 0–10000; tooltip, bảng chi tiết và tổng luôn dùng chuỗi tiền gốc qua formatVnd. Bảng giữ cả danh mục đã ẩn, màu marker khớp pie, hiển thị đủ 12 tháng; không cần hover để đọc số chính xác. Điện thoại một biểu đồ, tablet biểu đồ+bảng cạnh nhau, desktop cả tròn/cột. Spec API giả ở ba viewport: `pnpm --filter web test:e2e reports.spec.ts`.

Panel tổng quan ở màn Ghi chép chỉ mount và gọi `/stats/overview` từ 1280px. Snapshot gắn tháng, giữ nhãn phạm vi cũ khi tải/lỗi; tổng tháng và tháng trước tách rõ với số dư ví hiện tại. Thu/Chi, top danh mục (kể cả đã ẩn) và số dư âm/tiền lớn đều format từ bigint, không tự cộng lại số dư phía client. Mọi mutation có invalidate stats sẽ cập nhật query overview, gồm chỉnh số dư ban đầu/ẩn ví/ghi chép/chuyển ví. Test boundary1279→1280, trạng thái và cập nhật ví: `pnpm --filter web test:e2e overview.spec.ts`.

PWA (task 5.1) dùng vite-plugin-pwa 2.0.0, manifest standalone, icon any/maskable 192/512, apple-touch-icon 180 và 26 startup PNG cho các kích thước iPhone/iPad ở cả hai hướng. Tài nguyên được tạo từ logo s. bằng vector/canvas; tái tạo bằng `pnpm --filter web pwa:assets` (cần Chromium của Playwright). Android dùng background/theme/icon của manifest; iOS dùng metadata và startup image khớp thiết bị. Chưa xác nhận cài hoặc splash trên thiết bị thật.

Service worker production chỉ precache index.html, JS/CSS/font build và icon công khai. Không runtime cache, không API/auth/JSON tài chính, không lưu query cache hay ghi chép ngoại tuyến, không background sync. Startup PNG chỉ tải theo thiết bị lúc cài, không precache toàn bộ 6MB. Route UI sâu kể cả /login?returnTo=%2Fwallets có offline shell; truy cập lạnh offline cần kết nối lại để xác nhận phiên/xem dữ liệu, không hiện số dư 0 giả. Mutation dùng networkMode always và retry false: lưu khi offline thất bại ngay, giữ bản nháp/key để người dùng tự thử lại, không tự gửi khi mạng trở lại.

Khi có bản cập nhật, ứng dụng hỏi trước khi reload; modal hoặc form chưa gửi chặn nút cập nhật. Chỉ tab đã xác nhận mới được reload; tab khác giữ bản nháp và hỏi riêng, kể cả worker đã activate. Nếu người dùng mở form trong lúc worker activate, ý định cũ bị bỏ và cần xác nhận lại. Hướng dẫn cài Android Chrome/iOS Safari nằm trong Cài đặt; tính năng tự nhắc cài phụ thuộc trình duyệt.

Sau `pnpm build`, chạy `pnpm --filter web test:pwa` để kiểm tra production preview 5174 ở 390×844, 820×1180, 1440×900 (API mock, không phải nghiệm thu API thật). Bộ E2E dev bỏ qua pwa.spec.ts. Preview thực với API đang cho WEB_ORIGIN 5173 phải dừng Vite dev và chạy `pnpm --filter web preview --port 5173`. Không chạy build trong khi đang kiểm tra giao diện do shared artifacts có thể gây reload.

Nghiệm thu thiết bị còn chờ URL HTTPS ở task 5.5: Android Chrome cài/mở standalone/icon maskable/offline/deep URL/cập nhật không mất bản nháp; iPhone/iPad Safari Chia sẻ→Thêm vào Màn hình chính, mở lại portrait/landscape, icon/startup phù hợp, offline/reconnect. Chủ dự án có cả hai nhóm thiết bị; không đánh dấu đạt từ kiểm tra Chromium desktop.

E2E luồng chính (task 5.2) ở `apps/web/e2e/main-flow.spec.ts` dùng API/PostgreSQL thật: đăng nhập qua dev-login dành riêng test, tạo khoản chi 315.000₫ bằng UI, kiểm lịch sau reload, tạo ví 1.000.000₫, chuyển 250.000₫ từ ví âm, kiểm số dư -565.000₫/1.250.000₫ và tổng 685.000₫, rồi đối chiếu báo cáo 315.000₫ Chi/0₫ Thu bằng schema API shared. Mọi thao tác nghiệp vụ ghi đều qua UI, không route.fulfill/mock business API; các GET đọc lại độc lập xác nhận persistence và chuyển ví không tăng Thu/Chi. Email UUID riêng mỗi lượt bảo đảm không phụ thuộc dữ liệu trước. Đây không phải kiểm chứng Google OAuth thật.

Local khi API 3001/Vite 5173 đã chạy đúng WEB_ORIGIN/VITE_API_URL 127.0.0.1: `pnpm --filter web test:main-flow` (hoặc thêm `--project=phone`, tablet, desktop). Mỗi viewport chỉ dùng một request auth; không chạy toàn bộ nhóm auth trên cùng instance trong một cửa sổ rate-limit.

CI matrix ba viewport dùng ba runner/Postgres service/API riêng với DB expense_tracker_e2e_test, migrations test guard và JWT placeholder local, không secret/cloud/deploy. Bước build đặt NODE_ENV=production để tạo đúng bundle/PWA production; API E2E vẫn NODE_ENV=test để dev-login hoạt động. `node scripts/run-main-flow.mjs phone` (hoặc tablet/desktop) chỉ nhận DB PostgreSQL loopback đuôi_test, kiểm TCP 3001 chưa có listener, tự spawn API dist/readiness 30 giây, chạy đúng spec qua Playwright webServer rồi dừng tiến trình mình tạo trong finally. Script từ chối reuse/kill server có sẵn và không in DBURL. Chạy runner cần dừng API/Vite trước và cấu hình NODE_ENV=test, DATABASE_URL/DIRECT_URL/TEST_DATABASE_URL của DB test riêng, WEB_ORIGIN=http://127.0.0.1:5173, VITE_API_URL=http://127.0.0.1:3001/api/v1.

Ảnh luồng chi/báo cáo, trace lỗi và log API được upload theo viewport với retention 3 ngày; không cần tăng rate-limit auth 10/phút. PWA production giữ `test:pwa`/config 5174 riêng, không gộp vào main-flow hay xem mockPWA là API thật.

## API serverless (chuẩn bị task 5.4)

`apps/api/src/app.ts` xuất Node HTTP handler cho Vercel, chờ Fastify singleton sẵn sàng rồi chuyển request vào server nội bộ; `build-app.ts` giữ factory dùng trong test,
`server.ts` chỉ listen local. Prisma là singleton từng instance, không disconnect sau từng request.
URL Neon runtime phải là pooled `ep-...-pooler...neon.tech` với `sslmode=require`; adapter Neon
7.10.1 giữ interactive transactions. Local và test PostgreSQL tiếp tục dùng adapter pg.

Sau khi generate client và build shared, từ thư mục `apps/api` chạy `vercel dev --local --listen 3002`
với Node 22 và các biến API local đã export (không tự đọc `.env` root như `pnpm dev`). `--local`
không link project hay tạo tài nguyên cloud; không chạy lệnh deploy ở task 5.4. `vercel.json`
chọn Fastify và tắt devCommand để kiểm chứng chính entrypoint, thay vì chạy listener local.

Đã kiểm chứng bằng Vercel CLI 65.0.0 trên Node 22.21.1: health, auth guard, dev-login,
ghi/đọc PostgreSQL, số dư `-9007199254740993` chính xác và ẩn ví đều đạt qua cổng 3002.
Trên máy Windows kiểm chứng, CLI native 68/69 lỗi tạo symlink khi cài runtime; CLI 65 dạng
JavaScript chạy được với `--local`, không cần đăng nhập hoặc tạo project.

`pnpm --filter api db:deploy` chỉ dùng config migration bảo vệ riêng, không nạp `.env`, không fallback
DB. Workflow `api-migrate.yml` chỉ chạy thủ công từ `main`, checkout commit main bất biến,
không execute PR code, tuần tự theo môi trường/PR. Secrets chỉ truyền vào đúng bước API migration
qua GitHub environments `api-production` và `api-preview`; không dùng secrets cấp repo cho DB/Neon.
Preview environment không chứa bất kỳ production credentials nào, kể cả Neon API key có quyền
truy cập production. Khi 5.5 cấu hình cloud, dùng quyền/Neon project preview riêng nếu không thể
cấp key giới hạn phù hợp; hết hạn mức miễn phí thì bỏ preview và kiểm tra local.

Guard gọi Neon API để đối chiếu project, branch, endpoint read-write với chính host của cả hai URL;
production chỉ cho default branch `main`, preview chỉ cho branch không default/không protected
`pr-<số-PR>` và xác minh PR còn mở trên repo/base main qua GitHub API. URL direct/pooler phải
cùng DB/user/password, TLS bắt buộc, không cho query đổi host/database/options. Metadata/API lỗi
thì dừng trước migration, không in credentials. Cần khai báo các biến theo `.env.example` trong
environment tương ứng ở 5.5; chưa tạo environment, secrets hay cloud resources trong 5.4.

Workflow chuẩn bị này áp **schema main đã review** vào DB được xác minh, chưa chứng minh schema
của PR hoặc phát hành API. Task 5.5 phải nối migration trước release cùng commit/schema được review,
chặn phát hành khi migration lỗi, và kiểm chứng quyền secrets/preview thực. Build API/Vercel, build
web và CI PR không chạy migration production. Web không nhận DB/Neon secrets; chỉ build frontend.
Cấu hình trustProxy chưa bật: task 5.5 phải xác minh header/IP thực qua Vercel và rewrite trước khi chọn proxy tin cậy; không lấy X-Forwarded-For từ client local làm danh tính rate-limit.
