# Triển khai v1.0 — Vercel Hobby và Neon Free

## Luồng phát triển, UAT và PROD

1. Lấy SHA từ lần release PROD đã nghiệm thu gần nhất. Tạo branch tính năng từ SHA đó và mở PR
   vào `main`. `main` chứa mã đã review và có thể đi trước bản đang chạy trên PROD.
2. Sau khi CI và review đạt, merge PR. Chạy workflow [UAT](../.github/workflows/uat.yml) từ
   `main`. Ghi lại SHA, run ID và URL UAT từ GitHub Actions.
3. Nghiệm thu trên URL UAT. Xác nhận commit đang được kiểm thử trước khi ghi kết quả vào PR
   hoặc phiếu release. UAT là môi trường dùng chung, nên tránh deploy ứng viên khác trong
   lúc đang nghiệm thu.
4. Chạy workflow [Production API and web release](../.github/workflows/api-migrate.yml) từ
   `main`, nhập `release_sha`, `uat_run_id` và xác nhận `uat_accepted` khi đã duyệt checklist.
   Cổng phát hành kiểm tra workflow UAT, bước smoke test, SHA và lịch sử `main` trước khi job
   deploy được cấp secrets PROD. Nếu tính năng thay đổi sau nghiệm thu, chạy UAT lại với SHA mới.
5. Sau smoke test tự động, nghiệm thu trên PROD và ghi kết quả cùng SHA vào phiếu release.
   Kiểm tra đăng nhập, dữ liệu cũ, ghi và tải lại bản ghi thử được phép. Với tính năng có cờ
   bật riêng, chỉ thử chức năng thật trong phạm vi đã bật. Dùng SHA đã nghiệm thu này làm
   điểm bắt đầu cho nhánh tính năng tiếp theo.

### Cấu hình môi trường UAT

| Nơi cấu hình | Thiết lập |
| --- | --- |
| Vercel | Hai project riêng cho API và web UAT. Web có hostname cố định chứa rewrite đến deployment API UAT của cùng ứng viên. Tắt auto-deploy từ Git cho các project do Actions quản lý để lần push không đổi bản đang nghiệm thu. |
| Neon | Project ngoài PROD và branch có tên `uat` riêng, khởi tạo từ DB trống hoặc dữ liệu giả. Dùng pooled URL cho runtime và direct URL cho migration. |
| GitHub | Environment `uat`, chỉ nhận deploy từ `main`. Environment `api-production` tiếp tục giữ secrets PROD. Khi gói GitHub hỗ trợ, có thể thêm reviewer cho environment PROD để yêu cầu người duyệt độc lập. |
| Google OAuth | Khai báo origin web UAT và dùng client ID đã cấu hình cho UAT. |

Trong environment `uat`, đặt variables `VERCEL_ORG_ID`, `VERCEL_API_PROJECT_ID`,
`VERCEL_WEB_PROJECT_ID`, `WEB_ORIGIN`, `GOOGLE_CLIENT_IDS`, `VITE_GOOGLE_CLIENT_ID`,
`NEON_PROJECT_ID`, `NEON_BRANCH_ID` và `NEON_ENDPOINT_ID`. Đặt secrets
`VERCEL_UAT_API_TOKEN` và `VERCEL_UAT_WEB_TOKEN` giới hạn theo từng project.
`DATABASE_URL`, `DIRECT_URL`, `NEON_API_KEY` và `JWT_SECRET` cũng dành riêng cho UAT.

Khai báo repository variables `PRODUCTION_API_PROJECT_ID`, `PRODUCTION_WEB_PROJECT_ID`,
`PRODUCTION_WEB_ORIGIN` và `NEON_PRODUCTION_PROJECT_ID` để guard từ chối nhầm đích.
Đặt `UAT_ENABLED=true` sau khi các giá trị match đúng tài nguyên và đã kiểm tra quyền token.

### Checklist UAT và khôi phục PROD

- Xác nhận homepage, API health qua rewrite và API sổ trả 401 khi chưa đăng nhập.
- Đăng nhập Google bằng tài khoản thử, tạo khoản chi, tải lại, đối chiếu ví, sổ và báo cáo.
- Kiểm tra chức năng của PR trên dữ liệu UAT. Muốn thử webhook SePay, đặt secret tùy chọn
  `SEPAY_UAT_CONNECTION` theo cấu trúc JSON trong [.env.example](../.env.example), dùng đúng
  user, sổ, ví và danh mục UAT cùng secret HMAC riêng. Cấu hình đích webhook là hostname web UAT
  cố định cộng `/api/v1/webhooks/sepay/<connectionId>`. Rewrite chuyển request đến API UAT.
  Workflow UAT bật route này khi có secret;
  pipeline PROD không truyền cấu hình thử nghiệm.
- Ghi lại deployment web và API PROD đang phục vụ trước khi phát hành. Nếu smoke hoặc nghiệm
  thu PROD không đạt, đưa cặp deployment trước trở lại phục vụ sau khi kiểm tra tương thích
  schema. Dùng migration tương thích ngược để bản cũ vẫn đọc/ghi được trong lúc khôi phục.
  Xử lý migration đã áp bằng bản sửa tiến tới nếu cần.

Trạng thái task 5.5 ngày 14/12/2026: đã provision hai Neon Free và bốn Vercel Hobby projects,
main-only GitHub environments/public vars, năm encrypted secrets, policy được chủ dự án cho phép,
hai static preview bootstrap và truy vấn readonly PrismaNeon pooled thực. Chưa nghiệm thu ứng dụng
production đăng nhập Google, PR preview thật với Vercel tokens scoped, hoặc PWA thiết bị thật.
Task vẫn chưa tick. Giữ gói miễn phí, không thêm phương thức thanh toán; đối chiếu
[Neon pricing](https://neon.com/pricing) và [Vercel Hobby](https://vercel.com/docs/plans/hobby) tại lúc
thao tác vì hạn mức có thể thay đổi.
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
5. CLI deploy luôn dùng `--json`; parser chung đọc status ok/deployment.url/READY/target, từ chối bare URL hoặc JSON lỗi mà không in payload. Lấy URL deployment bất biến; Vercel API phải xác nhận READY, đúng API project và metadata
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

## 4. Preview PR cô lập: workflow main, artifact PR và credentials riêng

`.github/workflows/preview.yml` chỉ nhận `workflow_dispatch` từ main và event đóng PR bằng
`pull_request_target` từ main. Không checkout PR trong job có credentials. Chỉ hỗ trợ PR từ cùng
repo, base main; người chạy phải review đúng head SHA trước khi dispatch. Mỗi lần đổi head phải
review và chạy lại; guard kiểm lại PR còn mở/đúng SHA trước khi migrate/publish/gắn alias.

Cần thêm hai **preview-only Vercel projects**, giữ nguyên hai production projects. Dùng cùng Hobby
team, không mở thêm tài khoản hoặc gói trả phí. Tạo đúng **hai project-scoped tokens** riêng cho
preview API và preview web. Token riêng cho mỗi project không được đọc production project hoặc
project preview còn lại. [Tài liệu Vercel hiện tại](https://vercel.com/docs/accounts/access-tokens)
đã hỗ trợ project scope; thông tin community cũ chỉ user/team scope không còn đủ để kết luận.
CLI 65 có owner-lookup fallback trong đường deploy chính; khả năng dùng token project và deploy
prebuilt vẫn phải kiểm chứng thật. Không đổi sang team/full-account token nếu nó thất bại.

Neon dùng project preview riêng, parent trống/chỉ dữ liệu giả, không clone production. Key chỉ có
quyền project preview; guard gọi project production bằng key đó và yêu cầu từ chối truy cập.
Mỗi PR có branch `pr-<n>`, parent phải thuộc chính project preview. Role mới
`<NEON_PREVIEW_ROLE>_pr_<n>` được tạo trong đúng branch, không được có trên parent. Rerun giữ
role/password hiện có, không rotate và không làm API cũ mất kết nối. URL direct chỉ dùng migration;
runtime chỉ nhận pooled URL và JWT ngẫu nhiên riêng lần deploy. Không seed/copy dữ liệu production.
Database của đúng branch PR được chuyển owner sang role PR qua Neon API `PATCH database.owner_name`
sau khi kiểm branch/project/parent, role không kế thừa, tên DB và owner cũ. Readback phải khớp;
rerun đã đúng owner không đổi lại. Với PostgreSQL 15+, owner này có quyền CREATE trên schema public
do `pg_database_owner` sở hữu; kết nối direct còn kiểm current_user và quyền CREATE trước migration.
Không dùng credentials owner của parent cho runtime và không đổi parent hoặc production.

GitHub environment **`api-preview`** phải main-only. Chỉ bước main tin cậy nhận ba secrets:

| Secret | Phạm vi |
|---|---|
| `VERCEL_PREVIEW_API_TOKEN` | đúng preview API project |
| `VERCEL_PREVIEW_WEB_TOKEN` | đúng preview web project |
| `NEON_PREVIEW_API_KEY` | đúng Neon preview project |

Environment có 13 public variables: `PREVIEW_VERCEL_ORG_ID`, `PREVIEW_API_PROJECT_ID`,
`PREVIEW_WEB_PROJECT_ID`, `PRODUCTION_API_PROJECT_ID`, `PRODUCTION_WEB_PROJECT_ID`,
`PRODUCTION_API_ORIGIN`, `PRODUCTION_WEB_ORIGIN`, `PREVIEW_WEB_HOST_PREFIX`,
`NEON_PREVIEW_PROJECT_ID`, `NEON_PREVIEW_PARENT_ID`, `NEON_PRODUCTION_PROJECT_ID`,
`NEON_PREVIEW_DATABASE`, `NEON_PREVIEW_ROLE`. Thêm `PREVIEW_GOOGLE_CLIENT_IDS` và
`VITE_GOOGLE_CLIENT_ID` sau khi có OAuth client ID công khai. Database thực là `expense_tracker`,
role prefix `expense_tracker_owner`. PR/SHA/action/run/repo/main SHA do workflow truyền;
`PREVIEW_CONFIGURATION` chỉ chuyển danh tính công khai sang job build, parser từ chối credentials.

Repository variable **`PREVIEW_ENABLED` mặc định tắt**. Chỉ đặt `true` sau khi kiểm scope thực,
secrets đã được chủ dự án cho phép, Google origins đúng, protection và bootstrap đã kiểm tra. HTTP health của ứng dụng preview được kiểm fail-closed trong lần deploy đầu sau khi bật cờ. Khi tắt, job notice ghi rõ không deploy/không cleanup tự động; manual cleanup vẫn chạy được.
Không tắt cờ khi còn preview resources: cleanup chúng trước và xác minh xong. Nhờ vậy merge PR
chuẩn bị hiện tại không chạy cleanup với environment còn thiếu secrets.

```sh
gh workflow run preview.yml --ref main -f action=deploy -f pr_number=<n> -f sha=<reviewed-head-sha>
# Khi cần dọn PR đã đóng, kể cả lúc feature flag tắt:
gh workflow run preview.yml --ref main -f action=cleanup -f pr_number=<n> -f sha=<closed-pr-head-sha>
```

Thứ tự: main resolve kiểm PR/scopes → build PR trên runner không DB/Neon/Vercel secrets → upload
artifact một ngày → main kiểm artifact cùng PR/SHA/run → migrate → API deploy → main web deploy
và gắn alias `https://<PREVIEW_WEB_HOST_PREFIX>-pr-<n>.vercel.app`. Build web dùng chính origin alias
này trong `VITE_API_URL`; rewrite được main tạo lại, chỉ đến API preview vừa kiểm đúng PR/SHA.
Không đưa bypass/protection token vào frontend hoặc artifact. Metadata READY chưa đủ: HTTP health
phải thật sự thành công trước khi publish web.

Artifact không được có link/junction thoát thư mục, function/config lạ, env nhúng, origin production
hoặc chuỗi credential nhận diện được. Main chỉ copy handler như dữ liệu, không import/chạy handler,
không chạy package scripts/config JS của PR trong job có secrets. Scanner không chứng minh mọi mã
PR là an toàn: owner vẫn phải review head SHA. Migrations lấy trực tiếp qua GitHub tree/blob của SHA
đã review, kiểm blob hash và chỉ nhận regular schema/SQL/lock files. Prisma CLI/config lấy từ main.
Migration cũ của main phải giữ nguyên. Khi reuse branch, checksum `_prisma_migrations` của SQL đã áp
phải khớp SHA256 input hiện tại; SQL đã áp bị amend/xoá/failed sẽ chặn publish. Chủ dự án review
cleanup/recreate preview khi cần; pipeline không reset/drop DB để né lỗi.

Đóng PR sẽ xếp cleanup cùng concurrency group; guard yêu cầu PR đã đóng và kiểm lại trước xoá.
Chỉ deployment có đúng project/PR/repo/component metadata mới bị xoá; alias phải trỏ đúng deployment.
Branch phải đúng preview project/parent/name và không default/protected. Lỗi cleanup được báo đỏ,
không nâng gói hoặc chuyển sang production. Nếu quota miễn phí thực sự không đủ, ghi bằng chứng và
chọn kiểm tra local cho PR đó; không tự suy ra hết quota chỉ vì chưa có credentials.

Trạng thái công khai đã xác minh 14/12/2026: production Neon `restless-truth-71624279`, preview Neon
`fragrant-rain-92539075` (Free, PG16, Singapore, fixed 0.25 CU), preview parent
`br-rapid-dew-bilyesoa` trống. Vercel Hobby team `team_ogPXvXj0MHcQXTk0yvMZ8Z34`: preview API
`prj_aw8lFFJfTZs6im9fwDPySGwFhfJF`, preview web `prj_tHccIQ718HqJ1yNdegzIvo93fQky`; đều Node22,
Root Directory đúng và chưa có Git link tự deploy. Đây là identities công khai, không phải credentials.
Kiểm chứng readonly ngày 14/12/2026: PrismaNeon qua pooled URL production đọc được database
`expense_tracker` và PostgreSQL 16.16 (SELECT với kết quả cast text). Chưa migrate/ghi dữ liệu
hoặc coi truy vấn này là nghiệm thu login/deployment.

Cập nhật quyền đã được chủ dự án cho phép: `api-production` hiện có bốn encrypted secrets
`JWT_SECRET`, `DIRECT_URL`, `DATABASE_URL`, `NEON_API_KEY`; Neon key chỉ có scope production project.
Vercel Authentication đã được tắt và đọc lại `ssoProtection=null` trên đúng bốn project mới;
project cũ không bị thay đổi. Chủ dự án cũng đã cho phép tạo preview Neon key và lưu encrypted
`api-preview/NEON_PREVIEW_API_KEY`, chỉ có scope `fragrant-rain-92539075`. Tổng hiện tại năm
environment secrets (bốn production, một preview); key preview không tạo key/project hoặc đọc project khác.
Không ghi giá trị secret vào repository, artifact hoặc tài liệu.

**Còn chờ:** OAuth client/origins, Vercel deployment tokens và
nghiệm thu token scope/runtime thật. Token preview cần đúng hai project scopes riêng, không dùng production token.
Vercel tự coi deployment đầu của project mới là production. Hai trusted static bootstrap đã xong:
API `dpl_7xxBuBxEYqE9FQNzEacQ8fFH8FAJ`, web `dpl_Bhe9DhtiUFnKZcJQDZDba3U1pbKH`; cả hai READY,
target production, metadata bootstrap=true, root HTTP 200 placeholder và health 404. Chúng không
chứa ứng dụng/DB credentials, không đổi Root Directory/Node22/framework, không là nghiệm thu app.
PR deployments tiếp theo vẫn phải target preview (`null`) và dùng đúng project-scoped token.
CLI stdout bootstrap thực là JSON (kể cả khi không truyền cờ), vì vậy mọi deploy hiện truyền
`--json` và dùng parser chung; sau parse vẫn phải đối chiếu live API/project/SHA/target/HTTP health.
CI Linux sẽ kiểm pack/inspect trên standalone build thực; fixture tests không thay thế bằng chứng
đó hoặc nghiệm thu preview cloud thật.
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
