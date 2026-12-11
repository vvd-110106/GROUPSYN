# 01. Phân tích Phạm vi Chức năng & Bảng đối chiếu Task ID

> **Nguồn chính thức:** `GROUPSYNC_Final_Admin.xlsx` (Sheet `Tính năng`, `Task theo tuần`, `Kế hoạch tuần`, `Lịch theo ngày`, `Nghiệm thu MVP`).  
> **Nguyên tắc:** Không bỏ sót bất kỳ task nào trong 85 tasks bắt buộc; tách riêng 13 tính năng `Để sau` sang phần Post-MVP.

---

## 1. Tổng quan Module & Phân nhóm chức năng MVP

Hệ thống gồm **12 module nghiệp vụ cốt lõi (User & Core Platform)** + **1 phân hệ Admin Portal (`F34`)**, tổng cộng **21 tính năng Bắt buộc**:

| STT | Module | Tính năng MVP (Feature ID) | Số Task | Giờ ước tính | Tuần hoàn thành |
|---|---|---|---|---|---|
| 1 | **Core Platform** | `F01` Thiết kế tổng thể, `F02` Nền tảng & xác thực, `F19` Kiểm thử & hiệu năng, `F20` Deploy & pilot | 30 | 100h | Tuần 0, 1, 5 |
| 2 | **Personal Timeline** | `F03` Lịch cá nhân (CRUD, ngày/tuần/tháng, timezone) | 4 | 15h | Tuần 1 |
| 3 | **Group Scheduling** | `F04` Nhóm & lời mời khách, `F05` Tìm giờ rảnh chung, `F06` Bình chọn nhóm | 9 | 35h | Tuần 2 |
| 4 | **Conflict Detection** | `F07` Phát hiện xung đột & đề xuất khung giờ khác | 1 | 3h | Tuần 2 |
| 5 | **Calendar Sharing** | `F08` Chia sẻ lịch (link có quyền, QR, xuất ICS) | 2 | 6h | Tuần 2 |
| 6 | **Smart Recommendation** | `F09` AI Gateway & Quota, `F10` Đề xuất hoạt động (weighted ranking + nguồn) | 6 | 23h | Tuần 3 |
| 7 | **Smart Planning & Itinerary** | `F11` Lịch trình AI có cấu trúc, `F12` Chỉnh sửa, khóa hoạt động & tái tạo từng phần | 7 | 27h | Tuần 3, 4 |
| 8 | **Smart Budget Planner** | `F13` Ngân sách (tính tổng, chia đầu người, cảnh báo vượt mức) | 3 | 8h | Tuần 4 |
| 9 | **Notification Center** | `F14` Thông báo in-app, nhắc lịch, chống gửi trùng (idempotency) | 3 | 8h | Tuần 4 |
| 10 | **Recurring Scheduling** | `F15` Lịch lặp ngày/tuần có giới hạn khoảng sinh lịch | 2 | 5h | Tuần 4 |
| 11 | **Activity Management** | `F16` Checklist, phân công việc (assignment) và RSVP | 2 | 6h | Tuần 4 |
| 12 | **Time Analytics** | `F17` Thống kê tổng thời gian theo nhóm/danh mục & tỷ lệ hoàn thành | 2 | 4h | Tuần 4 |
| 13 | **Context-aware Planning** | `F18` Ngữ cảnh thời tiết (dự báo, cache, cảnh báo, fallback) | 3 | 6h | Tuần 4 |
| 14 | **Core Platform / Admin** | `F34` Admin Portal (RBAC, quản lý user, metadata nhóm, audit log, AI usage, healthcheck, phản hồi pilot) | 11 | 38h | Tuần 0–5 |
| | **TỔNG CỘNG** | **21 tính năng Bắt buộc** | **85** | **284h** | **Tuần 0 – Tuần 5** |

---

## 2. Phân loại Đối tượng sử dụng & Phân vùng giao diện

| Nhóm đối tượng | Quyền hạn chính | Phân vùng giao diện |
|---|---|---|
| **Public / Visitor** | Xem trang giới thiệu, xem lịch được chia sẻ công khai (chế độ Free/Busy hoặc Read-only), tải file `.ics` | **Public** (`/`, `/shared/:token`, `/guest/groups/:token`) |
| **Guest (Khách mời nhóm)** | Truy cập nhóm qua `invite_token` có hạn, nhập khung giờ rảnh và tham gia bình chọn trong giới hạn quyền khách, không xem dữ liệu riêng tư của thành viên | **Public / Guest** (`/guest/invite/:token`) |
| **Authenticated User** (`ROLE_USER`) | Toàn bộ 12 module User: quản lý hồ sơ, lịch cá nhân, lịch lặp, tạo/tham gia nhóm, tìm giờ chung, vote, chia sẻ lịch, khám phá hoạt động, lập lịch trình AI, ngân sách, checklist/RSVP, thông báo, thống kê, thời tiết, gửi phản hồi pilot | **Auth** (`/login`, `/register`, `/forgot-password`, `/reset-password`) & **User** (`/app/*`) |
| **Group Owner** (vai trò trong nhóm) | Mọi quyền Member + sửa/xóa nhóm, tạo/thu hồi link mời khách, xóa thành viên, **chốt hoặc hủy sự kiện nhóm** (đồng bộ sang lịch cá nhân thành viên), khóa/tái tạo lịch trình nhóm | **User** (`/app/groups/:id/*`) |
| **System Admin** (`ROLE_ADMIN`) | Đăng nhập quản trị (không tự đăng ký), xem dashboard tổng quan, quản lý danh sách/chi tiết user, **khóa/mở khóa user kèm lý do bắt buộc & thu hồi phiên**, xem **chỉ metadata nhóm** (tuyệt đối không đọc lịch cá nhân/prompt riêng), xem Audit Log, giám sát AI Quota/Usage, Service Healthcheck và quản lý trạng thái phản hồi pilot | **Admin** (`/admin/*`) |

---

## 3. Luồng nghiệp vụ chính & phụ

### 3.1. Luồng nghiệp vụ chính (Core Flows)
1. **Auth & Session Flow:** Đăng ký (BCrypt) → Đăng nhập (Access JWT + Refresh Token rotation) → Truy cập `/app/*` → Refresh tự động khi hết hạn → Logout (thu hồi Refresh Token). Luồng phụ: Quên mật khẩu → Gửi email SMTP sandbox (không lộ email có tồn tại hay không) → Token một lần có hạn → Đặt lại mật khẩu mới.
2. **Personal Timeline & Recurring Flow:** Tạo/sửa/xóa sự kiện theo timezone người dùng → Chọn lịch lặp ngày/tuần có giới hạn số lần/ngày kết thúc → Kiểm tra xung đột (Conflict Detection) & gợi ý giờ thay thế → Xem chế độ Ngày/Tuần/Tháng trên FullCalendar.
3. **Group Scheduling End-to-End Flow:** Owner tạo nhóm → Mời thành viên hoặc sinh link mời khách có hạn → Thành viên & khách nhập khung giờ rảnh (Availability) → Thuật toán Interval/BitSet tìm khung giờ chung + Heatmap + Xếp hạng → Mở phiên bình chọn (Poll) → Thành viên/khách vote hoặc đổi vote (unique constraint + transaction) → Owner chốt/hủy (xử lý luật đồng phiếu) → Đồng bộ sự kiện đã chốt sang lịch cá nhân thành viên (idempotent, tránh trùng khi retry).
4. **AI Discovery → Itinerary → Budget → Execution Flow:** Nhập bộ lọc Discover (sở thích, khoảng cách, ngân sách) → Backend gọi adapter địa điểm miễn phí (OSM/ORS) + cache + weighted ranking có nguồn dữ liệu → Chọn hoạt động → Gọi Gemini API (hoặc Mock) sinh Timeline lịch trình theo JSON Schema + Validator kiểm tra overlap/dữ liệu thiếu → Xem dự báo thời tiết & phương án thay thế (fallback nếu lỗi) → Khóa hoạt động ưa thích & tái tạo phần chưa khóa → Tính ngân sách tổng, chia đầu người, cảnh báo vượt ngân sách → Tạo Checklist, phân công việc và xác nhận RSVP.
5. **Calendar Sharing & Notification Flow:** Tạo link chia sẻ lịch (quyền Free/Busy hoặc Chi tiết) + sinh mã QR + xuất file `.ics` chuẩn iCalendar. Song song, job nhắc lịch định kỳ gửi thông báo In-app với khóa idempotency chống gửi trùng.
6. **Admin Governance Flow:** Admin đăng nhập → Giám sát Dashboard → Tra cứu/Khóa User (nhập lý do bắt buộc, chặn khóa Admin cuối cùng, vô hiệu hóa ngay mọi phiên đang hoạt động, ghi Audit Log) → Xem metadata nhóm (read-only, ẩn dữ liệu riêng) → Giám sát AI Usage/Quota, Healthcheck hệ thống và xử lý trạng thái phản hồi Pilot.

### 3.2. Sơ đồ Dependency giữa các Module

```mermaid
flowchart LR
  Core["Core Platform (F01, F02)"] --> Personal["Personal Timeline (F03)"]
  Core --> Admin["Admin Portal (F34)"]
  Personal --> Group["Group Scheduling (F04, F05, F06)"]
  Personal --> Sharing["Calendar Sharing (F08)"]
  Personal --> Recurring["Recurring Scheduling (F15)"]
  Personal --> Notif["Notification Center (F14)"]
  Personal --> Analytics["Time Analytics (F17)"]
  Group --> Conflict["Conflict Detection (F07)"]
  Group --> AI["Smart Recommendation (F09, F10)"]
  AI --> Itinerary["Smart Planning & Itinerary (F11, F12)"]
  AI --> Weather["Context-aware Planning (F18)"]
  Itinerary --> Budget["Smart Budget Planner (F13)"]
  Itinerary --> Activity["Activity Management (F16)"]
  AI --> Admin
  Group --> Admin
```

---

## 4. Bảng đối chiếu đầy đủ 85 Task ID (`T01` – `T90`)

> **Quy ước cột:**  
> - **Đối tượng:** `All` (Team/Dev), `Public`, `Guest`, `User`, `Owner`, `Admin`.  
> - **Đối chiếu Figma:** Đã quét đủ **46 màn hình** (`01`–`108`, `A01`–`A09`) qua Figma MCP. Toàn bộ màn hình chính của User & Admin đều đã có bản Figma Light/Dark + 3 breakpoints; **tuy nhiên 0% Modal/Popup/Drawer/Toast/Confirm có frame riêng** và cần tối ưu trùng lặp nội dung (xem chi tiết tại [04-ui-ux-and-design-system.md](./04-ui-ux-and-design-system.md)).

| Task ID | Tuần | Module | Chức năng (`Feature`) | Đối tượng | Màn hình | Modal / Popup | API | Database | Test Case | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|
| **T01** | 0 | Core Platform | Chốt ý tưởng, đối tượng, phạm vi MVP & tiêu chí thành công (`F01`) | All | N/A (Docs) | N/A | N/A | N/A | Review tài liệu MVP scope | Hoàn tất trong `docs/` |
| **T02** | 0 | Core Platform | Hoàn thiện template, backlog, rủi ro & kế hoạch chi phí (`F01`) | All | N/A (Docs) | N/A | N/A | N/A | Review backlog & risk matrix | Không sửa Excel gốc |
| **T03** | 0 | Core Platform | SRS, use case & business rules 12 module (`F01`) | All | N/A (Docs) | N/A | N/A | N/A | Review nghiệp vụ 12 module | Tài liệu `01-scope` |
| **T04** | 0 | Core Platform | User flow, wireframe dashboard, calendar, group & auth (`F01`) | User, Public | Landing, Auth, Dashboard, Calendar, Groups | Event Modal, Group Modal | N/A | N/A | Review flow & UX | Cần đối chiếu Figma |
| **T05** | 0 | Core Platform | ERD MySQL, data dictionary, index & ràng buộc (`F01`) | All | N/A (Docs) | N/A | N/A | Toàn bộ schema MVP | Review ERD & constraints | Tài liệu `03-database` |
| **T80** | 0 | Admin Portal | Admin: SRS, quyền USER/ADMIN, ERD audit & API contract (`F34`) | Admin | N/A (Docs) | N/A | `/api/v1/admin/*` | `audit_logs`, `pilot_feedbacks`, `users.role` | Review ma trận quyền & privacy | Admin không đọc lịch riêng |
| **T06** | 0 | Core Platform | Wireframe Discover, Plan, Budget, checklist, settings & modal (`F01`) | User | Discover, Itinerary, Budget, Checklist, Settings | Activity Edit, Budget Alert, Share Modal | N/A | N/A | Review wireframe | Cần đối chiếu Figma |
| **T07** | 0 | Core Platform | Kiến trúc modular monolith, API contract, RBAC, token khách (`F01`) | All | N/A (Docs) | N/A | OpenAPI Contract | `group_invites`, `refresh_tokens` | Review kiến trúc & bảo mật | Tài liệu `02` & `05` |
| **T08** | 0 | Core Platform | Thiết kế thuật toán, AI schema, quota, test plan & review (`F01`) | All | N/A (Docs) | N/A | `/api/v1/ai/*` | `ai_usage_logs`, `ai_quota_counters` | Review JSON schema & test plan | Tài liệu `05` & `06` |
| **T65** | 0 | Core Platform | Design System, high-fidelity UI toàn bộ 12 module (`F01`) | User, Public | Toàn bộ User & Public UI | Hệ thống Modal/Toast/Drawer | N/A | N/A | Kiểm tra token & contrast | Cần đối chiếu Figma |
| **T66** | 0 | Core Platform | Prototype HTML/Tailwind, responsive, modal & UI states (`F01`) | User, Public | Prototype Desktop/Tablet/Mobile | Loading, Empty, Error, Modals | Mock API | N/A | Kiểm tra 3 breakpoint | Làm nền cho FE |
| **T81** | 0 | Admin Portal | Admin: UI/UX dashboard, user, nhóm, audit, modal; light/dark & responsive (`F34`) | Admin | Admin Dashboard, Users, Groups, Audit, AI/Health, Feedback | Modal khóa/mở khóa user, Confirm Dialog | N/A | N/A | Kiểm tra Light/Dark & responsive | Cần đối chiếu Figma |
| **T09** | 1 | Core Platform | Design review, sequence/state diagram cho auth, vote & AI; chốt nghiệm thu (`F01`) | All | N/A (Review) | N/A | Chốt API Contract | Chốt ERD | Sign-off trước khi code | Cổng kiểm soát trước code |
| **T10** | 1 | Core Platform | Khởi tạo Spring Boot, Flyway, MySQL, chuẩn REST & lỗi (`F02`) | All | N/A | N/A | `/api/v1/health`, Global Error | `flyway_schema_history` | Boot test & Flyway validate | Base Backend |
| **T18** | 1 | Core Platform | Docker Compose local & CI cơ bản (`F02`) | All | N/A | N/A | N/A | MySQL 8.4 + Redis containers | CI lint/build/test pass | GitHub Actions |
| **T11** | 1 | Core Platform | API đăng ký, đăng nhập, logout, JWT/refresh, BCrypt & quyền sở hữu (`F02`) | Public, User | N/A | N/A | `POST /auth/register,login,refresh,logout`, `GET /auth/me` | `users`, `refresh_tokens` | Unit + Integration auth & ownership | Token hash lưu DB |
| **T12** | 1 | Core Platform | React TS, router, Axios, đăng ký/đăng nhập/đăng xuất & bảo vệ route (`F02`) | Public, User | Login, Register, 403, 404 | Session Expired Modal, Toast | Auth APIs | N/A | ProtectedRoute, auto-refresh, logout | Base Frontend |
| **T67** | 1 | Core Platform | API quên mật khẩu, email reset, token một lần có hạn (`F02`) | Public | N/A | N/A | `POST /auth/forgot-password`, `POST /auth/reset-password` | `password_reset_tokens`, `users` | Không lộ email, token hết hạn/đã dùng bị chặn | SMTP Sandbox (Mailpit) |
| **T68** | 1 | Core Platform | UI quên mật khẩu, đặt lại mật khẩu, profile cơ bản (`F02`) | Public, User | Forgot Password, Reset Password, Profile/Settings | Change Password Modal, Toast | Auth & Profile APIs | `users` | Validation form, token lỗi/hết hạn | Tích hợp Profile |
| **T70** | 1 | Core Platform | Rate limit auth, CORS, cấu hình secrets & test reset (`F02`) | All | N/A | N/A | `/api/v1/auth/*` | Redis rate limit | Test brute force, token replay, CORS, log hygiene | Security baseline |
| **T13** | 1 | Personal Timeline | API sự kiện, timezone, validation, truy vấn khoảng ngày (`F03`) | User | N/A | N/A | `CRUD /api/v1/events` | `events` | CRUD, timezone UTC↔Local, boundary test | Hỗ trợ range query |
| **T14** | 1 | Personal Timeline | FullCalendar ngày/tuần/tháng & form sự kiện (`F03`) | User | Personal Calendar (`/app/calendar`) | Create/Edit Event Modal, Event Detail Popover | `GET/POST /api/v1/events` | `events` | Render Day/Week/Month, form validation | Thư viện FullCalendar |
| **T15** | 1 | Personal Timeline | Tích hợp lịch, sửa/xóa, loading & error state (`F03`) | User | Personal Calendar | Delete Confirm Dialog, Skeleton, Error State | `PUT/DELETE /api/v1/events/:id` | `events` | Edit/Delete optimistic/refetch, error retry | Hoàn thiện FE F03 |
| **T16** | 1 | Personal Timeline | Test CRUD, timezone, quyền & biên thời gian (`F03`) | User | Personal Calendar | N/A | `/api/v1/events/*` | `events` | Cross-day, DST/TZ, IDOR (user B sửa lịch user A → 403) | Testcontainers MySQL |
| **T17** | 1 | Core Platform | Test auth, migration & tích hợp FE/BE (`F02`) | User | Auth pages | N/A | `/api/v1/auth/*` | `users`, `refresh_tokens`, Flyway | Full auth E2E + Flyway clean migrate | Milestone Tuần 1 |
| **T82** | 1 | Admin Portal | Admin: `ROLE_ADMIN`, seed an toàn, bảo vệ API & thu hồi phiên (`F34`) | Admin | N/A | N/A | `/api/v1/admin/*` | `users`, `refresh_tokens` | User thường nhận 403; khóa user vô hiệu phiên ngay | Không tự đăng ký Admin |
| **T19** | 2 | Group Scheduling | Group CRUD, membership, owner/member, token mời có hạn & thu hồi (`F04`) | User, Owner, Guest | N/A | N/A | `CRUD /groups`, `/groups/:id/members`, `/groups/:id/invites` | `groups`, `group_members`, `group_invites` | Owner/Member RBAC, expired/revoked guest token | Token lưu dạng hash |
| **T20** | 2 | Group Scheduling | Workspace nhóm, quản lý thành viên, rời nhóm & màn hình khách (`F04`) | User, Owner, Guest | Groups List, Group Detail, Guest Portal | Create Group, Invite Member/Guest, Leave/Remove Confirm | Group & Invite APIs | `groups`, `group_members`, `group_invites` | Flow tạo nhóm, mời khách, rời nhóm | Có trang Guest riêng |
| **T28** | 2 | Calendar Sharing | Link chia sẻ có quyền & xuất ICS (`F08`) | User, Public | N/A | N/A | `CRUD /shares`, `GET /public/shares/:token`, `GET /public/shares/:token/ics` | `calendar_shares`, `events` | Free/Busy ẩn tiêu đề; ICS chuẩn RFC 5545 | Quyền thu hồi link |
| **T21** | 2 | Group Scheduling | Availability interval/BitSet, tìm khung giờ chung (`F05`) | User, Guest | N/A | N/A | `PUT /groups/:id/availability`, `GET /groups/:id/common-slots` | `availability_slots`, `events` | BitSet/Interval intersection & ranking score | Thuật toán cốt lõi |
| **T22** | 2 | Group Scheduling | Test thuật toán, biên thời gian & nhóm không có giờ chung (`F05`) | All | N/A | N/A | Common-slots service | `availability_slots` | Edge cases: 0 overlap, 1-min boundary, timezone mix | Unit + Property test |
| **T23** | 2 | Group Scheduling | Nhập giờ rảnh, heatmap & kết quả xếp hạng (`F05`) | User, Guest | Group Availability & Heatmap Tab | Slot Detail Popover | Availability & Common-slots APIs | `availability_slots` | Drag/select free slots, render heatmap & top slots | Tối ưu mobile |
| **T24** | 2 | Group Scheduling | API vote, unique constraint & transaction (`F06`) | User, Guest | N/A | N/A | `POST /polls`, `POST /polls/:id/votes` | `polls`, `poll_options`, `poll_votes` | Unique `(poll_id, voter_key)`, atomic tx | Chống vote trùng |
| **T26** | 2 | Conflict Detection | Phát hiện overlap & đề xuất khung giờ khác (`F07`) | User | N/A | N/A | `POST /events/check-conflicts` | `events` | Overlap detection + top-N alternative slots | Dùng chung Personal & Group |
| **T71** | 2 | Group Scheduling | Vòng đời sự kiện: đổi vote, đồng phiếu, hủy/chốt & đồng bộ lịch cá nhân (`F06`) | User, Owner | N/A | N/A | `PUT /polls/:id/votes`, `POST /polls/:id/finalize`, `POST /polls/:id/cancel` | `polls`, `poll_votes`, `events` | Tie-breaker rule, idempotent sync, reject vote after finalize | Pessimistic/Optimistic lock |
| **T25** | 2 | Group Scheduling | UI bình chọn, đổi vote, chốt/hủy & đồng bộ lịch (`F06`) | User, Owner, Guest | Group Poll Tab | Create Poll Modal, Finalize/Cancel Confirm Dialog | Poll APIs | `polls`, `poll_options`, `poll_votes` | Vote, đổi vote, chốt lịch & kiểm tra đồng bộ | Hiển thị trạng thái poll |
| **T27** | 2 | Group Scheduling | Test vote đồng thời & quyền khách (`F06`) | All | N/A | N/A | Poll APIs | `poll_votes`, `group_invites` | Multi-threaded concurrency test + revoked guest 401/403 | Rủi ro R02, R03 |
| **T29** | 2 | Calendar Sharing | QR/link, giao diện cảnh báo xung đột (`F08`, `F07`) | User, Public | Public Shared Calendar, Calendar Share Settings | Share Calendar Modal (Link + QR + ICS), Conflict Warning Modal | Share & Conflict APIs | `calendar_shares` | Copy link, scan/render QR, download ICS, chọn giờ thay thế | Kết hợp F07 & F08 |
| **T83** | 2 | Admin Portal | Admin: API danh sách, tìm kiếm, phân trang, chi tiết & khóa/mở khóa user (`F34`) | Admin | N/A | N/A | `GET /admin/users`, `GET /admin/users/:id`, `PATCH /admin/users/:id/status` | `users`, `refresh_tokens`, `audit_logs` | Chặn khóa admin cuối; lý do bắt buộc; ẩn password/token | Ghi audit log |
| **T84** | 2 | Admin Portal | Admin: layout, route guard, danh sách user, chi tiết & modal khóa/mở khóa (`F34`) | Admin | Admin Layout, Admin Users, Admin User Detail | Lock/Unlock User Modal (có nhập lý do) | Admin User APIs | `users` | Route guard 403 cho user thường, search/filter/pagination | Responsive Admin |
| **T30** | 3 | Smart Recommendation | Gemini adapter, mock, schema, quota, timeout, privacy & prompt version (`F09`) | User | N/A | N/A | Internal AI Gateway | `ai_usage_logs`, `ai_quota_counters` | Free tier hard limit, timeout, JSON schema validation, no PII in log | Rủi ro R04, R05 |
| **T31** | 3 | Smart Recommendation | Test JSON sai, 429, fallback & không gọi AI khi load test (`F09`) | All | N/A | N/A | AI Gateway | `ai_usage_logs` | Malformed JSON, HTTP 429 fallback, mock mode flag | Đảm bảo 0 phí phát sinh |
| **T32** | 3 | Smart Recommendation | Adapter địa điểm miễn phí, cache & weighted ranking (`F10`) | User | N/A | N/A | `POST /api/v1/recommendations/search` | `places_cache` (MySQL/Redis) | OSM/ORS adapter, Redis cache TTL, weighted score + attribution | Ghi rõ nguồn dữ liệu |
| **T33** | 3 | Smart Recommendation | Discover: bộ lọc sở thích, khoảng cách, ngân sách (`F10`) | User | Discover Page (`/app/discover`) | Filter Drawer (mobile) | Recommendations API | N/A | Filter chips, slider khoảng cách/ngân sách, validation | Responsive |
| **T34** | 3 | Smart Recommendation | Kết quả đề xuất, nguồn dữ liệu, lựa chọn & lỗi (`F10`) | User | Discover Results Grid/List | Place Detail Drawer, Add to Plan Modal | Recommendations API | `places_cache` | Attribution badge, fallback state, add to itinerary | Nhãn giá ước tính |
| **T35** | 3 | Smart Planning & Itinerary | Prompt có cấu trúc, timeline & validator (`F11`) | User | N/A | N/A | `POST /api/v1/itineraries/generate` | `itineraries`, `itinerary_items`, `ai_usage_logs` | Strict JSON schema + time-order & overlap validator | Prompt versioning |
| **T36** | 3 | Smart Planning & Itinerary | Lưu kế hoạch, kiểm tra overlap & dữ liệu thiếu (`F11`) | User, Owner | N/A | N/A | `CRUD /api/v1/itineraries`, `/itineraries/:id/items` | `itineraries`, `itinerary_items` | Validate overlap, missing fields, ownership/group role | Transactional save |
| **T37** | 3 | Smart Planning & Itinerary | Timeline kế hoạch, sửa hoạt động & xác nhận (`F11`) | User, Owner | Itinerary Detail (`/app/itineraries/:id`) | Generate AI Modal, Edit Activity Modal, Confirm Plan Dialog | Itinerary APIs | `itineraries`, `itinerary_items` | Timeline UI, edit/reorder, validation & confirm | AI accent Violet |
| **T38** | 3 | Smart Planning & Itinerary | Test luồng AI thật giới hạn & mock; kiểm tra tính khả thi (`F11`) | All | Itinerary Page | N/A | Itinerary + AI APIs | `itineraries`, `ai_usage_logs` | Controlled real Gemini test + full mock test suite | Kiểm tra tính khả thi |
| **T39** | 3 | Core Platform | Deploy staging, demo alpha & kiểm tra healthcheck (`F11`) | All | Staging Environment | N/A | `GET /api/v1/health` | Staging MySQL + Redis | Alpha staging smoke test | Milestone Tuần 3 |
| **T74** | 3 | Smart Recommendation | Xác minh quota, điều khoản API, logging AI & tuyển nhóm pilot (`F09`) | All | N/A | N/A | AI/Map/Weather APIs | `ai_usage_logs` | Checklist ToS, log sanitization, danh sách nhóm pilot | Rủi ro R07, R11 |
| **T85** | 3 | Admin Portal | Admin: API metadata nhóm, thống kê dashboard & audit log (`F34`) | Admin | N/A | N/A | `GET /admin/dashboard`, `GET /admin/groups`, `GET /admin/audit-logs` | `groups`, `group_members`, `audit_logs` | Chỉ trả metadata, filter/sort/pagination, immutable audit | Không trả nội dung lịch |
| **T86** | 3 | Admin Portal | Admin: dashboard, danh sách/chi tiết nhóm, vai trò chỉ đọc & audit log (`F34`) | Admin | Admin Dashboard, Admin Groups, Admin Audit Logs | Group Metadata Drawer, Audit Detail Modal | Admin Dashboard/Group/Audit APIs | `groups`, `audit_logs` | Số liệu khớp API, read-only group view | Responsive |
| **T40** | 4 | Smart Planning & Itinerary | Khóa hoạt động, tái tạo phần chưa khóa & validate (`F12`) | User, Owner | N/A | N/A | `PATCH /itineraries/:id/items/:itemId/lock`, `POST /itineraries/:id/regenerate` | `itinerary_items` (`is_locked`) | Locked items 100% unchanged; unlocked regenerated without overlap | Ràng buộc thời gian |
| **T41** | 4 | Smart Planning & Itinerary | UI khóa, chỉnh sửa, regenerate từng phần (`F12`) | User, Owner | Itinerary Detail | Regenerate Options Modal, Unsaved Changes Guard | Lock & Regenerate APIs | `itinerary_items` | Toggle lock icon, loading skeleton cho phần tái tạo | UX mượt |
| **T42** | 4 | Smart Budget Planner | Tính tổng, chi phí đầu người, cảnh báo ngân sách (`F13`) | User, Owner | N/A | N/A | `GET/PUT /itineraries/:id/budget`, `CRUD /budget-items` | `budget_plans`, `budget_items` | `BIGINT` VND / exact decimal rounding, over-budget alert flag | Nhãn ước tính |
| **T43** | 4 | Smart Budget Planner | UI ngân sách & cập nhật tổng (`F13`) | User, Owner | Budget Tab / Page (`/app/itineraries/:id/budget`) | Add/Edit Expense Modal, Over-budget Alert Banner | Budget APIs | `budget_plans`, `budget_items` | Auto recalc tổng & chia đầu người, progress bar | Format tiền VND |
| **T44** | 4 | Smart Budget Planner | Test làm tròn, chi phí thiếu & vượt ngân sách (`F13`) | All | N/A | N/A | Budget service | `budget_plans`, `budget_items` | Rounding remainder, null/zero cost, budget threshold | Unit + Integration |
| **T45** | 4 | Notification Center | Nhắc lịch in-app, job & idempotency (`F14`) | User | N/A | N/A | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` | `notifications`, `event_reminders` | Scheduled job + unique idempotency key chống gửi trùng | Không spam nhắc lịch |
| **T46** | 4 | Notification Center | Notification center (`F14`) | User | Notification Drawer / Page (`/app/notifications`) | Notification Popover (Header Bell) | Notification APIs | `notifications` | Badge unread count, mark read/all, empty state | Polling nhẹ / React Query |
| **T47** | 4 | Recurring Scheduling | Sinh lịch lặp ngày/tuần có giới hạn (`F15`) | User | N/A | N/A | `POST/PUT /events` (with recurrence rule) | `recurrence_rules`, `events` | Daily/Weekly expansion với hard cap (VD: tối đa 90 ngày / 52 lần) | Tránh sinh vô hạn |
| **T48** | 4 | Recurring Scheduling | Form lịch lặp (`F15`) | User | Event Create/Edit Modal (Recurrence section) | Recurrence Config Panel | Event Recurrence APIs | `recurrence_rules` | Chọn lặp ngày/tuần, chọn thứ, ngày kết thúc/số lần | Validation giới hạn |
| **T49** | 4 | Activity Management | Checklist, assignment, RSVP (`F16`) | User, Owner | N/A | N/A | `CRUD /itineraries/:id/checklist`, `PUT /itineraries/:id/rsvp` | `checklist_items`, `activity_rsvps` | Assign thành viên trong nhóm, toggle done, RSVP Going/Maybe/Declined | Check membership |
| **T50** | 4 | Activity Management | Checklist & xác nhận tham gia (`F16`) | User, Owner | Itinerary Checklist & RSVP Tab | Add/Edit Task Modal, Assignee Dropdown | Checklist & RSVP APIs | `checklist_items`, `activity_rsvps` | Check/uncheck, filter by assignee, RSVP status pills | Cập nhật tiến độ |
| **T51** | 4 | Time Analytics | SQL tổng hợp thời gian & tỷ lệ hoàn thành (`F17`) | User | N/A | N/A | `GET /api/v1/analytics/summary` | `events`, `checklist_items`, `groups` | Aggregation query theo khoảng ngày, nhóm, danh mục | Tối ưu index |
| **T52** | 4 | Time Analytics | Dashboard thống kê (`F17`) | User | Analytics Page (`/app/analytics`) + Dashboard Widget | Date Range Picker | Analytics API | N/A | Charts (Bar/Donut), KPI cards, empty state | Số liệu khớp DB |
| **T53** | 4 | Context-aware Planning | Weather adapter, cache & cảnh báo (`F18`) | User | N/A | N/A | `GET /api/v1/weather/forecast` | `weather_cache` (Redis/MySQL) | OpenWeather adapter, cache TTL, timeout, fallback khi lỗi | Rủi ro R06 |
| **T54** | 4 | Context-aware Planning | Hiển thị dự báo & phương án thay thế (`F18`) | User | Itinerary & Discover Weather Banner | Weather Alert Tooltip / Indoor Fallback Suggestion | Weather API | N/A | Hiển thị dự báo + cảnh báo mưa/nắng + gợi ý indoor | Graceful fallback |
| **T76** | 4 | Notification / Recurring / Activity | Test notification, lịch lặp & activity (`F14`, `F15`, `F16`) | All | N/A | N/A | Notif, Event, Checklist APIs | `notifications`, `recurrence_rules`, `checklist_items`, `activity_rsvps` | Idempotency, recurrence cap, RSVP & checklist RBAC | Test suite Tuần 4 |
| **T77** | 4 | Analytics / Weather / Itinerary | Test analytics, weather & regenerate (`F18`, `F17`, `F12`) | All | N/A | N/A | Analytics, Weather, Regenerate APIs | `itinerary_items`, `events` | Số liệu khớp mẫu, weather fallback, locked item bất biến | Test suite Tuần 4 |
| **T87** | 4 | Admin Portal | Admin: thống kê quota AI, healthcheck & phản hồi pilot cơ bản (`F34`) | Admin, User | N/A | N/A | `GET /admin/ai-usage`, `GET /admin/health`, `POST /feedback`, `GET/PATCH /admin/feedbacks` | `ai_usage_logs`, `pilot_feedbacks` | Thống kê lượt gọi/lỗi, không lưu prompt riêng, quản lý trạng thái feedback | User có nút gửi feedback |
| **T88** | 4 | Admin Portal | Admin: màn hình AI usage, trạng thái dịch vụ & phản hồi (`F34`) | Admin | Admin AI Usage, Admin Health, Admin Feedbacks | Feedback Detail & Status Update Modal | Admin Ops APIs | `ai_usage_logs`, `pilot_feedbacks` | Số liệu thật, error/empty state, đổi trạng thái feedback | Responsive |
| **T55** | 5 | Core Platform | E2E 12 module, quyền truy cập, quota & regression (`F19`) | All | Toàn bộ User App | Toàn bộ Modals | Toàn bộ User APIs | Full DB | E2E Playwright/Cypress + RBAC + AI quota regression | Tuần 5 |
| **T56** | 5 | Core Platform | Sửa lỗi nghiêm trọng & index truy vấn (`F19`) | All | N/A | N/A | Slow endpoints | EXPLAIN query & composite indexes | Fix P0/P1 bugs + verify EXPLAIN index usage | Tối ưu MySQL |
| **T89** | 5 | Admin Portal | Admin: kiểm thử RBAC, IDOR, khóa phiên, audit & E2E (`F34`) | Admin | Toàn bộ Admin Portal | Lock/Unlock Modal | `/api/v1/admin/*` | `users`, `refresh_tokens`, `audit_logs` | User/Guest → 403; IDOR blocked; session revoked; audit logged | Rủi ro R12 |
| **T57** | 5 | Core Platform | Benchmark scheduling, vote, p95 API & cache bằng mock (`F19`) | All | N/A | N/A | Availability, Poll, AI (mock) | MySQL + Redis | k6 load test, ghi nhận p95 thật, không gọi AI thật | Báo cáo benchmark |
| **T58** | 5 | Core Platform | Responsive toàn hệ thống, accessibility cơ bản, loading & lỗi (`F19`) | Public, User | Toàn bộ Public, Auth, User | Toàn bộ Modals/Drawers | N/A | N/A | 1440×900, 768×1024, 390×844, keyboard nav, ARIA | Polish UI/UX |
| **T90** | 5 | Admin Portal | Admin: regression responsive, light/dark & nghiệm thu trước deploy (`F34`) | Admin | Toàn bộ Admin Portal | Toàn bộ Admin Modals | `/api/v1/admin/*` | N/A | Responsive + Light/Dark + RBAC UI & API | Nghiệm thu Admin |
| **T59** | 5 | Core Platform | Deploy VPS, Nginx HTTPS, secrets, backup & healthcheck (`F20`) | All | Production VPS | N/A | `GET /api/v1/health` | Production MySQL backup script | HTTPS TLS, `.env` secrets, cron backup, healthcheck | DevOps |
| **T79** | 5 | Core Platform | Restore backup, production logging & kiểm tra bảo mật (`F20`) | All | Production / Staging | N/A | All APIs | MySQL dump & restore test | Khôi phục DB thành công, log sạch không lộ secret | Security verify |
| **T60** | 5 | Core Platform | Smoke test production, kiểm tra quota & rollback (`F20`) | All | Production | N/A | Critical endpoints | Production DB | Smoke test pass, quota guard hoạt động, rollback tested | Pre-pilot |
| **T61** | 5 | Core Platform | Mời nhóm dùng thử, ghi phản hồi & số liệu thực tế (`F20`) | User, Admin | Production + Feedback Modal | Pilot Feedback Modal | `POST /api/v1/feedback` | `pilot_feedbacks` | Thu thập phản hồi thật từ nhóm pilot | Rủi ro R07, R11 |
| **T62** | 5 | Core Platform | Sửa lỗi pilot ưu tiên cao (`F20`) | All | Affected screens | N/A | Affected APIs | N/A | Fix P0/P1 từ phản hồi pilot + regression test | Post-pilot fix |
| **T63** | 5 | Core Platform | README, Swagger, demo, báo cáo benchmark & CV có bằng chứng (`F20`) | All | Swagger UI (`/swagger-ui`) | N/A | OpenAPI spec | N/A | Tài liệu đầy đủ, số liệu thật không tự bịa | Deliverable cuối |
| **T64** | 5 | Core Platform | Nghiệm thu MVP & backlog giai đoạn sau (`F20`) | All | Toàn hệ thống | N/A | Toàn hệ thống | Toàn hệ thống | Đối chiếu đủ 19 tiêu chí sheet `Nghiệm thu MVP` | Đóng giai đoạn 1 |

---

## 5. Phạm vi NGOÀI MVP (Post-MVP Backlog — `Để sau`)

Tuyệt đối **không đưa vào code giai đoạn 5 tuần** (chỉ thiết kế kiến trúc mở để dễ gắn thêm sau này):
- `F21`: Đồng bộ Google Calendar / Outlook.
- `F22`: Xu hướng có nguồn dữ liệu.
- `F23`: Tối ưu tuyến đường nâng cao.
- `F24`: Phiên bản và so sánh kế hoạch.
- `F25`: Plan A/B tự động.
- `F26`: Thông báo Email & Web Push (lưu ý: Email trong MVP chỉ phục vụ **Quên mật khẩu `F02/T67`**).
- `F27`: Lịch lặp ngoại lệ nâng cao (RRULE phức tạp / sửa 1 instance ngoại lệ nâng cao).
- `F28`: AI phân tích thời gian.
- `F29`: Cá nhân hóa dài hạn.
- `F30`: Ứng dụng Mobile native.
- `F31`: Cộng tác realtime qua WebSocket.
- `F32`: Cloudinary CDN ảnh người dùng.
- `F33`: Mẫu lịch trình tái sử dụng.

---

## 6. Yêu cầu chưa rõ & Sai khác thực tế giữa Excel và Figma

1. **Sai khác màu thương hiệu (Figma vs Yêu cầu thiết kế):** Figma dùng **Teal/Xanh lục đậm (`~#0F6B5B`)** làm màu chính, còn định hướng sản phẩm yêu cầu **Indigo `#4F46E5`** (cả hai đều dùng Violet `#7C3AED` cho AI). Cần chốt trước khi tạo `tokens.css`.
2. **Thành phần có trong Figma nhưng KHÔNG thuộc MVP Excel:**
   - Màn hình `108. Tính năng sắp ra mắt` (giới thiệu tính năng Post-MVP `F21`–`F33`) → Có thể giữ thành trang `/app/roadmap` gọn hoặc ẩn khỏi menu chính để không làm loãng MVP.
   - Nút **Chatbot tròn nổi ở góc phải dưới** trên `07. Dashboard` và `09. Lịch cá nhân` → Không có trong 85 tasks Excel, đề xuất **bỏ khỏi MVP** (hoặc chuyển thành nút **"Gửi phản hồi Pilot"** nối vào `T61`/`T87`).
   - Nút đăng nhập **Google / Facebook** (ghi chú *"Sắp ra mắt"*) trên `02. Đăng nhập` → Giữ disabled hoặc ẩn trong MVP.
   - Card AI trên `07. Dashboard` ghi *"Sắp ra mắt"* → Mâu thuẫn với Excel vì `F11` (Lịch trình AI) là tính năng **Bắt buộc trong MVP** → Đổi thành nút CTA dẫn trực tiếp sang `/app/itineraries/new`.
3. **Màn hình bổ sung có lợi trong Figma (giữ lại):** `04. Kiểm tra email` (trạng thái sau khi gửi quên mật khẩu) và `98. Trang lỗi 503` (bảo trì / quá tải dịch vụ).
4. **Quỹ giờ bổ sung cuối tuần & Admin (Rủi ro `R09`, `R12`):** Tổng ước tính 284h (Tuần 0: 36h, Tuần 1–5: 44–52h/tuần). Triển khai song song Frontend và Backend giúp tối ưu tiến độ.
5. **Luật đồng phiếu (`T71`) & Trần lịch lặp (`T47`):** Cần chốt luật đồng phiếu (Owner chọn trong các khung giờ bằng phiếu cao nhất) và trần lịch lặp (tối đa 90 ngày hoặc 52 lần).
