# PROJECT.md — Sổ Chi Tiêu (Expense Tracker)

Tài liệu này là nguồn sự thật duy nhất (single source of truth) về phạm vi, kiến trúc, dữ liệu, API và kế hoạch thực hiện. Agent (Codex/Claude) đọc file này trước mỗi task, làm đúng thứ tự trong mục **10. Kế hoạch thực hiện**, và tick `[x]` khi task đạt Definition of Done.

---

## 1. Mục tiêu

Xây một ứng dụng ghi lại chi tiêu và thu nhập hằng ngày, chia theo ví và danh mục, xem theo lịch, chuyển tiền giữa các ví và xem báo cáo. Chức năng tham chiếu từ app mẫu `https://sapgiauroi.vercel.app/` ("Expense Management").

Ba yêu cầu nền tảng xuyên suốt:
1. **Một codebase giao diện chạy trên điện thoại, tablet và máy tính** (responsive, không làm ba bản riêng).
2. **Dễ đóng gói thành app iOS/Android** mà không viết lại: web app → PWA → bọc bằng Capacitor (mục 4).
3. **API độc lập với client**, dùng được cho web, app native và client khác sau này.

## 2. Các quyết định đã chốt

| Chủ đề | Quyết định v1 | Để sau |
|---|---|---|
| Đăng nhập | **Chỉ Google** | Sign in with Apple khi phát hành iOS (mục 4.4) |
| Người dùng | Mỗi người một sổ riêng | **v2:** nhiều người dùng chung một sổ |
| Tiền tệ | **Chỉ VND**, không quy đổi tỷ giá | Không triển khai đa tiền tệ |
| Import CSV (PayPay) | Không làm | Backlog |
| Xoá dữ liệu | Xoá mềm: `DELETE` gắn `archivedAt` cho ví/danh mục hoặc `deletedAt` cho giao dịch/chuyển tiền; loại khỏi danh sách đang hoạt động | Khôi phục qua UI |
| Cô lập dữ liệu | Mỗi `ownerId` có ví, danh mục, giao dịch và chuyển tiền riêng; server kiểm tra cả ID bản ghi lẫn ID được tham chiếu | v2: quyền theo sổ chung |
| Tổng số dư | Chỉ cộng số dư ví đang hoạt động (`archivedAt IS NULL`); ví đã ẩn không được tính | — |
| Số dư âm | Cho phép số dư âm sau khi chi hoặc chuyển tiền; không chặn vì thiếu số dư | — |
| Số dư ban đầu | Cho sửa `initialBalance` kể cả khi ví đã phát sinh giao dịch | — |

## 3. Chức năng

| # | Chức năng | Mô tả | Bản |
|---|---|---|---|
| F1 | Đăng nhập Google / đăng xuất | Nút "Đăng nhập với Google"; màn "Welcome back, <tên>" khi đang tải phiên | v1.0 |
| F2 | Lịch tháng (màn chính) | Lịch T2→CN, điều hướng tháng `‹ ›` và năm `« »`, hôm nay highlight, T7/CN màu đỏ, ngày có giao dịch hiện tổng rút gọn. Chọn ngày để xem giao dịch | v1.0 |
| F3 | Tổng tháng | Thanh dưới lịch: tổng chi (đỏ) / tổng thu (xanh) của tháng đang xem | v1.0 |
| F4 | Thêm / sửa / xoá giao dịch | Tab Chi / Thu, số tiền, danh mục, ngày (mặc định hôm nay), ví, ghi chú | v1.0 |
| F5 | Danh mục | Lưới icon. Mặc định chi: Ăn uống, Đi lại, Mua sắm, Bia, Cà phê, Cân đối, Điện-Gas-Internet, Giải trí, Nhà cửa, Du lịch, Sức khoẻ, Thể thao, Sự kiện, Spa, Đầu tư, Khác. Thu: Lương, Thưởng, Phụ cấp, Lãi đầu tư, Thu khác. Thêm/sửa/ẩn/sắp xếp | v1.0 |
| F6 | Ví | Tổng tất cả ví + danh sách ví và số dư. Ví mặc định "Chi tiêu" | v1.0 |
| F7 | Chuyển tiền giữa ví | Ví nguồn → ví đích, hiện số dư hai ví, số tiền | v1.0 |
| F8 | Báo cáo | Lọc Chi/Thu, năm, tháng (hoặc cả năm), biểu đồ tròn / cột; trạng thái trống | v1.0 |
| F9 | PWA | Cài lên màn hình chính, mở như app, có offline shell | v1.0 |
| F10 | Export CSV | Xuất giao dịch theo khoảng ngày | v1.1 |
| F11 | Tìm kiếm | Tìm giao dịch theo ghi chú | v1.1 |
| F12 | App iOS/Android | Đóng gói Capacitor, đăng nhập Google native | v1.2 |
| F13 | Khoá app | Sinh trắc học (thay "FaceID" của app mẫu) | v1.2 |
| F14 | Sổ chung nhiều người | Mời thành viên, phân quyền | v2 |

## 4. Đa nền tảng và đóng gói app

### 4.1 Chiến lược
- **Giai đoạn 1 (v1.0):** React SPA responsive + PWA. Dùng ngay trên trình duyệt điện thoại, tablet, máy tính và "Add to Home Screen".
- **Giai đoạn 2 (v1.2):** bọc chính bản build web đó bằng **Capacitor 8** để ra app iOS/Android, tái sử dụng gần như 100% code giao diện. Không dùng React Native vì phải viết lại toàn bộ UI.
- Mọi thứ phụ thuộc nền tảng đi qua **lớp `src/platform/`** (mục 4.3), nên lúc thêm Capacitor chỉ cần thêm adapter, không sửa tính năng.

### 4.2 Breakpoint và bố cục

Dùng breakpoint Tailwind mặc định; thiết kế từ điện thoại lên.

| Thiết bị | Breakpoint | Điều hướng | Màn Lịch | Form giao dịch | Báo cáo |
|---|---|---|---|---|---|
| Điện thoại | `< md` (< 768px) | Bottom nav 3 tab (Ví · Ghi chép · Báo cáo) + nút `+` nổi | Một cột: lịch → thanh tổng → danh sách ngày | Drawer trượt từ dưới lên | Một biểu đồ, bộ lọc xếp dọc |
| Tablet | `md`–`lg` (768–1279px) | Navigation rail bên trái (icon + nhãn) | Hai cột: lịch bên trái, giao dịch của ngày bên phải | Dialog giữa màn hình | Biểu đồ + bảng danh mục cạnh nhau |
| Máy tính | `≥ xl` (≥ 1280px) | Sidebar có tên app và avatar | Ba vùng: lịch, giao dịch của ngày, panel tổng tháng + số dư ví | Dialog; phím tắt `N` thêm giao dịch, `Esc` đóng | Tròn và cột hiển thị cùng lúc |

Quy tắc chung:
- Nội dung chính giới hạn `max-w-screen-xl`, căn giữa.
- Component responsive dùng chung một API: `ResponsiveSheet` = Drawer trên điện thoại, Dialog từ `md` trở lên (mẫu "Drawer/Dialog" của shadcn). `AppShell` chọn BottomNav / NavRail / Sidebar theo breakpoint.
- Không có tương tác chỉ dùng hover; vùng chạm ≥ 44×44px; hỗ trợ bàn phím và focus rõ ràng trên máy tính.
- Tôn trọng safe area (`env(safe-area-inset-*)`) cho tai thỏ và thanh home trên iOS.
- Xoay ngang trên điện thoại vẫn dùng được (không khoá hướng).

### 4.3 Lớp nền tảng `apps/web/src/platform/`

Tính năng chỉ gọi các interface này, không gọi thẳng `window`, `localStorage` hay plugin native.

| Interface | Web (v1.0) | Capacitor (v1.2) |
|---|---|---|
| `authStorage` (lưu refresh token) | Không lưu ở JS — dùng cookie httpOnly | Keychain/Keystore qua plugin secure storage |
| `authCoordinator` (phối hợp refresh) | Khoá và thông báo giữa các tab cùng origin | Khoá trong cùng tiến trình app |
| `googleSignIn()` → `idToken` | Google Identity Services | `@capgo/capacitor-social-login` |
| `saveFile(name, blob)` (export) | Tải file qua `<a download>` | Filesystem + Share sheet |
| `haptics.tap()` | no-op | Haptics plugin |
| `platform.isNative` | `false` | `true` |

### 4.4 Ràng buộc để app native chạy được (áp dụng ngay từ v1.0)
1. **Đăng nhập bằng Google ID token, không dùng redirect OAuth.** Client (web hoặc native) lấy ID token từ Google rồi gửi `POST /auth/google`; server xác minh bằng `google-auth-library`. Một luồng duy nhất cho mọi nền tảng.
2. **Server hỗ trợ hai cách mang token:** web dùng cookie httpOnly; app native gửi `Authorization: Bearer <access>` và refresh token trong body. Header `X-Client: web|native` quyết định server trả token qua cookie hay trong JSON.
3. **URL API cấu hình được** qua `VITE_API_URL` (luôn là URL tuyệt đối). Bản web production trỏ về chính domain web (Vercel rewrite `/api/*` sang project API, xem mục 12.3); app native trỏ thẳng tới domain API.
4. **CORS** cho phép origin web và `capacitor://localhost`, `https://localhost` (Android).
5. **Không phụ thuộc Service Worker cho logic nghiệp vụ**; SW chỉ cache shell (trong Capacitor, file đã nằm sẵn trong app).
6. Khi phát hành iOS: Apple yêu cầu có **Sign in with Apple** nếu app chỉ cho đăng nhập bằng bên thứ ba như Google. Đã để sẵn cột `appleId` và endpoint dự kiến `POST /auth/apple` (v1.2).

## 5. Giao diện — template

**Tham khảo: `satnaing/shadcn-admin`** (MIT, React + Vite + TypeScript + Tailwind + shadcn/ui). Dùng để lấy theme, cách tổ chức layout và component; **khởi tạo project sạch bằng shadcn CLI**, không clone cả template.

- Nền gradient tím → xanh lá như app mẫu (CSS variables), có dark mode.
- Icon danh mục: lucide-react. Biểu đồ: shadcn `Chart` (Recharts).
- Nhập tiền: `inputMode="numeric"`, tự định dạng `1.234.000 ₫`.
- PWA: `vite-plugin-pwa`.

## 6. Tech stack

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Monorepo | pnpm workspaces | `apps/web`, `apps/api`, `packages/shared` (sau thêm `apps/mobile` cho Capacitor nếu muốn tách) |
| Ngôn ngữ | TypeScript strict | Node.js 22 LTS |
| Backend | Fastify 5 + `@fastify/cookie`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/helmet` | |
| Validation | Zod (chung FE/BE) + `fastify-type-provider-zod` | |
| ORM / DB | Prisma 7 + PostgreSQL 16 | Local dùng `@prisma/adapter-pg` + `pg`; Neon pooled dùng `@prisma/adapter-neon` 7.10.1 |
| Auth | Google ID token (`google-auth-library`) → JWT access 15 phút + refresh token xoay vòng 30 ngày | Refresh token lưu hash trong DB |
| Frontend | React 19 + Vite + TanStack Router + TanStack Query + React Hook Form + Zod | |
| UI | Tailwind CSS v4 + shadcn/ui + lucide-react + Recharts | |
| Ngày tháng | date-fns | Ngày giao dịch dạng `DATE` |
| Test | Vitest, `fastify.inject`, Playwright (3 viewport: 390×844, 820×1180, 1440×900) | |
| App native (v1.2) | Capacitor 8 + `@capgo/capacitor-social-login` | |
| Dev env | Docker Compose (Postgres) | Giai đoạn hiện tại: chỉ chạy local |
| Deploy (miễn phí) | Web + API: **Vercel Hobby** (API chạy dạng Vercel Function) · DB: **Neon Free** | Chi tiết và lý do ở mục 12 |
| Chất lượng | ESLint + Prettier + `tsc --noEmit` + Husky/lint-staged | |

## 7. Cấu trúc thư mục

```
expense-tracker/
├─ .github/workflows/ci.yml, api-migrate.yml, preview.yml # checks/E2E; trusted main production/PR preview
├─ scripts/run-main-flow.mjs      # local-only CI API lifecycle/readiness/cleanup
├─ scripts/check-serverless-build.mjs # standalone artifact/runtime/region check, không DB
├─ docs/DEPLOY.md                 # free cloud setup, secrets, release/preview/rollback
├─ CLAUDE.md / AGENTS.md (symlink) / PROJECT.md / README.md
├─ eslint.config.mjs, eslint-platform-boundary.mjs, eslint-platform-boundary.d.mts
├─ docker-compose.yml, package.json, pnpm-workspace.yaml, .env.example
├─ packages/shared/src/
│  ├─ schemas/          # zod: auth, wallet, category, transaction, transfer, stats, report
│  ├─ money.ts          # parse/format VND bằng bigint
│  ├─ dates.ts          # YYYY-MM-DD, leap year, month bounds, supplied-date → UTC
│  └─ index.ts
├─ apps/api/
│  ├─ prisma/schema.prisma, migrations/, seed.ts
│  ├─ vercel.json       # Fastify runtime/build; không migration
│  └─ src/
│     ├─ app.ts (Vercel HTTP handler + singleton), build-app.ts (factory), server.ts (local listen)
│     ├─ config/        # env, connection/migration/release/preview guards, prisma/prisma-test/prisma-deploy configs
│     ├─ generated/prisma/  # generated by Prisma, ignored by Git
│     ├─ plugins/       # prisma, auth (cookie + bearer), error-handler
│     ├─ modules/<name>/  <name>.routes.ts | .service.ts | .repo.ts | .test.ts
│     │   auth, me, wallets, categories, transactions, transfers, stats, reports, export, bank-webhooks
│     └─ lib/           # dates, errors, google-verify, tokens (JWT/refresh), test-app (helper test)
└─ apps/web/
   ├─ index.html, vite.config.ts, vercel.json, components.json, tsconfig.json, playwright.config.ts
   ├─ scripts/audit-accessibility.mjs # Lighthouse snapshots local, không lưu phiên đăng nhập
   ├─ e2e/                       # responsive shell, auth 2 tab, calendar/day/form states; main-flow API thật (5.2); pwa.spec riêng production
   ├─ capacitor.config.ts         # thêm ở v1.2
   └─ src/
      ├─ main.tsx, router.tsx      # React entrypoint, code-based TanStack routes
      ├─ platform/                # types, index chọn web adapter; auth-coordinator, google-sign-in, viewport, today, keyboard
      ├─ routes/                  # /login, /, /wallets, /reports, /settings, /categories, /search
      ├─ components/ui/           # shadcn
      ├─ components/layout/       # AppShell, BottomNav, NavRail, Sidebar, ResponsiveSheet, ThemeProvider
      ├─ components/              # CalendarMonth, MonthTotalsBar, DayTransactions, EditTransaction, TransactionForm, CategorySheet, category-icons, CategoryGrid, AmountInput, WalletSheet, WalletList, TransferForm, ReportChart, report-model, OverviewPanel, PwaStatus
      ├─ features/<name>/api.ts   # hook auth/stats/transactions/transfers/wallets/categories TanStack Query; auth có AuthGate/AuthSessionBoundary/profile/return-to
      ├─ lib/                     # api-client, auth-session, env, toast, query-client, i18n/vi.ts
      └─ styles/
```

### 7.1 Cấu trúc và giao diện v2

API thêm module ledger, membership và invitation cùng plugin kiểm tra phạm vi sổ. Web mở thẳng sổ hiện tại, thêm màn quản lý thành viên/lời mời và bộ lọc Ghi chép theo người ghi. Shared schema dùng chung giữa API và web. Chi tiết tại [thiết kế sổ nhiều thành viên](docs/SHARED-LEDGER-PLAN.md#contract-dự-kiến-cho-mục-79-của-projectmd).

## 8. Mô hình dữ liệu (Prisma)

Tiền lưu `BigInt` (VND không có xu, 1 đơn vị = 1 đồng). Không dùng `Float`.

Để sẵn đường cho v2 (sổ chung) mà không làm phức tạp v1:
- Mọi truy vấn dữ liệu đi qua repo, luôn lọc theo `ownerId` lấy từ phiên. Ở v2 thay bằng `ledgerId` + kiểm tra quyền tại một chỗ (plugin `scope`).
- Cột `currency` có trên `Wallet` nhưng chỉ cho phép `VND` (validate ở zod).

### 8.0 Contract dữ liệu v2

Ledger chứa dữ liệu tài chính. Membership giới hạn mỗi người có tối đa một sổ đang hoạt động, còn mỗi sổ có thể có nhiều thành viên. API tài chính dùng ledgerId và giữ createdById trên giao dịch/chuyển tiền. `ownerId` là dữ liệu tương thích để định danh nguồn và người thực hiện, không cấp quyền truy cập. Lời mời, gộp và rời sổ cập nhật membership cùng dữ liệu trong transaction. Khi rời, các khoản đi theo người ghi ban đầu. Đối chiếu backup/restore và dữ liệu VND tại 8.1.b.

### 8.1 Quy tắc xoá mềm và sở hữu dữ liệu

- Với v2, phạm vi `ownerId` trong mô tả v1 bên dưới được thay bằng membership đang hoạt động và `ledgerId`. Thành viên sửa được khoản của người khác trong sổ. Xoá mềm giao dịch và huỷ chuyển tiền chỉ dành cho người ghi ban đầu.
- `DELETE` ví/danh mục gắn `archivedAt`; mục đã ẩn không xuất hiện trong danh sách quản lý đang hoạt động hoặc bộ chọn của form. Cho phép ẩn cả khi đã có giao dịch; không trả 409 chỉ vì đã được sử dụng.
- Không xoá dây chuyền giao dịch/chuyển tiền khi ẩn ví hoặc danh mục. Lịch sử và báo cáo vẫn giữ các giao dịch chưa bị xoá cùng thông tin ví/danh mục liên quan; việc ẩn danh mục không thay đổi tổng Thu/Chi.
- Tạo giao dịch/chuyển tiền chỉ được tham chiếu ví/danh mục đang hoạt động của chính `ownerId` trong phiên. Khi sửa giao dịch cũ, được giữ nguyên tham chiếu đã ẩn để sửa tiền/ngày/ghi chú; thay tham chiếu phải chọn mục đang hoạt động. Loại danh mục phải khớp `Transaction.type`; không đổi loại danh mục đã có giao dịch sang Thu/Chi khác.
- Mọi ID từ body/query/path (`walletId`, `categoryId`, `fromWalletId`, `toWalletId`, ID sắp xếp, ...) đều được kiểm tra trong phạm vi người dùng. ID không tồn tại hoặc thuộc người khác trả 404; tham chiếu thuộc mình nhưng đã ẩn không hợp lệ cho thao tác mới trả 422. Kiểm tra và ghi dữ liệu phải bảo đảm nhất quán trong transaction.
- Xoá lặp lại bản ghi thuộc mình trả 204, giữ nguyên mốc xoá ban đầu. Truy vấn/sửa trực tiếp mục đã ẩn trả 404; đọc tham chiếu phục vụ lịch sử được xử lý nội bộ trong repo.

### 8.2 Chống ghi trùng

- V2 định danh kết quả theo `(ledgerId, actorId, operation, key)`. Khi rời sổ, giữ bản ghi chống trùng và chặn phát lại phản hồi chứa tham chiếu từ sổ cũ.
- `POST /transactions` và `POST /transfers` bắt buộc header `Idempotency-Key` (chuỗi 1–128 ký tự). Client tạo một khóa cho mỗi lần người dùng chủ động tạo mới và giữ nguyên khóa khi retry cùng nội dung.
- Lưu kết quả thành công trong `IdempotencyRecord`, duy nhất theo `(ownerId, operation, key)`. Cùng khóa và cùng payload đã chuẩn hoá trả lại HTTP status/body ban đầu; cùng khóa nhưng khác payload trả 409 `IDEMPOTENCY_CONFLICT`. Khóa của người khác hoặc endpoint khác không xung đột.
- Sau xác thực và validation hình dạng request, kiểm tra kết quả đã lưu trước khi kiểm tra trạng thái hiện tại của ví/danh mục; retry một thao tác đã thành công không bị tạo lại hoặc bị từ chối chỉ vì tham chiếu vừa được ẩn.
- Ghi nghiệp vụ và kết quả chống trùng trong cùng DB transaction. Hai request đồng thời cùng khóa chỉ được tạo một bản ghi nghiệp vụ; lỗi validation không lưu kết quả. V1 giữ record chống trùng, không tự dọn theo thời gian.

### 8.3 Schema gốc v1

```prisma
enum TxType   { EXPENSE INCOME }
enum Currency { VND }            // chỉ hỗ trợ VND

model User {
  id           String   @id @default(cuid())
  email        String   @unique
  name         String
  avatarUrl    String?
  googleId     String   @unique
  appleId      String?  @unique   // v1.2 (iOS)
  timezone     String   @default("Asia/Ho_Chi_Minh")
  createdAt    DateTime @default(now())
  wallets      Wallet[]
  categories   Category[]
  transactions Transaction[]
  transfers    Transfer[]
  sessions     Session[]
  idempotencyRecords IdempotencyRecord[]
}

model IdempotencyRecord {
  id           String   @id @default(cuid())
  ownerId      String
  operation    String   // "POST /transactions" | "POST /transfers"
  key          String   @db.VarChar(128)
  requestHash  String   // hash payload đã chuẩn hoá
  responseCode Int
  responseBody Json     // tiền vẫn là chuỗi số nguyên
  createdAt    DateTime @default(now())
  owner        User     @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  @@unique([ownerId, operation, key])
}

model Session {                   // một bản ghi mỗi thiết bị đăng nhập
  id               String    @id @default(cuid())
  userId           String
  refreshTokenHash String    @unique
  client           String    // "web" | "native"
  userAgent        String?
  expiresAt        DateTime
  revokedAt        DateTime?
  createdAt        DateTime  @default(now())
  user             User      @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Wallet {
  id             String    @id @default(cuid())
  ownerId        String
  name           String
  currency       Currency  @default(VND)
  initialBalance BigInt    @default(0)
  color          String?
  icon           String?
  sortOrder      Int       @default(0)
  archivedAt     DateTime?
  createdAt      DateTime  @default(now())
  owner          User      @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  @@unique([ownerId, name])
}

model Category {
  id         String    @id @default(cuid())
  ownerId    String
  type       TxType
  name       String
  icon       String    // tên icon lucide
  color      String?
  sortOrder  Int       @default(0)
  archivedAt DateTime?
  owner      User      @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  @@unique([ownerId, type, name])
}

model Transaction {
  id         String    @id @default(cuid())
  ownerId    String
  walletId   String
  categoryId String
  type       TxType
  amount     BigInt    // > 0, dấu suy ra từ type
  occurredOn DateTime  @db.Date
  note       String?   @db.VarChar(500)
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt
  deletedAt  DateTime?
  @@index([ownerId, occurredOn])
}

model Transfer {
  id           String    @id @default(cuid())
  ownerId      String
  fromWalletId String
  toWalletId   String
  amount       BigInt    // số tiền VND
  occurredOn   DateTime  @db.Date
  note         String?
  createdAt    DateTime  @default(now())
  deletedAt    DateTime?
  @@index([ownerId, occurredOn])
}
```

Schema thực thi đầy đủ nằm tại `apps/api/prisma/schema.prisma` (mẫu trên rút gọn phần relation/index).
Transaction/Transfer dùng composite foreign key gồm `ownerId` để ví/danh mục luôn thuộc cùng
người dùng; foreign key danh mục gồm cả `type` để Thu/Chi khớp loại danh mục. Migration đầu
thêm SQL CHECK cho `Transaction.amount > 0`, `Transfer.amount > 0` và `fromWalletId <> toWalletId`.
Không có CHECK bắt số dư/initialBalance không âm. DB tests chỉ dùng database riêng `*_test`
trên loopback với schema public và chạy tuần tự; guard chặn URL không an toàn trước khi migrate/truncate.

**Số dư ví** = `initialBalance + Σ thu − Σ chi − Σ chuyển ra + Σ chuyển vào` (bỏ bản ghi đã xoá). Tính bằng SQL tổng hợp, không lưu cột số dư.

**Quy tắc số dư đã chốt:**
- `total` tất cả ví chỉ cộng ví thuộc người dùng có `archivedAt IS NULL`, bao gồm cả số dư âm của các ví đó. Áp dụng thống nhất cho `/wallets`, `/stats/overview` và mọi nơi hiển thị tổng số dư. Ví đã ẩn vẫn giữ giao dịch và số dư để phục vụ lịch sử, nhưng không đóng góp vào `total`; báo cáo Thu/Chi vẫn tính các giao dịch chưa bị xoá của ví đó.
- Cho phép chi/chuyển tiền vượt số dư hiện có, kể cả khi ví nguồn đã âm. Không có lỗi "không đủ số dư" hoặc ràng buộc DB bắt số dư không âm. `Transaction.amount` và `Transfer.amount` vẫn phải lớn hơn 0; số dư âm được suy ra từ phép tính.
- `PATCH /wallets/:id` cho sửa `initialBalance` của ví đang hoạt động kể cả sau khi đã phát sinh giao dịch. Số dư ví và `total` thay đổi đúng bằng chênh lệch số dư ban đầu mới và cũ; không sửa giao dịch cũ hoặc tự tạo giao dịch thu/chi cân đối. Lịch và báo cáo Thu/Chi không thay đổi vì thao tác này.

**Lần đăng nhập Google đầu tiên** tạo user và seed: ví "Chi tiêu" và các danh mục mặc định ở F5.

## 9. API (REST, prefix `/api/v1`)

Mọi route trừ `/health` và `/auth/*` yêu cầu đăng nhập. Route tài chính v2 kiểm tra membership theo phiên và lọc theo sổ đang hoạt động. Tiền trong JSON là **chuỗi số nguyên** (`"566000"`).

| Method | Path | Mô tả |
|---|---|---|
| GET | `/health` | Kiểm tra sống |
| POST | `/auth/google` | Body `{ idToken }`. Xác minh với Google (audience = các client ID web/iOS/Android), upsert user, tạo `Session`. Web: set cookie, trả `{ user }`. Native (`X-Client: native`): trả `{ user, accessToken, refreshToken }` |
| POST | `/auth/refresh` | Lấy refresh token từ cookie hoặc body `{ refreshToken }` (gửi cả hai → 400), xoay vòng; trả cùng dạng với `/auth/google` |
| POST | `/auth/logout` | Thu hồi session hiện tại (xác định bằng access token, hoặc refresh token từ cookie/body); luôn 204, web xoá cookie |
| POST | `/auth/dev-login` | **Chỉ khi `NODE_ENV` là `development`/`test`** (production: 404) — body tuỳ chọn `{ email?, name? }`, đăng nhập/seed user giả, dùng cho test và E2E; trả như `/auth/google` |
| GET / PATCH | `/me` | Thông tin user (tên, avatar, timezone) |
| GET / DELETE | `/me/sessions`, `/me/sessions/:id` | `{ sessions }` các phiên đang hiệu lực, có `isCurrent` / đăng xuất từng thiết bị (gắn `revokedAt`, 204; phiên của người khác → 404) |
| GET / POST | `/wallets` | 200: `{ wallets, total }` ví đang hoạt động kèm `balance` (total chỉ cộng ví đang hoạt động, có thể âm) / 201: ví vừa tạo |
| PATCH / DELETE | `/wallets/:id` | 200: ví sau khi sửa (gồm `initialBalance` dù đã có giao dịch) / 204: ẩn (archive), kể cả xoá lặp lại |
| GET | `/wallets/archived` | 200: `{ wallets }` chỉ gồm ví đã ẩn trong sổ đang dùng, cùng số dư tính từ lịch sử |
| POST | `/wallets/:id/restore` | 200: khôi phục ví trong sổ đang dùng, giữ lịch sử và số dư; ngoài sổ trả 404 |
| GET / POST | `/categories?type=EXPENSE` | 200: `{ categories }` đang hoạt động, lọc type tuỳ chọn / 201: danh mục vừa tạo |
| PATCH / DELETE | `/categories/:id` | 200: danh mục sau sửa / 204: ẩn, kể cả xoá lặp lại |
| PUT | `/categories/order` | `[{ id, sortOrder }]`, cập nhật nguyên tử một phần danh sách; 204 |
| GET | `/transactions?from&to&walletId&categoryId&createdById&type&q&cursor&limit` | 200: `{ transactions, nextCursor }`, phân trang cursor |
| POST / PATCH / DELETE | `/transactions`, `/transactions/:id` | 201: tạo (bắt buộc `Idempotency-Key`) / 200: sửa / 204: xoá mềm, kể cả xoá lặp |
| GET / POST / DELETE | `/transfers`, `/transfers/:id` | 200: `{ transfers, nextCursor }` lịch sử / 201: tạo (bắt buộc `Idempotency-Key`) / 204: huỷ mềm, kể cả huỷ lặp |
| GET | `/stats/calendar?month=2026-12` | `{ days: [{ date, expense, income }], totals: { expense, income } }` |
| GET | `/stats/overview?month=2026-12` | 200: `{ totals, previousTotals, topCategories, wallets, total }` |
| GET | `/reports/by-category?type&year&month?` | 200: `{ categories: [{ category, amount }], total }`; bỏ `month` = cả năm |
| GET | `/reports/monthly?type&year` | 200: `{ months: [{ month, amount }], total }`, đủ 12 tháng |
| GET | `/export.csv?from&to` | CSV UTF-8 BOM cho các giao dịch còn hiệu lực trong sổ đang dùng. Gồm hai đầu khoảng ngày, giữ số tiền VND dạng số nguyên và tên người ghi. Vượt 5.000 giao dịch hoặc 4 MiB trả 422 để người dùng thu hẹp khoảng ngày. |

### Contract API v2

Duy trì prefix hiện tại. `GET /ledger` trả sổ đang hoạt động và thành viên. `GET/POST /ledger/invitations` liệt kê và tạo lời mời. `DELETE /ledger/invitations/:id` thu hồi lời mời của người gửi. `POST /ledger-invitations/accept` nhận lời và gộp lịch sử. `POST /ledger/leave` tách người gọi và các bản ghi của họ. Web gửi `X-Ledger-Id` để phát hiện sổ đã đổi. Sau khi sổ tham gia một lần gộp hoặc tách, API yêu cầu header này với thao tác ghi. Ghi chép hỗ trợ lọc `createdById`. Mọi thành viên được sửa giao dịch của nhau, còn quyền xoá mềm thuộc người ghi ban đầu.

Lỗi thống nhất: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": {...} } }` với HTTP status đúng.

Contract dùng chung được khai báo tại `packages/shared/src/schemas/`:
- Write payload là strict object, không nhận `ownerId`, `archivedAt`, `deletedAt` hoặc field nội bộ. POST ví mặc định `currency = VND`, `initialBalance = "0"`; PATCH chỉ giữ field được gửi, không áp dụng các default của POST và từ chối patch rỗng.
- Tiền JSON là chuỗi số nguyên chuẩn: không dấu `+`, số 0 ở đầu, khoảng trắng, dấu phân nhóm/thập phân hoặc `-0`. Amount ghi DB phải > 0 và ≤ `9223372036854775807`; initialBalance trong signed BIGINT. Số dư/tổng hợp trả về có thể vượt giới hạn một cột BIGINT nên dùng schema chuỗi số nguyên không giới hạn 64 bit.
- Ngày là `YYYY-MM-DD` thực, năm `0001`–`9999`; tháng lịch là `YYYY-MM`. Timestamp tạo/sửa/ẩn/xoá là ISO UTC (hoặc null cho flag chưa có). Bộ lọc `from`/`to` bao gồm hai đầu; phân trang mặc định 50, tối đa 100. Report query `year`/`month` từ HTTP được parse sang số, bỏ month là cả năm. Tham số tùy chọn `q` tìm một đoạn nguyên văn trong ghi chú, không phân biệt hoa thường, bỏ khoảng trắng đầu/cuối (1–500 ký tự). Bộ lọc chỉ áp dụng cho giao dịch chưa xoá trong sổ đang hoạt động.
- Danh sách ví trả `{ wallets, total }`; giao dịch trả `{ transactions, nextCursor }`; chuyển tiền trả `{ transfers, nextCursor }`. Giao dịch chứa `wallet` và `category`, chuyển tiền chứa `fromWallet`/`toWallet` để giữ thông tin tham chiếu đã ẩn trong lịch sử; DTO không lộ ownerId, Google/Apple ID hoặc refresh token hash.
- Ví sắp xếp theo `sortOrder`, `createdAt`, `id` tăng dần; danh sách rỗng trả `wallets: []`, `total: "0"`. Tạo/sửa trùng tên ví cùng người dùng trả 409 `WALLET_NAME_CONFLICT` (tên của ví đã ẩn vẫn được giữ theo unique key). Sửa ví đã ẩn hoặc sửa/xoá ID không tồn tại hay thuộc người khác trả 404 `NOT_FOUND`.
- Danh mục sắp xếp theo `sortOrder`, `id` tăng dần. Trùng tên cùng người dùng và loại trả 409 `CATEGORY_NAME_CONFLICT`, kể cả tên đã ẩn; đổi loại danh mục đã có giao dịch (kể cả đã xoá) trả 422 `CATEGORY_TYPE_IN_USE`. Sắp xếp có ID không tồn tại/người khác trả 404; có danh mục của mình đã ẩn trả 422 `CATEGORY_ARCHIVED`; không cập nhật bất kỳ thứ tự nào khi danh sách không hợp lệ.
- Giao dịch sắp xếp `occurredOn DESC, id DESC`; cursor là base64url JSON `{ date, id }` của ranh giới trang và được kiểm tra ID thuộc người dùng, vẫn dùng được sau khi giao dịch ranh giới bị xoá mềm. Cursor sai định dạng trả 400 `INVALID_CURSOR`; ID bộ lọc/cursor không thuộc người dùng trả 404. Lọc ví/danh mục đã ẩn vẫn đọc lịch sử. Tham chiếu mới đã ẩn trả 422 `REFERENCE_ARCHIVED`, loại danh mục không khớp trả 422 `CATEGORY_TYPE_MISMATCH`.
- Chống ghi trùng giao dịch dùng khoá advisory theo `(ownerId, operation, key)` trong DB transaction, lưu kết quả cùng giao dịch. Hash dùng payload có thứ tự trường cố định, note bỏ qua được chuẩn hoá thành null; replay giữ nguyên phản hồi 201 ban đầu kể cả khi giao dịch đã sửa/xoá hoặc ví/danh mục đã ẩn. Không lưu kết quả lỗi validation/nghiệp vụ.
- Chuyển tiền lọc `from`, `to` (gồm hai đầu), `walletId` (nguồn hoặc đích), phân trang `limit`/`cursor` theo `occurredOn DESC, id DESC`; cursor base64url `{ date, id }` được kiểm tra sở hữu, vẫn dùng sau huỷ mềm. Ví đã ẩn vẫn có trong lịch sử. ID ví/chuyển tiền/cursor không thuộc người dùng trả 404; hai ví trùng nhau trả 422 `SAME_WALLET`, ví đã ẩn trả 422 `REFERENCE_ARCHIVED`. Kiểm tra quyền sở hữu trước các lỗi nghiệp vụ. POST dùng cùng cơ chế advisory lock/chuẩn hoá hash như giao dịch nhưng operation riêng; replay giữ phản hồi 201 cũ sau huỷ/ẩn ví. Hai ví khoá FOR SHARE theo ID tăng dần trong DB transaction; không chặn số dư âm.
- Thống kê lịch chỉ trả ngày có giao dịch chưa xoá, ngày tăng dần; tháng rỗng trả `days: []` và tổng 0. Thu/Chi giữ lịch sử của ví/danh mục đã ẩn, không tính chuyển tiền. Overview trả tổng tháng đang chọn và tháng liền trước; `0001-01` có previousTotals bằng 0. Top 5 danh mục Chi gồm `{ category, amount }`, giảm dần theo tổng số tiền và ID tăng dần khi bằng nhau, kể cả danh mục đã ẩn. `wallets`/`total` là số dư hiện tại của ví đang hoạt động, cùng contract `/wallets`, không phải số dư chốt tháng; các truy vấn overview đọc cùng snapshot Repeatable Read. Tiền tổng hợp bằng SQL NUMERIC để không tràn BIGINT.
- Báo cáo danh mục gồm các danh mục có giao dịch chưa xoá trong tháng/năm đã chọn, sắp tổng số tiền giảm dần rồi ID tăng dần; không có dữ liệu trả `categories: []`, `total: "0"`. Báo cáo tháng luôn trả 12 mục từ tháng 1 đến 12, tháng không có dữ liệu có amount 0. Cả hai lọc Thu/Chi theo `type`, giữ giao dịch của ví/danh mục đã ẩn, không tính chuyển tiền; tổng và các nhóm được tính bằng SQL NUMERIC trong một truy vấn nên không tràn BIGINT và cùng snapshot.
- Shared schema kiểm tra hình dạng/kiểu/giới hạn; các quy tắc cùng ví, quyền sở hữu, danh mục sai loại và mục đã ẩn do service xử lý theo HTTP status đã chốt (cùng ví → 422, ID người khác → 404).
- `parseVnd` nhận chữ số hoặc nhóm nghìn bằng dấu chấm, có thể kèm dấu âm và hậu tố ₫/đ/VND; không nhận dấu phẩy, số mũ hoặc nhóm sai. `formatVndShort` chỉ phục vụ hiển thị, làm tròn một chữ số thập phân bằng bigint (nửa đơn vị làm tròn ra xa 0), dùng k/tr/tỷ và nâng 1000k thành 1tr; không dùng kết quả rút gọn để lưu/tính tiền.

### 9.1 Phiên đăng nhập và request đồng thời

- Access JWT chứa ID session. Mọi request được bảo vệ kiểm tra session còn hiệu lực trong DB; logout hoặc thu hồi thiết bị có hiệu lực với cả access token đã cấp, không chờ hết 15 phút.
- Refresh dùng thao tác DB nguyên tử có điều kiện theo hash token hiện tại, `expiresAt` và `revokedAt`; chỉ một request được thay hash và nhận bộ token mới. Refresh token cũ bị từ chối; không thu hồi toàn bộ session chỉ vì một request refresh trùng bị từ chối.
- Client gom các request cần refresh về một lần refresh đang chạy; các request khác chờ kết quả và chỉ retry một lần. Web phối hợp giữa các tab qua adapter `platform/`; tab chờ phải kiểm tra lại phiên sau khi tab khác hoàn thành refresh. Refresh thất bại dẫn tới đăng nhập lại, không lặp vô hạn.
- `X-Client` chỉ chọn cách truyền token, không chứng minh client đáng tin và không thay thế kiểm tra quyền/CSRF. Khi nhận đồng thời cookie access và Bearer, API từ chối request để tránh chọn nhầm phiên.
- Chống CSRF cho luồng web: các request ghi dữ liệu, login, refresh và logout phải có `Origin` trong allowlist, header `X-Client: web` và content type `application/json` khi có body. Từ chối Origin không hợp lệ trước khi thực hiện nghiệp vụ; CORS chỉ cho phép origin cụ thể. Request tự nhận `native` vẫn phải kiểm tra Origin nếu có; request dùng cookie luôn áp dụng kiểm tra CSRF của web. Native không gửi cookie, dùng JSON + token theo mục 4.4.
- Đã triển khai (task 1.4): cookie `access_token` (path `/api/v1`, 15 phút) và `refresh_token` (path `/api/v1/auth`, 30 ngày, trượt khi xoay vòng), host-only, `httpOnly`, `SameSite=Lax`, `Secure` ở production. Access JWT HS256 (`sub` = user, `sid` = session). Native phải gửi `X-Client: native` cho request ghi. Mã lỗi: `UNAUTHORIZED` 401, `AMBIGUOUS_CREDENTIALS` 400 (cookie access + Bearer, hoặc refresh token ở cả cookie và body), `ORIGIN_NOT_ALLOWED` 403, `CSRF_REJECTED` 403, `INVALID_GOOGLE_TOKEN` 401, `ACCOUNT_CONFLICT` 409 (email đã gắn tài khoản Google khác), `RATE_LIMITED` 429 (10 request/phút mỗi IP, dùng chung cho mọi `/auth/*`, bộ nhớ theo instance).

## 10. Kế hoạch thực hiện

**Thứ tự ưu tiên cập nhật ngày 16/12/2026 theo yêu cầu chủ dự án:** triển khai sổ chung v2 (8.1) trước, sau đó hoàn tất phần tồn đọng 5.5 → 5.6 → 6.1 → 6.2 → 7.1–7.4, cuối cùng nghiệm thu tổng thể theo mục 10.1. Giữ nguyên mã task để truy vết; số phase không còn quyết định thứ tự thực hiện. Mỗi lần chỉ triển khai một task con, qua vòng triển khai/reviewer PASS rồi mới tick và chuyển bước. Việc ưu tiên v2 không đồng nghĩa các task phát hành cũ đã hoàn thành.

Các quy tắc v1 về sổ riêng và ownerId mô tả hành vi đang có. Cho phép mở rộng chúng trong task 8.1 đã được chủ dự án ưu tiên; phải chốt và cập nhật contract dữ liệu/API trước khi sửa code, giữ nguyên các yêu cầu bảo mật, độ chính xác tiền, xoá mềm và không mất lịch sử. Không tự quyết các quy tắc nghiệp vụ đang mở ở mục 11. Chỉ hỗ trợ VND; đa tiền tệ đã được chủ dự án loại khỏi phạm vi ngày 16/12/2026.

### Phase 0 — Khởi tạo (≈ 0,5 ngày)
- [x] **0.1** Monorepo pnpm, TS strict, ESLint + Prettier, scripts gốc `dev`, `build`, `lint`, `typecheck`, `test`. *Nghiệm thu:* `pnpm lint && pnpm typecheck` pass. *Review:* PASS; lint/typecheck/test/build và smoke shared watcher đã kiểm chứng, chưa có test nghiệp vụ ở bước scaffold.
- [x] **0.2** `docker-compose.yml` (Postgres 16) + `.env.example`. *Nghiệm thu:* kết nối được DB. *Review:* PASS; đã kết nối TCP PostgreSQL 16.16 local bằng user/database riêng và SELECT 1 thành công; máy chưa có Docker nên Compose runtime chưa kiểm chứng.
- [x] **0.3** CI GitHub Actions: lint → typecheck → test (service postgres). *Nghiệm thu:* workflow xanh. *Review:* PASS; PostgreSQL connection, lint/typecheck/test/build thành công trên GitHub Actions run `48014969385` tại head `d7ddc12`.

### Phase 1 — Backend nền tảng (≈ 2 ngày)
- [x] **1.1** Fastify (`app.ts` tách `server.ts`), `config/env.ts` validate bằng zod, error-handler, `/health`, helmet, CORS theo mục 4.4. *Nghiệm thu:* test health = 200; preflight từ `capacitor://localhost` được chấp nhận. *Review:* PASS; 31 tests, lint/typecheck/build đạt; HTTP health thật từ cả dev/start = 200 và xác minh đọc `.env` root.
- [x] **1.2** Prisma schema mục 8 (gồm `IdempotencyRecord`) + migration đầu. *Nghiệm thu:* `prisma migrate dev` sạch; unique key chống trùng được tạo trong DB. *Review:* PASS; Prisma validate/generate và migration dev/test đạt; 54 tests gồm DB FK/CHECK/BigInt/DATE và safety guard; lint/typecheck/build/frozen install đạt.
- [x] **1.3** `packages/shared`: zod schemas + `money.ts` (parse "1.234.000" → `bigint`, format `1.234.000 ₫`, rút gọn `566k`, `1,2tr`). *Nghiệm thu:* ≥ 10 unit test gồm âm, 0, số lớn. *Review:* PASS; 97 unit test shared (money/dates/schemas) gồm âm, 0, biên BIGINT và tổng vượt BIGINT; lint/typecheck/test toàn repo (151 tests) đạt.
- [x] **1.4** Plugin auth: đọc access token từ cookie **hoặc** header Bearer; `POST /auth/google` (verify ID token, upsert user, seed lần đầu, tạo Session); `refresh` xoay vòng nguyên tử; `logout`; `dev-login` chỉ ở dev/test; `GET /me`, sessions; CSRF theo mục 9.1. Rate-limit 10 req/phút cho `/auth/*`. *Nghiệm thu:* test với verifier Google được mock: user mới được seed đúng; hai refresh đồng thời chỉ một request thành công; refresh cũ bị từ chối; access token của session đã thu hồi bị từ chối ngay; Origin sai bị chặn kể cả khi gửi `X-Client: native`; luồng web (cookie) và native (JSON + Bearer) đều chạy; `dev-login` trả 404 khi `NODE_ENV=production`. *Review:* PASS; 209 tests (55 mới cho auth/me/Google verifier) trên DB test thật; test refresh đồng thời dùng khóa dòng DB và đã kiểm chứng fail với bản đọc-rồi-ghi; lint/typecheck đạt.

### Phase 2 — Backend nghiệp vụ (≈ 2,5 ngày)
- [x] **2.1** Wallets CRUD + số dư bằng SQL + total; xoá mềm theo mục 8.1 và quy tắc số dư mục 8.3. *Nghiệm thu:* số dư đúng sau chuỗi thu/chi/chuyển, kể cả số dư âm; ví đã ẩn không còn trong danh sách/bộ chọn và không tính vào total; lịch sử liên quan vẫn còn; DELETE lặp lại trả 204; sửa initialBalance sau khi có giao dịch làm balance/total đổi đúng chênh lệch, không thay đổi giao dịch hoặc tổng Thu/Chi. *Review:* PASS; 229 tests (20 mới cho wallets) trên PostgreSQL 16 test riêng, lint/typecheck đạt; kiểm chứng số dư âm, tổng vượt BIGINT, archive giữ lịch sử, DELETE lặp, cô lập người dùng và PATCH/archive đồng thời.
- [x] **2.2** Categories CRUD + ẩn + sắp xếp. *Nghiệm thu:* DELETE danh mục đã có giao dịch trả 204 và gắn `archivedAt`; danh mục không còn trong danh sách/bộ chọn, lịch sử và tổng Thu/Chi giữ nguyên; từ chối ID người khác cả khi sắp xếp. *Review:* PASS; lint/typecheck và 252 tests đạt trên PostgreSQL 16 test riêng, gồm 23 test danh mục: giữ lịch sử/tổng khi ẩn, chặn đổi loại đã dùng, cô lập người dùng, rollback sắp xếp và yêu cầu đồng thời.
- [x] **2.3** Transactions CRUD, bộ lọc, phân trang cursor, xoá mềm; kiểm tra tham chiếu theo mục 8.1 và chống trùng theo mục 8.2. *Nghiệm thu:* ID giao dịch/ví/danh mục của user khác trả 404 cả khi tạo/sửa; danh mục sai loại hoặc tham chiếu mới đã ẩn trả 422; khoản chi vượt số dư vẫn thành công và số dư âm đúng; amount bằng 0 hoặc âm bị từ chối; hai request tạo đồng thời cùng khóa chỉ sinh một giao dịch; retry trả kết quả cũ, đổi payload cùng khóa trả 409. *Review:* PASS; lint/typecheck và 268 tests đạt trên PostgreSQL 16 test riêng, gồm 16 test giao dịch; kiểm chứng cursor, quyền sở hữu, tham chiếu ẩn, số dư âm, replay sau sửa/xoá và đồng thời bằng quan sát khóa DB thực tế.
- [x] **2.4** Transfers trong `prisma.$transaction`, kiểm tra quyền sở hữu hai ví và chống trùng. *Nghiệm thu:* cùng ví → 422; ví người khác → 404; ví đã ẩn → 422; chuyển vượt số dư hoặc từ ví đã âm vẫn thành công, số dư hai ví đúng và total không đổi; amount bằng 0 hoặc âm bị từ chối; hai request đồng thời cùng khóa chỉ chuyển một lần; huỷ chuyển tiền khôi phục đúng số dư. *Review:* PASS; lint/typecheck và 283 tests đạt trên PostgreSQL 16 test riêng, gồm 15 test chuyển tiền: số dư âm, bảo toàn total, huỷ khôi phục, cô lập dữ liệu, cursor, replay và đồng thời được kiểm chứng bằng khóa DB thực tế.
- [x] **2.5** `GET /stats/calendar`, `GET /stats/overview`. *Nghiệm thu:* giao dịch ngày cuối tháng không lẫn sang tháng sau. *Review:* PASS; lint/typecheck và 291 tests đạt trên PostgreSQL 16 test riêng, gồm 8 test thống kê: ranh giới tháng/năm, năm nhuận và biên 0001–9999, lịch sử đã ẩn, tổng vượt BIGINT, top 5 và cô lập người dùng.
- [x] **2.6** `GET /reports/by-category`, `GET /reports/monthly`. *Nghiệm thu:* tổng biểu đồ tròn = tổng tháng của `/stats/calendar`. *Review:* PASS; lint/typecheck và 300 tests đạt trên PostgreSQL 16 test riêng, gồm 9 test báo cáo: tổng khớp lịch Thu/Chi và 12 tháng, ranh giới tháng/năm, dữ liệu đã ẩn, tổng vượt BIGINT và cô lập người dùng.

### Phase 3 — Frontend nền tảng & responsive shell (≈ 2 ngày)
- [x] **3.1** Vite + React + TanStack Router/Query + Tailwind v4 + `shadcn init`; theme gradient + dark mode. *Nghiệm thu:* build chạy, theme áp dụng. *Review:* PASS; lint/typecheck/build và 304 tests đạt; shadcn CLI init thật, ảnh Playwright sáng ở 390/820/1440 và tối 1440 đã kiểm tra, không tràn ngang/lỗi JS, mở trực tiếp các route đạt.
- [x] **3.2** `AppShell` responsive: BottomNav (< md) / NavRail (md–lg) / Sidebar (≥ xl); `ResponsiveSheet` (Drawer ↔ Dialog); safe-area. *Nghiệm thu:* screenshot Playwright ở 390, 820, 1440px đều đúng bố cục mục 4.2. *Review:* PASS; lint/typecheck/build và 306 tests đạt; 4 Playwright checks đạt (3 viewport + điện thoại ngang), kiểm tra ảnh sáng/tối, focus trap, Escape/trả focus và reload URL.
- [x] **3.3** Lớp `platform/` với adapter web (mục 4.3). *Nghiệm thu:* không file nào ngoài `platform/` gọi `localStorage`, `window.google` hay tạo `<a download>` (kiểm bằng lint rule `no-restricted-globals`/`no-restricted-imports`). *Review:* PASS; lint/typecheck/build và 327 tests đạt, gồm 21 test adapter/lint; cookie-only token, Web Locks, BroadcastChannel không chứa token, Google abort/retry và tải file đã kiểm chứng.
- [x] **3.4** `apiClient`: URL từ `VITE_API_URL`, web dùng `credentials: 'include'`, gửi `X-Client`, tự refresh khi 401 rồi retry một lần, map lỗi → toast; phối hợp refresh theo mục 9.1 và giữ `Idempotency-Key` khi retry thao tác tạo. *Nghiệm thu:* nhiều request 401 chỉ phát một refresh trong cùng client; kiểm tra hai tab hết hạn đồng thời; không retry vô hạn khi session bị thu hồi; khóa chống trùng giữ nguyên qua retry. *Review:* PASS; lint/typecheck/build và toàn bộ 339 tests đạt; 3 Playwright checks hai-tab dùng Web Locks thật xác nhận 2 request 401 chỉ 1 refresh; timeout/abort, key/body giữ nguyên và toast sáng/tối ở 3 viewport đã kiểm chứng.
- [x] **3.5** Trang Login (nút Google qua `platform.googleSignIn()`), route guard, màn "Welcome back". *Nghiệm thu:* chưa đăng nhập vào `/` → `/login`; E2E dùng `dev-login`. *Review:* PASS; lint/typecheck/build và 353 tests đạt; 10 browser checks đạt theo nhóm giữ nguyên rate-limit, gồm dev-cookie API thật ở 3 viewport, guard/returnTo/reload/logout, shell và hai-tab. Ảnh login/tài khoản/loading/lỗi đã kiểm tra. Google SDK được giả lập trong test; đăng nhập Google bằng tài khoản thật chờ cấu hình OAuth thực tế.

### Phase 4 — Tính năng (≈ 3,5 ngày)
- [x] **4.1** `CalendarMonth` + `MonthTotalsBar`. *Nghiệm thu:* đổi tháng giữ data cũ khi tải; vuốt trái/phải đổi tháng trên màn cảm ứng. *Review:* PASS; lint/typecheck/build và 362 tests đạt; 3 Playwright checks ở 390/820/1440 đạt, gồm tải/lỗi/rỗng, giữ tháng cũ, số tiền lớn, bàn phím và vuốt cảm ứng thật. Kiểm tra ảnh sáng/tối và số liệu qua API local thật; không tràn ngang, vùng chạm ≥ 44px.
- [x] **4.2** `DayTransactions`: dưới lịch (điện thoại), cột phải (tablet/máy tính); chạm để sửa, xoá có xác nhận. *Nghiệm thu:* lịch và tổng cập nhật ngay. *Review:* PASS; lint/typecheck/build và 368 tests đạt; 6 Playwright checks lịch/danh sách ở 390/820/1440 đạt (tải/lỗi/rỗng, phân trang/retry, sửa/xoá, trả focus, sáng/tối). API local thật xác nhận sửa tiền/ngày, xoá cập nhật lịch/tổng ngay, giữ tham chiếu đã ẩn và tiền lớn chính xác.
- [x] **4.3** `TransactionForm` trong `ResponsiveSheet`: tab Chi/Thu, `AmountInput`, `CategoryGrid`, ngày, ví, ghi chú; phím tắt `N`/`Esc` trên máy tính. *Nghiệm thu:* lưu xong invalidate transactions, stats, wallets, reports. *Review:* PASS; lint/typecheck/build và 376 tests đạt; 13 Playwright checks form/lịch/danh sách/shell đạt ở 390/820/1440, gồm tải/lỗi/rỗng, tiền lớn, retry key, giữ bản nháp qua Drawer/Dialog và phản hồi đến muộn. API local thật xác nhận ngày theo timezone, tạo Chi/Thu chính xác, mất phản hồi sau khi lưu rồi retry không trùng kể cả đổi viewport.
- [x] **4.4** Quản lý danh mục (thêm/sửa tên-icon-màu, ẩn, kéo thả bằng `@dnd-kit` — hỗ trợ cả chuột và cảm ứng). *Nghiệm thu:* thứ tự giữ sau reload. *Review:* PASS; lint/typecheck/build và 382 tests đạt; 10 browser checks danh mục/form/shell đạt ở 390/820/1440. Keyboard, mouse và CDP touch/reload, lỗi lưu thứ tự, CRUD/ẩn/focus, bản nháp qua Drawer/Dialog và sáng/tối đã kiểm chứng. API local thật xác nhận màu/icon/bộ chọn cập nhật, ẩn giữ lịch sử 315.000 ₫ và thứ tự lưu đúng với cả 3 cách nhập.
- [x] **4.5** Trang Ví: tổng + danh sách; thêm/sửa/ẩn ví, cho sửa số dư ban đầu kể cả khi đã có giao dịch. Trên máy tính hiện dạng lưới thẻ. *Nghiệm thu:* số liệu khớp API, hiển thị được số dư âm; ẩn ví hoặc sửa initialBalance cập nhật ngay danh sách ví, total và số dư trong panel tổng quan. *Review:* PASS; lint/typecheck/build và 388 tests đạt; 10 browser checks ví/form/shell đạt ở 390/820/1440, gồm signed BIGINT, tải/lỗi/rỗng, retry, ẩn/focus/reload và giữ bản nháp qua Drawer/Dialog. API local thật xác nhận số dư âm, sửa initialBalance sau chi cập nhật đúng chênh lệch, ẩn giữ lịch sử và tổng Thu/Chi không đổi. Invalidate stats/overview đã kiểm thử; panel được nối trực quan ở 4.8.
- [x] **4.6** `TransferForm`. *Nghiệm thu:* số dư hai ví cập nhật ngay. *Review:* PASS; lint/typecheck/build và 392 tests đạt; sau sửa focus chạy lại 92 tests frontend/build và 6 browser checks chuyển ví/ví đều đạt ở 390/820/1440. API local thật xác nhận chuyển từ ví âm, hai số dư đổi đúng, tổng số dư và Thu/Chi không đổi; mất phản hồi rồi resize/retry vẫn chỉ có một lần chuyển. Same-wallet/amount validation, bản nháp, key và focus đã kiểm chứng.
- [x] **4.7** Trang Báo cáo: bộ lọc, `ReportChart` (tròn/cột, hai biểu đồ cạnh nhau ở ≥ xl), trạng thái trống. *Nghiệm thu:* chọn "cả năm" hoạt động. *Review:* PASS; lint/typecheck/build và 400 tests đạt; 3 Playwright checks ở 390/820/1440 đạt, gồm phạm vi snapshot cũ khi tải/lỗi/retry, tháng/cả năm/loại/năm 0001, trạng thái rỗng và tooltip tiền vượt BIGINT. API local thật khớp tổng 715.000 ₫ tháng/2.465.000 ₫ năm, giữ danh mục đã ẩn và tiền 9.007.199.254.740.993 ₫ chính xác; desktop hai biểu đồ, mobile/tablet một biểu đồ, không tràn ngang.
- [x] **4.8** Panel tổng quan máy tính từ `/stats/overview`. *Nghiệm thu:* chỉ hiện ở ≥ xl. *Review:* PASS; lint/typecheck/build và 405 tests đạt; 3 Playwright checks Tổng quan và 9 kiểm tra hồi quy lịch/danh sách/form đạt ở 390/820/1440. Boundary 1279→1280 không gọi query dưới xl, snapshot đúng nhãn tháng khi tải/lỗi, rỗng, tiền lớn và danh mục đã ẩn đã kiểm chứng. API local thật xác nhận sửa initialBalance, chuyển ví, ẩn ví và thêm khoản chi cập nhật panel đúng số dư/Thu/Chi; sáng/tối không tràn ngang.

### Phase 5 — Hoàn thiện & phát hành v1.0 (≈ 1,5 ngày)
- [ ] **5.1** PWA (manifest, icon maskable, offline shell, splash). *Nghiệm thu:* cài được trên Android Chrome và iOS Safari. *Review local:* PASS; lint/typecheck/build và 411 tests đạt, 3 Playwright production checks ở 390/820/1440 đạt. Chromium CDP không báo lỗi manifest/installability; cache thực chỉ có shell/icon công khai, offline deep URL và tự phục hồi với API thật đạt. Worker cập nhật thật qua hai tab giữ bản nháp và chỉ reload tab đã xác nhận. **Còn chờ:** chủ dự án kiểm tra cài/khởi động trên Android và iPhone/iPad khi có URL HTTPS ở 5.5; chưa tick thay cho kiểm chứng thiết bị. Tiếp tục các mục độc lập trong lúc chờ môi trường này.
- [x] **5.2** Playwright E2E ở 3 viewport: đăng nhập → thêm chi → thấy trên lịch → chuyển ví → báo cáo. *Nghiệm thu:* xanh trong CI. *Review:* PASS; lint/typecheck/build và 411 tests đạt; luồng API/PostgreSQL thật và runner CI đạt ở 390/820/1440. Ba job E2E cùng job lint/types/test/build đã xanh trên GitHub CI của commit `322e767` ([run 48679662789](https://github.com/leanhkhoa30101998/Expense-Tracker/actions/runs/48679662789)). Đối chiếu persistence sau reload, ví âm, tổng chuyển không đổi và Thu/Chi không tính chuyển ví; guard DB test/local và listener HTTP500 đã kiểm chứng. Google OAuth thật vẫn chờ nghiệm thu 5.5.
- [x] **5.3** Bảo mật & truy cập: cookie Secure ở prod, không log token, kiểm tra tương phản và điều hướng bàn phím. *Nghiệm thu:* Lighthouse Accessibility ≥ 90. *Review:* PASS; lint/typecheck/build và 412 tests đạt; 12 kiểm tra trình duyệt production và 3 kiểm tra focus cuối đạt ở 390/820/1440. Lighthouse 13.8 snapshot trên build production: đủ 24 trường hợp (6 route × mobile/desktop × sáng/tối), tất cả 100 điểm và không còn lỗi, kể cả lỗi không tính điểm. Log thực không chứa sentinel query/header/cookie/body/lỗi; cookie production Secure/HttpOnly/SameSite đã kiểm thử. Skip link, modal focus/trap/Escape, sắp xếp bằng phím, tooltip tiền đầy đủ và không bị bottom nav/FAB che đã kiểm chứng. Summary audit đã lọc ở `apps/web/node_modules/a11y/production-final.json`.
- [x] **5.4** Chuẩn bị cho serverless: tách `app.ts` thành entrypoint Vercel cho Fastify; Prisma dùng Neon pooled connection + `@prisma/adapter-neon`; cấu hình migration chỉ trong pipeline API theo mục 12.4. *Nghiệm thu:* `vercel dev` chạy API local được; kiểm tra cấu hình bảo đảm web build không migrate và preview không nhận credentials production. *Review:* PASS ngày 13/12/2026; lint/typecheck/build và 445 test trong 46 file đạt. Vercel CLI 65.0.0 `dev --local` chạy HTTP thật: health/auth guard/dev-login, ghi đọc PostgreSQL, số tiền lớn chính xác và ẩn ví đạt. Web build không có DB credentials đạt; migration thiếu môi trường bị chặn trước datasource, guard kiểm tra metadata Neon/PR và URL theo môi trường. Chưa tạo cloud hoặc kiểm chứng kết nối Neon thật; workflow chuẩn bị chỉ dùng schema main, nối release/preview thực ở 5.5.
- [ ] **5.5** Deploy theo mục 12 (Neon Free + 2 project Vercel Hobby + rewrite `/api` theo môi trường), cấu hình Google OAuth origin cho domain `*.vercel.app`, viết `README.md` và `docs/DEPLOY.md`. *Nghiệm thu:* URL production đăng nhập Google và thêm giao dịch được; preview dùng đúng API/DB riêng; pipeline migrate sai môi trường bị chặn; không có phương thức thanh toán nào gắn với Vercel hay Neon. *Review production prep:* PASS; lint/typecheck/build và 475 test đạt; cả 5 job CI của commit `4a856b0` xanh ([run 49113669408](https://github.com/leanhkhoa30101998/Expense-Tracker/actions/runs/49113669408)), gồm standalone API 10,3 MB, Node 22/sin1 và HTTP checks. *Cập nhật 14/12:* đã tạo hai Neon Free PG16 Singapore và bốn Vercel Hobby projects riêng production/preview, GitHub environments chỉ main, 20 public variables và cờ `PREVIEW_ENABLED=false`. Năm secrets đã lưu mã hóa sau khi chủ dự án cho phép; Vercel Authentication được tắt đúng bốn project mới theo xác nhận. PrismaNeon pooled SELECT thật đạt; hai preview-only projects đã có static bootstrap READY, root HTTP200 và API health404, không phải ứng dụng. Workflow preview main tin cậy nhận artifact PR không secrets, role riêng từng PR, kiểm checksum migration và cleanup đúng danh tính; sửa parser JSON CLI65 dựa trên hai output deploy thật. Review mã PASS, đang kiểm chứng full suite và Linux pack/inspect artifact thật. **PENDING:** OAuth Client ID, Vercel tokens scoped, ứng dụng production/PR preview thật, đối chiếu payment methods và nghiệm thu thiết bị PWA; chưa tick thay cho nghiệm thu deploy. Windows standalone build bị EPERM tạo directory symlink, không thay đổi bảo mật hệ điều hành để né lỗi.
- [ ] **5.6** Sao lưu miễn phí: GitHub Actions chạy `pg_dump` hằng tuần, mã hoá bằng `age` rồi lưu thành artifact (giữ 90 ngày). *Nghiệm thu:* có bản backup đầu tiên và đã thử restore vào DB local.

### Phase 6 — v1.1

Ngày 16/12/2026, chủ dự án yêu cầu triển khai 6.1 rồi 6.2 trong lúc các mục nghiệm thu 5.5 và backup 5.6 vẫn theo dõi riêng. Hai tính năng được kiểm thử local với dữ liệu thử và phạm vi sổ đang hoạt động.

- [x] **6.1** Xuất giao dịch trong khoảng ngày (gồm hai đầu) ra CSV UTF-8 BOM qua `platform.saveFile`. *Nghiệm thu:* giữ số tiền VND chính xác, giữ giao dịch còn hiệu lực của ví/danh mục đã ẩn, chặn công thức từ dữ liệu nhập và cô lập dữ liệu giữa các sổ. **Review PASS:** Cài đặt → Xuất giao dịch CSV, lint/typecheck, 558 test và Playwright tải tệp thực ở 390×844, 820×1180, 1440×900.
- [x] **6.2** Tìm giao dịch theo ghi chú trong sổ đang hoạt động, từ Ghi chép → Tìm ghi chú. *Nghiệm thu:* chỉ trả các khoản còn hiệu lực, tìm qua nhiều ngày, phân trang theo cursor và có trạng thái rỗng/lỗi. **Review PASS ngày 17/12/2026:** lint/typecheck và 560 test đạt. PostgreSQL local xác nhận cô lập sổ, bỏ giao dịch đã xoá và tìm nguyên văn với ký tự đặc biệt. 6 lượt Playwright tìm ghi chú và tải CSV đạt ở 390×844, 820×1180, 1440×900.

### Phase 7 — v1.2: App iOS/Android
- [ ] **7.1** Thêm Capacitor 8 vào `apps/web`, adapter `platform/native` (secure storage, Google Sign-In, Filesystem/Share, Haptics). *Nghiệm thu:* chạy được trên Android emulator và iOS simulator, đăng nhập Google native.
- [ ] **7.2** Sign in with Apple (`POST /auth/apple`). *Nghiệm thu:* đăng nhập được trên thiết bị iOS.
- [ ] **7.3** Khoá app bằng sinh trắc học (chỉ native).
- [ ] **7.4** Icon, splash, cấu hình build và hướng dẫn phát hành TestFlight / Google Play Internal Testing.

### Phase 8 — v2: Một sổ đang dùng, nhiều thành viên

- [x] **8.1** Mỗi tài khoản dùng đúng một sổ đang hoạt động. Sổ có thể có 1, 2, 3, 4 hoặc nhiều người hơn. Khi nhận lời mời, lịch sử chi tiêu và ghi chú được gộp hai chiều. Mọi thành viên xem và sửa được giao dịch của nhau. Chỉ dùng VND.

| Task | Công việc theo thứ tự | Tiêu chí nghiệm thu |
|---|---|---|
| **8.1.a** | Chốt thiết kế dữ liệu, API, lời mời, quyền thao tác và luồng rời sổ theo [bản thiết kế](docs/SHARED-LEDGER-PLAN.md). | Hoàn tất. Đã đồng bộ mục 7–9 và review PASS. |
| **8.1.b** | Kiểm chứng backup/restore local, thêm Ledger/Membership và chuyển mỗi tài khoản hiện tại sang một sổ một người. Giữ ID, người ghi, dữ liệu xoá mềm và lịch sử chống ghi trùng. | Đối chiếu số lượng, liên kết, số dư và tổng Thu/Chi trước/sau migration. **Review PASS:** lint, typecheck và 545 test đạt. PostgreSQL 16.16 local restore từ bản sao logic của dữ liệu thử và migration đạt. Đối chiếu từng bản ghi VND, ví ẩn, xoá mềm, tác giả, chống trùng và ghi tương thích v1 đạt. |
| **8.1.c** | Chuyển API tài chính sang phạm vi sổ lấy từ phiên. Thực thi quyền xem/sửa, kiểm tra tham chiếu trong cùng sổ và giữ người ghi ban đầu. | Thành viên xem/sửa được, tài khoản ngoài sổ không truy cập được, retry không tạo bản ghi trùng. **Review PASS:** lint/typecheck đạt, kiểm tra hồi quy phát hiện một mã lỗi khóa ngoại từ trigger, đã sửa và chạy lại 17 test schema/scope đạt. Đã kiểm chứng dữ liệu v1 ghi giữa hai migration trên PostgreSQL 16. |
| **8.1.d** | Làm luồng mời, nhận, gộp và rời sổ. Gộp dữ liệu và membership trong một transaction, giữ riêng ví/danh mục trùng tên. Khi một người rời, chuyển các khoản họ đã ghi sang sổ đang dùng của họ và tính lại số dư. | Retry và nhận đồng thời không gộp trùng. Rời sổ giữ đúng người ghi và dữ liệu, nhóm còn lại tiếp tục dùng sổ, quyền truy cập cập nhật đúng. **Review PASS:** 48 test vòng đời, phân quyền, ví và danh mục đạt trên PostgreSQL 16, gồm nhận lời đồng thời, mời sai email, thu hồi/hết hạn, rời và tham gia lại sổ. |
| **8.1.e** | Mở thẳng sổ đang dùng, thêm quản lý lời mời và thành viên, lọc Ghi chép theo Tất cả, Tôi hoặc từng người ghi. Hiển thị rõ việc chia sẻ lịch sử trước khi nhận lời. | Giao diện hoạt động ở ba viewport. Cache và bản nháp xử lý đúng khi sổ thay đổi. **Review PASS:** 33 test web tập trung và luồng mới qua Playwright ở 390×844, 820×1180, 1440×900. Query cache dùng mã sổ và danh sách thế hệ thành viên, tải lại khi refocus/chuyển trang. |
| **8.1.f** | Review và kiểm thử toàn luồng với ít nhất bốn tài khoản đã có lịch sử. | Mời lần lượt để sổ tăng lên 2, 3, 4 thành viên. Kiểm tra chia sẻ hai chiều, sửa khoản của nhau, lọc theo người ghi, rời sổ và hồi quy luồng một người. **Review PASS ngày 16/12/2026:** lint, typecheck, build và 550 test đạt trên PostgreSQL 16 local. Playwright đạt 9 lượt ở 390×844, 820×1180 và 1440×900, gồm luồng bốn tài khoản, luồng nghiệp vụ một người và hồi quy sửa/xoá theo người ghi. |

### Thử nghiệm webhook ngân hàng

- [x] **SePay local.** Mô phỏng tiền ra bằng payload ký HMAC và một kết nối cấu hình qua `SEPAY_LOCAL_CONNECTION`. Backend đối chiếu tài khoản nguồn, kiểm tra quyền trên sổ và dùng nghiệp vụ tạo khoản chi hiện có. Adapter SePay chuẩn hóa payload trước khi ghi sổ. Tái sử dụng bản ghi idempotency với operation riêng và khóa theo nguồn, tài khoản, mã giao dịch. Bốn test trên PostgreSQL 16 đạt, gồm gửi đồng thời và gửi lại chỉ tạo một khoản chi.
- [ ] **SePay Free với giao dịch thật.** Xác minh một tài khoản cá nhân gửi được webhook tiền ra khi chuyển khoản bình thường trên iPhone, sau đó thử ngân hàng thứ hai. Cấu hình tự liên kết, hàng chờ duyệt và đối soát API thuộc bước mở rộng sau thử nghiệm local.

Chạy `pnpm --filter api db:migrate:test` với PostgreSQL test riêng, sau đó
`pnpm exec vitest run apps/api/src/modules/bank-webhooks/bank-webhooks.test.ts`.
Bộ test tự tạo tài khoản và sổ thử, ký payload mẫu và gọi `POST /api/v1/webhooks/sepay/trial`.
Không cần tài khoản SePay hoặc cấu hình thông tin ngân hàng thật để chạy test này.

### UAT toàn dự án

- [ ] **Nghiệm thu pipeline UAT → PROD.** PR từ SHA PROD gần nhất, merge bản đã review vào
  `main`, deploy cùng SHA lên UAT, duyệt UAT rồi phát hành chính SHA đã duyệt. Tách Vercel,
  Neon và secrets giữa hai môi trường. Nghiệm thu PROD sau smoke test API/web. Xem
  [cấu hình và quy trình](docs/DEPLOY.md#luồng-phát-triển-uat-và-prod).

### 10.1 Nghiệm thu tổng thể sau khi hoàn tất các nhóm công việc
- [ ] **A.1** Đối chiếu và cập nhật bằng chứng 5.5: production Google login/ghi đọc thật, PR preview API/DB riêng, guard migration, phạm vi token và tài khoản không gắn phương thức thanh toán. Đã có xác nhận cài/mở PWA Android và iOS ở 5.1; không yêu cầu nghiệm thu lại phần đó nếu không có thay đổi ảnh hưởng.
- [ ] **A.2** Hoàn tất 5.6: backup mã hoá đầu tiên và restore local thành công, gồm dữ liệu sổ chung. Backup/restore local phục vụ migration 8.1 phải làm trước migration, không đợi tới bước này.
- [ ] **A.3** Chạy lint/typecheck/test/build và E2E API/PostgreSQL thật: đăng nhập, ví, danh mục, thu/chi, chuyển ví, lịch, báo cáo, sổ nhiều thành viên, gộp/rời sổ và Ghi chép theo người, CSV và tìm kiếm; kiểm tra ở 390×844, 820×1180, 1440×900.
- [ ] **A.4** Nghiệm thu web/PWA: deep link/reload, offline shell/reconnect, cập nhật giữ bản nháp, phiên nhiều tab, bàn phím và Accessibility ≥ 90 sau các thay đổi.
- [ ] **A.5** Nghiệm thu native sau 7.1–7.4: Google/Apple login, token an toàn, sinh trắc học, mở lại app, lưu/chia sẻ file và luồng tài chính trên Android/iOS. Ghi rõ emulator/simulator/thiết bị thật; phần chưa chạy giữ pending.
- [ ] **A.6** Reviewer xác nhận bằng chứng, cập nhật trạng thái từng task, README và docs/DEPLOY.md theo tính năng cuối cùng; ghi các giới hạn còn lại. Chỉ kết luận hoàn tất khi tất cả tiêu chí liên quan đạt, không tick thay cho kiểm tra chưa chạy.

Ước lượng cũ v1.0 khoảng 12 ngày và Phase 7 khoảng 3–4 ngày là tham khảo lịch sử; chưa có ước lượng cho kế hoạch mở rộng. Ước lượng lại sau khi chốt 8.1.a và điều kiện kiểm thử native.

## 11. Câu hỏi mở

Quyết định đã chốt và cách dùng 8.1 được ghi tại [docs/SHARED-LEDGER-PLAN.md](docs/SHARED-LEDGER-PLAN.md).

Các quyết định v1 về số dư vẫn giữ theo mục 2 và 8.3. Cần chốt trước bước triển khai phụ thuộc:
- **7.1–7.4:** Xác nhận môi trường Mac/Xcode, thiết bị Android/iOS và tài khoản phát hành sẵn có trước khi cam kết nghiệm thu native/phát hành thử nghiệm.

## 12. Môi trường và triển khai miễn phí

### 12.1 Môi trường

| Môi trường | Khi nào | Web | API | DB |
|---|---|---|---|---|
| `local` | **Hiện tại** — toàn bộ Phase 0–5.3 | Vite `:5173` | Fastify `:3001` | Postgres 16 trong Docker |
| `preview` | Mỗi PR (sau khi có 5.5, trong hạn mức miễn phí) | Vercel preview URL | API preview cùng PR/commit | Neon branch riêng `pr-<số-PR>` |
| `production` | Từ task 5.5 | `<tên>.vercel.app` | `<tên>-api.vercel.app` (truy cập qua rewrite `/api`) | Neon branch `main` |

Local mặc định dùng Docker Compose. Nếu máy chưa có Docker nhưng đã có PostgreSQL 16,
cho phép kiểm chứng bằng cluster tạm riêng trong `/private/tmp`, chỉ bind `127.0.0.1` và
dùng port riêng (ví dụ `55432`); hướng dẫn ở `README.md`. Không thay đổi dịch vụ/DB có sẵn.
Phải ghi rõ khi chỉ kiểm chứng fallback, không coi đó là bằng chứng Docker runtime đã chạy.

### 12.2 Lựa chọn và lý do (kiểm tra ngày 08/12/2026)

**Nguyên tắc 0 đồng:** chỉ dùng gói miễn phí **không cần thẻ thanh toán**, và khi vượt hạn mức thì dịch vụ bị tạm dừng chứ không tính tiền. Không gắn thẻ vào bất kỳ tài khoản nào bên dưới.

| Thành phần | Chọn | Hạn mức miễn phí chính | Khi vượt hạn mức |
|---|---|---|---|
| Web (SPA tĩnh) + API (Fastify) | **Vercel Hobby** | 1 triệu lần gọi function/tháng; function tối đa 300 giây | Tạm dừng đến chu kỳ sau, không tính tiền |
| PostgreSQL | **Neon Free** | 1 GB lưu trữ/project, 100 CU-giờ/tháng, tự tắt sau 5 phút không dùng | Ghi dữ liệu bị chặn / compute tạm dừng, không tính tiền |
| Đăng nhập | Google Identity Services | Miễn phí | — |
| CI + backup | GitHub Actions | Miễn phí cho repo public; repo private có số phút miễn phí hằng tháng | Job dừng |

Ràng buộc cần biết:
- Vercel Hobby chỉ dành cho **mục đích cá nhân, phi thương mại**. App sổ chi tiêu cá nhân phù hợp; nếu sau này kinh doanh thì phải lên gói Pro.
- Neon tự tắt compute khi không dùng, nên request đầu tiên sau khi nghỉ chậm hơn một chút (thường dưới 1 giây). Chọn region **Singapore** cho cả Neon và Vercel Function để giảm độ trễ từ Việt Nam.
- Ước tính tải của app cá nhân (vài trăm request/ngày, dữ liệu vài MB/năm) thấp hơn hạn mức nhiều lần.

Phương án dự phòng (khi Vercel không phù hợp): API trên **Render Free** (web service ngủ sau 15 phút, khởi động lại khoảng 1 phút; có thể bị yêu cầu thẻ để xác minh) + web tĩnh trên **Cloudflare Pages Free** + vẫn dùng Neon.

Không dùng:
| Dịch vụ | Lý do loại |
|---|---|
| Railway | Gói Free chỉ có $1 credit/tháng, không đủ chạy API cả tháng |
| Fly.io | Không còn gói miễn phí lâu dài |
| Koyeb | Cần thẻ thanh toán, chưa có giới hạn chi tiêu |
| Google Cloud Run, AWS | Cần thẻ; đặt ngân sách không tự chặn chi phí |
| Supabase Free (làm DB) | Project bị tạm dừng sau 1 tuần ít hoạt động, phải bật lại thủ công |
| Render Postgres Free | Có thời hạn sử dụng, hết hạn phải tạo lại |

### 12.3 Cấu hình triển khai
- Repo GitHub → **2 project Vercel production** cùng repo: `web` (Root Directory `apps/web`) và `api` (Root Directory `apps/api`, Fastify zero-config).
- Web production rewrite `/api/:path*` → `https://<API-deployment-bất-biến-cùng-SHA>.vercel.app/api/:path*` sau khi xác minh metadata và HTTP health; web preview rewrite tới API preview cùng PR/commit, không dùng đích production cố định. Thêm fallback SPA `/(.*)` → `/index.html` sau route API. Nhờ rewrite, trình duyệt thấy API **cùng origin** với web, nên cookie `SameSite=Lax` hoạt động (hai subdomain `*.vercel.app` khác nhau bị coi là khác site). Cookie dùng host-only, không đặt `Domain` của API để cookie qua rewrite thuộc đúng host web.
- Secrets production chỉ đặt ở GitHub environment API được bảo vệ. Deploy prebuilt chỉ cấp runtime API `DATABASE_URL` (Neon pooled), `JWT_SECRET`, `GOOGLE_CLIENT_IDS`, `WEB_ORIGIN`, `NODE_ENV=production`; `DIRECT_URL` và Neon API key chỉ ở bước migration, không vào Vercel runtime/build hoặc web. Hai project tắt Git auto-deploy; pipeline thủ công release cùng immutable SHA, xem `docs/DEPLOY.md`.
- Google Cloud Console: OAuth client loại Web, thêm `http://localhost:5173` và `https://<tên>.vercel.app` vào Authorized JavaScript origins. Màn hình đồng ý để ở chế độ Testing và thêm email của bạn làm test user (không cần xác minh app).
- Preview thêm **2 project Vercel riêng**, mỗi project một project-scoped token, và Neon preview project riêng/parent trống. Workflow main build PR không secrets, migrate SQL như data, kiểm artifact/PR/SHA và cleanup đóng PR; `PREVIEW_ENABLED` mặc định tắt đến khi có scope/OAuth/protection thực, xem `docs/DEPLOY.md`.
- API serverless không giữ trạng thái trong bộ nhớ: rate-limit trong bộ nhớ chỉ có tác dụng theo từng instance, chấp nhận được với app cá nhân.

### 12.4 Migration và cô lập môi trường

- Chỉ pipeline API được chạy `prisma migrate deploy`; build web chỉ build frontend, không có DB credentials hay lệnh migration. Migration chạy trước bước phát hành API; thất bại thì dừng phát hành. Tuần tự hoá các lần phát hành production.
- Production dùng Neon branch `main` với secrets chỉ cấp cho môi trường production. Preview dùng DB credentials riêng cho branch `pr-<số-PR>`; pipeline kiểm tra đúng nhánh/môi trường trước migration. Không đưa production secrets vào PR hoặc preview.
- Mỗi PR có DB preview riêng, dữ liệu mẫu riêng và API/web trỏ đúng nhau. Khi đóng PR thì dọn tài nguyên preview. Nếu hạn mức miễn phí không đủ, bỏ preview cho PR đó và kiểm tra local; không dùng chung DB production, không tự nâng gói.
- Schema thay đổi phải tương thích với bản API đang phục vụ trong lúc phát hành; rollback mã ứng dụng không tự rollback schema DB. Ghi hướng xử lý migration lỗi trong `docs/DEPLOY.md` ở task 5.5.
