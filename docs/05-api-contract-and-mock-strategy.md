# 05. API Contract & Chiến lược Mock API Tập trung

> **Mục tiêu:** Chốt hợp đồng giao tiếp REST API cho toàn bộ 12 module User + Admin Portal để **Frontend** có thể triển khai và kiểm thử 100% giao diện trên Mock API trước khi **Backend** hoàn thành nghiệp vụ thật, và sau đó chuyển sang API thật chỉ bằng cách đổi 1 biến môi trường (`VITE_API_MODE=real`).

---

## 1. Quy ước Chung (API Conventions)

- **Base URL:** `/api/v1`
- **Content-Type:** `application/json; charset=utf-8` (trừ xuất lịch `.ics`: `text/calendar; charset=utf-8`).
- **Date, Time & Timezone:** Mọi timestamp trong JSON dùng chuẩn **ISO-8601 UTC** (VD: `"2026-12-15T07:30:00Z"`). Frontend tự format sang timezone người dùng (`users.timezone`) khi hiển thị.
- **Currency:** Số nguyên **VND** (`number`, VD: `250000`) kèm field `currency: "VND"`.
- **Authentication & Authorization:**
  - User/Admin: Header `Authorization: Bearer <access_token>`. Refresh Token truyền qua `HttpOnly; Secure; SameSite=Lax` Cookie (hoặc body nếu thống nhất — khuyến nghị HttpOnly Cookie để chống XSS).
  - Guest (Khách mời nhóm): Header `X-Guest-Token: <invite_token>` trên các endpoint được phép (`/guest/**`).
- **Pagination, Search, Filter & Sorting:**
  - Query chuẩn: `?page=0&size=20&sort=createdAt,desc&search=keyword&status=ACTIVE`
  - Response chuẩn cho danh sách phân trang:
    ```json
    {
      "success": true,
      "data": {
        "items": [],
        "page": 0,
        "size": 20,
        "totalItems": 125,
        "totalPages": 7
      },
      "message": "OK",
      "timestamp": "2026-12-11T03:50:00Z",
      "traceId": "req_8f9a2b1c"
    }
    ```
- **Error Response chuẩn (mọi mã 4xx / 5xx):**
  ```json
  {
    "success": false,
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Dữ liệu đầu vào không hợp lệ",
      "fieldErrors": [
        { "field": "endTimeUtc", "message": "Thời gian kết thúc phải sau thời gian bắt đầu" }
      ]
    },
    "timestamp": "2026-12-11T03:50:00Z",
    "traceId": "req_8f9a2b1c"
  }
  ```
- **Bộ mã lỗi chuẩn (`error.code`):** `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `TOKEN_EXPIRED` (401), `ACCOUNT_LOCKED` (403), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `POLL_CLOSED` (409), `AI_QUOTA_EXCEEDED` (429), `RATE_LIMITED` (429), `EXTERNAL_SERVICE_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

---

## 2. Danh sách API Endpoints theo Module (Full MVP Contract)

### 2.1. Authentication & User Profile (`F02`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `POST` | `/auth/register` | Public | Đăng ký (`email`, `password`, `fullName`) — luôn gán `ROLE_USER` |
| `POST` | `/auth/login` | Public | Đăng nhập, trả `accessToken` + user info + set Refresh Cookie |
| `POST` | `/auth/refresh` | Public (Cookie) | Cấp mới Access Token (rotate Refresh Token) |
| `POST` | `/auth/logout` | User/Admin | Thu hồi Refresh Token hiện tại |
| `POST` | `/auth/forgot-password` | Public | Gửi email reset (luôn trả 200 giống nhau để không lộ email tồn tại) |
| `POST` | `/auth/reset-password` | Public | Đặt lại mật khẩu với `token` một lần + `newPassword` |
| `GET` | `/users/me` | User/Admin | Lấy thông tin hồ sơ hiện tại |
| `PUT` | `/users/me` | User/Admin | Cập nhật `fullName`, `timezone`, `themePreference` |
| `PUT` | `/users/me/password` | User/Admin | Đổi mật khẩu (`currentPassword`, `newPassword`) |

### 2.2. Personal Timeline, Recurring & Conflict Detection (`F03`, `F07`, `F15`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/events?from=...&to=...` | User | Lấy danh sách sự kiện cá nhân trong khoảng ngày |
| `POST` | `/events` | User | Tạo sự kiện (hỗ trợ `recurrenceRule` lặp ngày/tuần có trần giới hạn) |
| `GET` | `/events/:id` | Owner | Chi tiết sự kiện |
| `PUT` | `/events/:id` | Owner | Cập nhật sự kiện |
| `DELETE` | `/events/:id` | Owner | Xóa sự kiện (hoặc cả chuỗi lặp nếu truyền `?scope=SERIES`) |
| `POST` | `/events/check-conflicts` | User | Kiểm tra giao nhau (`startTimeUtc`, `endTimeUtc`) + trả danh sách `conflicts` & `suggestedSlots` |

### 2.3. Calendar Sharing (`F08`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/shares` | User | Danh sách link chia sẻ đang có của tôi |
| `POST` | `/shares` | User | Tạo link chia sẻ (`permission: FREE_BUSY|READ_DETAILS`, `expiresAt`) |
| `DELETE` | `/shares/:id` | Owner | Thu hồi link chia sẻ |
| `GET` | `/public/shares/:token` | Public | Xem lịch chia sẻ (tự ẩn chi tiết nếu `FREE_BUSY`) |
| `GET` | `/public/shares/:token/ics` | Public | Xuất file `.ics` chuẩn iCalendar |

### 2.4. Group Scheduling, Invites, Availability & Polls (`F04`, `F05`, `F06`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/groups` | User | Danh sách nhóm tôi tham gia (search, filter role) |
| `POST` | `/groups` | User | Tạo nhóm mới (người tạo là `OWNER`) |
| `GET` | `/groups/:groupId` | Member | Chi tiết nhóm & danh sách thành viên |
| `PUT` / `DELETE` | `/groups/:groupId` | Group Owner | Cập nhật / Giải tán nhóm |
| `POST` | `/groups/:groupId/leave` | Member | Rời nhóm |
| `DELETE` | `/groups/:groupId/members/:userId` | Group Owner | Xóa thành viên khỏi nhóm |
| `POST` | `/groups/:groupId/invites` | Group Owner | Tạo token mời (`MEMBER_JOIN` hoặc `GUEST_ACCESS`, bắt buộc `expiresAt`) |
| `GET` | `/groups/:groupId/invites` | Group Owner | Danh sách lời mời đang hoạt động |
| `DELETE` | `/groups/:groupId/invites/:inviteId` | Group Owner | Thu hồi lời mời |
| `GET` | `/public/invites/:token` | Public/Guest | Xác thực token mời, trả thông tin nhóm tối thiểu cho màn hình khách |
| `POST` | `/public/invites/:token/accept` | User | Thành viên đã đăng nhập tham gia nhóm |
| `PUT` | `/groups/:groupId/availability` | Member / Guest | Lưu khung giờ rảnh của tôi (hoặc khách) |
| `GET` | `/groups/:groupId/common-slots` | Member / Guest | Tính & trả Heatmap + Top khung giờ rảnh chung đã xếp hạng |
| `GET` / `POST` | `/groups/:groupId/polls` | Member / Owner | Danh sách / Tạo phiên bình chọn |
| `POST` / `PUT` | `/polls/:pollId/votes` | Member / Guest | Bình chọn / Đổi vote (atomic transaction + unique constraint) |
| `POST` | `/polls/:pollId/finalize` | Group Owner | Chốt khung giờ thắng (hỗ trợ truyền `winningOptionId` khi đồng phiếu) & đồng bộ lịch cá nhân |
| `POST` | `/polls/:pollId/cancel` | Group Owner | Hủy phiên bình chọn |

### 2.5. Smart Recommendation, Itinerary, Weather, Budget & Activity (`F09`–`F13`, `F16`, `F18`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `POST` | `/recommendations/search` | User | Tìm kiếm địa điểm/hoạt động theo sở thích, khoảng cách, ngân sách (trả điểm xếp hạng + `dataSource` + nhãn ước tính) |
| `GET` | `/weather/forecast?lat=...&lng=...&date=...` | User | Lấy dự báo thời tiết (cache Redis + fallback nếu lỗi API ngoài) |
| `GET` / `POST` | `/itineraries` | User | Danh sách / Tạo lịch trình thủ công |
| `POST` | `/itineraries/generate` | User | Gọi AI Gateway sinh lịch trình có cấu trúc + validator (kiểm tra quota, fallback 429) |
| `GET` / `PUT` / `DELETE` | `/itineraries/:id` | Owner/Member | Xem / Cập nhật / Xóa lịch trình |
| `PUT` | `/itineraries/:id/items/:itemId` | Owner/Member | Chỉnh sửa 1 hoạt động |
| `PATCH` | `/itineraries/:id/items/:itemId/lock` | Owner/Member | Khóa / Mở khóa hoạt động (`isLocked`) |
| `POST` | `/itineraries/:id/regenerate` | Owner/Member | Tái tạo AI chỉ phần **chưa khóa** (giữ nguyên 100% hoạt động đã khóa) |
| `GET` / `PUT` | `/itineraries/:id/budget` | Owner/Member | Xem tổng ngân sách, chia đầu người, cảnh báo vượt mức / Cập nhật hạn mức & số người |
| `POST` / `PUT` / `DELETE` | `/itineraries/:id/budget/items(/:itemId)` | Owner/Member | CRUD hạng mục chi phí |
| `GET` / `POST` | `/itineraries/:id/checklist` | Owner/Member | Danh sách / Tạo công việc checklist |
| `PUT` / `DELETE` | `/itineraries/:id/checklist/:itemId` | Owner/Member | Giao việc, đánh dấu hoàn thành, xóa |
| `GET` / `PUT` | `/itineraries/:id/rsvp` | Owner/Member | Danh sách RSVP / Xác nhận tham gia (`GOING`, `MAYBE`, `DECLINED`) |

### 2.6. Notification, Analytics & Pilot Feedback (`F14`, `F17`, `T61`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/notifications` | User | Danh sách thông báo (filter `unreadOnly`, trả kèm `unreadCount`) |
| `PATCH` | `/notifications/:id/read` | Owner | Đánh dấu 1 thông báo đã đọc |
| `PATCH` | `/notifications/read-all` | User | Đánh dấu tất cả đã đọc |
| `GET` | `/analytics/summary?from=...&to=...` | User | Tổng thời gian theo danh mục/nhóm & tỷ lệ hoàn thành |
| `POST` | `/feedback` | User | Gửi phản hồi pilot (`category`, `rating`, `message`, `pagePath`) |

### 2.7. Admin Portal & System Health (`F34`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/health` | Public | Trạng thái sống cơ bản (`UP`) |
| `GET` | `/admin/dashboard` | `ROLE_ADMIN` | KPIs tổng quan (tổng user, active/locked, tổng nhóm, AI calls hôm nay, feedback mới) |
| `GET` | `/admin/users` | `ROLE_ADMIN` | Danh sách user (search, filter role/status, sort, pagination) |
| `GET` | `/admin/users/:id` | `ROLE_ADMIN` | Chi tiết user (không lộ `passwordHash`, token hay lịch cá nhân) |
| `PATCH` | `/admin/users/:id/status` | `ROLE_ADMIN` | Khóa / Mở khóa user (`status`, `reason` bắt buộc; chặn khóa admin cuối; thu hồi phiên ngay; ghi Audit Log) |
| `GET` | `/admin/groups` | `ROLE_ADMIN` | Danh sách metadata nhóm (chỉ tên, owner, số thành viên, ngày tạo, trạng thái) |
| `GET` | `/admin/groups/:id` | `ROLE_ADMIN` | Chi tiết metadata nhóm (read-only, không trả events/itineraries) |
| `GET` | `/admin/audit-logs` | `ROLE_ADMIN` | Tra cứu nhật ký kiểm toán bất biến (filter actor/action/date, pagination) |
| `GET` | `/admin/ai-usage` | `ROLE_ADMIN` | Thống kê lượt gọi AI, quota, lỗi 429, tỷ lệ fallback (không có nội dung prompt) |
| `GET` | `/admin/health` | `ROLE_ADMIN` | Trạng thái chi tiết MySQL, Redis, Gemini, OSM, OpenWeather |
| `GET` / `PATCH` | `/admin/feedbacks(/:id)` | `ROLE_ADMIN` | Danh sách phản hồi pilot / Cập nhật trạng thái (`IN_REVIEW`, `RESOLVED`, `DISMISSED`) + `adminNote` |

---

## 3. Chiến lược Mock API Tập trung (Frontend-First Development)

### 3.1. Kiến trúc chuyển đổi không chạm code Component
- Mọi Component chỉ gọi các hook TanStack Query → các hàm trong `frontend/src/services/endpoints/*.api.ts` → `apiClient` (Axios).
- **Tuyệt đối cấm** hardcode dữ liệu giả trực tiếp trong các file `.tsx` của trang hay component.
- Lớp Mock tập trung tại `frontend/src/mocks/` sử dụng **MSW (Mock Service Worker)** chặn ở tầng network đúng các URL `/api/v1/*`:
  - Trong `src/main.tsx`:
    ```ts
    if (import.meta.env.DEV && import.meta.env.VITE_API_MODE === 'mock') {
      const { worker } = await import('./mocks/browser');
      await worker.start({ onUnhandledRequest: 'bypass' });
    }
    ```
  - **An toàn Production:** Do điều kiện `import.meta.env.DEV` + dynamic `import()`, Vite tự động loại bỏ hoàn toàn thư mục `mocks/` khỏi bundle production (`npm run build`).
  - **Chuyển sang Backend thật:** Chỉ cần đổi `VITE_API_MODE=real` trong `.env.local` (thậm chí có thể chuyển từng module bằng danh sách `VITE_MOCK_PASSTHROUGH` khi tích hợp dần từng tuần!).

### 3.2. Khả năng mô phỏng của Mock API
- **In-memory Stateful Store (`mocks/db.ts`):** Seed sẵn đầy đủ tài khoản mẫu (`user@groupsync.vn`, `admin@groupsync.vn`), sự kiện cá nhân, nhóm, lời mời khách, heatmap, poll, kết quả Discover, lịch trình AI, ngân sách, checklist, thông báo, audit logs, AI usage và phản hồi pilot — hỗ trợ CRUD thật trong phiên trình duyệt (tạo/sửa/xóa/vote/khóa user phản ánh ngay lập tức).
- **Mô phỏng trạng thái đặc thù qua Query/Header hoặc Dev Controls nhỏ (chỉ hiện ở `DEV`):**
  - Độ trễ mạng giả lập (`300–600ms`) để test Skeleton & Submitting state.
  - Kịch bản lỗi: `empty` (danh sách rỗng), `400` (validation fieldErrors), `401` (session expired), `403` (permission denied), `409` (conflict / poll đã chốt), `429` (AI hết quota → test UI fallback), `network-error` (mất mạng → test Retry).
  - Kịch bản nghiệp vụ đặc thù: kiểm tra xung đột trả giờ thay thế, khóa hoạt động rồi regenerate chỉ đổi mục chưa khóa, Admin không thể tự khóa Admin cuối cùng.
