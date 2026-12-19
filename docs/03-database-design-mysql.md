# 03. Thiết kế Cơ sở Dữ liệu MySQL 8.4 (Đầy đủ Phạm vi MVP)

> **Hệ quản trị CSDL:** MySQL 8.4 LTS (`InnoDB`, `utf8mb4`, `utf8mb4_unicode_ci`)  
> **Migration Tool:** Flyway (`backend/src/main/resources/db/migration/`)  
> **Phạm vi dữ liệu.** V1–V5 là căn cứ triển khai F01–F20 và F34. Có bảng chưa đủ kết luận đã có API. F35 và F36 bắt buộc nhưng chưa có lược đồ riêng đã duyệt.
>
> T93 cần chốt quyền sở hữu địa điểm, phương tiện, ETA nhập tay, nguồn, dự phòng và liên kết sự kiện. T99–T102 cần chốt đăng ký theo người và thiết bị, thu hồi, vòng đời khóa, tùy chọn và chống gửi trùng theo lần nhắc và kênh. Không ghi endpoint push, token hay tọa độ riêng vào log. Chỉ thêm migration mới sau khi duyệt. Giữ UTC, MySQL 8.4, utf8mb4_unicode_ci và BIGINT cho VND.

---

## 1. Quy tắc thiết kế chuẩn (Database Standards)

1. **Quy tắc đặt tên:**
   - Bảng: `snake_case`, số nhiều (`users`, `group_members`, `itinerary_items`, `audit_logs`).
   - Cột: `snake_case`, rõ nghĩa (`created_at`, `start_time_utc`, `is_locked`).
   - Primary Key: `BIGINT UNSIGNED AUTO_INCREMENT` (gọn, tối ưu clustered index InnoDB) hoặc `CHAR(36)` UUID nếu cần lộ ra URL — **đề xuất dùng `BIGINT UNSIGNED` làm PK nội bộ + `public_id` / `token_hash` ở bảng cần chia sẻ công khai**.
   - Foreign Key: `fk_<table_name>_<ref_table>` ; Unique: `uk_<table_name>_<cols>` ; Index: `idx_<table_name>_<cols>`.
2. **Thời gian & Múi giờ (UTC-First):**
   - Toàn bộ cột thời gian trong MySQL lưu theo **UTC** bằng kiểu `DATETIME(3)` (hoặc `TIMESTAMP` cho audit).
   - Mỗi `users` có cột `timezone` chuẩn IANA (mặc định `'Asia/Ho_Chi_Minh'`), và `events` có `timezone` gốc khi tạo để hiển thị và sinh lịch lặp chính xác.
3. **Tiền tệ & Ngân sách (`F13`):**
   - Với đơn vị mặc định **VND** (không có phần thập phân lẻ), lưu bằng `BIGINT NOT NULL DEFAULT 0` (đơn vị đồng) để **triệt tiêu hoàn toàn sai số dấu phẩy động** khi cộng tổng và chia đầu người (làm tròn rõ ràng ở service: chia nguyên + phần dư hiển thị minh bạch). Kèm cột `currency CHAR(3) NOT NULL DEFAULT 'VND'` để dễ mở rộng đa tiền tệ sau MVP.
4. **Dữ liệu lưu trữ vs Dữ liệu tính toán động:**
   - **Lưu trữ lâu dài:** Sự kiện, quy tắc lặp, nhóm, thành viên, lời mời, khung giờ rảnh, poll/vote, lịch trình, ngân sách, checklist, RSVP, thông báo, nhật ký AI usage (chỉ metadata), audit log, phản hồi pilot.
   - **Tính toán động (KHÔNG tạo bảng thừa):** Thống kê thời gian (`F17` — tính bằng SQL aggregation trên `events` và `checklist_items`), tổng tiền & chi phí đầu người (`F13` — tính động từ `budget_items` hoặc cache trong response), khung giờ chung & heatmap (`F05` — tính động bằng BitSet/Interval từ `availability_slots` + `events`), dashboard KPIs của Admin (`F34` — SQL count/group by).
5. **Chính sách Soft Delete & Audit:**
   - Không bật soft delete tràn lan gây phức tạp Unique Constraint.
   - Chỉ quản lý vòng đời qua cột `status` (`ACTIVE`, `LOCKED`, `ARCHIVED`, `CANCELLED`, `REVOKED`) và `deleted_at` duy nhất ở bảng `groups` (nếu cần giữ metadata cho Audit Log sau khi giải tán).
   - Bảng `audit_logs` là **append-only (bất biến)** — không có API sửa/xóa.
6. **Bảo mật mật khẩu & Token:**
   - `users.password_hash`: lưu BCrypt (strength 10–12).
   - `refresh_tokens.token_hash`, `password_reset_tokens.token_hash`, `group_invites.token_hash`, `calendar_shares.token_hash`: **chỉ lưu SHA-256 hash**, không bao giờ lưu plaintext token trong DB.
7. **Quyền riêng tư cho Admin (`T80`, `T85`, `T87`):**
   - `ai_usage_logs` **không lưu nội dung prompt/response nhạy cảm của user**, chỉ lưu metadata (`endpoint_type`, `provider`, `model_name`, `status`, `latency_ms`, `tokens_estimated`, `error_code`).
   - API Admin quản lý nhóm chỉ truy vấn `groups` + đếm số thành viên từ `group_members`, tuyệt đối không join `events` hay nội dung riêng tư.

---

## 2. Sơ đồ quan hệ thực thể sơ bộ (ERD)

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has"
    users ||--o{ password_reset_tokens : "requests"
    users ||--o{ events : "owns"
    users ||--o{ recurrence_rules : "defines"
    users ||--o{ calendar_shares : "shares"
    users ||--o{ groups : "creates (owner)"
    users ||--o{ group_members : "joins"
    users ||--o{ notifications : "receives"
    users ||--o{ ai_usage_logs : "triggers"
    users ||--o{ audit_logs : "performs (actor)"
    users ||--o{ pilot_feedbacks : "submits"

    recurrence_rules ||--o{ events : "generates"
    events ||--o{ event_reminders : "schedules"

    groups ||--o{ group_members : "contains"
    groups ||--o{ group_invites : "issues"
    groups ||--o{ availability_slots : "collects"
    groups ||--o{ polls : "hosts"
    groups ||--o{ itineraries : "plans"

    polls ||--o{ poll_options : "offers"
    polls ||--o{ poll_votes : "receives"
    poll_options ||--o{ poll_votes : "voted_for"

    itineraries ||--o{ itinerary_items : "contains"
    itineraries ||--|| budget_plans : "has"
    budget_plans ||--o{ budget_items : "details"
    itineraries ||--o{ checklist_items : "tracks"
    itineraries ||--o{ activity_rsvps : "confirms"
```

---

## 3. Danh sách đầy đủ 22 Bảng & Data Dictionary chi tiết

### Nhóm A: Core Auth & User (`F02`, `F34`)

#### 1. `users`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID người dùng |
| `email` | `VARCHAR(255)` | `NOT NULL, UNIQUE (uk_users_email)` | Email đăng nhập (lowercase) |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Mật khẩu băm BCrypt |
| `full_name` | `VARCHAR(120)` | `NOT NULL` | Họ tên hiển thị |
| `avatar_url` | `VARCHAR(500)` | `NULL` | Link ảnh đại diện (tùy chọn) |
| `role` | `ENUM('USER','ADMIN')` | `NOT NULL DEFAULT 'USER'` | Vai trò hệ thống (không tự đăng ký ADMIN) |
| `status` | `ENUM('ACTIVE','LOCKED')` | `NOT NULL DEFAULT 'ACTIVE'` | Trạng thái tài khoản |
| `lock_reason` | `VARCHAR(500)` | `NULL` | Lý do khóa (bắt buộc khi Admin khóa) |
| `locked_at` | `DATETIME(3)` | `NULL` | Thời điểm khóa |
| `timezone` | `VARCHAR(64)` | `NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'` | Múi giờ IANA |
| `theme_preference` | `ENUM('LIGHT','DARK','SYSTEM')` | `NOT NULL DEFAULT 'SYSTEM'` | Giao diện ưa thích |
| `created_at` / `updated_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tạo / cập nhật (UTC) |
- **Indexes:** `uk_users_email(email)`, `idx_users_role_status(role, status)`, `idx_users_created_at(created_at)`.

#### 2. `refresh_tokens`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID phiên |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | Chủ phiên |
| `token_hash` | `CHAR(64)` | `NOT NULL, UNIQUE` | SHA-256 của Refresh Token |
| `expires_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm hết hạn |
| `revoked_at` | `DATETIME(3)` | `NULL` | Thời điểm thu hồi (logout / Admin khóa user) |
| `user_agent` | `VARCHAR(255)` | `NULL` | Thông tin thiết bị |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm cấp |
- **Indexes:** `uk_refresh_tokens_hash(token_hash)`, `idx_refresh_tokens_user_active(user_id, revoked_at, expires_at)`.

#### 3. `password_reset_tokens`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID token |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | Người yêu cầu |
| `token_hash` | `CHAR(64)` | `NOT NULL, UNIQUE` | SHA-256 token một lần |
| `expires_at` | `DATETIME(3)` | `NOT NULL` | Hết hạn (15–30 phút) |
| `used_at` | `DATETIME(3)` | `NULL` | Thời điểm đã sử dụng (chặn dùng lại) |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tạo |
- **Indexes:** `uk_pwd_reset_hash(token_hash)`, `idx_pwd_reset_user(user_id, created_at)`.

---

### Nhóm B: Personal Timeline, Recurring & Calendar Sharing (`F03`, `F07`, `F08`, `F15`)

#### 4. `recurrence_rules`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID quy tắc lặp |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | Chủ sở hữu |
| `frequency` | `ENUM('DAILY','WEEKLY')` | `NOT NULL` | Tần suất lặp (phạm vi MVP) |
| `interval_value` | `SMALLINT UNSIGNED` | `NOT NULL DEFAULT 1` | Bước lặp (mỗi 1 ngày / 2 tuần...) |
| `days_of_week` | `VARCHAR(32)` | `NULL` | VD: `'MON,WED,FRI'` (khi `WEEKLY`) |
| `max_occurrences` | `SMALLINT UNSIGNED` | `NULL` | Giới hạn số lần sinh (trần cứng 52) |
| `until_date_utc` | `DATETIME(3)` | `NULL` | Ngày kết thúc sinh lịch (trần cứng 90 ngày) |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tạo |

#### 5. `events`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID sự kiện |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | Chủ sở hữu sự kiện |
| `group_id` | `BIGINT UNSIGNED` | `NULL, FK -> groups.id (SET NULL)` | Liên kết nhóm (nếu đồng bộ từ poll/nhóm) |
| `source_poll_id` | `BIGINT UNSIGNED` | `NULL, FK -> polls.id (SET NULL)` | Nguồn poll chốt (đảm bảo idempotent sync!) |
| `recurrence_rule_id` | `BIGINT UNSIGNED` | `NULL, FK -> recurrence_rules.id (SET NULL)` | Chuỗi lịch lặp |
| `title` | `VARCHAR(200)` | `NOT NULL` | Tiêu đề sự kiện |
| `description` | `TEXT` | `NULL` | Mô tả chi tiết |
| `location` | `VARCHAR(255)` | `NULL` | Địa điểm |
| `category` | `ENUM('WORK','STUDY','PERSONAL','GROUP','HEALTH','OTHER')` | `NOT NULL DEFAULT 'PERSONAL'` | Danh mục phục vụ `Time Analytics` (`F17`) |
| `start_time_utc` | `DATETIME(3)` | `NOT NULL` | Thời gian bắt đầu (UTC) |
| `end_time_utc` | `DATETIME(3)` | `NOT NULL` | Thời gian kết thúc (UTC, ràng buộc `> start_time_utc`) |
| `timezone` | `VARCHAR(64)` | `NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'` | Múi giờ hiển thị |
| `is_all_day` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Sự kiện cả ngày |
| `status` | `ENUM('SCHEDULED','COMPLETED','CANCELLED')` | `NOT NULL DEFAULT 'SCHEDULED'` | Phục vụ tỷ lệ hoàn thành (`F17`) |
| `reminder_minutes` | `SMALLINT UNSIGNED` | `NULL` | Nhắc trước X phút (VD: 15, 30, 60) |
| `created_at` / `updated_at` | `DATETIME(3)` | `NOT NULL` | Audit timestamps |
- **Unique & Indexes:**
  - `uk_events_user_source_poll(user_id, source_poll_id)` — **đảm bảo chốt poll retry không bao giờ tạo trùng sự kiện cá nhân (`T71`)**.
  - `idx_events_user_time(user_id, start_time_utc, end_time_utc)` — tối ưu truy vấn khoảng ngày, phát hiện xung đột (`F07`) và thống kê (`F17`).
  - `idx_events_group(group_id)`.

#### 6. `calendar_shares`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID cấu hình chia sẻ |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | Chủ lịch |
| `token_hash` | `CHAR(64)` | `NOT NULL, UNIQUE` | SHA-256 của share token |
| `permission` | `ENUM('FREE_BUSY','READ_DETAILS')` | `NOT NULL DEFAULT 'FREE_BUSY'` | Quyền xem (mặc định chỉ rảnh/bận để chống lộ dữ liệu `R02`) |
| `expires_at` | `DATETIME(3)` | `NULL` | Thời hạn link (tùy chọn) |
| `revoked_at` | `DATETIME(3)` | `NULL` | Thời điểm thu hồi |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tạo |
- **Indexes:** `uk_cal_shares_hash(token_hash)`, `idx_cal_shares_user(user_id, revoked_at)`.

---

### Nhóm C: Group Scheduling, Availability & Polling (`F04`, `F05`, `F06`)

#### 7. `groups`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID nhóm |
| `name` | `VARCHAR(150)` | `NOT NULL` | Tên nhóm |
| `description` | `VARCHAR(500)` | `NULL` | Mô tả ngắn |
| `owner_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id` | Người tạo/quản lý nhóm |
| `status` | `ENUM('ACTIVE','ARCHIVED')` | `NOT NULL DEFAULT 'ACTIVE'` | Trạng thái nhóm |
| `deleted_at` | `DATETIME(3)` | `NULL` | Soft delete giữ metadata cho audit |
| `created_at` / `updated_at` | `DATETIME(3)` | `NOT NULL` | Timestamps |
- **Indexes:** `idx_groups_owner(owner_id)`, `idx_groups_status_created(status, created_at)`.

#### 8. `group_members`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID bản ghi |
| `group_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> groups.id (CASCADE)` | ID nhóm |
| `user_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id (CASCADE)` | ID thành viên |
| `role` | `ENUM('OWNER','MEMBER')` | `NOT NULL DEFAULT 'MEMBER'` | Vai trò trong nhóm |
| `joined_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tham gia |
- **Unique & Indexes:** `uk_group_members_group_user(group_id, user_id)`, `idx_group_members_user(user_id)`.

#### 9. `group_invites`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID lời mời |
| `group_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> groups.id (CASCADE)` | Nhóm được mời |
| `created_by` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id` | Người tạo link |
| `invite_type` | `ENUM('MEMBER_JOIN','GUEST_ACCESS')` | `NOT NULL DEFAULT 'GUEST_ACCESS'` | Mời thành viên hay quyền khách tạm |
| `token_hash` | `CHAR(64)` | `NOT NULL, UNIQUE` | SHA-256 token mời |
| `expires_at` | `DATETIME(3)` | `NOT NULL` | Bắt buộc có hạn sử dụng (`F04`, `R02`) |
| `revoked_at` | `DATETIME(3)` | `NULL` | Thời điểm thu hồi |
| `max_uses` | `INT UNSIGNED` | `NULL` | Giới hạn số lượt (tùy chọn) |
| `used_count` | `INT UNSIGNED` | `NOT NULL DEFAULT 0` | Số lượt đã dùng |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm tạo |
- **Indexes:** `uk_group_invites_hash(token_hash)`, `idx_group_invites_group(group_id, revoked_at, expires_at)`.

#### 10. `availability_slots`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID khung rảnh |
| `group_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> groups.id (CASCADE)` | Nhóm áp dụng |
| `user_id` | `BIGINT UNSIGNED` | `NULL, FK -> users.id (CASCADE)` | Thành viên đã đăng nhập |
| `guest_invite_id` | `BIGINT UNSIGNED` | `NULL, FK -> group_invites.id (CASCADE)` | Token khách (nếu là khách) |
| `guest_name` | `VARCHAR(100)` | `NULL` | Tên hiển thị của khách |
| `start_time_utc` | `DATETIME(3)` | `NOT NULL` | Bắt đầu khung rảnh (UTC) |
| `end_time_utc` | `DATETIME(3)` | `NOT NULL` | Kết thúc khung rảnh (UTC) |
| `created_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm nhập |
- **Indexes:** `idx_avail_group_time(group_id, start_time_utc, end_time_utc)`, `idx_avail_group_user(group_id, user_id)`.
- **Business constraint:** Phải có đúng 1 trong 2: `user_id IS NOT NULL` hoặc `guest_invite_id IS NOT NULL`.

#### 11. `polls`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID phiên bình chọn |
| `group_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> groups.id (CASCADE)` | Nhóm sở hữu |
| `created_by` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id` | Người tạo poll |
| `title` | `VARCHAR(200)` | `NOT NULL` | Tiêu đề sự kiện cần bình chọn |
| `description` | `TEXT` | `NULL` | Mô tả |
| `status` | `ENUM('OPEN','FINALIZED','CANCELLED')` | `NOT NULL DEFAULT 'OPEN'` | Vòng đời sự kiện (`T71`) |
| `winning_option_id` | `BIGINT UNSIGNED` | `NULL` | Khung giờ được chốt |
| `closes_at` | `DATETIME(3)` | `NULL` | Hạn đóng vote |
| `version` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` | Optimistic lock chống race condition khi chốt |
| `created_at` / `updated_at` | `DATETIME(3)` | `NOT NULL` | Timestamps |
- **Indexes:** `idx_polls_group_status(group_id, status)`.

#### 12. `poll_options`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID lựa chọn |
| `poll_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> polls.id (CASCADE)` | Thuộc poll |
| `start_time_utc` | `DATETIME(3)` | `NOT NULL` | Bắt đầu khung giờ đề xuất |
| `end_time_utc` | `DATETIME(3)` | `NOT NULL` | Kết thúc khung giờ đề xuất |
| `location_hint` | `VARCHAR(255)` | `NULL` | Gợi ý địa điểm |
- **Indexes:** `idx_poll_options_poll(poll_id)`.

#### 13. `poll_votes`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID lá phiếu |
| `poll_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> polls.id (CASCADE)` | Poll được vote |
| `option_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> poll_options.id (CASCADE)` | Khung giờ chọn |
| `voter_key` | `VARCHAR(100)` | `NOT NULL` | Khóa duy nhất người vote (`'U:' + user_id` hoặc `'G:' + invite_id + ':' + guest_hash`) |
| `user_id` | `BIGINT UNSIGNED` | `NULL, FK -> users.id (SET NULL)` | Nếu là user |
| `guest_name` | `VARCHAR(100)` | `NULL` | Nếu là khách |
| `voted_at` | `DATETIME(3)` | `NOT NULL` | Thời điểm vote / đổi vote |
- **Unique & Indexes:** `uk_poll_votes_poll_option_voter(poll_id, option_id, voter_key)` (nếu cho chọn nhiều khung giờ) hoặc `uk_poll_votes_poll_voter(poll_id, voter_key)` (nếu mỗi người 1 lựa chọn — cần chốt ở mục Quyết định). Chống vote trùng ở mức DB (`R03`, `T24`, `T27`).

---

### Nhóm D: Smart Planning, Itinerary, Budget & Activity (`F11`, `F12`, `F13`, `F16`)

#### 14. `itineraries`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID lịch trình |
| `group_id` | `BIGINT UNSIGNED` | `NULL, FK -> groups.id (SET NULL)` | Lịch trình nhóm (hoặc cá nhân nếu NULL) |
| `owner_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> users.id` | Người tạo |
| `title` | `VARCHAR(200)` | `NOT NULL` | Tên kế hoạch |
| `destination` | `VARCHAR(200)` | `NULL` | Khu vực/địa điểm |
| `plan_date` | `DATE` | `NOT NULL` | Ngày thực hiện |
| `status` | `ENUM('DRAFT','CONFIRMED','COMPLETED','CANCELLED')` | `NOT NULL DEFAULT 'DRAFT'` | Trạng thái |
| `ai_generated` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Đánh dấu có dùng AI |
| `prompt_version` | `VARCHAR(32)` | `NULL` | Phiên bản prompt (`T30`) |
| `created_at` / `updated_at` | `DATETIME(3)` | `NOT NULL` | Timestamps |
- **Indexes:** `idx_itineraries_owner(owner_id, plan_date)`, `idx_itineraries_group(group_id)`.

#### 15. `itinerary_items`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `PK, AUTO_INCREMENT` | ID hoạt động |
| `itinerary_id` | `BIGINT UNSIGNED` | `NOT NULL, FK -> itineraries.id (CASCADE)` | Thuộc lịch trình |
| `sort_order` | `SMALLINT UNSIGNED` | `NOT NULL` | Thứ tự trên timeline |
| `title` | `VARCHAR(200)` | `NOT NULL` | Tên hoạt động |
| `place_name` | `VARCHAR(200)` | `NULL` | Tên địa điểm |
| `address` | `VARCHAR(300)` | `NULL` | Địa chỉ |
| `latitude` / `longitude` | `DECIMAL(10,7)` | `NULL` | Tọa độ (phục vụ khoảng cách & thời tiết) |
| `start_time_utc` | `DATETIME(3)` | `NOT NULL` | Bắt đầu |
| `end_time_utc` | `DATETIME(3)` | `NOT NULL` | Kết thúc |
| `estimated_cost` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` | Chi phí ước tính (VND) |
| `cost_is_estimated` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Gắn nhãn "ước tính" (`R05`) |
| `data_source` | `VARCHAR(100)` | `NULL` | Nguồn dữ liệu (VD: `OpenStreetMap`, `User`, `AI_Estimated`) |
| `is_locked` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Khóa hoạt động khi tái tạo phần chưa khóa (`F12`) |
| `notes` | `TEXT` | `NULL` | Ghi chú |
- **Indexes:** `idx_itin_items_itin_order(itinerary_id, sort_order)`.

#### 16. `budget_plans` & 17. `budget_items`
- **`budget_plans`**: `id (PK)`, `itinerary_id (UNIQUE, FK -> itineraries.id CASCADE)`, `currency CHAR(3) DEFAULT 'VND'`, `budget_limit BIGINT UNSIGNED NOT NULL DEFAULT 0`, `participant_count SMALLINT UNSIGNED NOT NULL DEFAULT 1`, `updated_at DATETIME(3)`.
- **`budget_items`**: `id (PK)`, `budget_plan_id (FK -> budget_plans.id CASCADE)`, `itinerary_item_id (NULL, FK -> itinerary_items.id SET NULL)`, `title VARCHAR(200) NOT NULL`, `category ENUM('FOOD','TRANSPORT','TICKET','ACCOMMODATION','OTHER') NOT NULL`, `estimated_amount BIGINT UNSIGNED NOT NULL DEFAULT 0`, `actual_amount BIGINT UNSIGNED NULL`, `is_estimated BOOLEAN NOT NULL DEFAULT TRUE`, `created_at DATETIME(3)`.
- **Indexes:** `idx_budget_items_plan(budget_plan_id)`.

#### 18. `checklist_items` & 19. `activity_rsvps` (`F16`)
- **`checklist_items`**: `id (PK)`, `itinerary_id (FK -> itineraries.id CASCADE)`, `title VARCHAR(255) NOT NULL`, `assignee_user_id (NULL, FK -> users.id SET NULL)`, `is_done BOOLEAN NOT NULL DEFAULT FALSE`, `due_at_utc DATETIME(3) NULL`, `created_by BIGINT UNSIGNED NOT NULL`, `created_at / updated_at DATETIME(3)`.
  - Index: `idx_checklist_itin(itinerary_id, is_done)`, `idx_checklist_assignee(assignee_user_id)`.
- **`activity_rsvps`**: `id (PK)`, `itinerary_id (FK -> itineraries.id CASCADE)`, `user_id (FK -> users.id CASCADE)`, `response ENUM('GOING','MAYBE','DECLINED','PENDING') NOT NULL DEFAULT 'PENDING'`, `note VARCHAR(255) NULL`, `responded_at DATETIME(3) NOT NULL`.
  - Unique: `uk_rsvp_itin_user(itinerary_id, user_id)`.

---

### Nhóm E: Notification Center (`F14`)

#### 20. `notifications` & 21. `event_reminders`
- **`notifications`**: `id (PK)`, `user_id (FK -> users.id CASCADE)`, `type ENUM('EVENT_REMINDER','GROUP_INVITE','POLL_FINALIZED','CHECKLIST_ASSIGNED','SYSTEM') NOT NULL`, `title VARCHAR(200) NOT NULL`, `body VARCHAR(500) NOT NULL`, `reference_type VARCHAR(50) NULL`, `reference_id BIGINT UNSIGNED NULL`, `is_read BOOLEAN NOT NULL DEFAULT FALSE`, `idempotency_key VARCHAR(120) NULL UNIQUE`, `created_at DATETIME(3) NOT NULL`.
  - Indexes: `uk_notif_idempotency(idempotency_key)` (**chống gửi trùng nhắc lịch `F14`, `T45`**), `idx_notif_user_read(user_id, is_read, created_at)`.
- **`event_reminders`**: `id (PK)`, `event_id (FK -> events.id CASCADE)`, `user_id (FK -> users.id CASCADE)`, `remind_at_utc DATETIME(3) NOT NULL`, `status ENUM('PENDING','SENT','CANCELLED') NOT NULL DEFAULT 'PENDING'`, `sent_at_utc DATETIME(3) NULL`.
  - Unique: `uk_reminder_event_user_time(event_id, user_id, remind_at_utc)`; Index: `idx_reminder_pending(status, remind_at_utc)`.

---

### Nhóm F: AI Quota/Usage, Admin Audit & Pilot Feedback (`F09`, `F34`, `T61`)

#### 22. `ai_usage_logs`, `audit_logs`, `pilot_feedbacks` *(3 bảng vận hành — tổng cộng 24 bảng vật lý gọn gàng)*
- **`ai_usage_logs`** (`F09`, `T30`, `T87`): `id (PK)`, `user_id (NULL, FK -> users.id SET NULL)`, `feature_type ENUM('RECOMMENDATION','ITINERARY_GENERATE','ITINERARY_REGENERATE') NOT NULL`, `provider ENUM('GEMINI','MOCK','FALLBACK') NOT NULL`, `model_name VARCHAR(64) NOT NULL`, `prompt_version VARCHAR(32) NOT NULL`, `http_status SMALLINT UNSIGNED NOT NULL`, `latency_ms INT UNSIGNED NOT NULL`, `estimated_tokens INT UNSIGNED DEFAULT 0`, `error_code VARCHAR(64) NULL`, `created_at DATETIME(3) NOT NULL`. *(Tuyệt đối không lưu nội dung prompt/PII)*.
  - Indexes: `idx_ai_usage_user_date(user_id, created_at)`, `idx_ai_usage_created_status(created_at, http_status)`.
- **`audit_logs`** (`F34`, `T80`, `T85`): `id (PK)`, `actor_user_id (NOT NULL, FK -> users.id)`, `action VARCHAR(80) NOT NULL` (VD: `USER_LOCKED`, `USER_UNLOCKED`, `SESSION_REVOKED`, `FEEDBACK_STATUS_UPDATED`), `target_type VARCHAR(50) NOT NULL`, `target_id BIGINT UNSIGNED NOT NULL`, `reason VARCHAR(500) NULL`, `metadata_json JSON NULL`, `ip_address VARCHAR(45) NULL`, `created_at DATETIME(3) NOT NULL`.
  - Indexes: `idx_audit_actor_time(actor_user_id, created_at)`, `idx_audit_target(target_type, target_id)`, `idx_audit_created(created_at)`.
- **`pilot_feedbacks`** (`F34`, `T87`, `T61`): `id (PK)`, `user_id (NULL, FK -> users.id SET NULL)`, `category ENUM('BUG','UX','FEATURE','PERFORMANCE','OTHER') NOT NULL`, `rating TINYINT UNSIGNED NULL` (1–5), `message TEXT NOT NULL`, `page_path VARCHAR(200) NULL`, `status ENUM('NEW','IN_REVIEW','RESOLVED','DISMISSED') NOT NULL DEFAULT 'NEW'`, `admin_note VARCHAR(500) NULL`, `created_at / updated_at DATETIME(3) NOT NULL`.
  - Indexes: `idx_feedback_status_created(status, created_at)`.

> **Lưu ý về Cache địa điểm (`T32`) & Thời tiết (`T53`):** Lưu trực tiếp trong **Redis** với TTL rõ ràng (Places: 24h, Weather: 30–60 phút) để tránh làm phình MySQL với dữ liệu tạm thời.

---

## 4. Chiến lược Transaction, Concurrency, Migration & Seed Data

1. **Transaction & Concurrency:**
   - **Bình chọn (`T24`, `T27`):** Dùng `@Transactional` + `UNIQUE KEY` trên `poll_votes` + bắt `DataIntegrityViolationException` trả lỗi nghiệp vụ `409 Conflict` hoặc cập nhật upsert an toàn.
   - **Chốt Poll (`T71`):** Dùng Optimistic Locking (`polls.version`) hoặc `SELECT ... FOR UPDATE` trên bản ghi `polls` để chặn trường hợp 2 request chốt đồng thời hoặc có người vote ngay lúc Owner đang chốt. Đồng bộ lịch cá nhân dùng `uk_events_user_source_poll` để đảm bảo idempotent.
   - **Nhắc lịch (`T45`):** Scheduled job khóa bản ghi `event_reminders` theo batch + ghi `notifications` với `idempotency_key` duy nhất.
2. **Flyway Migration Strategy:**
   - `V1__init_auth_and_users.sql`: `users`, `refresh_tokens`, `password_reset_tokens`.
   - `V2__init_calendar_and_sharing.sql`: `recurrence_rules`, `events`, `calendar_shares`.
   - `V3__init_groups_and_polls.sql`: `groups`, `group_members`, `group_invites`, `availability_slots`, `polls`, `poll_options`, `poll_votes`.
   - `V4__init_itineraries_budget_activity.sql`: `itineraries`, `itinerary_items`, `budget_plans`, `budget_items`, `checklist_items`, `activity_rsvps`.
   - `V5__init_notifications_ai_admin.sql`: `notifications`, `event_reminders`, `ai_usage_logs`, `audit_logs`, `pilot_feedbacks`.
   - **Quy tắc bất biến:** Không bao giờ sửa file migration đã áp dụng trên staging/prod; mọi thay đổi schema tạo file `V6__...` mới.
3. **Seed Data Strategy:**
   - **Admin Seed an toàn (`T82`):** Tạo 1 tài khoản `ROLE_ADMIN` đầu tiên qua `CommandLineRunner` đọc `APP_ADMIN_EMAIL` & `APP_ADMIN_PASSWORD` từ biến môi trường (chỉ chạy nếu chưa tồn tại, tuyệt đối không hardcode mật khẩu trong SQL hay Git).
   - **Dev/Demo Seed:** Script riêng chỉ chạy ở profile `dev` tạo 3 user mẫu, 2 nhóm, sự kiện mẫu, 1 poll, 1 itinerary có ngân sách & checklist để test UI/API nhanh.
4. **Database Testing:**
   - Chạy **Testcontainers MySQL 8.4** trong CI & local: kiểm tra Flyway migrate sạch từ rỗng, kiểm tra các ràng buộc `UNIQUE`, `FK CASCADE/SET NULL`, test concurrency đa luồng trên `poll_votes` và kiểm tra `EXPLAIN` các truy vấn nóng (`events` range query, `audit_logs` pagination).

---

## 5. Đối chiếu Module / Task ID → Bảng MySQL

| Module | Task ID liên quan | Bảng MySQL sử dụng |
|---|---|---|
| Core Platform / Auth (`F02`) | `T10`, `T11`, `T17`, `T67`, `T70` | `users`, `refresh_tokens`, `password_reset_tokens` |
| Personal Timeline (`F03`) | `T13`, `T16` | `events` |
| Recurring Scheduling (`F15`) | `T47`, `T76` | `recurrence_rules`, `events` |
| Calendar Sharing (`F08`) | `T28` | `calendar_shares`, `events` |
| Group Scheduling (`F04`, `F05`, `F06`) | `T19`, `T21`, `T24`, `T27`, `T71` | `groups`, `group_members`, `group_invites`, `availability_slots`, `polls`, `poll_options`, `poll_votes`, `events` |
| Conflict Detection (`F07`) | `T26` | `events`, `availability_slots` |
| Smart Recommendation & AI (`F09`, `F10`) | `T30`, `T31`, `T32`, `T74` | `ai_usage_logs` (+ Redis cache địa điểm & quota) |
| Smart Planning & Itinerary (`F11`, `F12`) | `T35`, `T36`, `T38`, `T40`, `T77` | `itineraries`, `itinerary_items`, `ai_usage_logs` |
| Smart Budget Planner (`F13`) | `T42`, `T44` | `budget_plans`, `budget_items`, `itinerary_items` |
| Activity Management (`F16`) | `T49`, `T76` | `checklist_items`, `activity_rsvps` |
| Notification Center (`F14`) | `T45`, `T76` | `notifications`, `event_reminders` |
| Time Analytics (`F17`) | `T51`, `T77` | `events`, `checklist_items`, `groups` (SQL aggregation) |
| Context-aware Planning (`F18`) | `T53`, `T77` | Redis cache thời tiết (không cần bảng MySQL riêng) |
| Admin Portal (`F34`) | `T80`, `T82`, `T83`, `T85`, `T87`, `T89` | `users`, `refresh_tokens`, `groups`, `group_members`, `ai_usage_logs`, `audit_logs`, `pilot_feedbacks` |
