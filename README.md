# Sổ Chi Tiêu

Ứng dụng theo dõi thu chi cá nhân. Phạm vi và các task nằm trong [PROJECT.md](PROJECT.md).

Yêu cầu: Node.js 22 (từ 22.12) và pnpm 10. Phiên bản pnpm được cố định trong `package.json`.

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Workspace gồm `apps/api`, `apps/web` và `packages/shared`. Hiện tại chỉ có khung TypeScript;
Fastify được thêm ở task 1.1, React/Vite ở task 3.1. `pnpm dev` build shared trước rồi chạy
bộ theo dõi thay đổi của shared cùng hai app, chưa mở HTTP server hoặc giao diện web trong
task 0.1. Các lệnh lint/typecheck/test cũng build shared trước để chạy được từ checkout sạch.

Chưa có logic ứng dụng nên `pnpm test` hiện cho phép chưa có test. Các test đặt cạnh mã
nguồn theo quy tắc trong [CLAUDE.md](CLAUDE.md), và mọi test phát sinh vẫn phải pass.

Husky dùng `pnpm exec lint-staged` trước mỗi commit; hook được kích hoạt bằng script
`prepare` khi cài dependencies trong Git repository. Không tạo tài nguyên cloud trong giai đoạn local.
