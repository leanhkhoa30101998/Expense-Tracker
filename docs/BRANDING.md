# Sắm Ô Tô

Tên ứng dụng: **Sắm Ô Tô**. Khẩu hiệu chính: **Góp từng chút, gần chiếc xe hơn.**

Logo ô tô và đồng xu dùng tím `#6951a3`, xanh mint `#91c9ad`; biểu tượng trắng trên nền tím cho icon nhỏ.
`BrandMark.tsx` phục vụ giao diện; `apps/web/scripts/generate-pwa-assets.mjs` tái tạo SVG, PNG, Apple icon và splash screen.

Production origin: `https://chiecotodautien.vercel.app`.
Khi đổi origin, cập nhật đồng thời GitHub environment `api-production/WEB_ORIGIN`,
`api-preview/PRODUCTION_WEB_ORIGIN`, domain Vercel và Authorized JavaScript origins của Google OAuth client.
Pipeline build `VITE_API_URL` từ `WEB_ORIGIN` và cấp cùng origin cho API runtime.
Domain cũ nên chuyển hướng sang domain mới sau khi kiểm tra đăng nhập trên domain mới.
Cookie và PWA thuộc từng origin; người dùng cần đăng nhập và cài PWA tại domain mới.

Chuỗi giao diện nằm trong `apps/web/src/lib/i18n/vi.ts`. Giữ tên nút thao tác rõ nghĩa;
không coi việc ghi một khoản chi là đã tiết kiệm thêm tiền và không đổi dữ liệu ví/giao dịch khi đổi nhận diện.
