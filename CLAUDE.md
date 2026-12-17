# CLAUDE.md — Quy tắc làm việc cho AI agent (Codex / Claude Code)

File này quy định **cách làm**. Phạm vi, kiến trúc, dữ liệu, API và danh sách task nằm trong `PROJECT.md`. Codex đọc `AGENTS.md`, nên giữ `AGENTS.md` là symlink tới file này (`ln -s CLAUDE.md AGENTS.md`).

<!-- postman-cli:installation:start -->
Postman CLI is installed on this device, and can be used for API Engineering work.
It is not on PATH; run it as /Users/mav/.local/bin/postman.
<!-- postman-cli:installation:end -->

## 1. Quy trình cho mỗi task

1. Đọc `PROJECT.md` (mục 2 quyết định, 4 đa nền tảng, 8 dữ liệu, 9 API) và chọn **task chưa tick đầu tiên** trong mục 10. Chỉ làm một task mỗi lần.
2. Tạo branch `feat/<số-task>-<mô-tả-ngắn>`, ví dụ `feat/2.4-transfers`.
3. Viết test trước hoặc cùng lúc với code (xem mục 4).
4. Implement trong đúng thư mục theo `PROJECT.md` mục 7. Không tạo cấu trúc mới khi chưa cập nhật mục 7.
5. Chạy toàn bộ kiểm tra ở mục 3; tất cả phải pass.
6. Tick `[x]` task trong `PROJECT.md`. Nếu phát sinh quyết định thiết kế, thêm một dòng vào mục **Nhật ký quyết định** cuối file này.
7. Commit theo Conventional Commits và tóm tắt trong PR: đã làm gì, cách kiểm tra, điểm cần người review chú ý.

Khi task mơ hồ hoặc mâu thuẫn với `PROJECT.md`: dừng, ghi câu hỏi vào `PROJECT.md` mục 11, rồi chuyển sang task khác không phụ thuộc. Không tự đoán quy tắc nghiệp vụ. Theo yêu cầu ngày 16/12/2026, ưu tiên sổ chung (8.1) theo thứ tự mới tại `PROJECT.md` mục 10, sau đó hoàn tất tồn đọng và nghiệm thu tổng thể. Quy tắc ownerId bên dưới là contract v1 hiện có, được mở rộng trong task 8.1 sau khi cập nhật contract dự án; chỉ hỗ trợ VND, đa tiền tệ đã bị loại khỏi phạm vi; import CSV vẫn ngoài phạm vi.

**Vòng lặp hai agent do chủ dự án yêu cầu:** agent triển khai chỉ làm một task mỗi lần;
agent reviewer (`/root`) đọc diff và bằng chứng kiểm chứng, gửi feedback để agent triển khai sửa
đến khi review PASS. Chỉ sau PASS mới tick, commit, tích hợp và chuyển sang task tiếp theo;
tự tiếp tục theo quy trình này đến khi hoàn thành web/PWA v1.0 (Phase 0–5). Khi cần CI thật để
nghiệm thu, có thể commit/push draft sau review cấu hình nhưng chỉ tick sau khi CI đạt và reviewer
xác nhận. Tôn trọng quyền sandbox, yêu cầu credentials thực tế và mốc cloud task 5.5; không
tuyên bố đạt cho kiểm tra không chạy được hoặc chưa có bằng chứng.

## 2. Lệnh thường dùng

```bash
pnpm install
docker compose up -d                 # Postgres
pnpm --filter api db:migrate         # migration DB dev, config đọc .env root
pnpm --filter api db:migrate:test    # apply migration vào DB *_test riêng, có safety guard
pnpm --filter api db:generate        # tạo Prisma Client (được root scripts gọi tự động)
pnpm --filter api db:seed            # dữ liệu mẫu cho user dev
pnpm dev                             # chạy api (:3001) + web (:5173)
# Đăng nhập local không cần Google: POST /api/v1/auth/dev-login (chỉ dev/test),
# hoặc đặt GOOGLE_CLIENT_IDS trong .env để thử nút Google thật.
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter web test:e2e           # Playwright
```

## 3. Definition of Done

- `pnpm lint`, `pnpm typecheck`, `pnpm test` đều pass; không có `// @ts-ignore`, `any` không lý do, hoặc `eslint-disable` không kèm giải thích.
- Có test cho logic mới; mọi endpoint mới có test thành công, test validation lỗi, và test **cô lập người dùng** (user khác nhận 404).
- Thay đổi schema DB đi kèm migration Prisma được commit; không sửa migration đã merge.
- UI mới kiểm tra ở **ba viewport** 390×844 (điện thoại), 820×1180 (tablet), 1440×900 (máy tính), đúng bố cục `PROJECT.md` mục 4.2, và có trạng thái loading, rỗng, lỗi.
- `PROJECT.md` được cập nhật (tick task, sửa API/schema nếu đã đổi).

## 4. Kiểm thử

- Backend: Vitest + `app.inject()` của Fastify trên DB Postgres test thật (không mock Prisma cho test tích hợp). Mỗi file test tự dọn dữ liệu (truncate trong `beforeEach`).
- Xác minh Google ID token đi qua interface `GoogleVerifier` trong `lib/google-verify.ts`; test inject bản giả, không gọi Google thật. Test và E2E đăng nhập bằng `/auth/dev-login`.
- Shared: unit test thuần cho `money.ts`, schema zod, hàm ngày.
- Frontend: Vitest + Testing Library cho component có logic (AmountInput, CalendarMonth, apiClient). E2E chỉ cho luồng chính (task 5.2).
- Test đặt cạnh code: `wallets.service.ts` → `wallets.test.ts`.

## 5. Quy ước code

**Chung**
- TypeScript strict, ESM, Node 22. Đặt tên file `kebab-case`, component `PascalCase.tsx`.
- Schema zod viết **một lần** trong `packages/shared` và import ở cả API lẫn form. Không định nghĩa lại type thủ công.
- Không thêm thư viện mới nếu stack trong `PROJECT.md` mục 6 đã có công cụ tương đương. Nếu thật sự cần, ghi lý do vào Nhật ký quyết định.

**Tiền và ngày**
- Tiền luôn là `bigint` ở backend, chuỗi số nguyên trong JSON, chỉ format ở UI qua `packages/shared/money.ts`. Cấm `Number`/`parseFloat` cho tiền và cấm cột `Float`. v1 chỉ chấp nhận `VND`.
- Cho phép số dư ví âm; không chặn chi/chuyển tiền vì thiếu số dư. Số tiền giao dịch/chuyển tiền vẫn phải > 0. Tổng số dư chỉ cộng ví đang hoạt động, bao gồm số dư âm của các ví đó.
- Cho sửa `initialBalance` của ví đang hoạt động kể cả khi đã có giao dịch: cập nhật số dư đúng chênh lệch, không tự tạo giao dịch cân đối và không thay đổi tổng Thu/Chi.
- Ngày giao dịch là chuỗi `YYYY-MM-DD` (cột `@db.Date`). Không dùng `new Date()` để suy ra "hôm nay" ở backend; client gửi ngày theo múi giờ của người dùng.

**Backend**
- Mỗi module: `*.routes.ts` (khai báo route + schema), `*.service.ts` (nghiệp vụ), `*.repo.ts` (truy cập Prisma). Route không gọi Prisma trực tiếp.
- Truy vấn tài chính lọc theo `ledgerId` lấy từ membership đang hoạt động của người dùng. Middleware giữ khoá sổ và kiểm tra lại membership trong transaction. `X-Ledger-Id` chỉ dùng để phát hiện sổ đã đổi. Không chấp nhận scope hoặc `ownerId` từ body/query.
- Ví và danh mục thuộc một sổ. Khi tạo/sửa giao dịch hoặc chuyển tiền, repo kiểm tra các ID tham chiếu cùng sổ, trạng thái ẩn và loại danh mục theo `PROJECT.md` mục 8.1. ID ngoài sổ trả 404, kể cả trong body hoặc danh sách sắp xếp.
- `DELETE` ví/danh mục chỉ gắn `archivedAt`, kể cả khi đã có giao dịch; loại khỏi danh sách đang hoạt động/bộ chọn. Không xoá dây chuyền lịch sử hoặc loại giao dịch cũ khỏi báo cáo chỉ vì ví/danh mục bị ẩn.
- `POST /transactions` và `POST /transfers` dùng `Idempotency-Key`, lưu kết quả cùng transaction nghiệp vụ theo `PROJECT.md` mục 8.2; kiểm tra cả retry và hai request đồng thời.
- Plugin auth chấp nhận access token từ cookie **hoặc** header `Authorization: Bearer`. Không viết logic chỉ chạy được với cookie.
- Thao tác ghi nhiều bảng (chuyển ví, import) đặt trong `prisma.$transaction`.
- Ném lỗi qua lớp `AppError(code, status, message, details?)`; error-handler chuyển thành định dạng lỗi chuẩn ở `PROJECT.md` mục 9.
- Tổng hợp số liệu (số dư, lịch, báo cáo) tính bằng SQL `GROUP BY`/`SUM`, không kéo toàn bộ giao dịch về Node để cộng.
- **Code API phải chạy được trên serverless (Vercel Function):** không ghi file lên đĩa, không dùng `setInterval`/job nền trong process, không giữ trạng thái giữa các request trong bộ nhớ, PrismaClient tạo một lần ở cấp module. `server.ts` (gọi `listen`) chỉ dùng cho local.

**Frontend**
- Gọi API chỉ qua hook trong `features/<name>/api.ts` (TanStack Query). Query key dạng `['transactions', {from, to}]`; sau mutation invalidate đúng các key bị ảnh hưởng (transactions, stats, wallets, reports).
- `apiClient` chỉ chạy một refresh tại một thời điểm và phối hợp giữa các tab qua `platform/`; mỗi request chỉ retry một lần. Giữ nguyên `Idempotency-Key` khi retry cùng thao tác tạo.
- Component shadcn trong `components/ui/` thêm bằng `npx shadcn@latest add <name>`; tuỳ biến bằng wrapper thay vì sửa file gốc khi có thể.
- Chuỗi hiển thị tiếng Việt, gom vào `src/lib/i18n/vi.ts` để sau này đa ngôn ngữ.

**Responsive và sẵn sàng đóng gói app**
- Thiết kế từ 390px lên, dùng breakpoint Tailwind `md`/`lg`/`xl` theo bảng `PROJECT.md` mục 4.2. Không viết component riêng cho từng thiết bị khi một component responsive làm được.
- Popup/form luôn dùng `ResponsiveSheet`, điều hướng luôn qua `AppShell`. Không dùng `Dialog` hay `Drawer` trực tiếp trong tính năng.
- Không có tương tác chỉ dùng hover; vùng chạm ≥ 44px; input tiền `inputMode="numeric"`; dùng `env(safe-area-inset-*)` cho phần tử dính đáy/đỉnh.
- **Mọi API trình duyệt hoặc native đi qua `src/platform/`** (lưu trữ, đăng nhập Google, lưu file, haptics). Tính năng không gọi trực tiếp `localStorage`, `sessionStorage`, `window.google`, `navigator.*` hay tạo `<a download>`; ESLint chặn các truy cập này ngoài `platform/`.
- URL API lấy từ `VITE_API_URL`, không dùng đường dẫn tương đối `/api`.
- Router dùng đường dẫn chuẩn (không cần hash); mọi màn hình phải mở được trực tiếp bằng URL và khi reload.

## 6. Bảo mật

- Không commit `.env`, secret, token. Mọi biến môi trường mới phải thêm vào `.env.example` và `config/env.ts`.
- Chỉ đăng nhập bằng Google. Server luôn xác minh ID token (chữ ký, `aud` thuộc danh sách client ID, `iss`, `exp`, `email_verified`); không tin thông tin user gửi từ client.
- Refresh token chỉ lưu hash; cookie `httpOnly`, `SameSite=Lax`, `Secure` ở production. Trên app native, token lưu bằng secure storage qua `platform/`, không lưu `localStorage`.
- Xoay refresh token nguyên tử; access JWT chứa ID session và mỗi request được bảo vệ phải kiểm tra session còn hiệu lực trong DB để thu hồi thiết bị có hiệu lực ngay. Chống CSRF và xử lý cookie/Bearer theo `PROJECT.md` mục 9.1; `X-Client` chỉ chọn cách truyền token.
- `/auth/dev-login` phải trả 404 khi `NODE_ENV=production` và có test cho điều này.
- Không log body request của `/auth/*`, ID token, access/refresh token.

## 7. Git

- Conventional Commits: `feat(api): add transfers endpoint`, `fix(web): calendar week starts on Monday`, `test(api): ...`, `chore: ...`.
- Một PR = một task trong `PROJECT.md`. Không gộp refactor lớn vào PR tính năng.
- Không force-push lên `main`; không sửa lịch sử đã push.

## 8. Những điều không làm

- Không thay đổi stack, cấu trúc thư mục hay quy tắc nghiệp vụ mà không cập nhật `PROJECT.md`.
- Không tắt test, giảm coverage, hoặc đánh dấu task xong khi kiểm tra còn đỏ.
- Không xoá cứng dữ liệu người dùng (giao dịch, ví, danh mục) — dùng `deletedAt`/`archivedAt`.
- Không gọi API bên ngoài (tỷ giá, v.v.) khi chưa có task tương ứng.
- Không thêm dịch vụ hạ tầng nào ngoài `PROJECT.md` mục 12 (Vercel Hobby, Neon Free, GitHub Actions), không dùng tính năng trả phí của chúng, và không đưa ra bước nào yêu cầu nhập thẻ thanh toán. Mục tiêu triển khai là 0 đồng.
- Trước task 5.5, mọi thứ chỉ chạy local; không deploy và không tạo tài nguyên cloud.
- Web build không chạy migration. Chỉ pipeline API migrate đúng DB theo môi trường; preview không được nhận credentials hoặc gọi API production. Mỗi PR dùng DB preview riêng nếu còn hạn mức miễn phí, nếu không thì kiểm tra local theo `PROJECT.md` mục 12.4.

## Nhật ký quyết định

| Ngày | Task | Quyết định | Lý do |
|---|---|---|---|
| 2026-12-16 | Phạm vi | Bỏ đa tiền tệ và task 8.2 khỏi kế hoạch triển khai/nghiệm thu; chỉ hỗ trợ VND. Thứ tự: 8.1 → 5.5–5.6 → 6.1–6.2 → 7.1–7.4 → nghiệm thu tổng thể | Chủ dự án yêu cầu bỏ đa tiền tệ; thay thế phần tương ứng trong quyết định kế hoạch trước đó |
| 2026-12-16 | Kế hoạch | Ưu tiên 8.1 sổ chung → 8.2 đa tiền tệ, rồi 5.5–5.6, 6.1–6.2, 7.1–7.4 và nghiệm thu tổng thể; giữ mã task, bổ sung checklist con và câu hỏi nghiệp vụ trong PROJECT.md | Chủ dự án yêu cầu chuyển v2 làm trước, sau đó nghiệm thu tất cả và ghi lại plan; chưa đánh dấu triển khai hay nghiệm thu hoàn tất |
| 2026-12-08 | — | PostgreSQL + Prisma thay vì MongoDB | Dữ liệu quan hệ, cần tổng hợp theo ngày/tháng/danh mục |
| 2026-12-08 | — | Không lưu cột số dư ví, tính bằng SQL | Tránh lệch số liệu; tối ưu sau nếu chậm |
| 2026-12-08 | — | Khởi tạo UI bằng shadcn CLI, tham khảo `satnaing/shadcn-admin` | Ít code thừa, giữ layout responsive riêng |
| 2026-12-08 | — | v1 chỉ đăng nhập Google, chỉ VND; sổ chung và đa tiền tệ để v2; bỏ import CSV PayPay | Chủ dự án chốt |
| 2026-12-08 | — | Đăng nhập bằng Google ID token (`POST /auth/google`) thay vì redirect OAuth | Cùng một luồng cho web và app Capacitor |
| 2026-12-08 | — | Đóng gói app bằng Capacitor, không dùng React Native | Tái sử dụng toàn bộ UI web |
| 2026-12-08 | — | Deploy miễn phí: Vercel Hobby (web + API) + Neon Free, không gắn thẻ | Không phát sinh chi phí; vượt hạn mức thì tạm dừng chứ không tính tiền |
| 2026-12-08 | — | Web gọi API qua rewrite `/api` cùng domain | Cookie hoạt động vì `*.vercel.app` khác subdomain bị coi là khác site |
| 2026-12-08 | Review | DELETE ví/danh mục gắn `archivedAt`, ẩn khỏi danh sách/bộ chọn; giữ lịch sử liên quan | Chủ dự án chốt xoá tạm, không xoá cứng |
| 2026-12-08 | Review | Kiểm tra cùng `ownerId` cho cả bản ghi và mọi ID tham chiếu | Mỗi người có dữ liệu ví/danh mục riêng |
| 2026-12-08 | Review | Thao tác tạo giao dịch/chuyển tiền có `Idempotency-Key` và kết quả lưu trong cùng DB transaction | Chủ dự án đồng ý chống ghi trùng khi retry |
| 2026-12-08 | Review | Refresh nguyên tử, client phối hợp refresh; kiểm tra session và CSRF theo mục 9.1 | Chủ dự án đồng ý bổ sung xử lý phiên đồng thời và thu hồi |
| 2026-12-08 | Review | Chỉ pipeline API migrate; preview có API/DB riêng và không nhận production secrets | Chủ dự án đồng ý cô lập migration theo môi trường |
| 2026-12-08 | Review | Ví đã ẩn không tính vào tổng số dư; lịch sử và báo cáo Thu/Chi vẫn giữ giao dịch chưa bị xoá | Chủ dự án chốt |
| 2026-12-08 | Review | Cho phép số dư âm khi chi/chuyển tiền, số tiền giao dịch/chuyển tiền vẫn > 0 | Chủ dự án chốt |
| 2026-12-08 | Review | Cho sửa số dư ban đầu sau khi phát sinh giao dịch, không tự tạo giao dịch cân đối | Chủ dự án chốt |
| 2026-12-08 | 0.2 | Máy chưa có Docker: kiểm chứng DB bằng PostgreSQL 16 local trong cluster tạm riêng, vẫn cung cấp Compose làm luồng mặc định | Giữ stack, không thay đổi dịch vụ/DB có sẵn; không tuyên bố đã test Docker runtime |
| 2026-12-08 | 1.1 | Fastify 5 + fastify-type-provider-zod 7 + Zod >=4.2; API local đọc .env root qua Node22 env-file | Theo stack đã chốt và compatibility của provider; không thêm thư viện nạp env |
| 2026-12-08 | 1.2 | Prisma 7 với @prisma/adapter-pg + pg cho PostgreSQL local; adapter Neon vẫn để task 5.4 | Prisma 7 yêu cầu driver adapter; Node22.12+ và TS5.9 phù hợp tài liệu chính thức |
| 2026-12-08 | 1.2 | Composite foreign key ràng buộc owner/type và SQL CHECK cho amount > 0, hai ví khác nhau | Bảo vệ tính nhất quán dữ liệu ngay tại DB ngoài validation API |
| 2026-12-08 | 1.3 | Amount/initialBalance giới hạn signed BIGINT; số dư/tổng trả về là chuỗi số nguyên không giới hạn; `parseVnd` chỉ nhận nhóm nghìn bằng dấu chấm | Khớp cột BigInt, tránh tràn khi cộng nhiều ví, tránh nhầm dấu phẩy thập phân |
| 2026-12-08 | 1.4 | Access JWT bằng `jose`, HS256 với allowlist thuật toán, `iss`/`aud` riêng, 15 phút, chứa `sub` + `sid`; refresh token ngẫu nhiên, chỉ lưu SHA-256 | Chủ dự án duyệt `jose`; tránh nhầm thuật toán, refresh token không lộ nếu lộ DB |
| 2026-12-08 | 1.4 | Xoay refresh bằng một `UPDATE ... WHERE hash cũ, chưa thu hồi, chưa hết hạn RETURNING`; request thua trả 401, không thu hồi session, không xoá cookie | Nguyên tử theo mục 9.1; request thua không ghi đè cookie mới của request thắng |
| 2026-12-08 | 1.4 | Gửi đồng thời cookie access và Bearer (hoặc refresh ở cookie và body) → 400 `AMBIGUOUS_CREDENTIALS` | 400 thay vì 401 để client không lặp refresh-retry |
| 2026-12-08 | 1.4 | Cookie host-only: `access_token` path `/api/v1`, `refresh_token` path `/api/v1/auth` | Refresh token chỉ gửi tới refresh/logout |
| 2026-12-08 | 1.4 | Rate-limit `/auth/*` 10 request/phút theo IP, một bộ đếm chung cho mọi route auth, lưu trong bộ nhớ từng instance | Theo mục 12.3; chưa cấu hình trust proxy (task 5.4) |
| 2026-12-08 | 1.4 | `JWT_SECRET` bắt buộc ở mọi môi trường; `GOOGLE_CLIENT_IDS` bắt buộc ở production, rỗng ở dev/test thì `/auth/google` luôn 401 | Không có secret mặc định có thể lọt ra production; dev dùng `dev-login` |
| 2026-12-08 | 1.4 | User đã tồn tại giữ nguyên hồ sơ khi đăng nhập lại; tên Google được chuẩn hoá ≤ 100 ký tự, rỗng thì lấy phần trước `@` của email | Không ghi đè tên người dùng đã sửa qua `PATCH /me` |
| 2026-12-08 | 2.3 | Advisory lock theo owner/operation/key trong DB transaction; hash payload theo thứ tự trường cố định, note vắng chuẩn hoá null | Tuần tự hoá retry đồng thời giữa các instance, lưu kết quả cùng giao dịch và replay trước kiểm tra tham chiếu |
| 2026-12-08 | 2.5 | Overview gồm tổng tháng chọn/tháng trước, top 5 danh mục Chi và số dư ví hiện tại; đọc cùng snapshot Repeatable Read | Chốt contract panel tổng quan, tái sử dụng SQL số dư ví và giữ dữ liệu nhất quán giữa các truy vấn |
| 2026-12-08 | 3.1 | TanStack Router code-based; shadcn CLI Radix Nova, Geist local; Playwright và Testing Library/jsdom cho xác minh UI | Route tree nhỏ, theme thống nhất, không phụ thuộc font mạng; bổ sung công cụ test theo stack đã chốt |
| 2026-12-09 | 3.3 | Web Locks đồng bộ refresh, BroadcastChannel chỉ báo hoàn tất; Google SDK render nút chính thức với callback theo state | Không phát/lưu token trong JS storage; huỷ callback cũ và không suy đoán trạng thái đăng nhập từ thông báo |
| 2026-12-09 | 3.4 | Trong khóa refresh luôn probe /me trước; timeout riêng cho request và phục hồi; production build bắt buộc VITE_API_URL | Tab chờ dùng cookie vừa được tab khác cập nhật, không lặp refresh, không âm thầm trỏ localhost ở production |
| 2026-12-09 | 3.5 | AuthGate phân biệt lỗi mạng và hết phiên; huỷ query/xoá cache khi hết phiên hoặc đăng xuất, returnTo chỉ cho route nội bộ | Không hiện dữ liệu phiên cũ, không vòng lặp redirect; E2E chia nhóm để giữ nguyên rate-limit auth |
| 2026-12-09 | 4.1 | Snapshot lịch luôn kèm tháng; giữ dữ liệu thành công gần nhất có nhãn khi tải/lỗi; ngày hôm nay theo timezone user qua platform | Không nhầm tổng giữa các tháng và không lệch ngày theo UTC |
| 2026-12-09 | 4.2 | Danh sách ngày phân trang cursor, snapshot kèm ngày và khóa sửa khi hiển thị ngày cũ; form sửa có mã phiên mở để bỏ callback đóng cũ | Tránh sửa nhầm ngày và phản hồi đến muộn đóng form mới; form tạo đầy đủ vẫn thuộc 4.3 |
| 2026-12-09 | 4.3 | State, mutation và Idempotency-Key nằm trong session trên ResponsiveSheet; cùng payload lỗi dùng lại khóa, N qua platform | Giữ bản nháp/khóa qua chuyển Drawer–Dialog và tránh ghi trùng khi mất phản hồi; không bắt phím khi đang nhập liệu hoặc có modal |
| 2026-12-09 | 4.4 | Dnd-kit core 6.3.1/sortable 10.0.0/utilities 3.2.2; Mouse/Touch/Keyboard trên tay nắm riêng, ghi thứ tự tuần tự rồi tải snapshot máy chủ | Đáp ứng 4.4, giữ cuộn cảm ứng, không hiển thị lưu thành công giả; form giữ state trên popup, icon chung và màu hex6 an toàn |
| 2026-12-10 | 4.5 | AmountInput signed chỉ cho số dư ban đầu, có nút ± cho bàn phím numeric; ví lấy balance/total từ API, giữ metadata null/legacy khi sửa | Nhập được số âm chính xác tới MIN_INT64 mà không đổi luồng tiền dương; sửa số dư ban đầu không tự tạo giao dịch, overview cache được invalidate để nối ở 4.8 |
| 2026-12-10 | 4.6 | Chuyển ví có controller/key trên ResponsiveSheet, cùng payload lỗi dùng lại khóa; cho chuyển từ ví âm và chỉ lấy số dư mới từ API | Không chuyển trùng khi mất phản hồi/đổi viewport, không chặn thiếu tiền; chuyển giữa ví không làm đổi total hoặc Thu/Chi |
| 2026-12-10 | 4.7 | Shadcn Chart qua CLI/Recharts 3.8.0; chỉ đổi tỷ lệ BigInt 0–10000 sang Number để vẽ, tooltip/bảng giữ tiền gốc; snapshot kèm bộ lọc | Không mất chính xác tiền lớn hoặc gắn dữ liệu cũ vào phạm vi mới. Chart CLI được thu hẹp kiểu payload/function dataKey cho strict lint, không tắt rule; biểu đồ cột luôn là 12 tháng của năm hiển thị |
| 2026-12-10 | 4.8 | Overview chỉ mount/query từ 1280px; snapshot gắn tháng, số dư ví có nhãn hiện tại và cảnh báo dữ liệu lần tải trước khi giữ snapshot | Tránh tải thừa trên màn nhỏ và nhầm Thu/Chi lịch sử với số dư hiện tại; dùng chung invalidation stats để cập nhật sau mọi thao tác ví/giao dịch |
| 2026-12-10 | 5.1 | Vite PWA 2.0.0 generateSW chỉ precache shell/icon; đăng ký/cập nhật riêng trong platform, xác nhận theo tab và chặn khi có bản nháp; mutation always/retry false | Không lưu dữ liệu tài chính offline, không tự gửi khi có mạng lại và không làm mất bản nháp do tab khác cập nhật; review phần local PASS, nghiệm thu Android/iOS giữ chờ URL HTTPS 5.5 |
| 2026-12-11 | 5.2 | E2E ghi qua UI/đọc lại API thật; CI matrix mỗi viewport có PostgreSQL/API riêng, runner dùng chung guard testDatabaseUrl và chỉ dọn tiến trình mình tạo | Giữ nguyên rate-limit, không dùng production credentials, bảo vệ DB/dịch vụ đang chạy; ba viewport và job kiểm tra đầy đủ đã đạt CI thật trước khi tick |
| 2026-12-11 | 5.3 | Log chỉ method/route template/status; tên truy cập chứa nhãn nhìn thấy và tiền đầy đủ, Drawer tự nhận focus, outline phủ cả portal và mobile chừa vùng điều hướng; Lighthouse 13.8 yêu cầu Node 22.19+ | Chặn token trong URL/log, giữ bàn phím và số tiền dễ đọc; 24 snapshot production đạt 100 điểm, summary không chứa phiên hay artifact thô |
| 2026-12-11 | 5.4 | Node HTTP handler mặc định cho Vercel chuyển request vào Fastify singleton sau ready; local factory/listener riêng; Neon pooled adapter 7.10.1, pg cho local/test | Không listen hoặc disconnect theo request; giữ interactive transactions và singleton Prisma |
| 2026-12-11 | 5.4 | Migration thủ công chỉ workflow main và GitHub environment riêng; xác minh Neon branch/endpoint trực tiếp qua API trước deploy migration | Không chạy PR code với secrets; workflow hiện chỉ áp schema main đã review, nối release/PR schema ở 5.5 |
| 2026-12-13 | 5.5 | Production release main cùng immutable SHA: build API không secrets, migrate guard trước prebuilt deploy, kiểm metadata/HTTP health rồi build web không DB và rewrite tới API deployment bất biến | Tránh release trước migration và lệch API/web; tắt Git auto-deploy, preview thực giữ tắt đến khi có credentials cô lập/PR artifact đã review |
| 2026-12-14 | 5.5 | Hai Vercel preview-only projects với token project riêng và Neon preview project/role riêng từng PR; workflow main nhận artifact PR không secrets, schema/SQL như data, cleanup theo metadata | Token project vẫn có quyền production trong cùng project nên không dùng chung production projects; chặn SQL đã áp bị sửa, chưa bật preview trước scope/OAuth/protection acceptance |
| 2026-12-16 | 6.2 | Trang tìm ghi chú riêng mở từ Ghi chép; dùng bộ lọc q trên API giao dịch, tìm nguyên văn và phân trang theo cursor | Giữ từ khoá ngoài URL điều hướng và dùng phạm vi sổ đang hoạt động cho mọi trang kết quả |
| 2026-12-17 | Sửa form Thêm ghi chép trên iPhone | Drawer của form bám theo VisualViewport khi bàn phím đổi chiều cao hoặc iOS cuộn vùng nhìn thấy. Ô nhập chữ dùng cỡ tối thiểu 16px trên điện thoại | Giữ nút Lưu trong vùng còn nhìn thấy khi nhập tiền hoặc ghi chú, đồng thời vẫn cho phép người dùng chủ động phóng to |
| 2026-12-17 | Form và lịch ở 320 px | Tách vùng cuộn các trường khỏi nút lưu, thu gọn tiêu đề khi bàn phím chiếm chỗ và cho bảy cột lịch co theo bề rộng | WebKit mô phỏng iPhone 11 Pro Max qua ở 414 và 320 px, kể cả khi bàn phím chỉ chừa 242 px chiều cao |
| 2026-12-17 | Nền form khi bàn phím iPhone mở | Dùng nền đặc cùng màu form trong vùng phía sau drawer khi bàn phím thu viewport. Nền tài liệu lấy màu form trong lúc drawer mobile mở | Che nội dung phía dưới và giảm lộ nền trắng qua thanh bàn phím trong suốt |
| 2026-12-17 | SePay local | Một kết nối thử qua cấu hình server, adapter SePay tách riêng và dùng operation idempotency dành cho webhook tiền ra | Kiểm chứng ghi đúng một lần bằng nghiệp vụ giao dịch hiện có trên PostgreSQL mà chưa cần migration hoặc tài khoản SePay thật |
| 2026-12-17 | UAT | Phát hành từ SHA main đã qua CI, smoke test ở môi trường UAT riêng và có xác nhận nghiệm thu trước khi nhận secrets PROD | Giữ cùng SHA qua hai môi trường và giữ migration UAT tách khỏi PostgreSQL PROD |
