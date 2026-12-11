# 06. Chiến lược Kiểm thử & Quản lý Tiến độ theo Task ID

> **Nguyên tắc vàng:**  
> 1. **Tuyệt đối không** đánh dấu một task là "Hoàn thành" chỉ vì đã có giao diện UI hoặc dữ liệu giả (Mock API).  
> 2. **Tuyệt đối không** chỉnh sửa nội dung, xóa task hoặc tự ý đổi số liệu trong file gốc `GROUPSYNC_Final_Admin.xlsx`. Tiến độ kỹ thuật chi tiết được theo dõi riêng trong tài liệu dự án (`docs/progress-tracker.md` khi bắt đầu code).

---

## 1. Chiến lược Kiểm thử theo Tầng (Testing Pyramid & Coverage)

| Hạng mục kiểm thử | Công cụ | Phạm vi & Tiêu chí đạt | Phạm vi phụ trách |
|---|---|---|---|
| **1. Base Frontend** | Vite, TypeScript (`tsc --noEmit`), ESLint, Vitest | Build sạch không lỗi TS/Lint, env validation hoạt động, ErrorBoundary bắt lỗi runtime | Frontend |
| **2. Base Backend** | JUnit 5, Spring Boot Test, MockMvc | Context load pass, GlobalExceptionHandler trả đúng `ErrorResponse`, log masking không lộ secret, Swagger UI & `/health` hoạt động | Backend |
| **3. Database & Flyway Migration** | Testcontainers (MySQL 8.4) | Flyway chạy sạch từ DB rỗng (`V1`→`V5`), kiểm tra đủ `UNIQUE`, `FK`, `NOT NULL`, `CHECK` và `EXPLAIN` cho truy vấn chính | Backend |
| **4. Shared Components** | Vitest + React Testing Library | Test `Button` (loading/disabled), `Modal` (Esc/backdrop/focus), `ConfirmDialog`, `Toast`, `Table` (sort/empty/skeleton), `Pagination`, `Input` (validation error) | Frontend |
| **5. Form Validation** | Vitest + Zod + React Hook Form | Test đủ case hợp lệ & không hợp lệ: Auth (email, mật khẩu mạnh), Event (`endTime > startTime`, trần lịch lặp), Poll, Budget (số âm/làm tròn), Admin Lock (bắt buộc nhập lý do) | Frontend |
| **6. Routing & Role-based Access (RBAC)** | Vitest + MockMvc + Playwright | Chưa login vào `/app/*` → `/login`; `ROLE_USER` vào `/admin/*` → `/403` (UI) & `403 Forbidden` (API); Guest token hết hạn/thu hồi → `401/403`; User B sửa lịch/nhóm User A (IDOR) → `403` | Frontend + Backend |
| **7. API Contract & Mock API** | OpenAPI schema + MSW + Vitest | Mọi response của Mock API và Backend thật khớp 100% TypeScript DTO & JSON Schema; test đủ kịch bản `200`, `400`, `401`, `403`, `409`, `429`, `500`, `empty`, `network-error` | Frontend + Backend |
| **8. Responsive & Light/Dark Mode** | Playwright | Kiểm tra trực quan trên đúng 3 kích thước: **Desktop `1440×900`**, **Tablet `768×1024`**, **Mobile `390×844`** ở cả **Light Mode** và **Dark Mode**; không tràn ngang (`overflow-x`), không che nội dung, không đè chữ | Frontend |
| **9. Modal, Popup, Toast & States** | Playwright + RTL | Không dùng `window.alert/confirm`; kiểm tra mở/đóng `Esc`, cuộn nội dung khi modal cao, khóa nút submit khi đang gọi API, hiện Toast đúng loại, Unsaved Changes Guard hoạt động | Frontend |
| **10. Unit Tests (Logic nghiệp vụ)** | JUnit 5 / Vitest | Thuật toán tìm giờ rảnh chung BitSet/Interval (`T22`), phát hiện xung đột (`T26`), làm tròn & chia đầu người ngân sách (`T44`), sinh lịch lặp có trần (`T47`), AI JSON validator & fallback (`T31`) | Backend |
| **11. Integration & Concurrency Tests** | Testcontainers MySQL + ExecutorService | Test vote đồng thời đa luồng (`T27`), chốt poll đồng thời & idempotent sync lịch cá nhân (`T71`), nhắc lịch idempotency chống gửi trùng (`T45`), khóa user thu hồi toàn bộ phiên ngay lập tức (`T82`, `T89`) | Backend |
| **12. End-to-End (E2E) Critical Flows** | Playwright | E2E 6 luồng sống còn: (1) Auth + Reset Password, (2) Personal Calendar + Recurring + Share ICS, (3) Group + Guest + Heatmap + Vote + Finalize Sync, (4) Discover + AI Itinerary + Lock/Regenerate + Budget + Checklist, (5) Analytics + Notification + Weather Fallback, (6) Admin RBAC + Lock User + Audit + AI Usage + Feedback (`T55`, `T89`) | Frontend + Backend |
| **13. Performance & Load Benchmark** | k6 (bật AI Mock mode) | Benchmark scheduling, vote, API p95 & Redis cache (`T57`) — **tuyệt đối không gọi Gemini API thật khi chạy load test (`T31`)**; ghi nhận số liệu thật vào báo cáo (`T63`) | Backend |

---

## 2. Quy chuẩn 9 Mức Trạng thái Theo dõi Tiến độ theo Task ID

Mỗi Task ID trong 85 tasks (`T01`–`T90`) được theo dõi qua **9 mức trạng thái rạch ròi** (thay vì chỉ "Xong / Chưa xong"):

| Cấp độ | Trạng thái chuẩn | Điều kiện đạt được trạng thái |
|---|---|---|
| `L0` | **Chưa triển khai** | Chưa bắt đầu công việc |
| `L1` | **Đã có thiết kế** | Đã có SRS/ERD/API Contract/UI Spec được duyệt |
| `L2` | **Đã có Frontend** | Đã code xong màn hình/component/modal/responsive/light-dark |
| `L3` | **Đã có tương tác với Mock API** | FE chạy trọn vẹn CRUD, validation, loading/empty/error trên MSW Mock API |
| `L4` | **Đã có Database** | Đã có Flyway migration + index + ràng buộc + pass Testcontainers |
| `L5` | **Đã có Backend** | Đã triển khai Controller/Service/Repository/Security/Validation thật |
| `L6` | **Đã tích hợp API thật** | FE đổi `VITE_API_MODE=real` chạy mượt end-to-end với Spring Boot + MySQL |
| `L7` | **Đã kiểm thử** | Đã pass đầy đủ Unit / Integration / RBAC / Responsive / E2E test theo DoD |
| `L8` | **Hoàn thành đầy đủ** | Đã review code, merge vào `develop`/`main` và có minh chứng PR/báo cáo test |

### Trạng thái mục tiêu sau Giai đoạn Nền tảng (Giai đoạn hiện tại → trước khi code nghiệp vụ BE)
- Các task **Thiết kế (`T01`–`T09`, `T65`, `T66`, `T80`, `T81`)**: đạt `L1` (hoặc `L2/L3` với Prototype/UI).
- Các task **Base Code & Database (`T10`, `T18`, `T05`)**: đạt `L4` (Database đầy đủ) và Base FE/BE sẵn sàng.
- Toàn bộ task **Frontend User & Admin (`T12`, `T14`, `T15`, `T20`, `T23`, `T25`, `T29`, `T33`, `T34`, `T37`, `T41`, `T43`, `T46`, `T48`, `T50`, `T52`, `T54`, `T68`, `T84`, `T86`, `T88`)**: đạt tối đa **`L3` (Đã có tương tác với Mock API)** — chỉ nâng lên `L6`→`L8` sau khi Backend nghiệp vụ hoàn tất và tích hợp thật.
- Toàn bộ task **Backend nghiệp vụ**: giữ ở **`L4` (Đã có Database)** hoặc `L0` cho đến giai đoạn triển khai Backend.

---

## 3. Đối chiếu 19 Tiêu chí Nghiệm thu MVP (Sheet `Nghiệm thu MVP`)

Trước khi đóng dự án (`T64`), toàn bộ 19 hạng mục sau phải có bằng chứng kiểm thử thật (log test, screenshot, k6 report, PR link):
1. `Auth` · 2. `Personal Timeline` · 3. `Group Scheduling` · 4. `Smart Recommendation` · 5. `Conflict Detection` · 6. `Notification Center` · 7. `Recurring Scheduling` · 8. `Time Analytics` · 9. `Calendar Sharing` · 10. `Smart Planning & Itinerary` · 11. `Smart Budget Planner` · 12. `Activity Management` · 13. `Context-aware Planning` · 14. `Production` · 15. `Benchmark / CV` · 16. `Pilot` · 17. `Admin RBAC` · 18. `Admin quản lý` · 19. `Admin vận hành`.

---

## 4. Lộ trình Triển khai theo Giai đoạn (Roadmap)

- **Giai đoạn 1 — Base Project (Đã hoàn thành & nghiệm thu):** Cấu trúc Monorepo, Base Frontend & Base Backend (JDK 21 LTS), MySQL 8.4 + Redis 7.4 Docker, Flyway `V1`–`V5` (24 bảng + 24 JPA Entities + Seed), OpenAPI Contract, MSW Mock API, Design System & 35+ Shared Components.
- **Giai đoạn 2 — Hoàn thiện toàn bộ Frontend Premium SaaS:** Triển khai đầy đủ màn hình Public, Auth, Guest, 12 module User và Admin Portal (`A01`–`A09`) cùng 24 nhóm Modal/Drawer/Toast chạy tương tác trên MSW Mock API (`L3`), kiểm thử Responsive (`1440×900`, `768×1024`, `390×844`) & Light/Dark Mode.
- **Giai đoạn 3 — Triển khai Nghiệp vụ Backend & Tích hợp API thật (Theo 5 Tuần trong Excel):**
  - *Tuần 1:* Auth + Reset Email (`T11`, `T67`, `T70`), Personal Calendar (`T13`), Admin RBAC (`T82`), tích hợp & test (`T16`, `T17`).
  - *Tuần 2:* Group/Invite (`T19`), Availability BitSet (`T21`), Poll Transaction/Sync (`T24`, `T71`), Conflict (`T26`), Share/ICS (`T28`), Admin Users (`T83`), concurrency test (`T22`, `T27`).
  - *Tuần 3:* AI Gateway/Gemini/Quota (`T30`), OSM/ORS Places (`T32`), Itinerary Generate (`T35`, `T36`), Admin Dashboard/Groups/Audit (`T85`), test AI & Staging Alpha (`T31`, `T38`, `T39`, `T74`).
  - *Tuần 4:* Regenerate unlocked (`T40`), Budget (`T42`), Notification Job (`T45`), Recurring (`T47`), Checklist/RSVP (`T49`), Analytics (`T51`), Weather (`T53`), Admin AI/Health/Feedback (`T87`), test (`T44`, `T76`, `T77`).
  - *Tuần 5:* E2E 12 module + Admin RBAC/IDOR (`T55`, `T89`), tối ưu index (`T56`), k6 Benchmark bằng mock (`T57`), Responsive/A11y polish (`T58`, `T90`), Deploy VPS/Nginx/HTTPS/Backup/Pilot (`T59`–`T64`, `T79`).
