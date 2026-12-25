# 06. Chiến lược Kiểm thử & Quản lý Tiến độ theo Task ID

> **Nguyên tắc vàng:**  
> 1. **Tuyệt đối không** đánh dấu một task là "Hoàn thành" chỉ vì đã có giao diện UI hoặc dữ liệu giả (Mock API).  
> 2. Cập nhật [kế hoạch chính thức](../GROUPSYNC_Master_Production_Ready.xlsx) theo từng mã. Giữ nguyên [Excel gốc](../GROUPSYNC_Final_Admin_Travel_PWA.xlsx) và bằng chứng lịch sử ở mục 5–6.

**Tiến độ ngày 24/12/2026 đạt 52/96 mã L7 (54,17%), còn 44 mã.** Trong 110 mã duy nhất có 14 mã tuần 0 không tính tiến độ. Đối chiếu 52 mã hoàn thành ngoài tuần 0 trong `Task theo tuần` với 52 mã `Đủ L7` ở `Đối chiếu`. Trong 44 mã còn lại có 15 đang làm (bao gồm T74), 7 bị chặn và 22 chưa bắt đầu, gồm 11 mã T105–T115 đã duyệt.

Mỗi mã chỉ tính một lần. Mốc lịch sử **46/85** và lần kiểm chứng **43/85** dùng phạm vi cũ. Khi có yêu cầu mới, rà soát trùng lặp ở [docs/01](01-scope-and-task-matrix.md), cập nhật Excel và mẫu số sau khi chủ dự án duyệt.

L7 áp dụng theo tiêu chí từng mã. Theo dõi riêng tích hợp thật, thiết bị, staging và vận hành hằng ngày cho User, Admin, API, cơ sở dữ liệu, AI, nhà cung cấp, lịch trình, thông báo, PWA và hạ tầng. Không dùng mock, ẩn chức năng, commit hoặc chạy lại test để cộng tiến độ. T18 đạt L7 theo mục 7. T39 phụ thuộc T18 và T38, cần staging thật, HTTPS, healthcheck và smoke test.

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

Theo dõi từng mã trong 110 mã hiện tại theo **9 mức L0–L8**, kể cả 14 mã chuẩn bị ngoài mẫu số.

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

### Mục tiêu lịch sử của giai đoạn nền tảng trước khi có backend nghiệp vụ
- Các task **Thiết kế (`T01`–`T09`, `T65`, `T66`, `T80`, `T81`)**: đạt `L1` (hoặc `L2/L3` với Prototype/UI).
- Các task **Base Code & Database (`T10`, `T18`, `T05`)**: đạt `L4` (Database đầy đủ) và Base FE/BE sẵn sàng.
- Toàn bộ task **Frontend User & Admin (`T12`, `T14`, `T15`, `T20`, `T23`, `T25`, `T29`, `T33`, `T34`, `T37`, `T41`, `T43`, `T46`, `T48`, `T50`, `T52`, `T54`, `T68`, `T84`, `T86`, `T88`)**: đạt tối đa **`L3` (Đã có tương tác với Mock API)** — chỉ nâng lên `L6`→`L8` sau khi Backend nghiệp vụ hoàn tất và tích hợp thật.
- Toàn bộ task **Backend nghiệp vụ**: giữ ở **`L4` (Đã có Database)** hoặc `L0` cho đến giai đoạn triển khai Backend.

### Tiến độ T17–T20

| Task | Mức | Bằng chứng |
|---|---|---|
| `T17` | `L7` | Kiểm thử Auth, Flyway V1–V5 trên schema MySQL 8.4 trống và tích hợp Auth/Lịch qua Chrome đều đạt ở local. |
| `T18` | `L4` | Docker Compose hợp lệ, MySQL 8.4 và Redis 7.4 đều healthy. Workflow GitHub Actions đã cấu hình kiểm thử và build. Working tree hiện tại chưa có kết quả CI remote. |
| `T19` | `L7` | Testcontainers MySQL 8.4 kiểm tra CRUD, quyền owner/member, trạng thái lời mời và tham gia đồng thời. |
| `T20` | `L7` | Playwright chạy luồng UI với hai phiên Chrome ở 1440×900, 768×1024 và 390×844, gồm lượt bổ sung mở link khách ở chế độ tối trên mobile. Dùng `VITE_MOCK_PASSTHROUGH=auth,calendar,groups` để gọi Spring Boot cho các API đã tích hợp. |

### Tiến độ T40–T41

Mốc nghiệm thu local tăng từ **39/85** lên **41/85** sau T40 và T41. Phụ thuộc T38 đã được nghiệm thu với log #66 và bản nháp #26. Lượt chạy lại các ca hồi quy dùng Testcontainers không tính thêm task.

| Task | Mức | Bằng chứng |
|---|---|---|
| `T40` | `L7` | Spring Boot với AI mô phỏng giữ nguyên hoạt động khóa ở giữa, thay nội dung hai hoạt động chưa khóa trong khung giờ hiện có và kiểm tra toàn bộ timeline trước khi lưu. Bộ test H2 và MySQL 8.4 xác minh bản dự phòng hợp lệ được dùng. Khi cả hai kết quả chồng giờ, API trả `503 EXTERNAL_SERVICE_UNAVAILABLE` và lần đọc tiếp theo vẫn khớp bản đã lưu. [Kiểm thử API](../backend/src/test/java/com/groupsync/modules/itinerary/ItineraryHttpTest.java) |
| `T41` | `L7` | Playwright xác minh chỉnh sửa chưa lưu, khóa, xác nhận tạo lại, khung chờ cho hoạt động chưa khóa, mở khóa và tải lại từ MySQL qua Spring Boot thật. Luồng đạt trên Chrome 1440×900, 768×1024 và 390×844. [Kiểm thử trình duyệt](../frontend/e2e/itineraries-real.spec.ts) |

### Tiến độ T42–T44

Mốc local tăng từ **41/85** lên **44/85** sau khi nghiệm thu ba task F13 theo thứ tự phụ thuộc `T36 → T42 → T43 → T44`. Tiếp tục bỏ qua tuần 0. Các ca hồi quy không cộng thêm task. T39 còn chờ nghiệm thu trên staging.

| Task | Mức | Bằng chứng |
|---|---|---|
| `T42` | `L7` | [BudgetService](../backend/src/main/java/com/groupsync/modules/budget/BudgetService.java) tính tổng dự kiến và thực chi riêng từ khoản chi thủ công, chia phần dư theo đồng, tính tỷ lệ, số tiền còn lại và vượt hạn mức. [Kiểm thử API](../backend/src/test/java/com/groupsync/modules/itinerary/ItineraryHttpTest.java) kiểm tra JWT, quyền cá nhân và nhóm, dữ liệu sai, hoàn tác khi tổng quá lớn và giữ khoản chi khi sửa hoặc tạo lại lịch trình. |
| `T43` | `L7` | [Playwright ngân sách](../frontend/e2e/budget-real.spec.ts) đạt 3/3 qua Spring Boot và MySQL ở 1440×900, 768×1024 và 390×844, có giao diện sáng và tối. Kiểm tra thiết lập, thêm, sửa, xác nhận xóa, chặn gửi trùng, sửa lại sau lỗi API và đọc lại sau khi tải trang. |
| `T44` | `L7` | [Kiểm thử tính tiền](../backend/src/test/java/com/groupsync/modules/budget/BudgetServiceTest.java) phân biệt thiếu giá và 0 đồng, kiểm tra các ngưỡng hạn mức và chia 100.000 đồng cho 3 người. [MySQL 8.4](../backend/src/test/java/com/groupsync/modules/itinerary/ItineraryMySqlTest.java) xác minh hai lần thêm đồng thời cùng dùng một ngân sách. [Kiểm thử giao diện](../frontend/src/test/Budget.test.tsx) kiểm tra nhập sai và thử lại sau lỗi. |

Maven trên Java 21 với `-Dapi.version=1.44` đạt 120/120 ca trong 23 bộ, 0 thất bại, 0 lỗi, 0 bỏ qua. Vitest đạt 24/24. Playwright với `VITE_API_MODE=real` và AI mô phỏng đạt 9/9, gồm 3 ca F13 và 6 ca hồi quy chỉnh sửa, khóa và tạo lại lịch trình. Chạy lại trên desktop với MSW cho các module chưa tích hợp đạt 3/3. Typecheck và lint frontend, build frontend và đóng gói backend đều thành công.

### Tiến độ T45–T46

Mốc nghiệm thu local tăng từ **44/85** lên **46/85** theo thứ tự phụ thuộc `T13 → T45 → T46`. Bỏ qua tuần 0. Chỉ cộng hai task F14. T39 vẫn chờ staging Alpha và T76 còn phụ thuộc T48, T50.

| Task | Mức | Bằng chứng |
|---|---|---|
| `T45` | `L7` | [API lịch và thông báo](../backend/src/test/java/com/groupsync/modules/calendar/EventControllerTest.java) trên H2 và MySQL 8.4 kiểm tra hạn nhắc theo UTC, đổi giờ, hủy, xóa, quyền đọc và hai job đồng thời. [Kiểm thử nhóm](../backend/src/test/java/com/groupsync/modules/group/GroupMySqlTest.java) xác nhận mỗi thành viên nhận một thông báo khi chốt lịch và người đã rời nhóm không nhận nhắc. [Kiểm thử job](../backend/src/test/java/com/groupsync/modules/notification/ReminderJobTest.java) xác nhận lỗi một mục không chặn mục kế tiếp. |
| `T46` | `L7` | [Vitest](../frontend/src/test/Notifications.test.tsx) kiểm tra lỗi API, đổi tài khoản, phân trang và chi tiết mục đã đọc. [Playwright](../frontend/e2e/notifications-real.spec.ts) đạt 3/3 với `VITE_API_MODE=real`, Spring Boot và MySQL dev ở 1440×900, 768×1024, 390×844, giao diện sáng và tối. Chuông tự cập nhật, mở đúng sự kiện, tải lại vẫn đã đọc. Desktop kiểm tra thêm đọc tất cả, liên kết tới sự kiện đã xóa và đăng nhập tài khoản thứ hai. |

Đối chiếu MySQL local ngày 18/12/2026 theo UTC. Sự kiện #103 bắt đầu 13:53, mốc nhắc 13:38, job gửi lúc 13:38:11.800. Thông báo #11 được đọc và chỉ có một bản ghi. Khi dừng backend, nhắc lịch #92 theo mã sự kiện còn `PENDING`. Sau khởi động lại, job xử lý mốc 13:30:49.614 lúc 13:31:24.695 và tạo thông báo #8. Các khóa gửi trước đó vẫn duy nhất.

Maven Java 21 với `-Dapi.version=1.44` đạt 131/131 trong 24 bộ, 0 thất bại, 0 lỗi và 0 bỏ qua. Vitest đạt 28/28 trong 6 bộ. Playwright hồi quy desktop đạt 8/8, bao gồm xác thực, lịch cá nhân, nhóm, bình chọn, lịch trình và ngân sách. Typecheck, lint, build frontend và đóng gói backend đều thành công.

### Tiến độ T84

| Task | Mức | Bằng chứng |
|---|---|---|
| `T84` | `L7` | Playwright `admin-users-real.spec.ts` đạt 3/3, không skip, trên Chrome 1440×900, 768×1024 và 390×844. Vite 5173 gọi Spring Boot 8080. USER bị chuyển tới `/403`. ADMIN đọc danh sách và chi tiết từ API, khóa USER thử có lý do và tải lại thấy “Đã khóa”, sau đó mở khóa và tải lại thấy “Hoạt động”. Đã kiểm tra Light/Dark và không tràn ngang. |

---

## 3. Đối chiếu 21 Tiêu chí Nghiệm thu MVP (Sheet `Nghiệm thu MVP`)

Trước khi đóng dự án (`T64`), toàn bộ 21 hạng mục sau phải có bằng chứng kiểm thử thật (log test, screenshot, k6 report, PR link):
1. `Auth` · 2. `Personal Timeline` · 3. `Group Scheduling` · 4. `Smart Recommendation` · 5. `Conflict Detection` · 6. `Notification Center` · 7. `Recurring Scheduling` · 8. `Time Analytics` · 9. `Calendar Sharing` · 10. `Smart Planning & Itinerary` · 11. `Smart Budget Planner` · 12. `Activity Management` · 13. `Context-aware Planning` · 14. `Production` · 15. `Benchmark / CV` · 16. `Pilot` · 17. `Admin RBAC` · 18. `Admin quản lý` · 19. `Admin vận hành`. 20. `Smart Travel Planning` · 21. `PWA và Web Push`.

---

## 4. Lộ trình triển khai

Theo sheet `Kế hoạch tuần`, tuần 0 chuẩn bị, tuần 1 tổng hợp L7. Tuần 2–5 tập trung vào CI, staging, di chuyển, lịch, tài khoản và nhóm. Tuần 6–8 tiếp tục PWA, thông báo, Admin và đăng nhập ngoài. Tuần 9 dự phòng. Tuần 10–11 gồm Syncy, E2E, hiệu năng, phục hồi, HTTPS và pilot. Điều chỉnh lịch theo phụ thuộc và bằng chứng thực tế.

### Lộ trình 5 tuần gốc để tham chiếu

- **Giai đoạn 1 — Base Project (Đã hoàn thành & nghiệm thu):** Cấu trúc Monorepo, Base Frontend & Base Backend (JDK 21 LTS), MySQL 8.4 + Redis 7.4 Docker, Flyway `V1`–`V5` (24 bảng + 24 JPA Entities + Seed), OpenAPI Contract, MSW Mock API, Design System & 35+ Shared Components.
- **Giai đoạn 2 — Hoàn thiện toàn bộ Frontend Premium SaaS:** Triển khai đầy đủ màn hình Public, Auth, Guest, 12 module User và Admin Portal (`A01`–`A09`) cùng 24 nhóm Modal/Drawer/Toast chạy tương tác trên MSW Mock API (`L3`), kiểm thử Responsive (`1440×900`, `768×1024`, `390×844`) & Light/Dark Mode.
- **Giai đoạn 3 — Triển khai Nghiệp vụ Backend & Tích hợp API thật (Theo 5 Tuần trong Excel):**
  - *Tuần 1:* Auth + Reset Email (`T11`, `T67`, `T70`), Personal Calendar (`T13`), Admin RBAC (`T82`), tích hợp & test (`T16`, `T17`).
  - *Tuần 2:* Group/Invite (`T19`), Availability BitSet (`T21`), Poll Transaction/Sync (`T24`, `T71`), Conflict (`T26`), Share/ICS (`T28`), Admin Users (`T83`), concurrency test (`T22`, `T27`).
  - *Tuần 3:* AI Gateway/Gemini/Quota (`T30`), OSM/ORS Places (`T32`), Itinerary Generate (`T35`, `T36`), Admin Dashboard/Groups/Audit (`T85`), test AI & Staging Alpha (`T31`, `T38`, `T39`, `T74`).
  - *Tuần 4:* Regenerate unlocked (`T40`), Budget (`T42`), Notification Job (`T45`), Recurring (`T47`), Checklist/RSVP (`T49`), Analytics (`T51`), Weather (`T53`), Admin AI/Health/Feedback (`T87`), test (`T44`, `T76`, `T77`).
  - *Tuần 5:* E2E 12 module + Admin RBAC/IDOR (`T55`, `T89`), tối ưu index (`T56`), k6 Benchmark bằng mock (`T57`), Responsive/A11y polish (`T58`, `T90`), Deploy VPS/Nginx/HTTPS/Backup/Pilot (`T59`–`T64`, `T79`).
  - *Xuyên suốt:* F35 gồm T91, T93–T98. F36 gồm T92, T99–T104. Phải kiểm tra đóng tab, nhiều thiết bị, hủy và đổi lịch, ghi rõ trình duyệt và thiết bị.

## 5. Sổ đối chiếu 99 mã gốc ngày 19/12/2026

**Mốc lịch sử giữ nguyên 46/85 (54,12%).** Chưa thể chứng minh lại tử số từ các tệp hiện có. 99 mã duy nhất trong sheet `Task theo tuần`, 14 mã tuần 0 (T01, T02, T03, T04, T05, T80, T06, T07, T08, T65, T66, T81, T91, T92) không tính. T91 và T92 vẫn phải kiểm tra thiết kế trước F35 và F36. Không có T69, T72, T73, T75, T78. Không suy diễn task theo số thứ tự liên tiếp.

- Có 11 dòng L7 rõ ràng ở các mục trên gồm T17, T19, T20, T40–T46 và T84. T38 được xác nhận gián tiếp tại T40. T18 được ghi L4. Các mã có mã nguồn hoặc test chưa mặc nhiên đáp ứng toàn bộ DoD. Không coi 11 là tiến độ mới.
- Tái dựng 41 mã từ lịch công việc còn lại gồm T93, T94, T95, T96, T39, T74, T85, T86, T97, T98, T47, T99, T48, T49, T50, T100, T51, T52, T53, T54, T101, T76, T77, T102, T87, T88, T55, T56, T89, T57, T58, T90, T103, T59, T79, T104, T60, T61, T62, T63, T64. Phần bù gồm T09–T38, T40–T46, T67, T68, T70, T71 và T82–T84 (44 mã, gồm T18). Đây là cách tái dựng từ phạm vi, chưa có bản danh sách gốc của báo cáo 41 mã để so từng dòng. Số 39 chỉ là phép trừ 85 − 46. Nếu cả hai danh sách lịch sử đều đúng, cùng mẫu số và phủ đủ 85 mã, chúng phải giao nhau ở hai mã. Chưa có bằng chứng xác định mã giao nhau hoặc loại trừ sai số đếm. Cần đối chiếu sổ nghiệm thu theo mã hoặc PR cũ.
- **Đã ghi** là L7 trong tài liệu này, **Thiếu** là chưa truy được bằng chứng L7 riêng, **Chưa** là chưa có nghiệm thu. **—** là không cần dịch vụ ngoài riêng ở bước này. Cột staging chỉ tính môi trường triển khai độc lập. Cột thực tế đòi hỏi cả vận hành và thiết bị khi áp dụng. Các ca Compose chạy tại máy phát triển thuộc local.
- Đường dẫn bằng chứng theo quy ước `*Test` và `*Tests` trong [JUnit](../backend/src/test/java/com/groupsync), `*-real` trong [Playwright](../frontend/e2e) với đuôi `.spec.ts`, [Vitest](../frontend/src/test), [nghiệp vụ Java](../backend/src/main/java/com/groupsync/modules), [giao diện](../frontend/src/features) và [dịch vụ](../frontend/src/services/endpoints). Tên test là nơi kiểm tra hành vi, kết quả chạy phải gắn với phiên bản, ngày, môi trường, số lỗi và số bỏ qua.

| Task | Mục | Triển khai | L7 local | Dịch vụ ngoài | Staging | Thực tế | Nơi đối chiếu | Còn thiếu hoặc giới hạn |
|---|---|---|---|---|---|---|---|---|
| T09 | F01 | Thiết kế | Thiếu | — | Chưa | Chưa | docs/01 §3.3 | Thiếu xác nhận review |
| T10 | F02 | Có | Thiếu | — | Chưa | Chưa | GroupsyncApplicationTests, HealthControllerTest | Thiếu biên bản DoD |
| T18 | F02 | Một phần | L4 | — | Chưa | Chưa | docker-compose.yml, ci.yml | L4, thiếu kết quả CI remote |
| T11 | F02 | Có | Thiếu | — | Chưa | Chưa | AuthControllerTest, groups-real | Thiếu đối chiếu DoD từng mã |
| T12 | F02 | Có | Thiếu | — | Chưa | Chưa | AuthControllerTest, groups-real | Thiếu đối chiếu DoD từng mã |
| T67 | F02 | Có | Thiếu | SMTP chưa xác minh | Chưa | Chưa | PasswordResetControllerTest, SmtpEmailSenderTest, password-reset-real | Gửi đến hộp thư thử ngoài |
| T68 | F02 | Có | Thiếu | SMTP chưa xác minh | Chưa | Chưa | PasswordResetControllerTest, SmtpEmailSenderTest, password-reset-real | Gửi đến hộp thư thử ngoài |
| T70 | F02 | Có | Thiếu | — | Chưa | Chưa | AuthRateLimits, auth-rate-limit-real | Cần thử qua proxy HTTPS |
| T13 | F03 | Có | Thiếu | — | Chưa | Chưa | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Rà soát sự kiện cả ngày và múi giờ |
| T14 | F03 | Có | Thiếu | — | Chưa | Chưa | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Rà soát sự kiện cả ngày và múi giờ |
| T15 | F03 | Có | Thiếu | — | Chưa | Chưa | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Rà soát sự kiện cả ngày và múi giờ |
| T16 | F03 | Có | Thiếu | — | Chưa | Chưa | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Rà soát sự kiện cả ngày và múi giờ |
| T93 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T17 | F02 | Có | Đã ghi | — | Chưa | Chưa | docs/06 §T17, AuthControllerTest | Thiếu link CI |
| T82 | F34 | Có | Thiếu | — | Chưa | Chưa | AdminRbacAndSessionTest, admin-rbac-real | Chưa chạy lại với admin thật |
| T19 | F04 | Có | Đã ghi | — | Chưa | Chưa | GroupMySqlTest, groups-real | Chưa thử ngoài mạng local |
| T20 | F04 | Có | Đã ghi | — | Chưa | Chưa | GroupMySqlTest, groups-real | Chưa thử ngoài mạng local |
| T28 | F08 | Có | Thiếu | — | Chưa | Chưa | CalendarShareTest, calendar-share-real | Thiết bị ngoài mạng và HTTPS |
| T21 | F05 | Có | Thiếu | — | Chưa | Chưa | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | Cần đối chiếu tải nhóm lớn |
| T22 | F05 | Có | Thiếu | — | Chưa | Chưa | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | Cần đối chiếu tải nhóm lớn |
| T23 | F05 | Có | Thiếu | — | Chưa | Chưa | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | Cần đối chiếu tải nhóm lớn |
| T24 | F06 | Có | Thiếu | — | Chưa | Chưa | GroupMySqlTest, PollTimingTest, polls-real | Làm rõ vòng đời sau chốt |
| T26 | F07 | Có | Thiếu | — | Chưa | Chưa | EventControllerTest, calendar-conflicts-real | Xung đột di chuyển thuộc T95 |
| T71 | F06 | Có | Thiếu | — | Chưa | Chưa | GroupMySqlTest, PollTimingTest, polls-real | Làm rõ vòng đời sau chốt |
| T94 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T25 | F06 | Có | Thiếu | — | Chưa | Chưa | GroupMySqlTest, PollTimingTest, polls-real | Làm rõ vòng đời sau chốt |
| T27 | F06 | Có | Thiếu | — | Chưa | Chưa | GroupMySqlTest, PollTimingTest, polls-real | Làm rõ vòng đời sau chốt |
| T29 | F08 | Có | Thiếu | — | Chưa | Chưa | CalendarShareTest, calendar-share-real | Thiết bị ngoài mạng và HTTPS |
| T95 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T83 | F34 | Có | Thiếu | — | Chưa | Chưa | AdminUsersApiTest, admin-users-real | Hồi quy quyền qua HTTPS |
| T84 | F34 | Có | Đã ghi | — | Chưa | Chưa | AdminUsersApiTest, admin-users-real | Hồi quy quyền qua HTTPS |
| T96 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T30 | F09 | Có | Thiếu | HTTP kiểm soát | Chưa | Chưa | GeminiRecommendationHttpTest, AiQuotaRedisTest | Kiểm tra lại hạn mức tài khoản |
| T31 | F09 | Có | Thiếu | HTTP kiểm soát | Chưa | Chưa | GeminiRecommendationHttpTest, AiQuotaRedisTest | Kiểm tra lại hạn mức tài khoản |
| T32 | F10 | Có | Thiếu | Overpass chưa nghiệm thu | Chưa | Chưa | PlaceDiscoveryTest, recommendations-real | Tọa độ, ảnh, giá và quota nguồn |
| T33 | F10 | Có | Thiếu | Overpass chưa nghiệm thu | Chưa | Chưa | PlaceDiscoveryTest, recommendations-real | Tọa độ, ảnh, giá và quota nguồn |
| T34 | F10 | Có | Thiếu | Overpass chưa nghiệm thu | Chưa | Chưa | PlaceDiscoveryTest, recommendations-real | Tọa độ, ảnh, giá và quota nguồn |
| T35 | F11 | Có | Thiếu | Xem T38 | Chưa | Chưa | ItineraryHttpTest, itineraries-real | Tính khả thi ngoài đời, nơi có giá |
| T36 | F11 | Có | Thiếu | Xem T38 | Chưa | Chưa | ItineraryHttpTest, itineraries-real | Tính khả thi ngoài đời, nơi có giá |
| T37 | F11 | Có | Thiếu | Xem T38 | Chưa | Chưa | ItineraryHttpTest, itineraries-real | Tính khả thi ngoài đời, nơi có giá |
| T38 | F11 | Có | Gián tiếp | Gemini theo lịch sử | Chưa | Chưa | docs/06 §T40, log #66, bản nháp #26 | Chưa kiểm lại dữ liệu gốc |
| T39 | F11 | Chuẩn bị | Chưa | Chưa | Chưa | Chưa | docker-compose.staging.yml, README §8 | Máy staging, HTTPS và smoke |
| T74 | F09 | Một phần | Chưa | Chưa | Chưa | Chưa | AiQuota, README §9 | Điều khoản tài khoản và nhóm pilot |
| T85 | F34 | MSW và DB | Chưa | — | Chưa | Chưa | admin.api, AdminDashboardPage, V5 | Metadata, dashboard, đọc audit có quyền |
| T86 | F34 | MSW và DB | Chưa | — | Chưa | Chưa | admin.api, AdminDashboardPage, V5 | Metadata, dashboard, đọc audit có quyền |
| T97 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T98 | F35 | UI thử | Chưa | ORS chưa có | Chưa | Chưa | CalendarPage, travel.api, V1–V5 | Thiếu lưu, định tuyến và test thật |
| T40 | F12 | Có | Đã ghi | AI mô phỏng | Chưa | Chưa | ItineraryHttpTest, itineraries-real | Cần thử tái tạo thực |
| T41 | F12 | Có | Đã ghi | AI mô phỏng | Chưa | Chưa | ItineraryHttpTest, itineraries-real | Cần thử tái tạo thực |
| T42 | F13 | Có | Đã ghi | — | Chưa | Chưa | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Kiểm tra hai người sửa cùng khoản |
| T43 | F13 | Có | Đã ghi | — | Chưa | Chưa | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Kiểm tra hai người sửa cùng khoản |
| T44 | F13 | Có | Đã ghi | — | Chưa | Chưa | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Kiểm tra hai người sửa cùng khoản |
| T45 | F14 | Có | Đã ghi | — | Chưa | Chưa | ReminderJobTest, EventMySqlTest, GroupMySqlTest, Notifications.test.tsx, notifications-real | Chỉ in-app, push thuộc F36 |
| T46 | F14 | Có | Đã ghi | — | Chưa | Chưa | ReminderJobTest, EventMySqlTest, GroupMySqlTest, Notifications.test.tsx, notifications-real | Chỉ in-app, push thuộc F36 |
| T47 | F15 | UI thử | Chưa | — | Chưa | Chưa | CalendarPage, EventService | Sinh, sửa, hủy và giới hạn chuỗi |
| T99 | F36 | Chưa có push | Chưa | Chưa | Chưa | Chưa | ReminderJob, SettingsPage | Chưa có subscription, VAPID và kiểm thử |
| T48 | F15 | UI thử | Chưa | — | Chưa | Chưa | CalendarPage, EventService | Sinh, sửa, hủy và giới hạn chuỗi |
| T49 | F16 | MSW | Chưa | — | Chưa | Chưa | ItineraryDetailPage, itineraries.api | Checklist, giao việc và RSVP đa tài khoản |
| T50 | F16 | MSW | Chưa | — | Chưa | Chưa | ItineraryDetailPage, itineraries.api | Checklist, giao việc và RSVP đa tài khoản |
| T100 | F36 | Một phần | Chưa | Chưa | Chưa | Chưa | manifest.webmanifest, usePwaInstall | Thiếu worker và thử cài trên thiết bị |
| T51 | F17 | MSW | Chưa | — | Chưa | Chưa | AnalyticsPage, notifications.api | SQL, tổng thời gian không đếm trùng |
| T52 | F17 | MSW | Chưa | — | Chưa | Chưa | AnalyticsPage, notifications.api | SQL, tổng thời gian không đếm trùng |
| T53 | F18 | MSW | Chưa | Chưa | Chưa | Chưa | ItineraryDetailPage, itineraries.api | Dự báo, nguồn, cảnh báo và lỗi |
| T54 | F18 | MSW | Chưa | Chưa | Chưa | Chưa | ItineraryDetailPage, itineraries.api | Dự báo, nguồn, cảnh báo và lỗi |
| T101 | F36 | Chưa có push | Chưa | Chưa | Chưa | Chưa | ReminderJob, SettingsPage | Chưa có subscription, VAPID và kiểm thử |
| T76 | F14 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T77 | F18 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T102 | F36 | Chưa có push | Chưa | Chưa | Chưa | Chưa | ReminderJob, SettingsPage | Chưa có subscription, VAPID và kiểm thử |
| T87 | F34 | Một phần | Chưa | Chưa | Chưa | Chưa | AdminHealthPage, HealthController, V5 | Quota, phản hồi, chi tiết từng dịch vụ |
| T88 | F34 | Một phần | Chưa | Chưa | Chưa | Chưa | AdminHealthPage, HealthController, V5 | Quota, phản hồi, chi tiết từng dịch vụ |
| T55 | F19 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T56 | F19 | Chưa xác minh | Chưa | — | Chưa | Chưa | docs/01, T56 | Sửa lỗi nghiêm trọng và index truy vấn |
| T89 | F34 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T57 | F19 | Chưa xác minh | Chưa | — | Chưa | Chưa | docs/01, T57 | Benchmark scheduling, vote, p95 API và cache bằng mock |
| T58 | F19 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T90 | F34 | Một phần | Chưa | — | Chưa | Chưa | frontend/e2e, backend/src/test | Thiếu luồng chưa tích hợp |
| T103 | F36 | Chưa có push | Chưa | Chưa | Chưa | Chưa | ReminderJob, SettingsPage | Chưa có subscription, VAPID và kiểm thử |
| T59 | F20 | Chuẩn bị | Chưa | Chưa | Chưa | Chưa | README §8, Dockerfile | Chưa diễn tập production, restore, rollback |
| T79 | F20 | Chuẩn bị | Chưa | Chưa | Chưa | Chưa | README §8, Dockerfile | Chưa diễn tập production, restore, rollback |
| T104 | F36 | Chưa có push | Chưa | Chưa | Chưa | Chưa | ReminderJob, SettingsPage | Chưa có subscription, VAPID và kiểm thử |
| T60 | F20 | Chuẩn bị | Chưa | Chưa | Chưa | Chưa | README §8, Dockerfile | Chưa diễn tập production, restore, rollback |
| T61 | F20 | Chưa xác minh | Chưa | — | Chưa | Chưa | docs/01, T61 | Mời nhóm dùng thử, ghi phản hồi và số liệu thực tế |
| T62 | F20 | Chưa xác minh | Chưa | — | Chưa | Chưa | docs/01, T62 | Sửa lỗi pilot ưu tiên cao |
| T63 | F20 | Một phần | Chưa | — | Chưa | Chưa | README, openapi.yaml | Còn thiếu demo và benchmark |
| T64 | F20 | Chưa xác minh | Chưa | — | Chưa | Chưa | docs/01, T64 | Nghiệm thu MVP và backlog giai đoạn sau |

### Kiểm chứng tại máy ngày 19/12/2026

| Phạm vi | Bằng chứng và giới hạn |
|---|---|
| Backend | Maven Wrapper trên Java 21 với `-Dapi.version=1.44`, đạt 134/134, không lỗi, không bỏ qua. MySQL 8.4 và Redis 7.4 qua Testcontainers. PlaceDiscoveryTest dùng HTTP cục bộ để kiểm tra nhãn OpenStreetMap và lỗi nguồn. Chưa gọi nhà cung cấp thật trong phép thử này. |
| Frontend | Typecheck, lint, 31/31 Vitest, build thông thường và staging thành công. Đã tách việc dọn component Admin khỏi thao tác xóa phiên trong test. Vite cảnh báo gói chính vượt 500 kB. |
| Playwright qua Nginx và Spring Boot | Đạt 14/14 ca đã chọn. Dashboard, nhóm, cài đặt và ngân sách trên 1440×900, 768×1024, 390×844 chiếm 6 ca. 8 ca desktop kiểm tra xung đột lịch, chia sẻ và thu hồi, giờ rảnh, nhóm, nhắc lịch và poll. Chưa kiểm thử toàn bộ spec, thiết bị thật hoặc HTTPS. Bản sửa nhãn nguồn lịch trình sau đó được kiểm bằng Maven và build image riêng. |
| Vận hành tại máy | Compose cách ly với schema groupsync_staging. Nginx phục vụ SPA và chặn worker MSW. Dừng Redis làm health trả 503. Sau phục hồi và khởi động lại, health trả 200, bốn dịch vụ healthy, dữ liệu mẫu kiểm tra vẫn còn. Chưa diễn tập restore từ bản sao hoặc rollback. |
| Hợp đồng | OpenAPI có 54 đường dẫn và 72 cặp phương thức, đường dẫn khớp controller. Vẫn cần đối chiếu schema DTO đầy đủ trước khi sinh client. |

Các kết quả trên không cộng task L7. T39 còn yêu cầu máy staging độc lập, HTTPS và smoke thực tế theo README §8.

### Đối chiếu độc lập từ bản sao source ngày 19/12/2026

Lần đối chiếu trước khi duyệt T105–T115 dùng mẫu số **85**. Bảng trên lưu kết luận truy vết lịch sử. Bảng dưới đánh giá lại DoD của từng dòng Excel theo chức năng cụ thể. Có 36 mã đủ bằng chứng kỹ thuật L7 local, 7 thiếu chứng cứ, 23 có một phần, 8 bị chặn, 11 chưa triển khai nghiệp vụ chính. Đây là phân loại độc lập, không cộng hoặc trừ khỏi mốc lịch sử **46/85**. 11 dòng đã ghi L7 thuộc nhóm 36. T38 giữ riêng, không suy ra một lần gọi nhà cung cấp từ test mô phỏng.

Một mã đủ L7 khi có bằng chứng phù hợp với phạm vi chính của nó. Backend cần kiểm thử logic, lưu trữ và quyền khi liên quan. UI tích hợp cần chạy qua API Spring Boot với dữ liệu lưu thật trên các kích thước áp dụng. Task kiểm thử được kiểm bằng phạm vi ca đã chạy. Adapter được thử với HTTP kiểm soát chỉ chứng minh hành vi kỹ thuật, chưa chứng minh dịch vụ ngoài. Một task có thể có kết quả kỹ thuật độc lập dù chuỗi phát hành còn bị chặn. Phân loại theo phần việc chính, ưu tiên ghi bị chặn nếu thiếu môi trường, phê duyệt hoặc người thử. Chưa triển khai nghĩa là chưa tìm thấy phần thực thi cốt lõi, dù có thể đã có UI thử.

Trong 44 mã ngoài danh sách tái dựng, 36 đủ L7 theo kiểm tra này, T09, T14, T15, T34, T38, T68, T70 thiếu bằng chứng, T18 thiếu CI remote. Trong 41 mã còn lại chưa xác định được mã nào từng được tính vào 46. Nếu 46 và 41 cùng đúng, phần giao ít nhất 2, đúng 2 chỉ khi hợp đủ 85. Chỉ có một commit ở local và origin/main. Chưa có sổ 46 mã hoặc danh sách 41 mã gốc để khôi phục phần giao. Không chọn hai mã theo suy đoán. Cần biên bản từng mã, kết quả CI hoặc phiên bản báo cáo có danh sách.

Cột API viết tắt sau `/api/v1`. Dấu ngoặc liệt kê nhóm thao tác, tham chiếu đường dẫn chuẩn ở [OpenAPI](openapi/openapi.yaml). Cột dữ liệu có cả bảng đích nếu chưa triển khai. Mọi dòng đều chưa nghiệm thu staging độc lập và vận hành. Thiết bị mới kiểm tra bằng viewport. 14 mã chuẩn bị giữ ở bảng tuần 0 của kế hoạch, không tự gán L7.

| Mã | Mục | Kết luận | Nguồn | API hoặc tác vụ | Dữ liệu | Ca kiểm tra hoặc tài liệu | Kết quả và giới hạn | Dịch vụ ngoài | Dấu vết cũ |
|---|---|---|---|---|---|---|---|---|---|
| T09 | F01 | Thiếu chứng cứ | docs/01, docs/02, docs/04 | — | — | docs/01 §3.3 | Sơ đồ và UI có tham chiếu. Chưa có biên bản duyệt auth, vote và AI. | — | Thiếu |
| T10 | F02 | Đủ L7 | GroupsyncApplication, GlobalExceptionHandler | GET /health | V1–V5 | EventMySqlTest, EntityMappingTest, GlobalExceptionHandlerTest, HealthControllerTest | Flyway trên DB trống, kiểm tra ánh xạ 24 entity và lỗi REST. | — | Thiếu |
| T18 | F02 | Bị chặn | docker-compose.yml, ci.yml | /health | V1–V5, Redis | Compose, Maven, npm | Build độc lập được. Thiếu kết quả CI trên remote. | — | L4 |
| T11 | F02 | Đủ L7 | AuthService, JwtAuthenticationFilter | POST /auth/{register,login,logout,refresh} | users, refresh_tokens | AuthControllerTest, JwtTokenProviderTest | BCrypt, phiên theo chủ sở hữu, thu hồi và refresh đồng thời. | — | Thiếu |
| T12 | F02 | Đủ L7 | AppRouter, apiClient, useLogout | /auth/*, GET /users/me | users, refresh_tokens | groups-real, admin-rbac-real | Đăng ký, đăng nhập, đăng xuất, điều hướng và chặn USER vào Admin. | — | Thiếu |
| T67 | F02 | Đủ L7 | AuthService, PasswordResetCodes, SmtpEmailSender | /auth/{forgot-password,verify-reset-code,reset-password} | password_reset_tokens, Redis | PasswordResetControllerTest, password-reset-real | Mailpit, mã sai, hết hạn, chống dùng lại, đổi mật khẩu và đăng nhập lại. Chưa nghiệm thu hộp thư Internet. | Mailpit nội bộ | Thiếu |
| T68 | F02 | Thiếu chứng cứ | ForgotPasswordPage, ResetPasswordPage, SettingsPage | /auth/reset-password, /users/me | users | password-reset-real, AuthControllerTest | Reset qua Mailpit đạt. Thiếu E2E cập nhật hồ sơ và đổi mật khẩu từ cài đặt. | Mailpit nội bộ | Thiếu |
| T70 | F02 | Thiếu chứng cứ | AuthRateLimits, CorsConfig | /auth/* | Redis, password_reset_tokens | AuthControllerTest, PasswordResetControllerTest, auth-rate-limit-real | Kiểm giới hạn, replay, CORS và cấu hình. Chưa xác minh toàn bộ log OTP ở môi trường triển khai. | — | Thiếu |
| T13 | F03 | Đủ L7 | EventService, EventRepository | /events, /events/{id} | events | EventControllerTest, EventMySqlTest, calendar-conflicts-real | CRUD, phạm vi truy vấn, UTC, DST, sự kiện qua đêm và sai chủ. | — | Thiếu |
| T14 | F03 | Thiếu chứng cứ | CalendarPage | GET và POST /events | events | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Đã tạo qua form và xem ngày. Thiếu E2E chuyển tuần và tháng. | — | Thiếu |
| T15 | F03 | Thiếu chứng cứ | CalendarPage, events.api | PUT, DELETE /events/{id} | events | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Có cập nhật và xung đột. Thiếu ca xóa qua UI và lỗi mạng khi tải. | — | Thiếu |
| T16 | F03 | Đủ L7 | EventControllerTest, EventMySqlTest | /events | events | EventControllerTest, EventMySqlTest, calendar-conflicts-real | Đã thử CRUD, khác chủ, ngày chạm biên, DST và múi giờ sai. | — | Thiếu |
| T93 | F35 | Chưa triển khai | travel.api, V1–V5 | — | Chưa có bảng địa điểm | Chưa đủ ca cho DoD | Cần migration, CRUD địa điểm và quyền. | ORS chưa có | Chưa |
| T17 | F02 | Đủ L7 | AuthController, V1–V5 | /auth/*, /events | users, events | AuthControllerTest, EventMySqlTest, groups-real | Khởi tạo sạch, đăng nhập và tạo sự kiện tại máy. | — | Đã ghi |
| T82 | F34 | Đủ L7 | AdminBootstrapRunner, SecurityConfig | /admin/health/ping | users, refresh_tokens | AdminRbacAndSessionTest, admin-rbac-real | Bootstrap idempotent, 403, ngăn tự cấp quyền, khóa thu hồi phiên. | — | Thiếu |
| T19 | F04 | Đủ L7 | GroupService | /groups, /groups/{id}/invites | groups, group_members, group_invites | GroupMySqlTest, groups-real | Quyền, hết hạn, thu hồi, nhận lời mời lặp và đồng thời. | — | Đã ghi |
| T20 | F04 | Đủ L7 | GroupDetailPage, GuestInvitePage | /groups, /public/invites/{token} | group_members, group_invites | GroupMySqlTest, groups-real | Hai phiên, quản lý thành viên, rời và tải lại. | — | Đã ghi |
| T28 | F08 | Đủ L7 | CalendarShareService, CalendarIcs | /shares, /public/shares/{token}/ics | calendar_shares, events | CalendarShareTest, calendar-share-real | Kiểm quyền, nội dung ICS, hết hạn và thu hồi. | — | Thiếu |
| T21 | F05 | Đủ L7 | AvailabilityIntervals, GroupService | /groups/{id}/common-slots | availability_slots | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | Chuẩn hóa khoảng, giao nhau, xếp hạng và lưu. | — | Thiếu |
| T22 | F05 | Đủ L7 | AvailabilityIntervalsTest | /groups/{id}/common-slots | availability_slots | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | So với đếm trực tiếp, chạm biên, thiếu người, khác offset. | — | Thiếu |
| T23 | F05 | Đủ L7 | GroupAvailabilityPanel | /groups/{id}/{availability,common-slots} | availability_slots | AvailabilityIntervalsTest, GroupMySqlTest, group-availability-real | Hai thành viên, giờ Việt Nam, giao nhau và xếp hạng sau tải lại. | — | Thiếu |
| T24 | F06 | Đủ L7 | PollService, PollVoteRepository | PUT /polls/{id}/votes | poll_votes, poll_options | GroupMySqlTest, PollTimingTest, polls-real | Bỏ phiếu đồng thời, thay lựa chọn, ràng buộc duy nhất. | — | Thiếu |
| T26 | F07 | Đủ L7 | EventService | POST /events/check-conflicts | events | EventControllerTest, calendar-conflicts-real | Khoảng trống đủ dài, qua nửa đêm và không có gợi ý. | — | Thiếu |
| T71 | F06 | Đủ L7 | PollService, GroupMySqlTest | /polls/{id}/{votes,finalize,cancel} | polls, poll_votes, events | GroupMySqlTest, PollTimingTest, polls-real | Chốt khi hòa, từ chối sau chốt, retry không trùng, hủy trước chốt. | — | Thiếu |
| T94 | F35 | Chưa triển khai | travel.api | — | Redis dự kiến | Chưa đủ ca cho DoD | Chưa có adapter ORS, timeout, cache. | ORS chưa có | Chưa |
| T25 | F06 | Đủ L7 | GroupPollPanel, PollBallot | /polls/{id}/{votes,finalize,cancel} | polls, poll_votes, events | GroupMySqlTest, PollTimingTest, polls-real | Hai người đổi phiếu, chốt, đồng bộ và hủy phiên khác. | — | Thiếu |
| T27 | F06 | Đủ L7 | GroupMySqlTest, PollTimingTest | /public/polls/{id}/session | polls, poll_votes | GroupMySqlTest, PollTimingTest, polls-real | Khách trùng tên, hạn, cạnh tranh, đồng phiếu và thử lại. | — | Thiếu |
| T29 | F08 | Đủ L7 | CalendarSharePage, CalendarPage | /shares, /events/check-conflicts | calendar_shares, events | CalendarShareTest, calendar-share-real | QR, mở liên kết, cảnh báo trùng và dời lịch. | — | Thiếu |
| T95 | F35 | Một phần | CalendarPage | — | events | Chưa đủ ca cho DoD | Thiếu tính hai chặng liền kề bằng dữ liệu thật. | ORS chưa có | Chưa |
| T83 | F34 | Đủ L7 | AdminUserService | /admin/users, /admin/users/{id}/status | users, audit_logs | AdminUsersApiTest, admin-users-real | Tìm, lọc, phân trang, lý do khóa, bảo vệ admin cuối, ẩn dữ liệu riêng. | — | Thiếu |
| T84 | F34 | Đủ L7 | AdminUsersPage, AdminUserDetailPage | /admin/users | users, audit_logs | AdminUsersApiTest, admin-users-real | Hai vai trò, khóa và mở lại, tải lại, sáng tối trên ba kích thước. | — | Đã ghi |
| T96 | F35 | Một phần | CalendarPage | — | — | Chưa đủ ca cho DoD | Form thử, chưa lưu ETA và nguồn giờ xuất phát. | ORS chưa có | Chưa |
| T30 | F09 | Đủ L7 | GeminiAiClient, AiQuota | /itineraries/generate | ai_usage_logs, Redis | GeminiRecommendationHttpTest, AiQuotaRedisTest | Thử adapter với HTTP kiểm soát, trường prompt, thời hạn, quota. Không gọi Gemini thật. | HTTP kiểm soát | Thiếu |
| T31 | F09 | Đủ L7 | GeminiRecommendationHttpTest, RecommendationMockTest | /recommendations/search | Redis, ai_usage_logs | GeminiRecommendationHttpTest, RecommendationMockTest | JSON lỗi, 429, dự phòng và tải đồng thời không gửi ra Gemini. | HTTP kiểm soát | Thiếu |
| T32 | F10 | Đủ L7 | PlaceDiscovery, OsmPlacesClient, RecommendationService | POST /recommendations/search | Redis | PlaceDiscoveryTest, RecommendationMockTest | HTTP cục bộ, cache, xếp hạng, gắn nguồn. Không xác nhận máy chủ Overpass. | HTTP thử, danh mục thử | Thiếu |
| T33 | F10 | Đủ L7 | DiscoverPage | POST /recommendations/search | Redis | recommendations-real | Đã kiểm bộ lọc ba điều kiện qua Spring và danh mục thử. | AI kiểm soát | Thiếu |
| T34 | F10 | Thiếu chứng cứ | DiscoverPage, RecommendationService | POST /recommendations/search | Redis | recommendations-real, PlaceDiscoveryTest | Có nguồn và chọn địa điểm. Thiếu E2E lỗi nguồn thật trên UI. | AI kiểm soát | Thiếu |
| T35 | F11 | Đủ L7 | ItineraryGenerator, TimelineRules | POST /itineraries/generate | itinerary_items, ai_usage_logs | ItineraryHttpTest, itineraries-real | Kiểm prompt và khung giờ bằng đầu ra kiểm soát, validation trước ghi. | AI kiểm soát | Thiếu |
| T36 | F11 | Đủ L7 | ItineraryService, ItineraryRepository | /itineraries, /itineraries/{id}/items | itineraries, itinerary_items | ItineraryHttpTest, ItineraryMySqlTest | Từ chối chồng lấn, dữ liệu thiếu, rollback và phân quyền. | AI kiểm soát | Thiếu |
| T37 | F11 | Đủ L7 | ItineraryDetailPage | /itineraries/{id}/items, /itineraries/{id} | itineraries, itinerary_items | itineraries-real | Thêm, sửa giờ, sắp xếp, xác nhận và tải lại qua MySQL. | AI kiểm soát | Thiếu |
| T38 | F11 | Thiếu chứng cứ | GeminiAiClient, ItineraryGenerator | /itineraries/generate | ai_usage_logs, itineraries | docs/06 §T40, log #66, bản nháp #26 | Lịch sử log 66 và bản nháp 26. Không có bản gốc để kiểm tra lại. | Gemini theo lịch sử | Gián tiếp |
| T39 | F11 | Bị chặn | Dockerfile, nginx.conf, docker-compose.staging.yml | /health | V1–V5, Redis | Compose, health, Playwright | Chạy tại máy. Chờ hosting, HTTPS, secrets riêng và smoke được duyệt. | Chưa | Chưa |
| T74 | F09 | Một phần | AiQuota, README §9 | — | Redis | Chưa đủ ca cho DoD | Chưa có quota tài khoản đã duyệt và lịch người thử. | Chưa | Chưa |
| T85 | F34 | Một phần | admin.api, V5 | — | groups, audit_logs | Chưa đủ ca cho DoD | Có ghi audit, thiếu API thống kê, metadata nhóm và truy vấn audit. | — | Chưa |
| T86 | F34 | Một phần | AdminDashboardPage, AdminGroupsPage | — | groups, audit_logs | Chưa đủ ca cho DoD | Còn MSW, cần phân quyền và truy vấn thật. | — | Chưa |
| T97 | F35 | Một phần | ItineraryDetailPage, CalendarPage | — | events, itinerary_items | Chưa đủ ca cho DoD | Chỉ có khoảng trống, chưa có chặng thật. | ORS chưa có | Chưa |
| T98 | F35 | Chưa triển khai | smoke.spec.ts | — | — | Chưa đủ ca cho DoD | Thiếu kiểm tra thuật toán định tuyến và quyền. | ORS chưa có | Chưa |
| T40 | F12 | Đủ L7 | ItineraryGenerator, ItineraryService | /itineraries/{id}/regenerate | itinerary_items | ItineraryHttpTest, itineraries-real | Giữ mục khóa, validate, rollback khi lỗi cả dự phòng. | AI kiểm soát | Đã ghi |
| T41 | F12 | Đủ L7 | ItineraryDetailPage | /itineraries/{id}/items/{itemId}/lock | itinerary_items | ItineraryHttpTest, itineraries-real | Khóa, tái tạo, mở khóa và tải lại với provider thử. | AI kiểm soát | Đã ghi |
| T42 | F13 | Đủ L7 | BudgetService | /itineraries/{id}/budget | budget_plans, budget_items | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Tổng, chia VND và cảnh báo với chi phí đã lưu. | — | Đã ghi |
| T43 | F13 | Đủ L7 | ItineraryDetailPage, itineraries.api | /itineraries/{id}/budget/items | budget_items | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Sửa khoản, kiểm tổng, phần dư và cảnh báo. | — | Đã ghi |
| T44 | F13 | Đủ L7 | BudgetServiceTest, ItineraryMySqlTest | /itineraries/{id}/budget | budget_plans, budget_items | BudgetServiceTest, ItineraryMySqlTest, Budget.test.tsx, budget-real | Thiếu giá, miễn phí, tràn số và hai khoản đầu tiên đồng thời. | — | Đã ghi |
| T45 | F14 | Đủ L7 | ReminderJob, ReminderService | Tác vụ nền | event_reminders, notifications | ReminderJobTest, EventMySqlTest, GroupMySqlTest, Notifications.test.tsx, notifications-real | Hai worker, gửi đúng hạn, cập nhật và hủy, không nhân đôi. | — | Đã ghi |
| T46 | F14 | Đủ L7 | NotificationsPage, useNotifications | /notifications, /notifications/{id}/read | notifications | ReminderJobTest, EventMySqlTest, GroupMySqlTest, Notifications.test.tsx, notifications-real | Chuông, đọc, tải lại và cô lập hai người dùng. | — | Đã ghi |
| T47 | F15 | Một phần | CalendarPage | — | recurrence_rules, events | Chưa đủ ca cho DoD | Chỉ có nền dữ liệu. Cần sinh chuỗi, giới hạn và xử lý ngoại lệ. | — | Chưa |
| T99 | F36 | Chưa triển khai | SettingsPage | — | Thiếu subscription | Chưa đủ ca cho DoD | Chưa có VAPID, đăng ký và thu hồi thiết bị. | Chưa | Chưa |
| T48 | F15 | Một phần | CalendarPage | — | recurrence_rules | Chưa đủ ca cho DoD | Form thử, chưa có lưu và sửa chuỗi. | — | Chưa |
| T49 | F16 | Một phần | handlers.ts | — | checklist_items, activity_rsvps | Chưa đủ ca cho DoD | Cần API giao việc, kiểm quyền và RSVP. | — | Chưa |
| T50 | F16 | Một phần | ItineraryDetailPage | — | checklist_items, activity_rsvps | Chưa đủ ca cho DoD | Chỉ thao tác qua MSW, chưa đồng bộ hai người. | — | Chưa |
| T100 | F36 | Một phần | manifest.webmanifest, usePwaInstall | — | — | AppRouter.test.tsx | Có manifest và luồng cài đặt, thiếu worker vận hành và test thiết bị. | Chưa | Chưa |
| T51 | F17 | Chưa triển khai | handlers.ts | — | events | Chưa đủ ca cho DoD | Chưa có SQL tính thời gian, loại khoảng trùng. | — | Chưa |
| T52 | F17 | Một phần | AnalyticsPage | — | events | Chưa đủ ca cho DoD | MSW, chưa đối chiếu tổng với dữ liệu thật. | — | Chưa |
| T53 | F18 | Chưa triển khai | itineraries.api | — | Redis dự kiến | Chưa đủ ca cho DoD | Thiếu adapter, cache, quota và contract thời tiết. | Chưa | Chưa |
| T54 | F18 | Một phần | ItineraryDetailPage | — | — | Chưa đủ ca cho DoD | UI thử, thiếu dự báo và phương án khi nguồn lỗi. | Chưa | Chưa |
| T101 | F36 | Chưa triển khai | ReminderJob | — | event_reminders | Chưa đủ ca cho DoD | Chỉ nhắc trong ứng dụng. Thiếu job push và chống trùng cho chuỗi. | Chưa | Chưa |
| T76 | F14 | Một phần | ReminderJobTest | /notifications | event_reminders | ReminderJobTest | Có test nhắc, thiếu lịch lặp và RSVP. | — | Chưa |
| T77 | F18 | Một phần | ItineraryHttpTest | /itineraries/{id}/regenerate | itinerary_items | ItineraryHttpTest | Có tái tạo, thiếu thống kê và lỗi thời tiết. | — | Chưa |
| T102 | F36 | Một phần | SettingsPage | — | Thiếu tùy chọn chung | Chưa đủ ca cho DoD | Có minh họa, chưa có đăng ký, gửi thử, deep link. | Chưa | Chưa |
| T87 | F34 | Một phần | AiQuota, HealthController | /health | ai_usage_logs, pilot_feedbacks | HealthControllerTest | Health tổng hợp hiện có, thiếu quota, feedback, trạng thái chi tiết. | Chưa | Chưa |
| T88 | F34 | Một phần | AdminHealthPage, AdminFeedbacksPage | — | pilot_feedbacks | Chưa đủ ca cho DoD | Trang thử, thiếu dữ liệu theo quyền. | Chưa | Chưa |
| T55 | F19 | Một phần | frontend/e2e | Các API đã có | V1–V5 | 13 spec API | Đã chạy luồng khả dụng. Thiếu các phần chưa có API. | — | Chưa |
| T56 | F19 | Chưa triển khai | docs/01 | — | Index MySQL | Chưa đủ ca cho DoD | Chưa có báo cáo truy vấn và lỗi sau T55. | — | Chưa |
| T89 | F34 | Một phần | AdminRbacAndSessionTest | /admin/users | users, audit_logs | AdminRbacAndSessionTest | Đã kiểm user, thiếu nhóm, audit, phản hồi. | — | Chưa |
| T57 | F19 | Chưa triển khai | RecommendationMockTest | — | MySQL, Redis | Chưa đủ ca cho DoD | Chưa có p95, tải scheduling, vote và cache. | — | Chưa |
| T58 | F19 | Một phần | smoke.spec.ts, groups-real | /groups | — | groups-real, admin-users-real | Có kiểm giao diện từng luồng, thiếu toàn bộ màn hình và bàn phím. | — | Chưa |
| T90 | F34 | Một phần | admin-users-real | /admin/users | users | admin-users-real | Đã thử người dùng, thiếu toàn bộ tính năng Admin còn lại. | — | Chưa |
| T103 | F36 | Bị chặn | docs/01 | — | — | Chưa đủ ca cho DoD | Cần T102, thiết bị thật và HTTPS. | Chưa | Chưa |
| T59 | F20 | Bị chặn | Dockerfile, nginx.conf | — | V1–V5, Redis | Chưa đủ ca cho DoD | Chờ máy chủ, TLS, secrets và duyệt deploy. | Chưa | Chưa |
| T79 | F20 | Bị chặn | README §8 | — | V1–V5, Redis | Chưa đủ ca cho DoD | Chờ restore bản sao thật. Restart chưa chứng minh restore. | Chưa | Chưa |
| T104 | F36 | Bị chặn | README §8 | — | — | Chưa đủ ca cho DoD | Chờ HTTPS production, VAPID và monitoring. | Chưa | Chưa |
| T60 | F20 | Bị chặn | README §8 | — | V1–V5 | Chưa đủ ca cho DoD | Chờ production, smoke và thử rollback. | Chưa | Chưa |
| T61 | F20 | Bị chặn | PilotFeedbackModal | — | pilot_feedbacks | Chưa đủ ca cho DoD | Chưa có nhóm pilot và dữ liệu dùng thật. | — | Chưa |
| T62 | F20 | Chưa triển khai | docs/01 | — | — | Chưa đủ ca cho DoD | Chưa có phản hồi pilot để xử lý. | — | Chưa |
| T63 | F20 | Một phần | README, openapi.yaml | — | — | Chưa đủ ca cho DoD | Thiếu demo, benchmark và hồ sơ có bằng chứng. | — | Chưa |
| T64 | F20 | Chưa triển khai | docs/06 | — | — | Chưa đủ ca cho DoD | Chưa có tổng kết nghiệm thu và backlog sau pilot. | — | Chưa |

### Chứng cứ kiểm thử độc lập ngày 19/12/2026

Bản sao ngoài repository gồm 315 đường dẫn hiện hữu trong cây làm việc, bao gồm cả 109 tệp chưa theo dõi. Bỏ qua Git metadata, tệp bí mật, build cũ, dependency cài sẵn và dữ liệu máy cá nhân. Không lấy mỗi HEAD `ddb8adc` làm nguồn. Sheet Nguồn triển khai tại lần kiểm kê trước commit ghi đường dẫn và SHA-256. Dùng `npm ci` theo lockfile, Maven Wrapper 3.10.2 với Microsoft JDK 21.0.12.1 và Docker API 1.44. Docker build dùng Linux. Không có bằng chứng tái tạo khóa máy chủ hoặc CI từ một clone sạch trước khi đưa đủ tệp lên Git.

| Nhóm | Kết quả và điều kiện |
|---|---|
| Backend | 24 suite, 134 đạt, 0 thất bại, 0 lỗi, 0 bỏ qua. MySQL 8.4, Redis 7.4 Testcontainers. Maven package đạt. |
| Frontend | 31/31 Vitest trong 6 tệp. Typecheck, lint, hai bản build đạt. Cảnh báo gói chính 712,56 kB. |
| Compose theo cấu hình staging tại máy | `groupsync-review-373926`, backend `03297559e468`, web `b6a0e51ec0ec`, MySQL `32e5836cf953`, Redis `6b645a37f49b`. Flyway V1–V5 đều thành công, DB UTC, Nginx và health qua proxy. Đọc JAR xác minh phương thức itinerarySource tại hai lớp. Test nhãn dùng nguồn HTTP kiểm soát. |
| API qua Nginx | 33 ca duy nhất. Lần chạy chung đạt 32, một lỗi đọc phản hồi xảy ra khi reload lịch desktop. Đã chờ điều hướng trước khi nhận GET của trang mới và chạy lại cả sáu ca lịch hai vòng, 12/12 đạt. Kiểm tra auth, dashboard, lịch, chia sẻ, nhóm, giờ chung, bỏ phiếu, ngân sách và thông báo ở ba viewport. |
| API qua cấu hình dev cách ly | 18/18 đạt trên hai stack riêng (6 và 12). Admin và OTP dùng tài khoản thử riêng, Mailpit nhận thư cục bộ. Lịch trình và Discover dùng adapter AI mô phỏng và danh mục thử, dữ liệu lưu MySQL. Không xác minh Gemini hay hộp thư Internet. |
| MSW | 21/21 trong smoke.spec.ts. Chỉ chứng minh giao diện ở chế độ mô phỏng. Có kiểm cả hai giao diện sáng và tối, phân trang, khóa và mở khóa, tải thêm thông báo. |
| Khởi động lại phiên bản cuối | Đã tạo một khoản thử riêng qua API sau khi E2E dọn dữ liệu. Health HTTP 200 sau restart cả bốn container. Trước và sau giữ 157 user thử, 9 sự kiện, 63 bản ghi thành viên, 27 poll, 12 thông báo, một lịch trình, một ngân sách và một khoản chi. Đăng nhập lại qua Nginx, GET ngân sách lịch trình 10 trả đúng mã khoản, dự kiến 123.456 ₫ và thực chi 120.000 ₫. |
| Phạm vi còn thiếu | Chưa có thiết bị vật lý, staging Internet, CI remote, chứng cứ nguồn ngoài mới, benchmark toàn diện, diễn tập khôi phục hoặc rollback. |

Chạy Playwright theo từng môi trường và từng nhóm tài khoản để không dùng chung hạn mức đăng nhập. Lần đầu profile dev trỏ sai cổng Docker, Mailpit còn giữ cổng ở stack dừng thiếu service, test OTP gọi nhầm proxy SPA và một ca Admin dùng chung tài khoản không đạt. Tách lại project, cấu hình cổng nội bộ 3306, chỉ mở health SMTP của profile thử ở loopback, kiểm Mailpit trước khi gửi. Smoke phát hiện mất phân trang ngân sách và chuyển tiếp sai ở chế độ MSW toàn phần. Bổ sung thao tác mở khóa, nhập điểm đến, kiểm tra tải thêm theo giao diện hiện tại. Không tính các lần chạy lặp vào tổng.

## 6. Cập nhật bằng chứng ngày 19/12/2026 sau mục 5

Giữ mốc lịch sử **46/85**. Từ 36 mã có căn cứ ở lần đối chiếu trước, xác minh thêm 7 mã, thành **43/85** ở mức L7 theo phạm vi từng task. Bảng dưới thay kết luận cho 8 dòng tương ứng ở mục 5. Không cộng điểm cho sửa tài liệu, chạy hồi quy hoặc chuẩn bị staging. Sau khi duyệt T105–T115, giữ nguyên 43 mã đã xác minh và tính trên 96 mã ngoài tuần 0.

| Mã | Căn cứ kiểm tra | Kết luận và giới hạn |
|---|---|---|
| T09 | Đối chiếu sơ đồ, luồng thành công, từ chối, quyền và chuyển trạng thái với AuthService, PollService, RecommendationService, ItineraryController và ItineraryGenerator. Xem docs/01 §3.3.6. | Đạt rà soát thiết kế kỹ thuật theo Q16. Mục 3.3.5 đã ghi nhận việc duyệt từ trước. Không xác nhận thay người phụ trách. |
| T14 | `calendar-conflicts-real` tạo từ form, đổi ngày, tuần, tháng, kiểm tra khoảng GET /events, đi tới, quay lại và tải lại. | Đạt local. Kiểm tra đúng tên kèm giờ ở chế độ tháng. |
| T15 | Cùng spec giữ yêu cầu để quan sát đang tải, ngắt mạng, thử lại qua API, tạo 201, sửa 200, hủy xóa rồi đọc lại, xác nhận xóa, tải lại và GET trả 404. Đối chiếu bảng events và EventMySqlTest. | Đạt local trên ba kích thước. Sự cố mạng do trình duyệt chủ động tạo. |
| T18 | Workflow dùng Node 22, npm ci, kiểm tra frontend và build hai chế độ. Temurin 21, cấp quyền mvnw, test với Docker API 1.44 và package. | Đã kiểm tra lệnh tại máy. Chờ cả hai job trên cùng SHA khi push vào main/develop hoặc mở PR tới hai nhánh này. Cần xem runner Linux, Testcontainers, quyền wrapper và kết quả test. |
| T34 | `recommendations-real` kiểm tra nguồn, lọc, chọn, lỗi 503, chờ đến timeout, tải, rỗng, thử lại và khôi phục. PlaceDiscoveryTest kiểm tra bộ tích hợp. | Đạt hành vi UI local. Lỗi và phản hồi rỗng được điều khiển, nguồn khôi phục là danh mục mẫu có nhãn. Không dùng để nghiệm thu nguồn địa điểm, ảnh hay giá thực. |
| T38 | MySQL dev còn log 66, GEMINI, ITINERARY_GENERATE, gemini-3.1-flash-lite, itinerary-v2, HTTP 200, 1.693 ms lúc 07:41:48.023 UTC ngày 17/12. Nháp 26 có cờ AI, cùng chủ, phiên bản và tạo sau 29 ms. Ba hoạt động đúng ngày theo UTC+7, thời lượng dương, không trùng, tổng 165.000 VND ước tính. | Đạt theo lần chạy thật lịch sử và kiểm thử tự động. Đối chiếu duy nhất trong cửa sổ một giây với thứ tự kiểm quyền, generate, ghi usage rồi lưu nháp. Không có khóa ngoại trực tiếp hoặc đủ thông tin để tái tạo yêu cầu ban đầu. Không gọi Gemini mới. |
| T68 | `password-reset-real` kiểm tra OTP Mailpit, reset, hồ sơ, tên trống, múi giờ, hủy hộp thoại, mật khẩu ngắn, mật khẩu hiện tại sai, đổi thành công, tải lại, đăng nhập cũ bị từ chối và đăng nhập mới. Kiểm tra users trên MySQL thử. | Đạt local. Phiên hiện tại vẫn dùng được. Chưa nghiệm thu thu hồi từng phiên hoặc hộp thư Internet. |
| T70 | `auth-rate-limit-real` kiểm tra 401, 429 và thời gian chờ. AuthControllerTest, PasswordResetControllerTest kiểm tra phiên, replay và OTP. OPTIONS từ nguồn cho phép trả 200, nguồn lạ trả 403. Hai kiểm thử log ban đầu thất bại, sau sửa đều đạt. | Đạt local. Đã bỏ email khi khởi tạo Admin và nội dung ngoại lệ không kiểm soát. Quét mẫu log backend và web ở hai project thử không thấy khớp bí mật đã kiểm, JWT, OTP hoặc email. Cần kiểm lại proxy HTTPS, IP, cookie, log tập trung và quyền truy cập trên máy chủ thật. |

Java 21, 135 kiểm thử Maven đạt, không bỏ qua, package thành công. Typecheck, lint, 31 kiểm thử Vitest, build thường và staging đạt. Playwright Chrome qua Spring Boot có 36 ca với profile staging tại máy và 24 ca với profile dev cách ly có Mailpit, AI và danh mục kiểm soát. Tổng 60 ca, không tính lặp. MSW riêng 21 ca. Chạy ở 1440×900, 768×1024, 390×844, hai giao diện sáng và tối. Đây là kích thước mô phỏng. T39 chưa có triển khai Internet hoặc smoke test công khai.

## 7. Nghiệm thu T18 ngày 19/12/2026

T18 thuộc F02, phụ thuộc T10 đã đạt L7. Docker Compose local và CI cơ bản đạt L7 trên [GROUPSYN](https://github.com/vvd-110106/GROUPSYN) tại [`37d3561a625241f8f4927a5f2fdb4fd7243ecded`](https://github.com/vvd-110106/GROUPSYN/commit/37d3561a625241f8f4927a5f2fdb4fd7243ecded). [GROUPSYNC CI lần chạy 50494773110](https://github.com/vvd-110106/GROUPSYN/actions/runs/50494773110) do push lên `main` thành công ngay lần đầu, từ 20:45:43 đến 20:48:44 giờ Việt Nam. Cả hai job chạy trên Ubuntu cùng SHA.

| Job | Kết quả | Bằng chứng trong log |
|---|---|---|
| [Frontend](https://github.com/vvd-110106/GROUPSYN/actions/runs/50494773110/job/155805022275) | Đạt trong 58 giây | Node.js 22.24.0, `npm ci`, `npm audit` báo 0 lỗ hổng, typecheck, ESLint và hai build production, staging đều đạt. Vitest đạt 35/35 trong 6 tệp, 0 lỗi, 0 bỏ qua. |
| [Backend](https://github.com/vvd-110106/GROUPSYN/actions/runs/50494773110/job/155805022586) | Đạt trong 171 giây | Temurin 21.0.13+2, kiểm tra Compose với `.env.example` và profile mail, cấp quyền chạy Maven Wrapper 3.10.2. `./mvnw test -Dapi.version=1.44` đạt 135/135 trong 24 bộ, 0 thất bại, 0 lỗi, 0 bỏ qua. Bước kiểm tra XML Surefire đạt trước khi đóng gói bằng `./mvnw package -DskipTests`. |

Docker Server 29.4.2 và Testcontainers 1.21.0 ghi nhận khởi động thành công `mysql:8.4` và `redis:7.4` mỗi loại ba lần. Flyway áp dụng đủ 5 migration trong cả ba lần. Log có GroupMySqlTest, EventMySqlTest, ItineraryMySqlTest và AiQuotaRedisTest.

Tại máy, Compose hợp lệ, MySQL 8.4 và Redis 7.4 healthy. Staging cách ly trên loopback có `/health` trả UP, Flyway V1–V5, Redis PONG và `nginx -t` đạt. Cả `npm audit` và `npm audit --omit=dev` đều báo 0. Bộ hồi quy local sau khi vá dependency đạt 251 ca gồm 135 Maven, 35 Vitest, 60 Playwright qua backend và 21 Playwright dùng MSW. Workflow trên chỉ chạy 170 ca Maven và Vitest. Build staging chưa triển khai dịch vụ.

Chỉ T18 chuyển từ L4 lên L7. Tiến độ tăng từ 43/96 lên 44/96, giữ tuần và hạn gốc của T18. Hai giờ ước tính của T18 đưa tổng ước tính các mã L7 lên 160 giờ, còn 290 giờ. Lịch tại mốc 43/96 vẫn giữ 158 và 292 giờ. T38 giữ bằng chứng lịch sử ở mục 6. T39 đủ phụ thuộc mã, còn chờ điều kiện staging và nghiệm thu riêng.

## 8. T74 ngày 19/12/2026 · đang làm

**Giữ 44/96 mã L7.** T74 thuộc F09, tuần 2, 3 giờ ước tính. T30 và T32 đã đạt. Chưa xác minh được hạn mức và chi phí trên tài khoản dự án, chưa có nhóm thử hoặc lịch phản hồi được xác nhận. R04, R06, R07 và R11 vẫn mở. Không lấy test tự động hoặc đề xuất dưới đây thay cho bằng chứng người dùng.

### Bằng chứng kỹ thuật local

- [README mục 9](../README.md) ghi vị trí tích hợp, nguồn chính thức, hạn mức công bố, quyền dữ liệu và quy trình dừng AI. Gemini thật chỉ có bằng chứng lịch sử T38 ở mục 6. Log 66 và nháp 26 là đối chiếu gián tiếp. Không suy ra quota, chi phí hay điều khoản tài khoản hiện tại từ lần gọi đó.
- `AiQuotaRedisTest` dùng Redis 7.4 Testcontainers, nhiều yêu cầu đồng thời, mốc đổi phút và ngày UTC, khóa dừng, Redis thiếu hoặc bộ đếm hỏng. `GeminiRecommendationHttpTest` dùng HTTP loopback và H2, kiểm tra thiếu khóa, quyền, timeout, 429, 503, dữ liệu sai, số lần gọi, log và fallback. Khi thiếu khóa không giữ lượt. Khi mất dịch vụ hạn mức không gọi Gemini. Mã log nội bộ gồm `AI_NOT_CONFIGURED`, `AI_DISABLED`, `AI_QUOTA_UNAVAILABLE`, `AI_QUOTA_EXCEEDED`, `GEMINI_RATE_LIMITED`.
- Phản hồi thử có 91 token nhưng bị loại từng lưu 0. Sau sửa vẫn ghi 91 khi JSON trong kết quả lỗi hoặc lịch không hợp lệ. Log liên kết hai mã chỉ xuất hiện sau khi lưu thành công. Không có khóa ngoại mới. Không suy kết quả lưu lịch từ một dòng usage riêng lẻ.
- Maven Java 21 đạt 143/143 trong 24 bộ, không bỏ qua. Có MySQL 8.4 và Redis 7.4 Testcontainers. Đóng gói, typecheck, lint, Vitest 35/35, build production và build web Docker đạt. Cả hai lệnh npm audit toàn bộ và bỏ dev báo 0. Chưa có CI remote cho thay đổi T74.
- Playwright `itineraries-real` và `recommendations-real` qua Nginx, Spring Boot dev, MySQL và Redis cách ly, AI mô phỏng cùng danh mục thử. Lần đầu đạt 9/12, bấm đúp tạo 6 lượt cho 3 tài khoản. Sau khi chặn gửi lại ngay trong form, đạt 12/12 trên 1440×900, 768×1024, 390×844. MySQL ghi thêm 3 lượt sinh cho 3 tài khoản mới. Quét log backend thử theo mẫu không thấy dấu hiệu lộ dữ liệu đã kiểm. Không dùng kết quả này để nghiệm thu Gemini, nguồn địa điểm, thiết bị thật hoặc T39.

### Phương án pilot dự kiến, chưa tuyển người

Đề xuất một nhóm mã `GS-P01` gồm 3–5 người trưởng thành tự nguyện, có một người tổ chức và thành viên quen dùng cả máy tính lẫn điện thoại. Mã này chỉ là quy ước. Chưa có nhóm, tài khoản người thử, lời mời hoặc ngày hẹn. Chọn người có thể hoàn thành hai buổi và phản hồi độc lập. Dùng thêm tài khoản kiểm soát ngoài nhóm để kiểm tra từ chối truy cập.

- Trước thử cần phê duyệt môi trường HTTPS cách ly, quyền, sao lưu, khả năng dừng, người trực và kênh phản hồi. T61 vẫn phụ thuộc T60, T74, T106. Không mời người thật theo kế hoạch này khi chưa duyệt. Không đưa mock hoặc dữ liệu mẫu lên staging.
- Mặc định không mở AI thật. Chỉ mở khi đúng mục đích, vùng, độ tuổi, dữ liệu và có hạn mức miễn phí được xác minh ở đúng project, được chủ dự án cho phép. Điều khoản Gemini giới hạn ứng dụng có khả năng được người dưới 18 tuổi sử dụng. Chỉ chọn người lớn cho nhóm chưa đủ để xác nhận ứng dụng đáp ứng. Không gửi lịch cá nhân cho gói miễn phí.
- Đề xuất tối đa 2 thao tác AI có kiểm soát mỗi người mỗi ngày nếu được phép. Tính cả Khám phá và thay bộ lọc. Số người có AI tối đa bằng phần nguyên của số lượt khả dụng an toàn chia 2, giới hạn thêm theo RPM, TPM và giờ reset của hai hệ thống. Lấy mức thấp hơn giữa ngân sách nội bộ còn lại và phần miễn phí còn lại sau khi trừ tải khác và dự phòng. Nếu thiếu một số liệu thì chưa phân bổ lượt thật. Đây là lịch thử, không đổi hạn mức nghiệp vụ.
- Dùng dữ liệu thử không nhận diện cá nhân. Thông báo mục đích, trường thu, quyền rút lui, người được đọc và thời hạn xóa trước khi người thử đồng ý. Đề xuất xóa phản hồi chi tiết trong 30 ngày sau tổng kết. Chủ dự án giữ danh sách liên hệ riêng ngoài Git và tách khỏi phản hồi. Không nhận khóa, mật khẩu, OTP, JWT, liên kết mời, prompt, ảnh lịch riêng hoặc log thô.

| Mốc dự kiến theo giờ Việt Nam | Hoạt động | Bằng chứng cần thu khi có thật |
|---|---|---|
| D−2, 19:30 | Xác nhận đồng ý, thiết bị, lịch và phạm vi | Mã nhóm, số người đồng ý, giờ đã xác nhận |
| D0, 19:30–20:00 | Đăng nhập, tạo lịch thử, lập nhóm, mời bằng kênh đã duyệt, kiểm tra quyền, bỏ phiếu và chốt | Kết quả từng người, lỗi quyền, thời gian hoàn thành |
| D+1, 19:30–20:00 | Lịch trình thủ công, khóa mục, chia chi phí, tải lại, đăng nhập lại. Chỉ thử AI và nguồn ngoài đã được duyệt | Trạng thái sau tải lại, nguồn, số request, lỗi và quota tổng hợp |
| D+2, trước 20:00 | Thu phản hồi riêng và ghi nhận trường hợp chưa phản hồi | Tổng người thực hiện, hoàn thành, phản hồi, phần chưa thử |
| D+3, 19:30 | Tổng hợp, ưu tiên sửa, hẹn kiểm tra lại | Danh sách lỗi đã loại trùng, người phụ trách, kết quả kiểm lại |

**Biểu mẫu trống** dùng một dòng cho mỗi kịch bản. Không đưa phản hồi thật vào repository.

| Mã nhóm / bí danh | Ngày giờ và múi giờ | Thiết bị, trình duyệt | Tác vụ và bước gặp lỗi | Mong đợi | Thực tế đã ẩn danh | Hoàn thành, thời lượng | Dễ dùng 1–5 | Mức cản trở và đề xuất |
|---|---|---|---|---|---|---|---|---|

Đề xuất báo cáo số đạt trên số đã thử, số chưa thử, số phản hồi trên số đã đồng ý, thời gian trung vị và điểm dễ dùng. Mục tiêu tham khảo là ít nhất 80% hoàn thành luồng chính không trợ giúp, điểm trung vị từ 4/5, không có sự cố quyền, mất dữ liệu hay ngoài ngân sách. Không dùng mẫu nhỏ để suy rộng. Chưa phản hồi không tính là đạt.

Nếu rò thông tin, có nguy cơ tính phí hoặc mất dữ liệu, dừng phần liên quan ngay, báo chủ dự án và giữ bằng chứng tối thiểu trong kênh hạn chế. Khi hết quota hoặc nguồn lỗi, không tự retry, chuyển sang luồng thủ công và ghi nhận mã lỗi, giờ UTC, số lần, trace nội bộ. Gom lỗi theo tác vụ, phiên bản và nguyên nhân. Gán người xử lý, mức ưu tiên, hạn kiểm lại rồi xác nhận lại với người báo. Tách chi phí chưa xác định khỏi số đã xác minh.

## 9. Nghiệm thu T85 ngày 19/12/2026

**T85 đạt L7.** T85 thuộc `F34` (Admin Portal), tuần kế hoạch 2 (tuần gốc 3), 4 giờ ước tính, phụ thuộc `T19` và `T83` (đều đã đạt L7). **Tiến độ chính thức tăng từ 44/96 (45,83%) lên 45/96 (46,88%)**, còn 51 mã (giữ nguyên T74 ở trạng thái đang làm, giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 160 giờ lên **164 giờ**, còn **286 giờ**.

### Phạm vi đã triển khai và đối chiếu hợp đồng

- **Controller & Service:** `AdminOperationsController` và `AdminOperationsService` cung cấp 4 endpoint chỉ đọc bảo vệ kép (`SecurityConfig` `/api/v1/admin/**` + `@PreAuthorize("hasRole('ADMIN')")`) và trả header `Cache-Control: no-store`:
  - `GET /api/v1/admin/dashboard`: tổng hợp `totalUsers`, `activeUsers`, `lockedUsers`, `totalGroups`, `aiCallsToday`, `newFeedbackCount` và `dailyTrend` 7 ngày UTC liên tiếp (định dạng `dd/MM`), dùng mốc `Instant` UTC tường minh trong một truy vấn tổng hợp cho từng bảng để không lệch múi giờ và trả 0 sạch khi dữ liệu trống.
  - `GET /api/v1/admin/groups` & `GET /api/v1/admin/groups/{id}`: trả duy nhất 6 trường metadata chỉ đọc (`id`, `name`, `ownerEmail`, `memberCount`, `status`, `createdAt`) qua 1 truy vấn `GROUP BY` nối `owner` và đếm `group_members` (tránh N+1), hỗ trợ tìm kiếm có escape `%`/`_`, lọc `status` (`ACTIVE`/`ARCHIVED`), phân trang (`page`, `size <= 100`) và sắp xếp theo whitelist (`createdAt`, `name`, `status`, `memberCount`); tuyệt đối không đọc hay trả `description`, danh sách thành viên, sự kiện riêng, poll hay lời mời.
  - `GET /api/v1/admin/audit-logs`: tra cứu nhật ký kiểm toán ở chế độ chỉ đọc qua API (ứng dụng ghi theo quy ước chỉ thêm mới, không có endpoint sửa/xóa; chưa bảo đảm bất biến tuyệt đối tại tầng database — xem `DX-DB-01`) qua 1 truy vấn `JOIN actor` chiếu `id`, `actorEmail`, `action`, `targetType`, `targetId`, `reason`, `createdAt` (tránh N+1, không lộ `passwordHash`, token hay `ipAddress`), hỗ trợ lọc `action`, `actor`, `targetType`, khoảng thời gian UTC (`from`/`to` dạng ISO-8601 hoặc `YYYY-MM-DD`, áp dụng cận trên nửa mở `< đầu ngày kế tiếp` cho `YYYY-MM-DD`), sắp xếp whitelist và phân trang.
- **Xử lý lỗi & an toàn kiểm thử:** `GlobalExceptionHandler` ánh xạ `MethodArgumentTypeMismatchException` thành `400 VALIDATION_ERROR` và `HttpRequestMethodNotSupportedException` thành `405 METHOD_NOT_ALLOWED`. `application-test.yml` khóa `app.ai.gemini-base-url` và `app.places.overpass-url` về `http://127.0.0.1:9` cùng `spring.mail.*` về `localhost:1025` để tuyệt đối không gửi yêu cầu ra dịch vụ ngoài trong kiểm thử. Đã đồng bộ `docs/openapi/openapi.yaml` và `docs/05-api-contract-and-mock-strategy.md`.

### Bằng chứng kiểm thử mới chạy (19/12/2026 · ngân sách 0 VNĐ)

- **Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"` trên Microsoft JDK 21.0.12.1 với biến môi trường ép mock/local):** **26 bộ, 152/152 ca đạt, 0 thất bại, 0 lỗi, 0 bỏ qua** (xác minh từng file Surefire XML `skipped="0"`). Bao gồm 9 ca mới cho T85:
  - `AdminOperationsApiTest` (6/6 đạt trên H2): cơ sở dữ liệu trống; xác thực 401 (khách, `X-Guest-Token`, token hỏng, token hết hạn, Admin bị khóa/thu hồi phiên) và 403 (`ROLE_USER`); metadata nhóm chỉ đọc + tìm kiếm/escape/lọc/sắp xếp/phân trang/404/405 + không lộ sự kiện/poll/mô tả; tính chính xác KPI dashboard và 7 ngày UTC; truy vấn audit log chỉ đọc qua API + lọc `action`/`actor`/`targetType`/`from`/`to` + 400 validation + 405 chống ghi.
  - `AdminOperationsMySqlTest` (1/1 đạt trên MySQL 8.4 Testcontainers với Flyway V1–V5 `ddl-auto=validate`): kiểm tra trạng thái rỗng, 6 nhóm thật trên bảng `` `groups` ``, 4 audit log, mốc `23:30 UTC`, và thống kê Hibernate `Statistics` xác nhận không phát sinh truy vấn N+1 (`<= 5` câu SQL gồm cả xác thực JWT cho 6 nhóm hoặc 4 audit log).
  - `GlobalExceptionHandlerTest` (5/5 đạt, thêm 2 ca cho HTTP 400 type mismatch và 405 method not allowed).
  - Toàn bộ 143 ca trước đó (gồm T70, T74 `AiQuotaRedisTest`/`GeminiRecommendationHttpTest`, T82, T83, `GroupMySqlTest`, `EventMySqlTest`, `ItineraryMySqlTest`, `PlaceDiscoveryTest`) đều chạy lại đạt 100%, không gọi Gemini thật.
- **Đóng gói Backend (`.\mvnw.cmd package -DskipTests`):** `BUILD SUCCESS` (`groupsync-backend-0.1.0-SNAPSHOT.jar`).
- **Kiểm tra hồi quy Frontend:** `npm run typecheck`, `npm run lint`, `npm run test` (6 tệp, 35/35 Vitest đạt) và `npm run build` đều thành công (chưa nối giao diện T86 trong lượt này).
- **Giới hạn & mức hoàn thành:** Đạt **L7** ở phạm vi Backend T85 (chưa review/merge nên chưa ghi L8; phần nối màn hình Admin Dashboard/Groups/Audit Logs thuộc **T86**).

## 10. Nghiệm thu T86 & bảo vệ ngân sách DX-COST-01 ngày 19/12/2026

**T86 đạt L7.** T86 thuộc `F34` (Admin Portal), tuần kế hoạch 2 (tuần gốc 3), 4 giờ ước tính, phụ thuộc `T84` và `T85` (đều đã đạt L7). **Tiến độ chính thức tăng từ 45/96 (46,88%) lên 46/96 (47,92%)**, còn 50 mã (giữ nguyên T74 ở trạng thái đang làm, không cộng `DX-COST-01` hay `DX-FE-01` thành task riêng, giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 164 giờ lên **168 giờ**, còn **282 giờ**.

### Bảo vệ ngân sách 0 VNĐ (`DX-COST-01` · phần cấu hình)

- Mặc định `dev` và `test` dùng `AI_PROVIDER_MODE=mock`, `PLACES_SOURCE=catalog`, `MAIL_HOST=localhost:1025` (Mailpit) và khóa mặc định toàn bộ dịch vụ ngoài bằng cờ tường minh `AI_ALLOW_EXTERNAL_CALLS=false`, `PLACES_ALLOW_EXTERNAL_CALLS=false`, `MAIL_ALLOW_EXTERNAL_SMTP=false` trên cả `application.yml`, `application-test.yml`, `application-prod.yml`, `docker-compose.staging.yml`, `.env.example` và `.env.staging.example`.
- `application-test.yml` cô lập triệt để `app.admin.email/password`, `app.password-reset.sender`, `app.ai.*`, `app.places.*`, `app.mail.*` để không kế thừa nhầm thông tin thật từ `.env`.
- `GeminiAiClient` kiểm tra cờ `allowExternalCalls` trước khi kiểm tra API key và trước `AiQuota.reserve` (chặn với mã `AI_EXTERNAL_BLOCKED`, không phụ thuộc Redis và không gọi HTTP chỉ vì có API key). `PlaceDiscovery` và `OsmPlacesClient` allowlist host `overpass-api.de`/loopback và chặn gọi ngoài khi cờ chưa bật (`osm-live` trả `503` sạch không lộ danh mục mẫu). `SmtpEmailSender` chặn gửi SMTP ngoài khi cờ chưa bật mà không làm sập khởi động ứng dụng, giữ nguyên gửi cục bộ tới Mailpit.
- Đã đồng bộ chính thức ràng buộc ngân sách 0 VNĐ vào `GROUPSYNC_Master_Production_Ready.xlsx` (`Tổng quan!C14`, `Rủi ro!F5`, `Tài nguyên!E8, E10–E13`) và giữ nguyên file gốc `GROUPSYNC_Final_Admin_Travel_PWA.xlsx`.

### Nối 4 màn hình Admin T86 với API thật & tích hợp `DX-FE-01`

- **Routing, passthrough & cô lập cache phiên:** Gỡ `previewPage` cho 4 route `/admin/dashboard`, `/admin/groups`, `/admin/groups/:groupId`, `/admin/audit-logs` trong `AppRouter.tsx` (giữ nguyên `previewPage` cho các màn chưa triển khai T87/T88/T51/T52). Bổ sung `admin-ops` vào `DEFAULT_MOCK_PASSTHROUGH` (`env.ts`, `browser.ts`, `frontend/.env.example`), giữ MSW handler đồng bộ contract cho unit test và smoke test. `AppProviders.tsx` tự động xóa/reset cache TanStack Query khi `useAuthStore.sessionVersion` thay đổi (đăng xuất, đổi tài khoản, hết phiên).
- **4 màn hình & `DX-FE-01`:**
  - `AdminDashboardPage.tsx`: hiển thị đủ KPI thật (`totalUsers`, `activeUsers`, `lockedUsers`, `totalGroups`, `aiCallsToday`, `newFeedbackCount`), chú thích rõ quy ước mốc UTC (`00:00 UTC = 07:00 giờ Việt Nam`), biểu đồ 7 ngày UTC (`newUsers` & `aiCalls`), trạng thái rỗng/lỗi tách biệt giữa KPI và nhật ký gần đây.
  - `AdminGroupsPage.tsx`: loại bỏ hoàn toàn sort phía client, gửi trực tiếp `page`, `size`, `search`, `status`, `sort` (`createdAt`, `name`, `status`, `memberCount`) lên `GET /api/v1/admin/groups`, đồng bộ URL qua `useSearchParams` (giữ nguyên bộ lọc khi tải lại hoặc quay lại), đặt lại `page=0` khi đổi bộ lọc/sắp xếp, nút `Xóa bộ lọc`, hiển thị tổng số nhóm, dùng `AbortSignal` tránh phản hồi chậm ghi đè kết quả mới, chỉ đọc (không có nút sửa/xóa).
  - `AdminGroupDetailPage.tsx`: kiểm tra `groupId` nguyên dương hợp lệ, chỉ hiển thị 6 trường metadata được phép từ `GET /api/v1/admin/groups/{id}`, xử lý sạch `404`/`403`/lỗi mạng/tải lại URL trực tiếp, ẩn hoàn toàn dữ liệu riêng.
  - `AdminAuditLogsPage.tsx`: lọc theo `action`, `actor`, `targetType`, khoảng ngày theo múi giờ người dùng (quy đổi sang UTC ISO-8601 khi gửi máy chủ — `DX-ADM-02`, kiểm tra hợp lệ `from <= to`), sắp xếp và phân trang phía server, đồng bộ URL, modal chi tiết chỉ đọc dạng có cấu trúc (không có thao tác sửa/xóa, không lộ dữ liệu nhạy cảm).

### Bằng chứng kiểm thử mới chạy (19/12/2026 · môi trường cách ly · 0 VNĐ)

- **Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"` trên Microsoft JDK 21.0.12.1):** **27 bộ, 156/156 ca đạt, 0 thất bại, 0 lỗi, 0 bỏ qua** (xác minh 27/27 file Surefire XML đều có `skipped="0"`), bao gồm 4 ca mới trong `ZeroCostProviderGuardTest` chứng minh 0 HTTP/SMTP thật khi chưa bật cờ 0 VNĐ (kể cả có API key mô phỏng hoặc thiếu Redis). `.\mvnw.cmd package -DskipTests` thành công (`groupsync-backend-0.1.0-SNAPSHOT.jar`).
- **Frontend chất lượng & build:** `npm run typecheck`, `npm run lint`, `npm run test` (**7 tệp, 41/41 Vitest đạt**, gồm 6 ca mới trong `AdminOperations.test.tsx`), `npm run build` (production) và `npm run build -- --mode staging` đều thành công.
- **Playwright E2E thật trên Stack cách ly (`gs-t86-mysql` MySQL 8.4 + `gs-t86-redis` Redis 7.4 + Spring Boot port `18081` + Vite `VITE_API_MODE=real` port `15173`, không tác động DB dev):**
  - `admin-operations-real.spec.ts`: **3/3 đạt** trên Desktop (`1440×900`), Tablet (`768×1024`), Mobile (`390×844`), cả Light & Dark mode, không tràn ngang; xác minh đủ chưa đăng nhập -> `/login`, `ROLE_USER` -> `/403`, `ROLE_ADMIN` hợp lệ, ADMIN phụ bị khóa thu hồi phiên ngay, JWT hết hạn -> `/login`, đăng xuất & chuyển tài khoản sạch cache, trạng thái rỗng ban đầu, 12 nhóm vượt 1 trang, sắp xếp server-side `memberCount` trên toàn bộ tập dữ liệu, lọc/tải lại/quay lại, 404 nhóm không tồn tại, 400 ngày sai định dạng, 503 không âm thầm dùng MSW và khôi phục khi bấm Thử lại.
  - Đối chiếu trực tiếp MySQL cách ly với API Admin khớp tuyệt đối: `users=42` (`ACTIVE=30`, `LOCKED=12`), `groups=156`, `ai_usage_logs=13`, `audit_logs=142`, `pilot_feedbacks(NEW)=0`.
  - Hồi quy trên cùng stack thật: `admin-rbac-real.spec.ts` (**1/1**), `admin-users-real.spec.ts` (**3/3** trên 3 viewport), `recommendations-real.spec.ts` + `itineraries-real.spec.ts` (**4/4**).
  - Hồi quy MSW trên desktop: `smoke.spec.ts` (**7/7**).
- **Giới hạn & mức hoàn thành:** Đạt **L7** ở phạm vi Frontend + tích hợp API thật T86 (chưa commit/merge nên chưa ghi L8; không triển khai T87/T88/T89 trong lượt này).

## 11. Kiểm chứng khắc phục lỗi sau rà soát chéo độc lập (21–22/12/2026 · ngân sách 0 VNĐ)

Giữ nguyên tiến độ chính thức **46/96 mã L7 (47,92%)**, tổng giờ toàn bộ **490 giờ** (tuần 0: 40 giờ, L7 ngoài tuần 0: **168 giờ**, còn lại: **282 giờ**), giữ `T74` ở trạng thái đang làm và không cộng các cải tiến `DX-COST-01`, `DX-COST-02`, `DX-ADM-02` thành task riêng.

- **Khôi phục Excel & đồng bộ tài liệu:** Tính toán lại toàn bộ 1.426 công thức của `GROUPSYNC_Master_Production_Ready.xlsx` bằng Microsoft Excel Desktop COM kèm `RemovePersonalInformation` (`filterPrivacy="1"`, xóa sạch đường dẫn cục bộ `absPath` và tên máy/tác giả khỏi metadata XML; tại ngày `22/12/2026`: 1.017 giá trị khác rỗng + 409 chuỗi rỗng hợp lệ do `TODAY()` chuyển `T39` hạn `21/12/2026` sang cảnh báo `Quá hạn`, 0 công thức thiếu `<v>`, 0 lỗi công thức), cập nhật `Kế hoạch tuần!L4`, `Task theo tuần!K58`, `Đối chiếu!G44:H44`, bổ sung `Đang làm` vào Data Validation `Tính năng!E2:E201` và đồng bộ `docs/01`, `docs/05`, `docs/06`, `docs/openapi/openapi.yaml`, `README.md`.
- **Hoàn thiện DX-COST-01 & triển khai DX-COST-02:** Bổ sung kiểm tra `allowExternalCalls` trực tiếp trong `OsmPlacesClient`, cơ chế khóa kép `allowExternalSmtp` + `approvedExternalHosts` trong `SmtpEmailSender`, cô lập `spring.config.import` `.env` về riêng `application-dev.yml` với `spring.profiles.default: dev`, vô hiệu hóa biến môi trường nguy hại trong `maven-surefire-plugin`, và thêm `ZeroCostConfigPolicyTest` (4/4 ca kiểm tra tĩnh + chạy Spring Boot cô lập trong JVM con + kiểm thử âm tính với cấu hình sai).
- **Hoàn thiện Backend T85 & kiểm thử Admin:** Chuẩn hóa `ErrorCode.METHOD_NOT_ALLOWED` (HTTP 405), giới hạn độ dài tham số truy vấn (`search`/`actor` <= 255, `action` <= 80, `targetType` <= 50), biên ngày nửa mở `< đầu ngày kế tiếp` cho `YYYY-MM-DD`, kiểm tra đủ sort whitelist + tie-break và kiểm tra khóa đồng thời 2 Admin trên MySQL 8.4 Testcontainers (`{200, 403}`, còn đúng 1 Admin hoạt động).
- **Hoàn thiện Frontend T86, DX-ADM-02 & Form Lịch trình:** Loại bỏ nhân đôi `ErrorState` trên `AdminDashboardPage`, bổ sung test partial-error thật, thêm debounce 300ms chống mất tham số URL khi đổi nhanh nhiều bộ lọc, bổ sung `aria-sort`/icon chiều sắp xếp/tiêu đề cột `Thao tác`, hỗ trợ `SESSION_REVOKED`, quy đổi múi giờ địa phương sang UTC (`DX-ADM-02`), phân biệt `CanceledError` với lỗi mạng và hủy query/từ chối response trễ khi đổi phiên; gỡ 3 trường chưa gửi API (`purpose`, `transportMode`, `extraNotes`) khỏi `ItineraryNewPage` để tránh âm thầm bỏ qua dữ liệu người dùng.
- **Bằng chứng kiểm thử mới chạy (ngân sách 0 VNĐ):**
  - **Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"` trên Microsoft JDK 21.0.12.1):** **28 bộ, 166/166 ca đạt, 0 thất bại, 0 lỗi, 0 bỏ qua** (xác minh 28/28 Surefire XML, gồm MySQL 8.4 và Redis 7.4 Testcontainers). `.\mvnw.cmd package -DskipTests` đạt `BUILD SUCCESS`. Chạy `ZeroCostProviderGuardTest,ZeroCostConfigPolicyTest` dưới bộ biến môi trường giả nguy hại đạt **9/9**.
  - **Frontend:** `npm run typecheck`, `npm run lint`, `npm run test` (**7 tệp, 49/49 Vitest đạt**), `npm run build` (production) và `npm run build -- --mode staging` đều đạt; quét `frontend/dist` xác nhận 11 tệp, 0 dấu vết MSW/mock và không có `mockServiceWorker.js`.
  - **Docker Compose:** `docker compose --env-file .env.example --profile mail config --quiet` và `docker compose -f docker-compose.staging.yml config --quiet` (với biến thử ngoài repo) đều đạt mã thoát 0.
  - **Playwright E2E trên stack cách ly (`gs-fix-mysql` + `gs-fix-redis` + `gs-fix-mailpit` + Spring Boot `e2e` cổng `18081` + Vite `15173`, đã dọn sạch container tạm sau kiểm thử):** vượt qua **14/14 spec thật** gồm `admin-users-real` **3/3** (1 Admin, 3 viewport) và **3/3** (2 Admin, 3 viewport), `admin-operations-real` **3/3** (3 viewport sau sửa race condition cập nhật bộ lọc), `itineraries-real` **6/6** (3 viewport), `admin-rbac-real` **1/1**, `auth-rate-limit-real` **1/1**, `password-reset-real` **2/2** (Mailpit), `groups-real` **2/2**, `recommendations-real` **2/2** (AI mock), `notifications-real` **1/1**, `calendar-conflicts-real` **3/3**, `group-availability-real` **1/1**, `polls-real` **2/2**, `budget-real` **1/1**, `calendar-share-real` **1/1**; cùng `smoke.spec.ts` chế độ MSW toàn phần **7/7** (gồm Light/Dark toàn bộ màn hình). Chưa chạy CI remote trong lượt này.

## 12. Nghiệm thu T87 ngày 23/12/2026

**T87 đạt L7.** T87 thuộc `F34` (Admin Portal), tuần kế hoạch 6 (tuần gốc 4), 3 giờ ước tính, phụ thuộc `T30` và `T85` (đều đã đạt L7). **Tiến độ chính thức tăng từ 46/96 (47,92%) lên 47/96 (48,96%)**, còn 49 mã (giữ nguyên T74 ở trạng thái đang làm, giữ nguyên 7 mã bị chặn, giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 168 giờ lên **171 giờ**, còn **279 giờ**.

### Phạm vi đã triển khai và đối chiếu hợp đồng

- **Controller, Service & Repository:** `AdminMonitoringController`, `FeedbackController`, `AdminMonitoringService`, cùng truy vấn chiếu nhẹ trên `AiUsageLogRepository` và `PilotFeedbackRepository` và các phương thức đọc trạng thái chỉ đọc trên `AiQuota`, `GeminiAiClient`, `SmtpEmailSender` (không thêm Flyway migration, tái sử dụng bảng `ai_usage_logs`, `pilot_feedbacks`, `audit_logs` từ `V5`). Toàn bộ endpoint trả `Cache-Control: no-store`; nhóm `/api/v1/admin/**` bảo vệ kép bằng `SecurityConfig` + `@PreAuthorize("hasRole('ADMIN')")`.
  - `GET /api/v1/admin/ai-usage`: tổng hợp chỉ số KPI và chuỗi theo ngày UTC cho cửa sổ `days` (`1..30`, mặc định 7), đọc snapshot quota Redis sống + khóa khẩn cấp (`AiQuota.snapshot`) mà không làm tăng bộ đếm, phân biệt `GEMINI` / `MOCK` / `FALLBACK`, tính `usedToday` chỉ cho hạn mức Gemini (không trộn lượt `MOCK`), không chế số liệu chi phí, và chiếu `recentLogs` thuần metadata kỹ thuật (tuyệt đối không join `users`, không lộ `userId`, email hay prompt).
  - `GET /api/v1/admin/health`: trả `200 OK` kèm danh sách 8 thành phần (`backend`, `database`, `redis`, `reminders`, `ai_gateway`, `places_provider`, `email_smtp`, `weather_provider`), tách biệt `liveProbe: true` (chỉ thăm dò trực tiếp cục bộ `DataSource.isValid(2)`, Redis `PING`, Actuator `reminders`) với đánh giá cấu hình nội bộ (**0 cuộc gọi mạng ra Internet** cho Gemini/OSM/SMTP/Weather, `uptimePercent: null` không bịa số, chặn rò rỉ JDBC URL/mật khẩu/API key/ngoại lệ nội bộ). Không gắn `@Transactional` để lỗi DB trả `database: DOWN` thay vì 500.
  - `POST /api/v1/feedbacks` (và alias tương thích ngược `POST /api/v1/feedback`): yêu cầu đăng nhập (chặn khách 401), luôn gán `user` từ `UserPrincipal` và `status = NEW` (chống mass assignment), kiểm tra `message` (`10..2000` ký tự), `rating` (`1..5` tùy chọn), `category` (mặc định `OTHER`), làm sạch `pagePath` (chỉ nhận đường dẫn tương đối bắt đầu bằng `/`, chặn `//` và ký tự điều khiển, tự động cắt bỏ `?query` và `#fragment` để chống lọt token URL).
  - `GET /api/v1/admin/feedbacks` & `PATCH /api/v1/admin/feedbacks/{id}`: tra cứu qua `LEFT JOIN f.user u` (giữ được phản hồi ẩn danh `user_id = NULL`, tránh N+1 và không tải `passwordHash`), tìm kiếm escape `%`/`_`/`!`, lọc `status`/`category`/`rating`/`from`/`to` (cận trên nửa mở `< đầu ngày kế tiếp` cho `YYYY-MM-DD`), sắp xếp whitelist (`createdAt`, `updatedAt`, `status`, `category`, `rating` + tie-break `id`). `PATCH` hỗ trợ cập nhật từng phần `adminNote` (`null` giữ nguyên, `""` xóa ghi chú, tối đa 500 ký tự) và ghi Audit Log `FEEDBACK_UPDATED` (`targetType = PILOT_FEEDBACK`) trong cùng giao dịch.
- **Tương thích kiến trúc & đồng bộ hợp đồng:** `AdminMonitoringService` phụ thuộc giao diện `EmailSender` (kiểm tra `instanceof SmtpEmailSender`) giúp giữ nguyên tương thích với `@MockitoBean EmailSender` trong `PasswordResetControllerTest`. Đã đồng bộ `docs/openapi/openapi.yaml`, `docs/05-api-contract-and-mock-strategy.md`, `docs/01-scope-and-task-matrix.md` và `GROUPSYNC_Master_Production_Ready.xlsx`.

### Bằng chứng kiểm thử mới chạy (23/12/2026 · ngân sách 0 VNĐ)

- **Backend Maven sạch (`.\mvnw.cmd clean test "-Dapi.version=1.44"` trên Microsoft JDK 21.0.12.1 với Docker Desktop 29.7.2):** **31 bộ, 174/174 ca đạt, 0 thất bại, 0 lỗi, 0 bỏ qua** (xác minh 31/31 file Surefire XML đều có `failures="0" errors="0" skipped="0"`). Bao gồm 8 ca mới cho T87:
  - `AdminMonitoringApiTest` (**5/5 đạt** trên H2): cơ sở dữ liệu trống; xác thực 401/403/Admin bị khóa/405 trên toàn bộ 5 endpoint; AI Usage tách provider/lỗi/429/cửa sổ 14 ngày/lọc/validation/không lộ email hay `userId`; System Health 8 thành phần không lộ secret; tạo phản hồi `/feedbacks` và `/feedback` + làm sạch `pagePath` + phản hồi ẩn danh `user_id = NULL` + biên ngày `23:59:59.999500Z` + search `%` escape + sort whitelist + `PATCH` từng phần + Audit Log `FEEDBACK_UPDATED` + cập nhật `newFeedbackCount` trên dashboard + 400/404.
  - `AdminMonitoringHealthFailureTest` (**2/2 đạt** unit test thuần): mô phỏng `DataSource`, `StringRedisTemplate`, `reminders` gặp lỗi chứa chuỗi JDBC URL/mật khẩu giả → trả `DOWN` và 0 rò rỉ thông tin nhạy cảm; dựng `HttpServer` loopback giả lập Gemini đang sẵn sàng và xác nhận `getSystemHealth()` gửi đúng **0 request HTTP**.
  - `AdminMonitoringMySqlRedisTest` (**1/1 đạt** trên Testcontainers `mysql:8.4` Flyway V1–V5 `ddl-auto=validate` + `redis:7.4`): xác nhận `/admin/health` báo `database=UP` và `redis=UP`; đặt quota sống `AiQuota.reserve()` phản ánh `usedToday=2`, `minuteUsedCurrent=2`, `quotaStoreStatus=UP`; bật khóa khẩn cấp Redis `groupsync:{ai-quota}:disabled` làm `emergencyStopActive=true` và `ai_gateway=DEGRADED`; kiểm chứng biên `DATETIME(3)` `23:59:59.999Z` so với `00:00:00.000Z`; kiểm chứng Hibernate `Statistics` xác nhận **không phát sinh N+1 query** cho 6 log AI (`<= 6` SQL kể cả JWT) và 6 phản hồi (`<= 5` SQL kể cả JWT).
  - Hồi quy đầy đủ: `ZeroCostConfigPolicyTest` (**4/4**), `ZeroCostProviderGuardTest` (**5/5**), `PasswordResetControllerTest` (**10/10**), `AdminOperationsApiTest` (**7/7**), `AdminOperationsMySqlTest` (**1/1**), `AdminUsersApiTest` (**3/3**), `AdminRbacAndSessionTest` (**4/4**), `AiQuotaRedisTest` (**4/4**), `GeminiRecommendationHttpTest` (**24/24**), `HealthControllerTest` (**6/6**) cùng toàn bộ module lõi khác đều đạt 100%.
- **Đóng gói Backend (`.\mvnw.cmd package -DskipTests`):** `BUILD SUCCESS` (`groupsync-backend-0.1.0-SNAPSHOT.jar`).
- **Giới hạn & mức hoàn thành:** Đạt **L7** ở phạm vi Backend T87 (chưa commit/merge nên chưa ghi L8; không chỉnh sửa Frontend, phần kết nối giao diện Admin AI Usage / System Health / Pilot Feedbacks và mở form phản hồi chế độ real thuộc **T88**).

## 13. Nghiệm thu T88 ngày 23/12/2026

**T88 đạt L7.** T88 thuộc `F34` (Admin Portal), tuần kế hoạch 6 (tuần gốc 4), 3 giờ ước tính, phụ thuộc `T86` và `T87` (đều đã đạt L7). **Tiến độ chính thức tăng từ 47/96 (48,96%) lên 48/96 (50,00%)**, còn 48 mã (giữ nguyên T74 ở trạng thái đang làm, giữ nguyên 7 mã bị chặn, giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 171 giờ lên **174 giờ**, còn **276 giờ**.

### Phạm vi đã triển khai và đồng bộ hợp đồng

- **Kết nối API thật, Routing & MSW:** Gỡ `previewPage` cho `/admin/ai-usage` và `/admin/feedbacks` trong `AppRouter.tsx` (giữ nguyên `previewPage` cho `/app/analytics` thuộc T51/T52). Cập nhật DTO `AdminAiUsageDto`, `AdminServiceHealthDto`, `PilotFeedbackDto`, mở rộng tham số truy vấn + `AbortSignal` trong `admin.api.ts`, `notifications.api.ts`, bổ sung passthrough trong `mocks/browser.ts` và đồng bộ `mocks/db.ts` + `mocks/handlers.ts` theo hợp đồng T87 (0 dấu vết MSW trong production/staging build).
- **4 màn hình / modal hoàn thiện theo Design System nhất quán:**
  - `AdminAiUsagePage.tsx`: kết nối `GET /api/v1/admin/ai-usage`, hiển thị đầy đủ hạn mức ngày/phút/người dùng (ghi rõ không gộp lượt `MOCK`), chế độ cấu hình, quyền gọi ngoài, kho quota Redis (`UNAVAILABLE` alert), khóa khẩn cấp (`emergencyStopActive` alert), tỷ lệ thành công/lỗi/429/fallback, token ước tính (không hiển thị chi phí giả), mốc UTC, biểu đồ 3 chuỗi (`Gemini`, `Mock cục bộ`, `Phương án dự phòng`) và bảng nhật ký metadata gần nhất (không PII/prompt). Xử lý race condition `searchParams` (`latestParamsRef` + `pendingKeysRef`) và giữ ổn định bộ lọc bằng `placeholderData`.
  - `AdminHealthPage.tsx`: chuyển hẳn từ `/api/v1/health` sang `GET /api/v1/admin/health` ở cả chế độ `real` và `mock`; hiển thị đầy đủ 8 thành phần, phân biệt rõ `Kiểm tra trực tiếp` (`liveProbe: true`) và `Đánh giá cấu hình` (`liveProbe: false`), hiển thị `—` cho `latencyMs`/`uptimePercent` nullable (không vẽ uptime giả), không báo lỗi đỏ hệ thống chỉ vì `weather_provider` đang `DEGRADED` (chưa tích hợp ở T53), có nút làm mới và tùy chọn tự làm mới 30s tắt mặc định.
  - `AdminFeedbacksPage.tsx`: kết nối `GET /api/v1/admin/feedbacks` và `PATCH /api/v1/admin/feedbacks/{id}`; hỗ trợ tìm kiếm debounce 300ms + `AbortSignal`, lọc `status`/`category`/`rating`/`from`/`to` (quy đổi múi giờ người dùng sang UTC theo `DX-ADM-02`), sắp xếp server-side whitelist, phân trang và đồng bộ URL. Hiển thị rõ `Người dùng đã xóa / Ẩn danh` khi `userEmail = null`. Modal cập nhật tuân thủ chính xác ngữ nghĩa PATCH của T87 (không gửi `adminNote` khi chưa sửa để bảo toàn ghi chú cũ; gửi chuỗi rỗng để xóa tường minh kèm cảnh báo; giới hạn 500 ký tự; không đóng dialog và giữ nguyên nội dung khi API lỗi), đồng thời vô hiệu cache `dashboard`, `feedbacks`, `audit-logs`.
  - `PilotFeedbackModal.tsx`: mở lại chế độ `VITE_API_MODE=real` gọi `POST /api/v1/feedbacks`, hỗ trợ đánh giá sao tùy chọn (1..5 hoặc bỏ chọn), kiểm tra độ dài 10..2000 ký tự, làm sạch `pagePath` (chỉ đường dẫn tương đối, bỏ `?query`/`#fragment`), chặn double submit, giữ nguyên nội dung nếu lỗi API và cảnh báo khi đóng modal có nội dung chưa lưu.

### Bằng chứng kiểm thử mới chạy (23/12/2026 · môi trường cách ly · 0 VNĐ)

- **Frontend chất lượng & build (chạy lại sau mọi chỉnh sửa cuối cùng):**
  - `npm run typecheck` (`tsc -b --noEmit`): **PASS (`exit 0`)**.
  - `npm run lint` (`eslint .`): **PASS (`exit 0`)**.
  - `npm run test` (`vitest run`): **8 tệp · 54/54 ca PASS · 0 FAIL · 0 SKIP** (gồm 5 ca mới trong `AdminMonitoring.test.tsx`).
  - `npm run build` (production) và `npm run build -- --mode staging`: **PASS (`exit 0`)**; quét `frontend/dist/assets/*` xác nhận **0** dấu vết MSW/mock và không có `dist/mockServiceWorker.js`.
- **Playwright E2E thật trên Stack cách ly (`gs-t88-mysql` MySQL 8.4 cổng `13308` + `gs-t88-redis` Redis 7.4 cổng `16380` + Spring Boot T87 cổng `18082` profile `e2e` AI mock 0 VNĐ + Vite `VITE_API_MODE=real` cổng `15174`, đã dọn sạch toàn bộ container và tiến trình tạm sau kiểm thử):**
  - `admin-monitoring-real.spec.ts`: **3/3 PASS** trên Chrome thật ở **Desktop `1440×900`** (26,4s), **Tablet `768×1024`** (20,1s), **Mobile `390×844`** (29,2s) — cả Light & Dark mode, 0 tràn ngang, xác minh đầy đủ 14 luồng nghiệp vụ + xác nhận lại **1/1 PASS** trên Desktop sau chỉnh nhãn biểu đồ; đối chiếu trực tiếp MySQL cách ly xác nhận đủ phản hồi `RESOLVED` (`id=24,25,26`), 6 bản ghi Audit Log `FEEDBACK_UPDATED` (`NEW -> IN_REVIEW`, `IN_REVIEW -> RESOLVED`) và log `ai_usage_logs` (`MOCK / RECOMMENDATION / 200`).
  - Hồi quy API thật trên desktop: `admin-operations-real.spec.ts` (**1/1 PASS**), `admin-rbac-real.spec.ts` (**1/1 PASS**).
  - Hồi quy MSW toàn phần trên desktop (`VITE_API_MODE=mock`, `VITE_MOCK_PASSTHROUGH=none`): `smoke.spec.ts` (**7/7 PASS**, gồm kiểm tra vừa khung nhìn Light & Dark toàn bộ màn hình).
- **Backend:** Không chỉnh sửa mã nguồn backend trong T88; bộ kiểm thử T87 trước đó đạt **31 bộ · 174/174 PASS** và `package` thành công.
- **Giới hạn & mức hoàn thành:** Đạt **L7** ở phạm vi Frontend + tích hợp API thật T88 (chưa commit/merge nên chưa ghi L8; kiểm thử toàn diện Admin RBAC/IDOR/E2E tổng hợp thuộc `T89` và regression UI Admin trước deploy thuộc `T90`).

## 14. Nghiệm thu T89 ngày 23/12/2026

**T89 đạt L7.** T89 thuộc `F34` (Admin Portal), tuần kế hoạch 6 (tuần gốc 5), 4 giờ ước tính, phụ thuộc chính thức theo workbook là `T88, T84, T85, T87` (đều đã đạt L7; `T88` kế thừa gián tiếp `T86`). **Tiến độ chính thức tăng từ 48/96 (50,00%) lên 49/96 (51,04%)**, còn 47 mã (18 đang làm gồm T74, 7 bị chặn, 22 chưa bắt đầu; giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 174 giờ lên **178 giờ**, còn **272 giờ** (không cộng riêng các ghi chú review REV vào tiến độ).

### Phạm vi kiểm thử T89 và xử lý REV được phê duyệt

- **Bổ sung kiểm thử Backend T89:**
  - `AdminSecurityAndAuditIntegrationTest` (**4/4 đạt** trên H2 MockMvc): kiểm chứng ma trận RBAC đầy đủ trên toàn bộ **12 endpoint Admin** (`/admin/health/ping`, `/admin/dashboard`, `/admin/users`, `/admin/users/{id}`, `/admin/users/{id}/status`, `/admin/groups`, `/admin/groups/{id}`, `/admin/audit-logs`, `/admin/ai-usage`, `/admin/health`, `/admin/feedbacks`, `/admin/feedbacks/{id}`) với 6 trạng thái phiên (chưa đăng nhập `401`, `X-Guest-Token` `401`, JWT sai định dạng `401`, JWT hết hạn `401`, `ROLE_USER` `403`, `ROLE_ADMIN` hợp lệ `200`); kiểm chứng **HTTP 405** trên 11 tổ hợp method không cho phép; kiểm chứng **khóa phiên ADMIN phụ (`REV-05`)** làm mất hiệu lực tức thì Access JWT trên `PATCH /admin/feedbacks/{id}` và `GET /admin/dashboard` (`401`), thu hồi Refresh Token (`401`), chặn đăng nhập mới (`403 ACCOUNT_LOCKED`), giữ nguyên dữ liệu phản hồi & audit log và giữ nguyên vô hiệu hóa token cũ sau khi mở khóa; kiểm chứng **quyền sở hữu tài nguyên (chống IDOR) & cô lập riêng tư Admin** (USER lạ và cả `ROLE_ADMIN` không phải chủ/thành viên đều bị từ chối truy cập `events`/`groups`/`itineraries` riêng của USER A, còn DTO Admin không rò rỉ `passwordHash`, `refreshToken`, `description`, `members`, `polls`, `events` hay nội dung riêng).
  - `AdminAuditRollbackMySqlTest` (**2/2 đạt** trên Testcontainers `mysql:8.4`, Flyway V1–V5 `ddl-auto=validate`, không gắn `@Transactional` ở test): dùng `@MockitoSpyBean AuditLogRepository` giả lập lỗi `DataAccessResourceFailureException` khi ghi `audit_logs` sau khi lưu dữ liệu, truy vấn trực tiếp MySQL qua `JdbcTemplate` sau khi request kết thúc (`500 INTERNAL_ERROR`) xác nhận rollback nguyên tử hoàn toàn cho cả `PATCH /api/v1/admin/feedbacks/{id}` (**REV-05**: giữ nguyên `status=IN_REVIEW`, `admin_note` gốc và số dòng `audit_logs`) lẫn `PATCH /api/v1/admin/users/{id}/status` (giữ nguyên `users.status=ACTIVE`, `lock_reason=NULL`, `refresh_tokens.revoked_at=NULL` và Access JWT cũ vẫn hợp lệ `200`).
  - Đối với `DX-DB-01` (bảo vệ append-only tầng DB cho `audit_logs`): vẫn là đề xuất mở ở `docs/01` mục 7 (`Chờ xem xét`), không tự tạo trigger/migration ngoài phạm vi được duyệt.
- **Xử lý các REV được phê duyệt trong lượt T89:**
  - `REV-01`: gỡ mã task nội bộ `T106` (nhầm với T53 thời tiết) khỏi thông báo `weather_provider` tại `AdminMonitoringService.java`, `frontend/src/mocks/db.ts`, `AdminMonitoring.test.tsx`, `docs/06` §13; bổ sung assertion kiểm chứng trên cả unit test và E2E.
  - `REV-04`: tách rõ hành vi `places_provider` trong `AdminMonitoringService.checkPlacesProvider` cho `catalog` (`UP`), `osm-live` bị chặn (`DEGRADED`, nêu rõ không dùng danh mục dự phòng), `osm` bị chặn (`DEGRADED`, dùng danh mục mẫu dự phòng), `osm`/`osm-live` được phép (`UP`, không gọi mạng ngoài khi health check) và mode không hợp lệ (`DEGRADED`), kèm unit test xác nhận trong `AdminMonitoringHealthFailureTest`.
  - `REV-05` (phần BE/nghiệp vụ/E2E): hoàn tất test rollback Audit Log trên MySQL 8.4, test ADMIN bị khóa không cập nhật được phản hồi, E2E gửi phản hồi không chọn sao (`rating: null`) và E2E xóa ghi chú tường minh bằng chuỗi rỗng `""` (phần chạy lại Tablet/Mobile sau đổi nhãn biểu đồ giữ cho `T90`).
  - `REV-08`: đồng bộ MSW `db.ts` và `handlers.ts` với hợp đồng T87 (`aiCallsToday = totalCallsToday`, alias `POST /feedback`, validation 400 cho `GET /admin/feedbacks`, chuẩn hóa seed & audit log `FEEDBACK_UPDATED`), kèm kiểm thử trong `AdminMonitoring.test.tsx`.
  - `REV-09` & `REV-10`: cập nhật ghi chú `T87` tại `Đối chiếu!H70` (đã nối UI tại T88) và chuẩn hóa định dạng hiển thị cột ngày `Task theo tuần!D2:D111` sang `dd/mm/yyyy` (bỏ chữ `"Thứ Hai"` cố định, giữ nguyên giá trị ngày, công thức, màu sắc và cột thứ `M`).

### Bằng chứng kiểm thử mới chạy (23/12/2026 · môi trường cách ly · 0 VNĐ)

- **Backend Maven sạch (`.\mvnw.cmd clean test "-Dapi.version=1.44"` trên Microsoft JDK 21.0.12.1 với Docker Desktop 29.7.2):** **33 bộ · 181/181 ca PASS · 0 thất bại · 0 lỗi · 0 bỏ qua** (xác minh 33/33 file Surefire XML đều có `failures="0" errors="0" skipped="0"`), gồm đầy đủ `ZeroCostConfigPolicyTest` (4/4), `ZeroCostProviderGuardTest` (5/5), `AdminRbacAndSessionTest` (4/4), `AdminUsersApiTest` (3/3), `AdminOperationsApiTest` (7/7), `AdminOperationsMySqlTest` (1/1), `AdminMonitoringApiTest` (5/5), `AdminMonitoringHealthFailureTest` (3/3), `AdminMonitoringMySqlRedisTest` (1/1), `AdminSecurityAndAuditIntegrationTest` (4/4) và `AdminAuditRollbackMySqlTest` (2/2). `.\mvnw.cmd package -DskipTests` đạt `BUILD SUCCESS`.
- **Frontend chất lượng, build & MSW:**
  - `npm run typecheck`: **PASS**; `npm run lint`: **PASS**; `npm run test` (Vitest): **8 tệp · 55/55 ca PASS · 0 FAIL · 0 SKIP** (gồm 6 ca trong `AdminMonitoring.test.tsx`).
  - `npm run build` (production) và `npm run build -- --mode staging`: **PASS**; quét `frontend/dist/assets/*` xác nhận **0** dấu vết MSW/mock và không có `dist/mockServiceWorker.js` (`11` tệp).
  - MSW smoke trên Chrome Desktop (`smoke.spec.ts`, `VITE_API_MODE=mock`, `VITE_MOCK_PASSTHROUGH=none`): **7/7 PASS**.
- **Playwright E2E thật trên Stack cách ly (`gs-t89-mysql` MySQL 8.4 cổng `13309` + `gs-t89-redis` Redis 7.4 cổng `16381` + Spring Boot JAR cổng `18083` chế độ 0 VNĐ + Vite `VITE_API_MODE=real` cổng `15175`, đã dọn sạch toàn bộ container và tiến trình tạm):**
  - **4/4 spec Admin API thật PASS** trên Desktop Chrome (`--workers=1`): `admin-rbac-real.spec.ts` (6,3s), `admin-users-real.spec.ts` (14,7s), `admin-operations-real.spec.ts` (47,3s), `admin-monitoring-real.spec.ts` (43,6s — mở rộng thêm luồng gửi phản hồi `rating: null`, xác minh `/admin/health` không lộ `T106`/`T53`, xóa ghi chú tường minh `""` + reload, khóa/mở khóa USER xác minh thu hồi token cũ `401` tức thì và chuyển ADMIN → USER sạch cache `/403`).
  - Đối chiếu trực tiếp MySQL cách ly sau E2E: `users` (`ADMIN ACTIVE=2`, `USER ACTIVE=5`, `USER LOCKED=1`), `pilot_feedbacks` (`NEW=11` gồm `null_rating=1`, `RESOLVED=1` với `null_note=1`), `audit_logs` (`FEEDBACK_UPDATED=3` gồm bản ghi `(đã xóa ghi chú)`, `USER_LOCKED=10`, `USER_UNLOCKED=9`), `ai_usage_logs` (`MOCK=2`, `GEMINI=0` — xác minh 0 VNĐ).
- **Giới hạn & mức hoàn thành:** Đạt **L7** cho phạm vi T89 (chưa commit/merge nên chưa ghi L8; chưa đóng toàn bộ F34 vì còn **T90** cho regression responsive/Light-Dark & các mục `REV-02`, `REV-06`, `REV-07`, phần responsive của `REV-05`).

## 15. Nghiệm thu T90 ngày 23/12/2026

**T90 đạt L7.** T90 thuộc `F34` (Admin Portal), tuần kế hoạch 6 (tuần gốc 5), 2 giờ ước tính, phụ thuộc chính thức `T89` (đã đạt L7). **Tiến độ chính thức tăng từ 49/96 (51,04%) lên 50/96 (52,08%)**, còn 46 mã (17 đang làm gồm T74, 7 bị chặn, 22 chưa bắt đầu; giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính các mã L7 ngoài tuần 0 tăng từ 178 giờ lên **180 giờ**, còn **270 giờ** (không cộng riêng các REV). Toàn bộ **9/9 task triển khai & kiểm thử ngoài tuần 0 của F34 (`T82`–`T90`) đều đã đạt L7**, còn `Tính năng!E22` giữ nguyên công thức tự động `9/11 = 81,82% (Đang làm)` do 2 task thiết kế tuần 0 (`T80`, `T81`) chưa xác nhận nghiệm thu riêng và chưa nghiệm thu môi trường staging/production.

### Phạm vi kiểm thử, xử lý REV và tinh chỉnh UI/UX T90

- **Xử lý và đóng hoàn toàn 4 hạng mục REV được phê duyệt:**
  - `REV-02` ([AdminAiUsagePage.tsx](../frontend/src/features/admin/AdminAiUsagePage.tsx)): trích xuất `isPlaceholderData`, phân tách phạm vi làm mới KPI/biểu đồ (`days`) với nhật ký (`provider`/`featureType`), hiển thị nhãn `"Đang cập nhật..."` (`role="status"`, `aria-live="polite"`), `aria-busy`, làm mờ nhẹ vùng đang tải và truyền `pending={isUpdatingLogs}` cho `Pagination` mà không gây chớp Skeleton hay mất focus dropdown; bổ sung test độ trễ & chống ghi đè response cũ trong `AdminMonitoring.test.tsx`.
  - `REV-05` (đóng hoàn toàn cả phần T89 và T90): chạy lại `admin-monitoring-real.spec.ts` trên phiên bản code cuối cùng qua đủ 3 viewport (**Desktop `1440×900`**, **Tablet `768×1024`**, **Mobile `390×844`**) ở cả Light & Dark Mode (**3/3 PASS**) và kiểm tra trực quan ảnh chụp biểu đồ Mobile Dark xác nhận nhãn `"Phương án dự phòng"` hiển thị gọn trên 1 hàng legend, không cắt chữ hay tràn ngang.
  - `REV-06` ([AdminFeedbacksPage.tsx](../frontend/src/features/admin/AdminFeedbacksPage.tsx)): chuẩn hóa `.trim()` trước khi so sánh `noteChanged` và gắn `normalizedNote` vào `formValues` để bỏ qua thao tác chỉ gõ khoảng trắng (không bật nút Lưu, không gửi PATCH/Audit Log thừa) nhưng vẫn giữ nguyên xóa tường minh bằng `""` và bảo toàn ghi chú khi chỉ đổi trạng thái.
  - `REV-07` ([PilotFeedbackModal.tsx](../frontend/src/components/feedback/PilotFeedbackModal.tsx)): tự xóa `mutation.error` cũ khi người dùng sửa `message`/`category`/`rating` hoặc khi đóng/mở lại modal từ props (không reset khi request đang `isPending` và không làm mất nội dung nhập).
- **Khắc phục 6 điểm UI/UX & Accessibility phát hiện từ đối chiếu thực tế trên trình duyệt:**
  1. Gỡ icon thừa lồng nhau (`ShieldAlert`/`ShieldCheck`) bên trong `<Alert variant="info">` tại `AdminUserDetailPage.tsx` và `AdminGroupDetailPage.tsx` (tránh lặp 2 icon liền kề).
  2. Thay `truncate` bằng `wrap-anywhere` cho email dài trên `AdminUserDetailPage.tsx` và bổ sung `min-w-0` + `wrap-anywhere` trên `AdminUsersPage.tsx`.
  3. Gắn `htmlFor` + `id` chuẩn cho `FormField`/`Textarea` lý do khóa/mở khóa ở `AdminUsersPage.tsx` và `AdminUserDetailPage.tsx`.
  4. Bổ sung `sm:min-w-[180px]` cho cột `Lý do` trong `AdminAuditLogsPage.tsx` để không bị bóp thành 1 từ/dòng trên Tablet `768×1024`.
  5. Đổi header bộ lọc log AI trong `AdminAiUsagePage.tsx` từ `sm:flex-row` sang `lg:flex-row` để không ép hẹp phần mô tả trên Tablet `768×1024`.
  6. Chuyển `min-w-[150px]`/`min-w-[160px]` sang `sm:min-w-*` trong `AdminFeedbacksPage.tsx` (cân đối lưới 2 cột trên Mobile `390×844` & `360×800`), thêm `itemStyle` cho `ReTooltip` Dark Mode & đồng bộ `formatDateTimeInTimeZone` trên `AdminDashboardPage.tsx`, và bổ sung `min-w-0 truncate` tiêu đề header + màu muted cho banner mock tại `AdminLayout.tsx`.

### Bằng chứng kiểm thử mới chạy (23/12/2026 · stack cách ly · 0 VNĐ)

- **Frontend chất lượng & build (chạy sau mọi chỉnh sửa cuối cùng):**
  - `npm run typecheck`: **PASS**; `npm run lint`: **PASS**; `npm run test` (Vitest): **8 tệp · 58/58 ca PASS · 0 FAIL · 0 SKIP** (`AdminMonitoring.test.tsx` 9/9, gồm 3 ca mới cho `REV-02`, `REV-06`, `REV-07`).
  - `npm run build` (production) và `npm run build -- --mode staging`: **PASS**; xác minh `0` dấu vết MSW và không có `dist/mockServiceWorker.js` (`11` tệp).
  - MSW smoke (`smoke.spec.ts`, Desktop Chrome, `VITE_API_MODE=mock`, `VITE_MOCK_PASSTHROUGH=none`): **7/7 PASS**.
- **Playwright E2E API thật trên Stack cách ly (`gs-t90-mysql` MySQL 8.4 cổng `13310` + `gs-t90-redis` Redis 7.4 cổng `16382` + Spring Boot JAR cổng `18084` chế độ 0 VNĐ + Vite `VITE_API_MODE=real` cổng `15176`, đã dọn sạch toàn bộ container, tiến trình và ảnh chụp tạm ngoài repo):**
  - [admin-responsive-real.spec.ts](../frontend/e2e/admin-responsive-real.spec.ts): **1/1 PASS** — xác minh đủ **54/54 tổ hợp** (9 màn hình Admin × 3 viewport `1440×900`, `768×1024`, `390×844` × 2 theme Light/Dark) với dữ liệu tên/email/nội dung dài, kiểm tra độ sáng nền/chữ Dark Mode (`0` bề mặt trắng bị kẹt), **15 tổ hợp kích thước biên** (`360×800`, `1024×768`, `1366×768`), Mobile Drawer, Modal/ConfirmDialog/Toast, focus trap `Tab`/`Shift+Tab`, `Escape` khôi phục focus, duy trì theme sau reload, trạng thái 403/404 và `0` lỗi console/runtime; kiểm tra trực quan 55 ảnh chụp màn hình sau sửa.
  - `admin-monitoring-real.spec.ts`: **3/3 PASS** trên Desktop (`35.9s`), Tablet (`24.7s`), Mobile (`23.8s`) cả Light & Dark (**đóng hoàn toàn REV-05**).
  - Hồi quy Admin thật trên Desktop: `admin-operations-real.spec.ts` (**1/1**), `admin-rbac-real.spec.ts` (**1/1**), `admin-users-real.spec.ts` (**1/1**).
  - Đối chiếu MySQL cách ly xác nhận `ai_usage_logs`: `MOCK = 5`, **`GEMINI = 0`** (0 VNĐ).
- **Backend:** Không chỉnh sửa source code backend trong T90; giữ nguyên bằng chứng full Maven sạch ở T89 (**33 bộ · 181/181 PASS · 0 FAIL · 0 ERROR · 0 SKIP**, `package` `BUILD SUCCESS`).
- **Giới hạn & mức hoàn thành:** Đạt **L7** ở phạm vi kiểm thử local trên trình duyệt Chrome mô phỏng viewport (chưa commit/merge nên chưa ghi L8; kiểm thử thiết bị vật lý thật và môi trường staging/HTTPS phụ thuộc các task bị chặn `T39`, `T59`, `T60`, `T103`, `T104`).

## 16. Nghiệm thu T47–T48 (Lịch lặp ngày/tuần có giới hạn — F15) ngày 24/12/2026

**T47 và T48 đạt L7.** Cả hai mã thuộc tính năng `F15` (Recurring Scheduling, tuần kế hoạch 3, ước lượng `3h` cho `T47` phụ thuộc `T13` và `2h` cho `T48` phụ thuộc `T47`). **Tiến độ chính thức tăng từ 50/96 (52,08%) lên 52/96 (54,17%)**, còn 44 mã (15 đang làm gồm T74, 7 bị chặn, 22 chưa bắt đầu; giữ nguyên mẫu số 96 và mốc lịch sử 46/85). Tổng giờ ước tính ngoài tuần 0 tăng từ 180 giờ lên **185 giờ**, còn **265 giờ**. Tính năng `F15` đạt **2/2 task hoàn thành L7 (`100%`)**.

### Phạm vi đã triển khai & quy tắc nghiệp vụ

- **Backend T47 ([RecurrenceExpander.java](../backend/src/main/java/com/groupsync/modules/calendar/RecurrenceExpander.java), [EventService.java](../backend/src/main/java/com/groupsync/modules/calendar/EventService.java), [EventController.java](../backend/src/main/java/com/groupsync/modules/calendar/EventController.java), [EventRepository.java](../backend/src/main/java/com/groupsync/modules/calendar/repository/EventRepository.java), [RecurrenceRuleRepository.java](../backend/src/main/java/com/groupsync/modules/calendar/repository/RecurrenceRuleRepository.java)):**
  - Tái sử dụng schema bảng `recurrence_rules` và khóa ngoại `events.recurrence_rule_id` đã có trong `V2__init_calendar_and_sharing.sql` (sau đó bổ sung `V6__calendar_idempotency_and_recurrence_exceptions.sql` cho cờ `has_deleted_occurrences` và bảng `event_idempotency_keys`); sinh nguyên tử từng lần xuất hiện thành bản ghi `EventEntity` gắn `RecurrenceRuleEntity` kèm `event_reminders` riêng cho mỗi buổi trong cùng `@Transactional`.
  - Hỗ trợ `DAILY` và `WEEKLY` (`intervalValue` 1–30, `daysOfWeek` chuẩn `MON..SUN` cho `WEEKLY`), cấm lặp vô hạn (bắt buộc `maxOccurrences` 2–52 hoặc `untilDateUtc` từ `startDate` đến tối đa `+90` ngày inclusive, mọi chuỗi đều khóa cứng trần 52 buổi).
  - Dùng `ZonedDateTime` theo múi giờ gốc sự kiện để giữ nguyên giờ địa phương & thời lượng qua nửa đêm (`23:30–01:15`), cuối tháng, cuối năm, năm nhuận (`2028-02-29`) và DST, lưu UTC vào MySQL.
  - Hỗ trợ `scope=SINGLE|SERIES` (mặc định an toàn `SINGLE`) trên `PUT/DELETE /api/v1/events/{id}`, tự dọn `event_reminders` và `recurrence_rules` mồ côi; `LEFT JOIN FETCH event.recurrenceRule` + truy vấn `GROUP BY` duy nhất tính `seriesCount` (0 N+1).
  - Mở rộng `POST /api/v1/events/check-conflicts` kiểm tra xung đột qua tất cả các buổi lặp và hỗ trợ `excludeRecurrenceRuleId` khi sửa toàn chuỗi.
- **Frontend T48 ([recurrenceUtils.ts](../frontend/src/features/calendar/recurrenceUtils.ts), [CalendarPage.tsx](../frontend/src/features/calendar/CalendarPage.tsx), [events.api.ts](../frontend/src/services/endpoints/events.api.ts), [calendar.ts](../frontend/src/types/calendar.ts), [handlers.ts](../frontend/src/mocks/handlers.ts)):**
  - Mở phần cấu hình lịch lặp ở cả chế độ dữ liệu thật và MSW: mặc định không lặp, bật công tắc để chọn tần suất hằng ngày/hằng tuần, bước lặp, các thứ trong tuần `T2–CN`, kết thúc theo số lần (`2–52`) hoặc theo ngày (tối đa `90` ngày), xem trước số buổi & khoảng ngày theo thời gian thực.
  - Bổ sung chọn phạm vi sửa/xóa (`Chỉ sự kiện này` mặc định an toàn / `Toàn bộ chuỗi`), badge tóm tắt chuỗi lặp trong chi tiết sự kiện, icon lặp trên FullCalendar (không nhân đôi sự kiện phía client), giữ nguyên nội dung khi API lỗi và đồng bộ MSW.

### Bằng chứng kiểm thử (24/12/2026 · stack cách ly · 0 VNĐ)

- **Backend Maven (JDK 21, MySQL 8.4 & Redis 7.4 Testcontainers):**
  - `mvnw test -Dapi.version=1.44`: **36 bộ · 202/202 PASS · 0 FAIL · 0 ERROR · 0 SKIP** (+21 test mới so với mốc 181: [RecurrenceExpanderTest.java](../backend/src/test/java/com/groupsync/modules/calendar/RecurrenceExpanderTest.java) `9/9`, [RecurrenceEventApiTest.java](../backend/src/test/java/com/groupsync/modules/calendar/RecurrenceEventApiTest.java) `6/6`, [RecurrenceEventMySqlTest.java](../backend/src/test/java/com/groupsync/modules/calendar/RecurrenceEventMySqlTest.java) `6/6` xác minh thật trên MySQL 8.4 + Flyway `V2` CHECK constraint); kiểm tra Surefire XML `0/36` suite skipped; `mvnw package -DskipTests`: **`BUILD SUCCESS`**.
  - Hồi quy cùng bộ: `EventControllerTest` (`12/12`), `EventMySqlTest` (`12/12`), `CalendarShareTest` (`3/3`), `ReminderJobTest` (`2/2`), `ZeroCostConfigPolicyTest` (`4/4`), `ZeroCostProviderGuardTest` (`5/5`).
- **Frontend & Build:**
  - `npm run typecheck`: **PASS**; `npm run lint`: **PASS**; `npm run test` (Vitest): **9 tệp · 62/62 PASS · 0 FAIL · 0 SKIP** (+4 ca mới tại [RecurringCalendar.test.tsx](../frontend/src/test/RecurringCalendar.test.tsx)); `npm run build` (prod) & `--mode staging`: **PASS** (`0` dấu vết MSW, không có `dist/mockServiceWorker.js`).
  - MSW smoke (`smoke.spec.ts`, Desktop Chrome): **7/7 PASS**.
- **Playwright E2E API thật trên Stack cách ly (`gs-t48-mysql` MySQL 8.4 + `gs-t48-redis` Redis 7.4 + Spring Boot JAR 0 VNĐ + Vite `VITE_API_MODE=real`, đã thu dọn sạch):**
  - [calendar-recurrence-real.spec.ts](../frontend/e2e/calendar-recurrence-real.spec.ts): **6/6 PASS** trên đủ 3 viewport (**Desktop `1440×900`**, **Tablet `768×1024`**, **Mobile `390×844`**) gồm toàn bộ luồng CRUD/hằng ngày/hằng tuần/qua nửa đêm/xung đột/sửa & xóa `SINGLE`/`SERIES` và ma trận Responsive × Light/Dark (`0` tràn ngang, nút Lưu không bị che, `0` lỗi console/runtime).
  - Hồi quy E2E thật: `calendar-conflicts-real.spec.ts` (**9/9 PASS** trên 3 viewport) và `calendar-share-real.spec.ts` (**1/1 PASS** Desktop).
  - Đối chiếu trực tiếp MySQL 8.4 xác nhận lưu chính xác bảng `recurrence_rules`, `events` (UTC cho hằng ngày, hằng tuần qua năm mới, ca đêm `23:30–01:15` qua `29/02/2028` năm nhuận), `event_reminders` (`1` lời nhắc/buổi) và `ai_usage_logs` (`0` lượt gọi Gemini — 0 VNĐ).
- **Bổ sung gia cố validation Calendar & Recurring (Nhóm 1A + 1B · 24/12/2026 · không tăng task/giờ):**
  - Bổ sung Flyway migration `V6__calendar_idempotency_and_recurrence_exceptions.sql` (không sửa `V1`–`V5`), bean `Clock` UTC (`JpaConfig`), thứ tự khóa `recurrence_rules → events(id ASC)` (`VAL-001`), bảo toàn buổi quá khứ/đang diễn ra/`COMPLETED`/`CANCELLED`/reminder `SENT` và giờ địa phương qua DST (`VAL-002`, `VAL-003`), chặn tự chồng lấn cả `SERIES` lẫn sửa `SINGLE` (`VAL-004`), chặn tạo/dời quá khứ & bảo vệ sự kiện đã bắt đầu (`VAL-005`), tối thiểu 2 buổi & trần `COUNT` 366 ngày (`VAL-007`, `VAL-008`), `Idempotency-Key` nguyên tử (`VAL-012`), nhắc nhở `0–10080` phút với cửa sổ trễ 2 phút cho nhắc đúng giờ `0` phút và chặn mốc nhắc quá hạn (`VAL-014`), `@Valid` cho `check-conflicts` & giới hạn khoảng `GET /events` (`VAL-033`), timezone sự kiện độc lập trình duyệt (`VAL-006`), dialog xác nhận `RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED` (`VAL-010`/`DEC-06`), đồng bộ MSW (`VAL-009`) và đồng bộ tài liệu/Excel (`VAL-035`).
  - **Kết quả kiểm thử thực tế cuối cùng sau Final Review & Nhóm 1A + 1B:** Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"`): **36 bộ · 225/225 PASS · 0 FAIL · 0 ERROR · 0 SKIP** (`EventControllerTest` 17/17, `EventMySqlTest` 17/17 gồm concurrency + MVCC khóa idempotency hết hạn + sửa sự kiện sát giờ, `RecurrenceEventApiTest` 11/11, `RecurrenceEventMySqlTest` 12/12 gồm nâng cấp Flyway `V5 → V6` trên dữ liệu đang có và `V1 → V6` DB mới, `RecurrenceExpanderTest` 11/11, `EntityMappingTest` 1/1 với 25 entity); `mvnw package -DskipTests`: **`BUILD SUCCESS`**. Frontend: `typecheck` PASS, `lint` PASS, Vitest **9 tệp · 66/66 PASS · 0 FAIL · 0 SKIP**, `build` prod (`0` tệp/tham chiếu MSW) & `vite build --mode staging` PASS, MSW smoke (`smoke.spec.ts` Desktop) **7/7 PASS**. Playwright API thật local (Spring Boot JAR + MySQL 8.4 + Redis 7.4 + Vite `VITE_API_MODE=real`): `calendar-recurrence-real.spec.ts` (**6/6 PASS** trên Desktop/Tablet/Mobile × Light/Dark), `calendar-conflicts-real.spec.ts` (**9/9 PASS** trên Desktop/Tablet/Mobile), `calendar-share-real.spec.ts` (**3/3 PASS** trên Desktop/Tablet/Mobile) — tổng **18/18 PASS · 0 FAIL · 0 SKIP**.
- **Bổ sung gia cố validation Nhóm 2 — Group, Availability, Common Free Time, Poll, Vote, Guest & Finalize (25/12/2026 · không tăng task/giờ):**
  - Hoàn thiện 6 mã validation `VAL-011` (`DEC-07` theo thời điểm rời nhóm với cột `events.membership_revoked` ở `V7__group_event_access_and_poll_vote_integrity.sql`: sự kiện nhóm chưa bắt đầu tại thời điểm rời/bị xóa/giải tán sẽ ẩn vĩnh viễn trên `GET /events`, `check-conflicts`, Calendar Sharing `FREE_BUSY`/`READ_DETAILS`/`.ics` và trả `403` trên `GET/PUT/DELETE` kể cả khi thời gian đã trôi qua, hủy ngay mọi reminder `PENDING` kể cả nhắc đúng giờ 0 phút, chỉ khôi phục khi tham gia lại trước giờ bắt đầu và không khôi phục lịch/nhắc đã bị hủy vì lý do khác, bảo toàn lịch sử đã/đang diễn ra chỉ đọc và lịch thành viên còn lại), `VAL-019` (chặn đăng ký ngày quá khứ/giờ đã qua, bảo toàn nguyên bản bản ghi lịch sử/đang diễn ra trong DB không gộp vào khoảng tương lai mới, cắt khung gợi ý đang diễn ra sang mốc 15 phút tương lai kế tiếp qua `AvailabilityIntervals.rankFuture`), `VAL-020` (chuyển đổi tường minh `Asia/Ho_Chi_Minh`, chống `Invalid Date`, dọn nháp khi đổi ngày, chống double submit & stale date response), `VAL-021` (tiêu đề sau trim, phương án tương lai `<= 720h`, cấm trùng `(startTimeUtc, endTimeUtc)` trong cùng poll, cho phép chồng một phần, bắt buộc `now < closesAt < earliestOptionStart`, vô hiệu phiếu thành viên rời trên poll `OPEN` qua `poll_votes.revoked_at` mà vẫn bảo toàn dữ liệu DB và giữ nguyên poll `FINALIZED`/phiếu khách), `VAL-022` (chặn chốt phương án đã qua `409 CONFLICT`, bảo toàn poll `OPEN` & rollback nguyên tử khi lỗi lưu sự kiện, giữ retry idempotent `200`, không tạo reminder quá hạn khi sát giờ) và `VAL-023` (validation form Group/Availability/Poll/Guest/Invite tiếng Việt, `pollDeadlineUtils.ts` tính hạn nhận phiếu an toàn sát giờ không ghi đè chỉnh tay, xác nhận thu hồi link, giữ nội dung khi API lỗi, đồng bộ MSW). Đồng thời sửa riêng phần `guestToken` trên `/groups/{groupId}/availability` và `/groups/{groupId}/common-slots` trong OpenAPI (`VAL-034` trạng thái `PARTIAL`). Bổ sung migration Flyway `V7` (không sửa `V1`–`V6`, giữ nguyên `25` JPA entity).
  - **Kết quả kiểm thử thực tế cuối cùng Nhóm 2 (25/12/2026 · 0 VNĐ):** Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"`): **37 bộ · 234/234 PASS · 0 FAIL · 0 ERROR · 0 SKIP** (`GroupValidationApiTest` 6/6 với `Clock` UTC kiểm chứng mốc `21:00 25/12/2026 VN`, kịch bản `25/12 → 26/12 → 27/12 → 30/12 → 31/12`, bảo toàn `availability_slots` đang diễn ra, phiếu thành viên rời trên poll `OPEN`/`FINALIZED` và rollback chốt lịch; `GroupMySqlTest` trên MySQL 8.4 gồm nâng cấp Flyway `V6 → V7` trên dữ liệu đang có, `V1 → V7` DB mới và concurrency `vote/leave`, `leave/finalize`, `removeMember/finalize`, `finalize/finalize`, `finalize/cancel`, `revokeInvite/guestVote`, `leave/ReminderJob`; `AvailabilityIntervalsTest` 5/5; `EntityMappingTest` 1/1); `mvnw package -DskipTests`: **`BUILD SUCCESS`**. Frontend: `typecheck` PASS, `lint` PASS (`0` lỗi, `0` cảnh báo), Vitest **10 tệp · 71/71 PASS · 0 FAIL · 0 SKIP** (`0` cảnh báo `act(...)`, gồm [GroupValidation.test.tsx](../frontend/src/test/GroupValidation.test.tsx) `5/5`), `build` prod (`PROD_MSW_CHECK files=0 refs=0`) & `vite build --mode staging` PASS, MSW smoke (`smoke.spec.ts` Desktop) **7/7 PASS**. Playwright API thật local (Spring Boot JAR + MySQL 8.4 + Redis 7.4 + Vite `VITE_API_MODE=real`): `groups-real.spec.ts` (**6/6**), `group-availability-real.spec.ts` (**3/3**, Light & Dark), `polls-real.spec.ts` (**6/6**, Light & Dark), `calendar-recurrence-real.spec.ts` (**6/6**, Light & Dark), `calendar-conflicts-real.spec.ts` (**9/9**) và `calendar-share-real.spec.ts` (**3/3**) trên đủ 3 project Desktop/Tablet/Mobile — tổng **33/33 PASS · 0 FAIL · 0 SKIP**.
- **Bổ sung gia cố validation Nhóm 3 — Discover, Smart Recommendation, Places, Smart Itinerary, AI Generation & Smart Budget Planner (25/12/2026 · không tăng task/giờ):**
  - Hoàn thiện 3 mã validation `VAL-024` (siết `POST /recommendations/search` với `maxDistanceKm > 0 && <= 10`, `maxBudgetVnd` số nguyên `0..MAX_VND` qua `WholeNumber`, từ chối tường minh tọa độ thiếu cặp/vượt miền/NaN và tọa độ tùy chỉnh ngoài tâm Hồ Hoàn Kiếm `21.0287, 105.8523` của bản MVP thay vì âm thầm bỏ qua, lọc sạch bản ghi địa điểm sai định dạng hoặc trùng lặp ở `OsmPlacesClient` và `PlaceDiscovery` không ghi dữ liệu hỏng vào Redis, sửa `DiscoverPage` chặn `manualCost` chỉ chứa khoảng trắng ép thành `0` và giữ mở hộp thoại khi lỗi), `VAL-025` (inject `Clock` UTC vào `ItineraryGenerator` và `ItineraryService`, chặn `planDate` quá khứ theo `Asia/Ho_Chi_Minh`, chặn `windowStart <= now` không âm thầm dịch khung giờ người dùng đã nhập, tự lấy phút tương lai kế tiếp khi bỏ trống `windowStart` trong hôm nay và chặn biên `23:59 → 00:00`, chặn `DRAFT → CONFIRMED` quá hạn, chặn thêm/dời hoạt động quá khứ và đổi giờ hoạt động đã bắt đầu, kiểm định toàn diện đầu ra AI/dự phòng và chặn lưu khi AI chậm làm giờ bắt đầu trôi qua, nâng cấp chọn khung giờ mặc định thông minh thích ứng theo ngày và validation inline đầy đủ trên `ItineraryNewPage`/`ItineraryDetailPage`) và `VAL-026` (khóa chỉnh sửa/xóa/sắp xếp/khóa/tái tạo hoạt động bằng `409 CONFLICT` khi `COMPLETED` hoặc `CANCELLED`, siết ma trận chuyển trạng thái hợp lệ, giữ mở tab Ngân sách trên `COMPLETED` và khóa toàn bộ thao tác ghi ngân sách trên `CANCELLED`, áp `WholeNumber` + `@Max(MAX_VND)` cho `Activity.estimatedCost`; hai điểm chính sách nâng cao — có khóa sửa hạn mức `PUT /budget` trên `COMPLETED` và có chặn xóa `DELETE /itineraries/{id}` trên `COMPLETED`/`CANCELLED` hay không — được ghi nhận chờ chủ dự án quyết định).
  - Triển khai `DEC-08` (cảnh báo ngân sách tách biệt dự kiến và thực tế): bổ sung 4 trường tương thích ngược `actualOverBudget`, `actualRemainingVnd`, `actualExcessVnd`, `actualUsagePercent` trong `BudgetService`, `BudgetSummaryDto`, `openapi.yaml` và MSW `recalcBudget()`; giữ nguyên `overBudget` cho tổng dự kiến; hiển thị riêng cảnh báo dự kiến và cảnh báo thực tế trên `ItineraryDetailPage` mà không chặn lưu khoản chi thực tế vượt hạn mức. Không phát sinh migration Flyway mới (giữ nguyên `V1–V7` và `25` JPA entity).
  - **Kết quả kiểm thử thực tế Nhóm 3 sau Final Review (25/12/2026 · 0 VNĐ · `AI_PROVIDER_MODE=mock`, `PLACES_SOURCE=catalog`):** Backend Maven (`.\mvnw.cmd test "-Dapi.version=1.44"`): **38 bộ · 241/241 PASS · 0 FAIL · 0 ERROR · 0 SKIP** (gồm [Group3ValidationApiTest.java](../backend/src/test/java/com/groupsync/modules/itinerary/Group3ValidationApiTest.java) `3/3` khóa `Clock` lúc `15:00 25/12/2026 Asia/Ho_Chi_Minh`, kiểm chứng từ chối `(0, 0)`, bỏ trống `windowStart` hôm nay, biên `23:59`, AI chậm quá giờ khi generate/regenerate, [BudgetServiceTest.java](../backend/src/test/java/com/groupsync/modules/budget/BudgetServiceTest.java) `4/4` phủ đủ 5 tình huống `DEC-08` + hạn mức 0, [PlaceDiscoveryTest.java](../backend/src/test/java/com/groupsync/modules/recommendation/PlaceDiscoveryTest.java) `3/3` trên Redis 7.4, [ItineraryMySqlTest.java](../backend/src/test/java/com/groupsync/modules/itinerary/ItineraryMySqlTest.java) `14/14` trên MySQL 8.4 gồm concurrency `CANCELLED` vs `addItem`, `CANCELLED` vs `budget/items` và `CANCELLED` vs `regenerate`, [ItineraryHttpTest.java](../backend/src/test/java/com/groupsync/modules/itinerary/ItineraryHttpTest.java) `11/11`); `mvnw package -DskipTests`: **`BUILD SUCCESS`**. Frontend: `typecheck` PASS, `lint` PASS (`0` lỗi, `0` cảnh báo), Vitest **11 tệp · 75/75 PASS · 0 FAIL · 0 SKIP** (gồm [Group3Validation.test.tsx](../frontend/src/test/Group3Validation.test.tsx) `4/4`), `build` prod (`PROD_MSW_CHECK files=0 refs=0`) & `vite build --mode staging` PASS, MSW smoke (`smoke.spec.ts` Desktop) **7/7 PASS**. Playwright API thật local (Spring Boot JAR + MySQL 8.4 + Redis 7.4 + AI mock + danh mục mẫu + Vite `VITE_API_MODE=real`): `recommendations-real.spec.ts` (**6/6**, Light & Dark), `itineraries-real.spec.ts` (**6/6**, Light & Dark), `budget-real.spec.ts` (**3/3**, Light & Dark + `DEC-08`) trên đủ 3 project Desktop/Tablet/Mobile — tổng **15/15 PASS · 0 FAIL · 0 SKIP** (không gọi Gemini thật hay Overpass thật).
- **Bổ sung gia cố validation Nhóm 4 sau Final Review — Calendar Sharing, Notifications, Admin Portal, Pilot Feedback, Frontend Validation & Error Code/HTTP Status (25/12/2026 · không tăng task/giờ):**
  - Hoàn thiện 4 mã validation đạt `DONE`: `VAL-018` (đồng bộ `Clock` UTC cho `CalendarShareService` và `DTSTAMP` của `CalendarIcs`, dự phòng timezone an toàn cả ở ICS lẫn `SharedCalendarPage` qua `resolveDisplayTimeZone`, `Cache-Control: no-store` trên mọi endpoint `/shares` và `/public/shares/**`, kiểm tra `id > 0` khi thu hồi, quy đổi hạn chia sẻ theo múi giờ người dùng qua `localDateToUtcRange`, kiểm tra hạn quá khứ/ngày không tồn tại/chống double submit/nhãn `Đã hết hạn` trên `CalendarSharePage`, đồng bộ MSW trả `410 SHARE_REVOKED`), `VAL-027` (kiểm tra chặt `unreadOnly` chỉ nhận `true`/`false`, chặn `id <= 0` trả `400 VALIDATION_ERROR`, chống tràn offset `page * size`, `Cache-Control: no-store`, bảo đảm `unreadCount >= 0`, đo thực tế đồng bộ 2 tab cùng tài khoản qua `refetchOnWindowFocus`/polling `30s`, chống double-click `markRead`/`markAllRead` trên `useNotifications` và `NotificationsPage`, đồng bộ MSW), `VAL-028` (chặn tràn offset phân trang trên toàn bộ danh sách Admin, chặn `id <= 0` trả `400`, bổ sung `@PreAuthorize("hasRole('ADMIN')")` cho `AdminUserController`, chặn tự khóa `403`, chặn khóa/mở khóa lặp `409 CONFLICT` tránh ghi trùng Audit Log, khắc phục deadlock gap-lock InnoDB `SQL Error 1213` bằng `Isolation.READ_COMMITTED` + khóa đúng phạm vi vai trò kèm kiểm tra actor còn hoạt động khi khóa ADMIN, điều chỉnh biên ngày lịch sử `audit-logs`/`feedbacks` theo biên kỹ thuật MySQL `DATETIME(3)` `1000-01-01..9998`, cận trên ngày hiện tại không cộng đệm tùy ý và cửa sổ tối đa 5 năm `1827` ngày có tính 2 năm nhuận, bổ sung `StrictIntegerDeserializer`/`StrictStringDeserializer` chặn ép kiểu JSON sai trên `FeedbackController`/`AdminMonitoringController`/`AdminUserController`, bảo toàn cặp surrogate UTF-16 emoji khi cắt ngắn `audit_logs.reason` trên MySQL `utf8mb4`, đồng bộ UI và MSW) và `VAL-029` (đồng bộ validation inline, `noValidate`, focus trường lỗi đầu tiên, xóa lỗi cũ khi sửa/đóng mở modal, giữ dữ liệu khi API lỗi, hỗ trợ `ConfirmDialog` giữ mở khi `onConfirm` trả `false` và chống double submit). Mã `VAL-036` giữ trạng thái **`PARTIAL`** (hoàn thiện `GlobalExceptionHandler` cho `400/401/403/404/405/409/410/415/429/500/503`, bóc tách `fieldErrors` tiếng Việt sạch, đồng bộ HTTP `415 UNSUPPORTED_MEDIA_TYPE` trên OpenAPI/MSW/`docs/05`, nâng cấp `apiClient.ts` đọc lỗi JSON từ `Blob` qua `blob.text()` + fallback `FileReader` và mã lỗi fallback theo HTTP status; giữ `PARTIAL` do phạm vi toàn hệ thống còn Nhóm 5 và các module chưa triển khai Backend `T49`–`T54`, `F35`, `F36`). Không phát sinh migration Flyway mới (giữ nguyên `V1–V7` và `25` JPA entity).
  - **Kết quả kiểm thử thực tế Nhóm 4 sau Final Review (25/12/2026 · 0 VNĐ · `AI_PROVIDER_MODE=mock`, `PLACES_SOURCE=catalog`):** Backend Maven (`.\mvnw.cmd clean test "-Dapi.version=1.44"`): **40 bộ · 247/247 PASS · 0 FAIL · 0 ERROR · 0 SKIP** (đối chiếu đủ 40 tệp Surefire XML, gồm [Group4ValidationApiTest.java](../backend/src/test/java/com/groupsync/modules/admin/Group4ValidationApiTest.java) `4/4` với `Clock` cố định mốc `23:59:59 25/12/2026 VN`, [Group4MySqlConcurrencyTest.java](../backend/src/test/java/com/groupsync/modules/admin/Group4MySqlConcurrencyTest.java) `1/1` trên MySQL 8.4 chạy 5 vòng khóa/mở/đối nghịch USER + 3 vòng hai ADMIN khóa nhau + `utf8mb4` 250 emoji trong `audit_logs`, [GlobalExceptionHandlerTest.java](../backend/src/test/java/com/groupsync/exception/GlobalExceptionHandlerTest.java) `6/6`, cùng toàn bộ hồi quy Nhóm 1–3 và Admin); `mvnw package -DskipTests`: **`BUILD SUCCESS`**. Frontend: `typecheck` PASS, `lint` PASS (`0` lỗi, `0` cảnh báo), Vitest **12 tệp · 82/82 PASS · 0 FAIL · 0 SKIP** (gồm [Group4Validation.test.tsx](../frontend/src/test/Group4Validation.test.tsx) `7/7` phủ `ConfirmDialog`, `apiClient` `415/429/503/Blob`, `SharedCalendarPage` timezone lạ), `build` prod (`PROD_MSW_CHECK files=0 refs=0`) & `vite build --mode staging` PASS, MSW smoke (`smoke.spec.ts` Desktop) **7/7 PASS**. Playwright API thật local (stack cách ly MySQL 8.4 + Redis 7.4 + Mailpit + Spring Boot JAR 0 VNĐ + Vite `VITE_API_MODE=real`, đã thu dọn sạch): Nhóm 4 **17/17 PASS** (`notifications-real` 3/3 gồm đo 2-tab `TabA→TabB=29784ms`, `TabB→TabA=52ms`, `calendar-share-real` 3/3, `admin-users-real` 3/3, `admin-operations-real` 3/3, `admin-monitoring-real` 3/3, `admin-rbac-real` 1/1, `admin-responsive-real` 1/1 phủ 54 tổ hợp Admin × Light/Dark) và hồi quy tầng dùng chung Desktop **18/18 PASS** (`auth-rate-limit`, `password-reset` qua Mailpit, `calendar-conflicts`, `calendar-recurrence`, `groups`, `group-availability`, `polls`, `recommendations`, `itineraries`, `budget`) — tổng **35/35 PASS · 0 FAIL · 0 SKIP** (`ai_usage_logs`: `MOCK=17`, `GEMINI=0`).
- **Giới hạn:** Nhắc lịch Web Push cho chuỗi lặp thuộc `T101` (`F36`), bài test tổng hợp `T76`, kiểm thử trên thiết bị vật lý thật và môi trường staging/HTTPS (`T39`, `T59`, `T60`, `T103`, `T104`) nằm ngoài lượt này; giữ nguyên mức **L7** và mốc tiến độ **52/96 (54,17%)** theo quy định dự án.
