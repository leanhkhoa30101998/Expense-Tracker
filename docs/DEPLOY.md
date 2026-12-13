# Triển khai v1.0 — Vercel Hobby và Neon Free

Trạng thái task 5.5: cấu hình và pipeline production đang được kiểm chứng. Chưa có bằng chứng
URL cloud, Google OAuth, preview riêng, billing hoặc cài PWA trên thiết bị thật. Không tick task
chỉ vì build/test local đạt. Mọi tài khoản phải giữ gói miễn phí, không thêm phương thức thanh toán.
Đối chiếu [Neon pricing](https://neon.com/pricing) và [Vercel Hobby](https://vercel.com/docs/plans/hobby) tại lúc tạo tài nguyên; hạn mức có thể thay đổi.

## 1. Chuẩn bị tài khoản và project

1. Đăng nhập Vercel và Neon bằng tài khoản của chủ dự án. Kiểm tra Vercel là **Hobby**, Neon là
   **Free**, trang Billing/Payment không có thẻ hoặc phương thức thanh toán. Ghi ngày kiểm tra;
   không chụp/log token, DB URL hoặc thông tin cá nhân. Nếu dịch vụ yêu cầu thẻ, dừng bước đó.
2. Tạo Neon production project ở **AWS Singapore (`aws-ap-southeast-1`)**, PostgreSQL 16,
   branch mặc định `main`, DB/role riêng cho ứng dụng. Lấy pooled URL cho runtime và direct URL
   của chính endpoint cho migration, cả hai `sslmode=require`. Không dùng DB mẫu hoặc dữ liệu
   production làm mẫu preview. API key migration chỉ có quyền project cần thiết.
3. Tạo đúng hai Vercel project production từ cùng repo: API có Root Directory `apps/api`,
   framework Fastify, Node 22, cho phép source ngoài Root Directory; web có Root Directory
   `apps/web`, framework Vite. Vercel Function ở Singapore (`sin1`, đã ghi trong config API).
   Tắt Git automatic deployments **trước khi kết nối repo**; cả hai `vercel.json` cũng đặt
   `git.deploymentEnabled=false`. Không để Git integration chạy release song song với pipeline.
4. Chọn hostname production web cố định, ví dụ `https://<web-project>.vercel.app`; kiểm tra đây
   là domain của đúng web project. `WEB_ORIGIN` phải là nguyên origin HTTPS đó, không có path.
   API deploy dùng hostname bất biến của từng deployment làm đích rewrite, không dùng hostname
   production chung của API. Project IDs và org/team ID là công khai, không phải credentials.
5. Không lưu DB URL, JWT, Neon key hoặc production Vercel token ở repository secrets, PR secrets,
   web project hay Vercel build environment. Pipeline cấp runtime env trực tiếp lúc deploy API.
   API runtime chỉ nhận pooled `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_IDS`, `WEB_ORIGIN`,
   `NODE_ENV=production`; không nhận `DIRECT_URL` hoặc Neon API key.

Không có lệnh nào trong build tự tạo project, đăng ký gói trả phí hoặc chạy migration. Không chạy
`vercel deploy --temporary`. Không dùng `vercel pull` trong release vì nó có thể tải secrets về build.

## 2. GitHub environment và cấu hình

Tạo GitHub environment **`api-production`**, chỉ cho branch `main`; cấu hình required reviewer
là chủ dự án nếu gói repo hỗ trợ. Nếu không có protection miễn phí phù hợp, giữ workflow thủ công,
chỉ người có quyền release chạy sau khi reviewer xác nhận commit/CI; không tự nâng gói.

| Giá trị | Đặt ở đâu | Mục đích |
|---|---|---|
| `DATABASE_URL` | environment secret | pooled Neon URL, chỉ migration guard và bước deploy runtime API |
| `DIRECT_URL` | environment secret | direct cùng endpoint/DB/user, chỉ bước migration |
| `NEON_API_KEY` | environment secret | đọc metadata project/branch/endpoint trước migration |
| `JWT_SECRET` | environment secret | chuỗi ngẫu nhiên >=32 ký tự, chỉ runtime API |
| `VERCEL_TOKEN` | environment secret | chỉ publish prebuilt và xác minh deployment, không build |
| `NEON_PROJECT_ID`, `NEON_BRANCH_ID`, `NEON_ENDPOINT_ID` | environment variables | danh tính production thực từ Neon |
| `VERCEL_ORG_ID`, `VERCEL_API_PROJECT_ID`, `VERCEL_WEB_PROJECT_ID` | environment variables | đúng org và hai project khác nhau |
| `WEB_ORIGIN` | environment variable | HTTPS origin production web cố định |
| `GOOGLE_CLIENT_IDS` | environment variable | danh sách OAuth client ID API chấp nhận |
| `VITE_GOOGLE_CLIENT_ID` | environment variable | OAuth Web client ID công khai |
| `RELEASE_TARGET`, `RELEASE_SHA` | workflow tự đặt | production và immutable `github.sha` |
| `API_DEPLOYMENT_URL` | workflow tự lấy rồi xác minh | URL API vừa publish cùng project/SHA |
| `VITE_API_URL` | riêng bước build web | `${WEB_ORIGIN}/api/v1`, luôn tuyệt đối |
| `MIGRATION_TARGET` | riêng bước migration | production; guard còn kiểm tra GitHub/Neon thực |

Không đặt `NODE_ENV=production` toàn job trước install: cần dev dependencies để build.
GitHub cấp `GITHUB_TOKEN`, `GITHUB_ACTIONS`, `GITHUB_EVENT_NAME`, `GITHUB_REF`,
`GITHUB_REPOSITORY` cho guard. Chúng không thay thế việc kiểm tra metadata Neon.

## 3. Release production cùng một commit

Chỉ release commit đã review/merge vào `main`, CI đủ năm job xanh (checks, ba viewport và standalone build). Từ repo có GitHub CLI:

```sh
gh workflow run api-migrate.yml --ref main
gh run list --workflow api-migrate.yml --limit 5
gh run watch <run-id> --exit-status
```

Có thể dùng Actions → Production API and web release → Run workflow → branch main.
Job checkout chính `github.sha`, được tuần tự bằng group `production-release`, không cancel job
đang migrate. Không thay SHA hoặc checkout PR trong job có credentials.

Thứ tự bắt buộc của workflow:

1. Install lockfile; Vercel API xác minh đúng org/hai project/Node 22/Root Directory/framework và domain WEB_ORIGIN đã verified thuộc chính web project. Sau đó tạo local `.vercel/project.json` chỉ chứa IDs/settings công khai.
2. Vercel CLI **65.0.0** build API `--prod --standalone`, không token/DB/JWT, không pull env;
   generate Prisma client, build shared và API cùng commit. Standalone đóng gói dependencies. Kiểm artifact không chứa dependency ngoài function, runtime Node 22, dưới 250 MB; pin Singapore trong .vc-config và thử HTTP health/auth/production dev-login không mở DB.
3. Guard gọi Neon API: project/branch/endpoint read-write phải khớp direct/pooler URL; production
   chỉ default branch `main`. Sau đó Prisma migrate deploy bằng schema/migrations cùng checkout.
4. Migration thành công mới deploy API `--prebuilt --prod`. `--env NAME` lấy giá trị từ process env
   trong CLI, không nội suy secret vào shell/argv. Không dùng `--build-env` cho credentials.
5. Lấy URL deployment bất biến; Vercel API phải xác nhận READY, đúng API project và metadata
   `releaseSha` bằng commit hiện tại. Gọi HTTP health thực phải 200 và status ok trước khi tiếp tục; chỉ ghi allowlist metadata công khai ra file tạm.
6. Build **shared + web** không DB/Neon/JWT/Vercel token. `VITE_API_URL` trỏ origin web;
   static Build Output API rewrite `^/api/(.*)$` sang API vừa xác minh, giữ `/api/v1/...`;
   sau đó filesystem assets và fallback SPA `/index.html`.
7. Publish web prebuilt cùng SHA. Không upload artifacts hoặc logs chứa credentials.

Helper `apps/api/src/release.ts` từ chối môi trường build có secrets, checkout có `.env`/`.env.*`
(trừ `.env.example`), `.vercel` env files, project link không thuộc hai project release và build
output là symlink/junction hay nằm ngoài checkout. Dùng checkout sạch cho release; không đổi
link hay xoá file môi trường của workspace đang dùng để né guard.

CLI 65 chạy JS trên Windows đã dùng cho local acceptance 5.4. CLI 68/69 gặp lỗi symlink native
builder trên máy Windows này; đây không phải bằng chứng build/deploy cloud của 65 đã đạt.
CI có job Linux standalone thực không credentials; nó kiểm cả artifact và static web packaging bằng metadata tổng hợp, không chứng minh deployment cloud. Windows standalone build local đã dừng vì EPERM tạo directory symlink; không đổi thiết lập bảo mật hệ điều hành để né lỗi.
Tham khảo [Vercel build](https://vercel.com/docs/cli/build),
[prebuilt deploy và runtime env](https://vercel.com/docs/cli/deploy),
[tắt automatic Git deploy](https://vercel.com/docs/project-configuration/git-configuration).

## 4. Preview: giữ tắt cho đến khi cô lập được thật

Workflow production không cung cấp chế độ preview. PR hiện dùng CI/local PostgreSQL riêng;
web PR không được gọi API production. Không coi build schema main vào DB preview là nghiệm thu
schema của PR. Task 5.5 còn chờ preview thực hoặc quyết định bỏ preview cụ thể vì hạn mức miễn phí.

Để bật preview đúng yêu cầu, mỗi PR cần:

- Neon branch `pr-<số-PR>` trong project preview riêng, hoặc project-scoped key không thể truy cập
  production. Dùng DB trống/mẫu giả riêng, không clone dữ liệu nhạy cảm từ production. Neon CLI
  có thể mint profile key giới hạn project: `neon profile create <profile> --mint --project-id <id>`;
  chủ dự án thực hiện mà không in key vào chat/log.
- Build immutable head SHA của PR sau review, trong job **không** DB/Neon/Vercel credentials.
  Orchestrator/migration config phải lấy từ main đáng tin cậy; nhận schema/migration SQL như data,
  không execute JavaScript/config/package scripts của PR trong job có credentials.
- Deploy job chỉ có preview-scoped credentials, kể cả Vercel token. Nếu token preview còn quyền
  production thì không bật pipeline đó. Dùng API/web cùng PR/SHA, literal web origin riêng và
  rewrite tới đúng API deployment riêng. Không fallback sang production khi metadata thiếu/lỗi.
- Khi đóng PR, xoá API/web deployments và branch preview sau khi kiểm đúng PR/project identity.
  Hết quota miễn phí thì bỏ preview PR đó, kiểm tra local và ghi rõ; không dùng chung DB production.

## 5. Google OAuth và cookies

Google Cloud Console → OAuth client loại Web → Authorized JavaScript origins: thêm từng origin
chính xác `http://localhost:5173` và `https://<web-project>.vercel.app`. **Không** nhập wildcard
`https://*.vercel.app`, không nhập `/api/v1` hoặc URL API. Preview cần từng origin literal tương ứng.
Màn consent ở Testing và thêm email chủ dự án làm test user. Hướng dẫn chính thức: [Google Web client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Dùng cùng Web client ID ở
`VITE_GOOGLE_CLIENT_ID` và trong `GOOGLE_CLIENT_IDS`. ID công khai không phải client secret.

Browser luôn gọi `${WEB_ORIGIN}/api/v1`; Vercel rewrite chuyển request và Set-Cookie. Cookie
host-only, HttpOnly, Secure, SameSite=Lax giữ path `/api/v1` và `/api/v1/auth`; không thêm Domain
của API. Kiểm tra login, refresh, logout và CSRF qua origin web thực; không suy ra từ gọi API trực tiếp.
API immutable URL phải truy cập được qua rewrite theo deployment protection của tài khoản; không
nhúng bypass token vào frontend. Nếu protection chặn, dừng release và điều chỉnh cấu hình miễn phí
phù hợp, không bỏ bảo vệ bằng workaround chứa secret ở web.

`trustProxy` hiện chưa bật. Trước khi chọn proxy tin cậy, kiểm chứng IP/header thực qua Vercel
và rewrite (kể cả request giả X-Forwarded-For); không tin header do client trực tiếp gửi. Rate-limit
10/phút theo instance vẫn giữ nguyên, không giảm để làm test xanh.

## 6. Migration lỗi, rollback và nghiệm thu

Migration lỗi phải chặn API/web release. Không tự rollback schema, không chạy reset/drop hoặc sửa
migration đã merge. Kiểm tra trạng thái bằng Prisma migrate status qua môi trường API được bảo vệ,
đối chiếu migration lỗi với DB backup rồi review sửa forward migration. Chỉ dùng migrate resolve
khi chủ dự án đã xác minh DB trạng thái thực và phương án sửa; ghi quyết định, không đánh dấu applied
chỉ để vượt pipeline. Ứng dụng cũ có thể còn phục vụ trong khi migrate: SQL mới phải tương thích.

Nếu API deploy xong nhưng web chưa xong, web cũ vẫn rewrite đến deployment API cũ; giữ tương thích
schema. Chạy lại release cùng commit hoặc sửa forward theo review. Rollback web phải trỏ bộ web/API
cùng SHA đã kiểm chứng; rollback code không rollback DB. Không tự xoá deployment đang phục vụ.

Nghiệm thu cần lưu bằng chứng đã lọc, không token/dữ liệu tài chính:

- Vercel Hobby + Neon Free, region Singapore và không có phương thức thanh toán.
- Production Google login thật → tạo giao dịch → reload thấy dữ liệu; kiểm refresh/logout/cookie/CSRF.
- Preview PR thật dùng API/DB/SHA riêng hoặc ghi rõ opt-out vì quota; thử sai môi trường phải bị chặn.
- Web build không có DB secrets, API migration chạy trước publish cùng SHA; auto Git deploy đã tắt.
- `/wallets`, `/reports`, `/settings` reload không 404; `/api/v1/health` không trả HTML SPA.
- Android Chrome và iPhone/iPad Safari: cài/mở PWA, icon/splash, offline/reconnect, update không mất
  bản nháp. Chromium desktop không thay cho nghiệm thu thiết bị của task 5.1.
