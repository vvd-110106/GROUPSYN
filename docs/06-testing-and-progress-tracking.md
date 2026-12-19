# 06. Chiến lược Kiểm thử & Quản lý Tiến độ theo Task ID

> **Nguyên tắc vàng:**  
> 1. **Tuyệt đối không** đánh dấu một task là "Hoàn thành" chỉ vì đã có giao diện UI hoặc dữ liệu giả (Mock API).  
> 2. Cập nhật [kế hoạch chính thức](../GROUPSYNC_Master_Production_Ready.xlsx) theo từng mã. Giữ nguyên [Excel gốc](../GROUPSYNC_Final_Admin_Travel_PWA.xlsx) và bằng chứng lịch sử ở mục 5–6.

**Tiến độ ngày 19/12/2026 đạt 44/96 mã L7 (45,83%), còn 52 mã.** Trong 110 mã duy nhất có 14 mã tuần 0 không tính tiến độ. Đối chiếu 44 mã hoàn thành ngoài tuần 0 trong `Task theo tuần` với 44 mã `Đủ L7` ở `Đối chiếu`. Trong 52 mã còn lại có 23 đang làm, 7 bị chặn và 22 chưa bắt đầu, gồm 11 mã T105–T115 đã duyệt.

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
