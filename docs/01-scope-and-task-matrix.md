# 01. Phân tích Phạm vi Chức năng & Bảng đối chiếu Task ID

> **Kế hoạch chính thức từ 19/12/2026** dùng [GROUPSYNC_Master_Production_Ready.xlsx](../GROUPSYNC_Master_Production_Ready.xlsx). Mục 4 giữ 99 mã gốc, mục 7 bổ sung T105–T115. Có 110 mã duy nhất, gồm 14 mã tuần 0 và 96 mã tính tiến độ.
> **52/96 mã đủ bằng chứng L7 (54,17%)**, còn 44 mã (T85–T90 và T47–T48 đạt L7, T74 giữ trạng thái đang làm). Giữ [bản gốc](../GROUPSYNC_Final_Admin_Travel_PWA.xlsx) và mốc lịch sử **46/85** để đối chiếu. Xem [quy tắc nghiệm thu](06-testing-and-progress-tracking.md). F21–F33 vẫn để sau.
> **Ràng buộc chi phí bắt buộc (0 VNĐ):** Toàn bộ vòng đời GROUPSYNC (AI/Gemini, bản đồ, di chuyển, thời tiết, email/OTP, OAuth, Web Push, DB/Redis, hạ tầng, CI/CD, giám sát, sao lưu) có ngân sách **0 VNĐ**. Chỉ dùng dịch vụ miễn phí hoàn toàn hoặc miễn phí có trần chặn khi hết sau khi xác minh; nghiêm cấm bật billing, thử nghiệm bằng API key thật, làm giả nghiệm thu hoặc tự ý loại bỏ task khỏi kế hoạch khi chưa có phương án miễn phí (xem [AGENTS.md](../AGENTS.md)).

---

## 1. Tổng quan Module & Phân nhóm chức năng MVP

Hệ thống gồm **12 module nghiệp vụ và Admin Portal (F34)** với **23 tính năng bắt buộc**. Tuần 1 tập hợp bằng chứng L7 đến ngày chốt. Các tuần khác thể hiện hạn dự kiến của từng mã trong sheet `Task theo tuần`.

| STT | Module | Tính năng MVP (Feature ID) | Số Task | Giờ ước tính | Tuần ghi trong kế hoạch |
|---|---|---|---|---|---|
| 1 | **Core Platform** | `F01` Thiết kế tổng thể, `F02` Nền tảng & xác thực, `F19` Kiểm thử & hiệu năng, `F20` Deploy & pilot | 36 | 181h | Tuần 0, 1, 2, 3, 4, 5, 7, 8, 10, 11 |
| 2 | **Personal Timeline** | `F03` Lịch cá nhân (CRUD, ngày/tuần/tháng, timezone) | 5 | 23h | Tuần 1, 4 |
| 3 | **Group Scheduling** | `F04` Nhóm & lời mời khách, `F05` Tìm giờ rảnh chung, `F06` Bình chọn nhóm | 11 | 63h | Tuần 1, 4, 5 |
| 4 | **Conflict Detection** | `F07` Phát hiện xung đột & đề xuất khung giờ khác | 1 | 3h | Tuần 1 |
| 5 | **Calendar Sharing** | `F08` Chia sẻ lịch (link có quyền, QR, xuất ICS) | 2 | 6h | Tuần 1 |
| 6 | **Smart Recommendation** | `F09` AI Gateway & Quota, `F10` Đề xuất hoạt động (weighted ranking + nguồn) | 8 | 67h | Tuần 1, 2, 5, 10 |
| 7 | **Smart Planning & Itinerary** | `F11` Lịch trình AI có cấu trúc, `F12` Chỉnh sửa, khóa hoạt động & tái tạo từng phần | 7 | 27h | Tuần 1, 2 |
| 8 | **Smart Budget Planner** | `F13` Ngân sách (tính tổng, chia đầu người, cảnh báo vượt mức) | 3 | 8h | Tuần 1 |
| 9 | **Notification Center** | `F14` Thông báo in-app, nhắc lịch, chống gửi trùng (idempotency) | 3 | 8h | Tuần 1, 6 |
| 10 | **Recurring Scheduling** | `F15` Lịch lặp ngày/tuần có giới hạn khoảng sinh lịch | 2 | 5h | Tuần 3 |
| 11 | **Activity Management** | `F16` Checklist, phân công việc (assignment) và RSVP | 2 | 6h | Tuần 3 |
| 12 | **Time Analytics** | `F17` Thống kê tổng thời gian theo nhóm/danh mục & tỷ lệ hoàn thành | 2 | 4h | Tuần 6 |
| 13 | **Context-aware Planning** | `F18` Ngữ cảnh thời tiết (dự báo, cache, cảnh báo, fallback) | 3 | 6h | Tuần 6 |
| 14 | **Core Platform / Admin** | `F34` Admin Portal (RBAC, quản lý user, metadata nhóm, audit log, AI usage, healthcheck, phản hồi pilot) | 11 | 38h | Tuần 0, 1, 2, 6 |
| 15 | **Context-aware Planning** | `F35` Di chuyển thông minh | 7 | 22h | Tuần 0, 2, 3 |
| 16 | **Notification Center** | `F36` PWA và Web Push cơ bản | 7 | 23h | Tuần 0, 3, 6, 7 |
| | **TỔNG CỘNG** | **23 tính năng bắt buộc** | **110** | **490h** | Tuần 0–11 |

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
1. **Auth & Session Flow:** Đăng ký (BCrypt) → Đăng nhập (Access JWT + Refresh Token rotation) → Truy cập `/app/*` → Refresh tự động khi hết hạn → Logout (thu hồi Refresh Token). Luồng quên mật khẩu gửi OTP qua SMTP, xác minh OTP để cấp quyền đặt lại một lần, đổi mật khẩu và thu hồi phiên cũ.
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

### 3.3. T09 — Design review Tuần 1

Tiêu chí T09 trong `GROUPSYNC_Master_Production_Ready.xlsx`, sheet `Task theo tuần`, ô `Q16`. Các sơ đồ dưới đây mô tả **thiết kế để duyệt**. Mục **Hiện trạng** của từng luồng chỉ ra phần đã có trong code hoặc MSW. Đường dẫn API trong sơ đồ dùng tiền tố `/api/v1`.

#### 3.3.1. Xác thực và vòng đời phiên

**Hiện trạng.** AuthController và AuthService xử lý đăng ký, đăng nhập, refresh, đăng xuất, hồ sơ, mật khẩu và xác minh OTP. `apiClient.ts` phối hợp refresh theo phiên khi gặp 401. `useLogout` đợi máy chủ xác nhận và xóa cache. SMTP bên ngoài cần nghiệm thu riêng.

```mermaid
sequenceDiagram
    actor U as Public / USER / ADMIN
    participant FE as Frontend
    participant API as Auth API và Spring Security
    participant DB as MySQL
    participant Mail as SMTP sandbox

    alt Public đăng ký
        U->>FE: Nhập thông tin đăng ký
        FE->>API: POST /auth/register
        alt Đăng ký thành công
            API->>DB: Tạo USER ACTIVE với hash BCrypt và lưu hash refresh token
            API-->>FE: 201 Created, Access JWT, user và refresh cookie
            FE-->>U: Mở phiên USER và vào dashboard ngay
        else Đăng ký bị từ chối
            API-->>FE: Trả lỗi, giữ màn hình đăng ký
        end
    else Tài khoản đã có đăng nhập
        U->>FE: Đăng nhập
        FE->>API: POST /auth/login
        API->>DB: Kiểm tra thông tin và trạng thái tài khoản
        alt Thông tin hợp lệ và tài khoản ACTIVE
            API->>DB: Lưu hash refresh token và hạn dùng
            API-->>FE: Access JWT, user và refresh cookie
        else Sai thông tin hoặc tài khoản bị khóa
            API-->>FE: 401 UNAUTHORIZED hoặc 403 ACCOUNT_LOCKED
        end
    end

    opt Khi đã mở phiên
        FE->>API: GET /users/me với Bearer JWT
        API-->>FE: Hồ sơ của chủ thể JWT
        Note over FE,API: ROLE_ADMIN bắt buộc cho API Admin
        opt Access JWT hết hạn khi đang sử dụng
            FE->>API: Gửi yêu cầu cần xác thực
            API-->>FE: 401 cho yêu cầu cần xác thực
            FE->>API: POST /auth/refresh với refresh cookie
            alt Refresh token còn hiệu lực và tài khoản ACTIVE
                API->>DB: Thu hồi token cũ và lưu hash token mới trong một transaction
                API-->>FE: JWT và cookie mới
                FE->>API: Gửi lại yêu cầu ban đầu một lần
            else Refresh token hết hạn, đã thu hồi hoặc tài khoản bị khóa
                API-->>FE: 401 hoặc 403 ACCOUNT_LOCKED
                FE-->>U: Xóa phiên và yêu cầu đăng nhập lại
            end
        end
        opt Đăng xuất khi còn phiên
            FE->>API: POST /auth/logout
            API->>DB: Thu hồi refresh token hiện tại
            API-->>FE: Xóa refresh cookie
            FE-->>U: Xóa phiên phía trình duyệt
        end
    end

    opt Quên và đặt lại mật khẩu
        U->>FE: Gửi yêu cầu đặt lại mật khẩu
        FE->>API: POST /auth/forgot-password
        API-->>FE: Phản hồi chung và thời gian chờ
        opt Email thuộc tài khoản có thể đặt lại
            API->>Mail: Gửi OTP 6 chữ số hiệu lực 10 phút
        end
        U->>FE: Nhập mã xác minh
        FE->>API: POST /auth/verify-reset-code
        API->>DB: Lưu hash quyền đặt lại một lần sau khi tiêu thụ OTP
        API-->>FE: Trả quyền đặt lại mật khẩu
        U->>FE: Nhập mật khẩu mới
        FE->>API: POST /auth/reset-password
        alt Token hợp lệ và chưa dùng
            API->>DB: Đổi hash BCrypt và thu hồi quyền đặt lại cùng phiên cũ trong một transaction
            API->>Mail: Gửi thông báo đã đổi mật khẩu
            API-->>FE: Đặt lại thành công, có thể đăng nhập bằng mật khẩu mới
        else Token sai, hết hạn hoặc đã dùng
            API-->>FE: Từ chối, giữ mật khẩu hiện tại
        end
    end
```

```mermaid
stateDiagram-v2
    state "Chưa đăng nhập" as SignedOut
    state "Đã xác thực" as Authenticated
    state "Đang làm mới phiên" as Refreshing

    [*] --> SignedOut
    SignedOut --> Authenticated: Đăng ký thành công, mở phiên USER và vào dashboard
    SignedOut --> Authenticated: Đăng nhập thành công
    SignedOut --> SignedOut: Sai thông tin hoặc ACCOUNT_LOCKED
    SignedOut --> SignedOut: Đặt lại mật khẩu thành công
    Authenticated --> Refreshing: Access JWT hết hạn
    Refreshing --> Authenticated: Refresh thành công và rotate token
    Refreshing --> SignedOut: Refresh bị từ chối
    Authenticated --> SignedOut: Logout và thu hồi refresh token hiện tại
    Authenticated --> SignedOut: Khóa tài khoản và vô hiệu phiên
```

Sơ đồ trạng thái trên mô tả phiên. `ACTIVE` và `LOCKED` là trạng thái **tài khoản**. Hiệu lực của refresh token dựa trên `expires_at` và `revoked_at`. Reset token dùng `expires_at` và `used_at`. Thiết kế yêu cầu khóa tài khoản làm mất hiệu lực cả phiên đang dùng, kể cả Access JWT chưa hết hạn. Kiểm tra JWT hiện tại chỉ dựng principal từ token hợp lệ. Tài khoản Admin được cấp qua bootstrap an toàn theo [docs/03 mục 4](./03-database-design-mysql.md#4-chiến-lược-transaction-concurrency-migration--seed-data). Ca thiếu thông tin xác thực kiểm tra 401, ca đã xác thực bằng `ROLE_USER` gọi API Admin kiểm tra 403, và token Guest chỉ có quyền theo nhóm.

#### 3.3.2. Giờ rảnh và bình chọn nhóm

**Hiện trạng.** GroupController và PollController lưu giờ rảnh, thành viên, lời mời, bình chọn, phiên khách và đồng bộ khi chốt. GuestPollPage dùng `X-Guest-Token` cho khách. Danh sách tham gia gần đây dùng `joinedAt`, chưa có nhật ký hoạt động đầy đủ.

```mermaid
sequenceDiagram
    actor O as OWNER
    actor V as OWNER / MEMBER
    actor G as Khách chưa có tài khoản
    participant API as Group Scheduling API
    participant DB as MySQL

    O->>API: Tạo nhóm
    API->>DB: Tạo nhóm và membership OWNER
    O->>API: Tạo lời mời vào nhóm
    V->>API: Lưu giờ rảnh với quyền theo nhóm
    V->>API: GET /groups/{groupId}/common-slots
    API-->>V: Heatmap và khung giờ xếp hạng, hoặc kết quả rỗng

    O->>API: POST /groups/{groupId}/polls
    API->>DB: Tạo poll OPEN với các lựa chọn
    opt Thành viên nhóm bình chọn hoặc đổi phiếu
        V->>API: PUT /polls/{pollId}/votes với Bearer JWT và optionIds
        API->>DB: Kiểm tra membership và closesAt, cập nhật phiếu nếu hợp lệ
        API-->>V: Xác nhận đã lưu hoặc trả lý do từ chối
    end
    O->>API: Tạo lời mời GUEST_ACCESS cho đúng poll
    API-->>O: Một link có hạn để chia sẻ trực tiếp hoặc mã hóa thành QR
    O-->>G: Chia sẻ link hoặc QR
    G->>API: Mở link hoặc quét QR
    API->>DB: Kiểm tra lời mời, phạm vi poll, hạn và thu hồi
    alt Lời mời hợp lệ và poll còn nhận phiếu
        API-->>G: Hiển thị đúng poll và form nhập tên, chọn giờ
        G->>API: Nhập tên hiển thị để mở phiên khách
        API-->>G: Cấp hoặc dùng lại cookie phiên khách riêng cho poll
        G->>API: PUT /polls/{pollId}/votes với optionIds và phiên khách
        alt Cả lời mời và phiên còn hợp lệ, chưa đến closesAt
            API->>DB: Cập nhật tập lựa chọn theo voter_key của phiên trong transaction
            API-->>G: Xác nhận ngay sau khi lưu, hiện lựa chọn vừa gửi
            Note over G,API: Nếu mời đăng ký, chỉ hiện sau xác nhận
            opt Khách sửa phiếu khi cả hai hạn còn hiệu lực
                G->>API: Gửi lại optionIds bằng cùng phiên khách
                API->>DB: Thay tập lựa chọn của chính voter_key đó
                API-->>G: Xác nhận đã cập nhật phiếu
            end
        else Không còn quyền hoặc poll đã ngừng nhận phiếu
            API-->>G: Từ chối ghi phiếu và hiển thị lý do
        end
    else Lời mời hợp lệ và poll OPEN đã đến closesAt
        API-->>G: Đã hết hạn bình chọn · Chờ chủ nhóm chốt
    else Lời mời hết hạn, bị thu hồi, sai poll hoặc poll đã chốt/hủy
        API-->>G: Từ chối truy cập theo lời mời hoặc hiển thị trạng thái đã đóng
    end

    alt OWNER chốt giờ
        O->>API: POST /polls/{pollId}/finalize
        alt Poll OPEN và winningOptionId thuộc nhóm dẫn đầu có phiếu
            API->>DB: Chốt FINALIZED và đồng bộ một sự kiện SCHEDULED mỗi thành viên
            API-->>O: Khung giờ đã chốt, gửi lại không tạo sự kiện trùng
        else Không đủ điều kiện chốt
            API-->>O: Từ chối, giữ kết quả bình chọn
        end
    else OWNER hủy phiên OPEN
        O->>API: POST /polls/{pollId}/cancel
        API->>DB: Chuyển CANCELLED, không tạo sự kiện
        API-->>O: Phiên đã hủy
    end
```

```mermaid
stateDiagram-v2
    state "OPEN · Đang nhận phiếu" as ReceivingVotes
    state "OPEN · Đã hết hạn bình chọn · Chờ chủ nhóm chốt" as AwaitingOwner

    [*] --> ReceivingVotes: OWNER tạo phiên
    ReceivingVotes --> ReceivingVotes: Nhận hoặc đổi phiếu hợp lệ trước closesAt
    ReceivingVotes --> AwaitingOwner: Thời gian máy chủ đạt closesAt
    ReceivingVotes --> FINALIZED: OWNER chốt một khung giờ dẫn đầu có phiếu
    AwaitingOwner --> FINALIZED: OWNER chốt một khung giờ dẫn đầu có phiếu
    ReceivingVotes --> CANCELLED: OWNER hủy
    AwaitingOwner --> CANCELLED: OWNER hủy
    FINALIZED --> [*]
    CANCELLED --> [*]
```

**Quyền và phiên khách.** `OWNER` và `MEMBER` là vai trò trong nhóm. Link và QR mang cùng URL lời mời `GUEST_ACCESS` cho đúng poll, dùng chung quyền, hạn và điều kiện thu hồi. Máy chủ xác thực lời mời theo `X-Guest-Token` trước khi cấp quyền cho khách. Khi khách nhập tên, máy chủ cấp định danh người bỏ phiếu ngẫu nhiên cho phiên trình duyệt, ràng buộc với poll và lời mời, rồi giữ phiên bằng cookie `HttpOnly` để nhận lại qua tải lại trang. Hai khách dùng cùng QR ở hai phiên trình duyệt riêng có hai `voter_key` khác nhau dù nhập trùng tên. `guest_name` là tên hiển thị. Khi sửa phiếu, máy chủ lấy `voter_key` từ phiên và chỉ thay tập `optionIds` của phiên đó. Quyền sửa phiếu đi theo phiên đang giữ cookie. Nếu mất cookie hoặc đổi sang trình duyệt khác, khách không có quyền sửa phiếu cũ từ phiên mới.

**Hai mốc hết hạn.** Hạn lời mời `expiresAt` và thời điểm thu hồi quyết định khách còn quyền mở poll, gửi hoặc sửa phiếu qua link/QR. Hạn poll `closesAt` quyết định thời điểm dừng nhận phiếu mới và đổi phiếu đối với **mọi** người bình chọn. Máy chủ so sánh thời gian UTC tại thời điểm ghi. Khi `now >= closesAt` và poll vẫn `OPEN`, người còn quyền xem thấy **Đã hết hạn bình chọn · Chờ chủ nhóm chốt**. Hai nhãn `OPEN` trong sơ đồ là hai giai đoạn của cùng trạng thái lưu trữ. Hết hạn giữ nguyên kết quả và không tự hủy poll.

**Chốt và hủy.** Máy chủ chỉ cho `OWNER` chốt một khung giờ có số phiếu cao nhất và lớn hơn 0. Khi nhiều khung giờ đồng hạng cao nhất, chủ nhóm chọn trong số đó. Poll chưa có phiếu chỉ có thể chờ hoặc hủy khi còn hạn, và chỉ có thể hủy khi đã hết hạn. Vote, chốt và hủy kiểm tra lại quyền, thời hạn liên quan và trạng thái trong transaction. Thiết kế dựa trên `UNIQUE (poll_id, option_id, voter_key)` và `UNIQUE (user_id, source_poll_id)`. [docs/03 mục 4](./03-database-design-mysql.md#4-chiến-lược-transaction-concurrency-migration--seed-data), [docs/05 mục 2.4](./05-api-contract-and-mock-strategy.md#24-group-scheduling-invites-availability--polls-f04-f05-f06), [OpenAPI](./openapi/openapi.yaml)

**Contract triển khai.** OpenAPI và Axios dùng `PUT /polls/{pollId}/votes` để thay tập phiếu. `POST /polls/{pollId}/cancel` dùng để hủy phiên. API trả `409 POLL_CLOSED` khi phiên ngừng nhận phiếu. Chủ nhóm tạo link cho đúng poll, giao diện tạo QR từ cùng URL và API khách cấp cookie phiên sau khi xác thực lời mời.

#### 3.3.3. Discover và lịch trình AI

**Hiện trạng.** Discover gọi RecommendationController. PlaceDiscovery dùng OSM và Redis. ItineraryController hỗ trợ lưu bản nháp, chỉnh sửa, khóa và tạo lại. Gemini có adapter và kiểm tra kết quả. Mock và danh mục dự phòng chỉ để phát triển và kiểm thử. Chưa có ETA định tuyến hoặc dự báo thật.

```mermaid
sequenceDiagram
    actor U as USER / OWNER / MEMBER được phép
    participant FE as Discover và Itinerary
    participant API as API nghiệp vụ
    participant Places as Adapter địa điểm và cache
    participant AI as AI Gateway
    participant G as Gemini hoặc Mock khi kiểm thử
    participant DB as MySQL

    U->>FE: Nhập sở thích, khoảng cách, ngân sách
    FE->>API: POST /recommendations/search
    API->>Places: Tìm địa điểm theo bộ lọc
    alt Nguồn địa điểm khả dụng
        Places-->>API: Dữ liệu có nguồn
    else Nguồn địa điểm lỗi
        Places-->>API: Dữ liệu dự phòng có nguồn nếu có
    end
    API-->>FE: Xếp hạng với dataSource và nhãn ước tính, hoặc lỗi nếu hết nguồn
    U->>FE: Chọn hoạt động và yêu cầu tạo lịch trình
    FE->>API: POST /itineraries/generate
    API->>AI: Kiểm tra quota, chuẩn bị prompt có phiên bản
    alt Còn quota
        AI->>G: Yêu cầu timeline theo JSON schema với timeout
        G-->>AI: JSON hoặc lỗi nhà cung cấp
    else Hết quota
        Note over AI,G: Bỏ qua lượt gọi Gemini
    end
    AI-->>API: Ứng viên chính hoặc lý do lỗi
    API->>API: Kiểm tra schema, trường bắt buộc, thứ tự giờ và overlap nếu có ứng viên chính
    opt Hết quota, lỗi nhà cung cấp hoặc ứng viên chính không hợp lệ
        API->>AI: Lấy ứng viên dự phòng nếu có
        AI-->>API: Ứng viên có thông tin nguồn hoặc lý do không có kết quả
        API->>API: Kiểm tra ứng viên dự phòng bằng cùng validator
    end
    alt Timeline chính hoặc dự phòng hợp lệ
        API->>DB: Lưu itinerary DRAFT và các hoạt động
        API-->>FE: 201 Created, ghi rõ nguồn nếu dùng bản dự phòng
    else Không có ứng viên hợp lệ
        API-->>FE: Trả đúng lý do lỗi và giữ dữ liệu hiện có
    end

    opt Chỉnh sửa hoặc tái tạo lịch trình đã lưu
        U->>FE: Sửa, khóa hoặc tái tạo hoạt động
        FE->>API: PUT item, PATCH lock hoặc POST regenerate
        API->>DB: Kiểm quyền Owner/Member và đọc danh sách item
        opt Tái tạo
            API->>AI: Chỉ tái tạo mục chưa khóa với cùng cơ chế quota/fallback
            AI-->>API: Ứng viên cho phần chưa khóa hoặc lỗi
        end
        API->>API: Kiểm tra timeline sau thao tác, giữ nguyên mục đã khóa khi tái tạo
        alt Timeline hợp lệ
            API->>DB: Lưu thay đổi
            API-->>FE: Lịch trình cập nhật, ghi rõ nguồn nếu dùng bản dự phòng
        else Không có kết quả hợp lệ
            API-->>FE: Trả đúng lý do lỗi và giữ bản đã lưu
        end
    end
```

```mermaid
stateDiagram-v2
    state "Kiểm tra quyền, đầu vào và quota" as Checking
    state "Đợi đầu ra AI" as Generating
    state "Xét phương án dự phòng" as Fallback
    state "Kiểm tra timeline chính" as Validating
    state "Kiểm tra timeline dự phòng" as ValidatingFallback
    state "Giữ dữ liệu đã lưu, trả lỗi" as Failed

    [*] --> Checking
    Checking --> Generating: Hợp lệ và còn quota
    Checking --> Fallback: Hết quota
    Checking --> Failed: Sai đầu vào hoặc thiếu quyền
    Generating --> Validating: Nhận JSON
    Generating --> Fallback: Nhà cung cấp lỗi hoặc timeout
    Validating --> DRAFT: Tạo mới với timeline hợp lệ
    Validating --> Fallback: Đầu ra chính sai schema hoặc overlap
    Fallback --> ValidatingFallback: Có ứng viên dự phòng
    Fallback --> Failed: Không có ứng viên dự phòng
    ValidatingFallback --> DRAFT: Lưu bản hợp lệ và công bố nguồn dự phòng
    ValidatingFallback --> Failed: Ứng viên dự phòng không hợp lệ
    DRAFT --> DRAFT: Sửa, khóa hoặc tái tạo hợp lệ và lưu
    DRAFT --> DRAFT: Thao tác thất bại thì giữ bản cũ
    Failed --> [*]
```

`DRAFT` là trạng thái itinerary có trong code. Các nhãn kiểm tra, gọi AI và fallback là bước xử lý yêu cầu. Nhánh regenerate kiểm tra lại toàn bộ timeline sau khi ghép với hoạt động đã khóa, đồng thời giữ trạng thái itinerary hiện có. Log AI ghi metadata phục vụ quota và vận hành, bỏ nội dung prompt riêng. [docs/05 mục 2.5](./05-api-contract-and-mock-strategy.md#25-smart-recommendation-itinerary-weather-budget--activity-f09f13-f16-f18), [docs/06 mục 1](./06-testing-and-progress-tracking.md#1-chiến-lược-kiểm-thử-theo-tầng-testing-pyramid--coverage), [V5](../backend/src/main/resources/db/migration/V5__init_notifications_ai_admin.sql)

**Điểm lệch contract.** `docs/05` ghi trường khóa `isLocked`, còn TypeScript và MSW gửi `locked`. OpenAPI hiện khai báo thao tác khóa nhưng chưa mô tả payload. Sơ đồ dùng tên thao tác và để việc chốt payload cùng contract.

#### 3.3.4. Quyết định thiết kế đã chốt

| Mã | Quy tắc đã xác nhận | Ảnh hưởng nghiệm thu |
|---|---|---|
| A1 | Đăng ký thành công mở phiên USER và vào dashboard ngay. | `POST /auth/register` trả thông tin phiên và UI chuyển thẳng đến dashboard. |
| P1 | Chủ nhóm chốt khung giờ có nhiều phiếu nhất. Khi đồng hạng cao nhất, chọn trong các khung giờ đồng hạng. Khi chưa có phiếu, chỉ được chờ hoặc hủy nếu còn hạn, và chỉ được hủy nếu đã hết hạn. | API và UI áp dụng cùng quy tắc cho `winningOptionId` và quyền chốt/hủy. |
| P2 | Từ `closesAt`, dừng nhận phiếu mới và đổi phiếu. Hiển thị “Đã hết hạn bình chọn · Chờ chủ nhóm chốt”. Giữ kết quả để chủ nhóm chốt hoặc hủy theo P1. | Kiểm tra trước, đúng và sau hạn nhận phiếu. Hạn của lời mời được kiểm tra riêng. |
| AI1 | Dùng bản nháp dự phòng nếu hợp lệ và ghi rõ nguồn dự phòng. Nếu không có kết quả hợp lệ, báo đúng lý do và giữ dữ liệu đang có. | Chỉ lưu bản hợp lệ. Thông báo phân biệt hết quota, lỗi nhà cung cấp và dữ liệu AI không hợp lệ. |

#### 3.3.5. Đối chiếu tiêu chí và bảng nghiệm thu

| Tiêu chí từ Q16 | Bằng chứng để duyệt | Trạng thái |
|---|---|---|
| Design review | Mục 3.3.1–3.3.3 đối chiếu code, SQL và contract. Mục 3.3.4 ghi các quyết định đã xác nhận. | Người phụ trách đã duyệt thiết kế, gồm Vote qua link/QR và phiên riêng cho hai khách trùng tên. |
| Sequence/state diagram cho auth, vote và AI | Mỗi luồng có một sơ đồ trình tự và một sơ đồ trạng thái ở mục 3.3.1–3.3.3. | Đã cập nhật tài liệu. |
| Chốt nghiệm thu | Bảng dưới đối chiếu sheet `Nghiệm thu MVP` và có ca Vote riêng theo yêu cầu bổ sung. | Người phụ trách đã duyệt bảng ca nghiệm thu thiết kế ở mục 3.3.5. |
| Có kết quả kiểm tra hoặc tài liệu/PR minh chứng | Mục 3.3 là bằng chứng thiết kế, có liên kết tới hiện trạng và contract. | Có tài liệu để duyệt. Kết quả kiểm thử nghiệp vụ sẽ ghi ở các task triển khai tương ứng. |

| Nguồn | Ca nghiệm thu thiết kế |
|---|---|
| `Nghiệm thu MVP`, dòng 2 — Auth | Đăng ký thành công mở phiên USER và vào dashboard ngay. Kiểm tra đăng nhập, refresh xoay vòng và logout. Yêu cầu reset trả phản hồi chung, từ chối token hết hạn hoặc đã dùng và cho phép đăng nhập bằng mật khẩu mới. Kiểm tra route và API theo quyền. |
| `Nghiệm thu MVP`, dòng 4 — Group Scheduling | Tạo nhóm và OWNER, mời khách có quyền đúng nhóm. Tìm giờ chung kể cả kết quả rỗng. Với một khung giờ dẫn đầu, chỉ khung giờ đó được chốt. Khi đồng hạng cao nhất, OWNER chỉ được chọn trong nhóm dẫn đầu. Với 0 phiếu, trước hạn được chờ hoặc hủy và từ thời điểm hết hạn chỉ được hủy. Thử lại thao tác chốt không sinh sự kiện trùng. |
| **Ca bổ sung T09 — Vote qua link/QR** | OWNER tạo poll rồi chia sẻ cùng một lời mời bằng link và QR. Chạy ca với từng cách mở. Khách chưa có tài khoản vào đúng poll, nhập tên hiển thị, chọn giờ, gửi phiếu và thấy xác nhận ngay với giờ vừa chọn. Nếu có lời mời đăng ký, lời mời chỉ hiện sau xác nhận. Cả hai cách có cùng quyền, phạm vi poll, hạn và điều kiện thu hồi. Khi dùng lời mời cho poll khác, máy chủ từ chối. |
| **Ca bổ sung T09 — Hai khách và hai mốc hết hạn** | Hai phiên trình duyệt mở cùng một QR và nhập trùng tên. Mỗi khách được tính riêng và sửa được phiếu của mình trước hạn, kể cả sau khi tải lại trang. Việc một khách sửa phiếu giữ nguyên phiếu của khách kia. Thử lời mời hết hạn trước `closesAt` và lời mời còn hiệu lực đúng/sau `closesAt`. Khi tới hạn poll, mọi phiếu mới và đổi phiếu đều bị chặn, người còn quyền xem thấy “Đã hết hạn bình chọn · Chờ chủ nhóm chốt”, kết quả giữ nguyên để OWNER chốt hoặc hủy theo P1. |
| `Nghiệm thu MVP`, dòng 5 — Smart Recommendation | Xếp hạng theo bộ lọc và hiển thị nguồn. Khi nguồn ngoài lỗi, dùng dữ liệu dự phòng có nguồn nếu khả dụng và hiện lý do nếu hết nguồn. |
| `Nghiệm thu MVP`, dòng 11 — Smart Planning & Itinerary | Timeline đúng JSON schema. Phát hiện trường thiếu, sai thứ tự giờ và overlap. Khi hết quota, lỗi nguồn hoặc timeline chính không hợp lệ, chỉ lưu bản dự phòng hợp lệ và ghi rõ nguồn. Nếu không có kết quả hợp lệ, báo đúng nguyên nhân và giữ dữ liệu đang có. Khi tái tạo, chỉ thay phần chưa khóa và kiểm tra toàn bộ timeline sau khi ghép. |
| `Nghiệm thu MVP`, dòng 18 — Admin RBAC | USER đã xác thực bị từ chối ở API Admin. Guest bị chặn ngoài quyền theo nhóm. Kiểm tra bootstrap Admin an toàn và khóa tài khoản vô hiệu phiên. |

**Trạng thái T09** — Hoàn thành. Người phụ trách đã duyệt thiết kế và bảng ca nghiệm thu tại mục 3.3, gồm luồng khách Vote qua link/QR và hai khách trùng tên sửa phiếu độc lập theo phiên trình duyệt.

#### 3.3.6. Rà soát kỹ thuật ngày 19/12/2026

Đối chiếu các sơ đồ và bảng ca ở trên với mã đang chạy. Ghi nhận duyệt ở mục 3.3.5 thuộc hồ sơ cũ. Lần này chỉ xác minh kỹ thuật, không có chữ ký hay xác nhận mới của người phụ trách.

| Luồng | Thành công và chuyển trạng thái | Từ chối, quyền và điều kiện nghiệm thu |
|---|---|---|
| Auth | `AuthService.register/login` cấp phiên cho tài khoản hoạt động. `refresh` kiểm tra hạn, thu hồi token cũ và phát phiên mới. `logout` kiểm tra chủ phiên. | Từ chối mật khẩu sai, tài khoản khóa, refresh đã dùng hoặc hết hạn và logout thay người khác. Xác minh bằng `AuthControllerTest`, `AdminRbacAndSessionTest` và `auth-rate-limit-real`. Đổi mật khẩu trong cài đặt vẫn giữ phiên hiện tại. Quản lý từng phiên thuộc T105. |
| Vote | `PollService` kiểm tra thành viên hoặc lời mời đúng poll kèm phiên khách. Khách trùng tên có phiên riêng. OWNER có thể chốt phương án đồng hạng cao nhất có phiếu hoặc hủy. Chốt lại cùng phương án trả kết quả đã có. | Từ chối phương án ngoài poll, link hết hạn hoặc bị thu hồi, thiếu phiên khách và người không có quyền chốt. Đến hạn nhận phiếu thì dừng sửa, không tự chọn người thắng. Đối chiếu `polls-real` và các ca MySQL về bỏ phiếu, chốt đồng thời. |
| Discover và AI | `RecommendationService.search` kiểm tra danh sách ứng viên. `ItineraryController.generate` kiểm tra quyền nhóm trước khi tạo lịch. `ItineraryGenerator` kiểm tra thời gian và ngân sách trước khi lưu nháp. | Từ chối truy cập nhóm trái phép, giới hạn quota, kết quả sai cấu trúc hoặc lịch chồng giờ. Không báo lưu thành công khi nguồn lỗi. Xem `PlaceDiscoveryTest`, `AiQuotaRedisTest`, `ItineraryHttpTest`, `ItineraryMySqlTest` và T38 trong docs/06. Các ca giả lập chỉ kiểm tra cách xử lý của hệ thống. |

---

## 4. Đối chiếu 99 mã gốc trong T01–T104

Cột tuần giữ lịch gốc để truy vết. Xem hạn hiện tại trong sheet `Task theo tuần` và 11 mã mới ở mục 7. Các cột API và dữ liệu mô tả mục tiêu thiết kế. [API hiện có](openapi/openapi.yaml) và [bằng chứng từng mã](06-testing-and-progress-tracking.md) được theo dõi riêng.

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
| **T09** | 1 | Core Platform | Design review, sequence/state diagram cho auth, vote & AI; chốt nghiệm thu (`F01`) | All | N/A (Review) | N/A | Chốt API Contract | Chốt ERD | Sign-off trước khi code | Đã duyệt thiết kế và bảng ca nghiệm thu tại [mục 3.3](#33-t09--design-review-tuần-1) |
| **T10** | 1 | Core Platform | Khởi tạo Spring Boot, Flyway, MySQL, chuẩn REST & lỗi (`F02`) | All | N/A | N/A | `/api/v1/health`, Global Error | `flyway_schema_history` | Boot test & Flyway validate | Base Backend |
| **T18** | 1 | Core Platform | Docker Compose local & CI cơ bản (`F02`) | All | N/A | N/A | N/A | MySQL 8.4 + Redis containers | CI lint/build/test pass | GitHub Actions |
| **T11** | 1 | Core Platform | API đăng ký, đăng nhập, logout, JWT/refresh, BCrypt & quyền sở hữu (`F02`) | Public, User | N/A | N/A | `POST /auth/register,login,refresh,logout`, `GET /auth/me` | `users`, `refresh_tokens` | Unit + Integration auth & ownership | Token hash lưu DB |
| **T12** | 1 | Core Platform | React TS, router, Axios, đăng ký/đăng nhập/đăng xuất & bảo vệ route (`F02`) | Public, User | Login, Register, 403, 404 | Session Expired Modal, Toast | Auth APIs | N/A | ProtectedRoute, auto-refresh, logout | Base Frontend |
| **T67** | 1 | Core Platform | API quên mật khẩu, OTP email, quyền đặt lại một lần có hạn (`F02`) | Public | N/A | N/A | `POST /auth/forgot-password`, `POST /auth/verify-reset-code`, `POST /auth/reset-password` | Redis, `password_reset_tokens`, `users`, `refresh_tokens` | Phản hồi chung, giới hạn gửi/thử, chặn dùng lại và thu hồi phiên | SMTP Sandbox (Mailpit) |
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
| **T24** | 2 | Group Scheduling | API vote, unique constraint & transaction (`F06`) | User, Guest | N/A | N/A | `POST /groups/:groupId/polls`, `PUT /polls/:pollId/votes` | `polls`, `poll_options`, `poll_votes` | Unique `(poll_id, option_id, voter_key)`, atomic tx | Chống vote trùng |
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
| **T64** | 5 | Core Platform | Nghiệm thu MVP & backlog giai đoạn sau (`F20`) | All | Toàn hệ thống | N/A | Toàn hệ thống | Toàn hệ thống | Đối chiếu đủ 21 tiêu chí sheet `Nghiệm thu MVP` | Đóng giai đoạn 1 |
| **T91** | 0 | Context-aware Planning | Bổ sung Figma modal di chuyển, timeline, cảnh báo; ERD/API contract (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | Review UI và contract trước code | T65,T66 · 2h |
| **T92** | 0 | Notification Center | Bổ sung Figma PWA, quyền push, cài đặt nhắc nhở (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Đủ trạng thái quyền và hướng dẫn iOS | T65,T66 · 2h |
| **T93** | 1 | Context-aware Planning | Migration địa điểm, phương tiện, thời gian dự phòng và ETA thủ công (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | CRUD có quyền, timezone và validation | T13,T91 · 3h |
| **T94** | 2 | Context-aware Planning | Adapter định tuyến, cache, timeout, quota và tính giờ xuất phát (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | ETA có nguồn, lỗi API cho nhập thủ công | T93 · 4h |
| **T95** | 2 | Context-aware Planning | Phát hiện xung đột di chuyển giữa lịch liền kề (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | Kiểm tra cả trước và sau, đề xuất giờ hợp lệ | T94,T26 · 3h |
| **T96** | 2 | Context-aware Planning | Form địa điểm, phương tiện, ETA, giờ xuất phát và cảnh báo (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | Responsive, loading/error, không bắt buộc vị trí | T94,T95 · 4h |
| **T97** | 3 | Context-aware Planning | Hiển thị chặng di chuyển trong lịch cá nhân và itinerary (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | Timeline có ETA và cảnh báo, không tự đổi lịch | T96,T37 · 3h |
| **T98** | 3 | Context-aware Planning | Test ETA, xung đột, fallback, lịch qua ngày và quyền (`F35`) | User | Lịch và lịch trình | Theo T91 | Chờ chốt | Chưa có migration riêng | Test biên và API mock đạt | T97 · 3h |
| **T99** | 4 | Notification Center | Web Push VAPID, subscription nhiều thiết bị, hủy đăng ký (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Bảo vệ endpoint, xử lý 404/410 và secrets | T45,T92 · 4h |
| **T100** | 4 | Notification Center | Manifest, Service Worker, cài PWA, xin quyền push và hướng dẫn iOS (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Cài đặt và quyền từ thao tác người dùng, không cache dữ liệu riêng | T99 · 4h |
| **T101** | 4 | Notification Center | Job nhắc sự kiện và giờ xuất phát, lịch lặp, đổi/hủy lịch (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Chống gửi trùng, retry có giới hạn, timezone | T99,T98,T47 · 4h |
| **T102** | 4 | Notification Center | Cài đặt nhắc trước 5/10/15/30/60 phút, push và mở chi tiết (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Có trạng thái từ chối, tắt và gửi thử | T100,T101 · 3h |
| **T103** | 5 | Notification Center | Test push khi đóng tab, lịch lặp, đổi/hủy, nhiều thiết bị (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Android/desktop, iOS PWA nếu có thiết bị, ghi hạn chế | T102 · 4h |
| **T104** | 5 | Notification Center | Cấu hình HTTPS, VAPID, giám sát job và smoke test push (`F36`) | User | PWA và thông báo | Theo T92 | Chờ chốt | Chưa có migration riêng | Không lộ khóa, kiểm thử môi trường HTTPS | T59,T103 · 2h |

---

## 5. Phạm vi NGOÀI MVP (Post-MVP Backlog — `Để sau`)

F21–F33 nằm ngoài phạm vi hiện tại. Chỉ bổ sung khi chủ dự án duyệt thay đổi.
- `F21`: Đồng bộ Google Calendar / Outlook.
- `F22`: Xu hướng có nguồn dữ liệu.
- `F23`: Tối ưu tuyến đường nâng cao.
- `F24`: Phiên bản và so sánh kế hoạch.
- `F25`: Plan A/B tự động.
- `F26` dành cho email nhắc lịch và Web Push nâng cao. OTP thuộc T67 và push cơ bản thuộc F36.
- `F27`: Lịch lặp ngoại lệ nâng cao (RRULE phức tạp / sửa 1 instance ngoại lệ nâng cao).
- `F28`: AI phân tích thời gian.
- `F29`: Cá nhân hóa dài hạn.
- `F30`: Ứng dụng Mobile native.
- `F31`: Cộng tác realtime qua WebSocket.
- `F32`: Cloudinary CDN ảnh người dùng.
- `F33`: Mẫu lịch trình tái sử dụng.

---

## 6. Yêu cầu chưa rõ & Sai khác thực tế giữa Excel và Figma

1. **Sai khác màu thương hiệu (Figma vs Yêu cầu thiết kế):** Figma dùng **Teal/Xanh lục đậm (`~#0F6B5B`)** làm màu chính, còn định hướng sản phẩm yêu cầu **Indigo `#4F46E5`** (cả hai đều dùng Violet `#7C3AED` cho AI). Dùng màu trong `tokens.css` của sản phẩm.
2. **Đối chiếu các thành phần Figma với kế hoạch hiện tại**
   - Màn hình `108. Tính năng sắp ra mắt` (giới thiệu tính năng Post-MVP `F21`–`F33`) → Có thể giữ thành trang `/app/roadmap` gọn hoặc ẩn khỏi menu chính để không làm loãng MVP.
   - Hội thoại Syncy thuộc T114. Widget điều hướng hiện tại chưa đáp ứng yêu cầu phân quyền và giới hạn ngữ cảnh.
   - Đăng nhập Google và Facebook thuộc T113. Cần kiểm chứng cả hai nhà cung cấp, liên kết và hủy liên kết tài khoản.
   - Card AI trên `07. Dashboard` ghi *"Sắp ra mắt"* → Mâu thuẫn với Excel vì `F11` (Lịch trình AI) là tính năng **Bắt buộc trong MVP** → Đổi thành nút CTA dẫn trực tiếp sang `/app/itineraries/new`.
3. **Màn hình bổ sung có lợi trong Figma (giữ lại):** `04. Kiểm tra email` (trạng thái sau khi gửi quên mật khẩu) và `98. Trang lỗi 503` (bảo trì / quá tải dịch vụ).
4. **Quỹ giờ và rủi ro R09, R12**. Tổng toàn bộ kế hoạch là **490 giờ**, gồm **40 giờ** chuẩn bị (tuần 0), **185 giờ** ước tính cho 52 mã đủ L7 ngoài tuần 0 (sau nghiệm thu T47–T48) và **265 giờ** dự kiến còn lại (các mốc lịch sử để đối chiếu: 43/96 tương ứng 158/292 giờ; sau T18 là 44/96 tương ứng 160/290 giờ; sau T85 là 45/96 tương ứng 164/286 giờ; sau T86 là 46/96 tương ứng 168/282 giờ; sau T87 là 47/96 tương ứng 171/279 giờ; sau T88 là 48/96 tương ứng 174/276 giờ; sau T89 là 49/96 tương ứng 178/272 giờ; sau T90 là 50/96 tương ứng 180/270 giờ). Chưa có số giờ thực tế.
5. **Đồng phiếu (`T71`) và trần lịch lặp (`T47`)**. Khi đồng phiếu, Owner chọn trong các khung giờ có số phiếu cao nhất. Trần lịch lặp ở `T47` đã chốt và khóa cứng theo `V2__init_calendar_and_sharing.sql` & `docs/03`: tối đa **52 buổi** (`maxOccurrences` 2–52) và trần **90 ngày** cho `untilDateUtc` (không cho phép lặp vô hạn).

## 7. Phạm vi bổ sung đã duyệt T105–T115

Chủ dự án đã duyệt cả 11 mã ngày 19/12/2026. Tám mã P0/P1 thêm 89 giờ và ba mã P2 thêm 72 giờ vào 329 giờ gốc. Tất cả đã có trong mẫu số 96 và chưa đạt L7. Khi phát hiện nghiệp vụ thiếu, kiểm tra trùng lặp, ghi mã riêng, phụ thuộc, phạm vi, ưu tiên, thời lượng và cách nghiệm thu. Chỉ cập nhật phạm vi, mẫu số và các tài liệu liên quan sau khi chủ dự án duyệt.

P0 ưu tiên vận hành và chức năng cốt lõi, P1 hoàn thiện nghiệp vụ, P2 làm sau các phụ thuộc. Giữ mốc 5 tuần từ 14/12/2026 để so sánh. Tuần 1 trong kế hoạch chính thức tập hợp các mã đã đủ bằng chứng đến 19/12, không suy diễn ngày hay giờ làm thực tế. Phần còn lại dùng nguyên ước lượng cho từng mã chưa đạt, kể cả mã đang làm. Từ 21/12 xếp tối đa 7 giờ mỗi ngày thứ Hai đến thứ Sáu, giữ 1 giờ đệm, để trống cuối tuần, 01/01 và tuần 08–12/02 theo giả định dự phòng. Ngày ở bảng task là hạn cuối. Khi CI, staging, tài khoản, phê duyệt nhà cung cấp hoặc pilot bị chậm, phải dời các mốc phụ thuộc.

| Mã | Tên | Mục | Phụ thuộc | Ưu tiên | Giờ | Chính | Module | Phần việc | Lý do tách | Phạm vi và tiêu chí đạt | Cách thử | Điều kiện vận hành |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T105 | Thu hồi từng phiên đăng nhập | F02 | T11,T70,T82 | P1 | 12 | BE | Tài khoản | BE, FE, DB, Test | T11 xoay token nhưng người dùng chưa xem và thu hồi từng thiết bị. | Liệt kê phiên của chủ tài khoản, kết thúc một hoặc mọi phiên khác. Không trả token. | Hai trình duyệt A và B, thu hồi B, thử API và refresh từ B và tài khoản thứ ba. | B bị từ chối theo thời hạn đã công bố, A vẫn hoạt động sau restart. Ghi nhận thao tác không chứa token. |
| T106 | Kiểm tra OTP tại hộp thư thật | F02 | T67,T68,T70,T39 | P0 | 5 | TEST | Xác thực | BE, Test, DevOps | T67 kiểm logic và Mailpit. Khả năng nhận thư ngoài cần xác nhận riêng từng môi trường. | Kiểm tra gửi lại, hết hạn, chống dò tài khoản, dùng lại và thông báo đổi mật khẩu. | Dùng hộp thư được phép, thử inbox, spam, lỗi SMTP và kiểm tra log. | Thư đến trong hạn, dùng một lần. Ghi nhà cung cấp, độ trễ, hạn mức và quy trình xử lý sự cố, không lưu OTP. |
| T107 | Tổng quan cá nhân theo múi giờ | F03 | T15,T20,T37,T43,T46 | P1 | 8 | FE | Dashboard | FE, BE, Test | T51 tổng hợp thống kê theo kỳ. Trang tổng quan cần dữ liệu theo tài khoản và ngày hiện tại. | Hiển thị lịch, nhóm, ngân sách và điều hướng đúng mã. Tách lỗi tải từng khối. | Đối chiếu hai tài khoản, qua nửa đêm khi hồ sơ và máy khác múi giờ, thử lỗi một API. | Số liệu khớp màn hình nguồn sau đăng nhập lại, không lộ cache của người trước. |
| T108 | Lịch sử hoạt động nhóm | F04 | T19,T20,T71 | P1 | 12 | BE | Nhóm | BE, FE, DB, Test | Audit quản trị T85 có đối tượng và quyền khác lịch sử dành cho thành viên. | Ghi tác nhân, thời điểm và hành động nhóm được phép, phân trang, giới hạn quyền sau khi rời. | Tạo nhóm, mời, chốt và rời bằng hai tài khoản. Thử đọc trực tiếp sau khi bị loại. | Lịch sử bền vững, đúng thứ tự, không lộ lịch riêng hoặc liên kết bí mật. |
| T109 | Xác minh địa điểm, ảnh và chi phí | F10 | T32,T34,T35,T74 | P1 | 16 | BE | Địa điểm | BE, FE, Test | T32 xếp hạng. Cần kiểm chứng phạm vi địa lý, quyền ảnh và phân biệt giá thiếu. | Kiểm tra vùng hỗ trợ, nguồn và thời điểm cập nhật. Không biến giá thiếu thành miễn phí. | Tra hai khu vực với nguồn đã duyệt, kiểm tra tọa độ, ghi công, ảnh thiếu và mất kết nối. | Đối chiếu mẫu với nguồn gốc trên máy triển khai. Có hạn mức và phương án khi nguồn ngừng phục vụ. |
| T110 | Đổi và hủy sự kiện nhóm sau chốt | F06 | T71,T45,T46 | P1 | 16 | BE | Bình chọn | BE, FE, DB, Test | Hủy poll trước chốt ở T71 khác thay đổi sự kiện đã tạo cho nhiều thành viên. | Chủ nhóm đổi hoặc hủy sau chốt, kiểm tra xung đột và đồng bộ lịch, thông báo, nhắc lịch. | Hai thành viên, một người ngoài, yêu cầu lặp, thay đổi đồng thời và lỗi giữa giao dịch. | Lịch và nhắc khớp sau tải lại, không gửi trùng hoặc để sót sự kiện. |
| T111 | Diễn tập cảnh báo và phục hồi | F20 | T39,T45,T79,T87 | P0 | 8 | DEVOPS | Vận hành | DevOps, BE, Test | T79 thử restore. Cần đo khả năng phát hiện và xử lý sự cố toàn hệ thống. | Chốt ngưỡng mất dữ liệu và thời gian phục hồi, phân công nhận cảnh báo, diễn tập khôi phục dịch vụ. | Trên bản sao cách ly, lần lượt dừng DB, Redis, job. Đo 503, cảnh báo, thời gian và bản ghi bị ảnh hưởng. | Có người nhận cảnh báo, số đo đạt ngưỡng đã duyệt, job chạy lại không nhân đôi. Không thử phá hỏng production. |
| T112 | Ảnh đại diện riêng tư | F02 | T68,T115 | P2 | 12 | FE | Hồ sơ | FE, BE, DB, Test | Hồ sơ chưa quản lý ảnh. Không đưa CDN F32 vào phạm vi. | Thay và xóa ảnh với quyền sở hữu, kiểm tra định dạng, dung lượng và loại bỏ siêu dữ liệu riêng. | Thử tệp quá lớn, sai loại, ảnh hợp lệ, thay thế, xóa và truy cập chéo tài khoản. | Ảnh cũ được xử lý đúng chính sách lưu trữ, có giới hạn dung lượng và chi phí đã duyệt. |
| T113 | Đăng nhập Google và Facebook | F02 | T11,T39,T70,T105 | P2 | 32 | BE | Xác thực | BE, FE, DB, Test, DevOps | T11 chỉ có tài khoản nội bộ. Đăng nhập khác đồng bộ lịch F21. | Hai phần Google và Facebook, mỗi phần 16h. Liên kết có xác thực lại, hủy liên kết an toàn, xử lý trùng email. | Thử riêng từng bên với ứng dụng thử, callback sai, từ chối quyền, email trùng và đăng xuất. | Cả hai bên được duyệt, redirect HTTPS đúng miền. Không chiếm tài khoản hoặc mất phương thức đăng nhập cuối. |
| T114 | Hội thoại Syncy có phân quyền | F09 | T30,T31,T39,T74,T115 | P2 | 28 | BE | Syncy | BE, FE, DB, Test | Widget hiện điều hướng. T30 cung cấp adapter, chưa có quản lý ngữ cảnh riêng tư. | Giới hạn dữ liệu theo người dùng, xác nhận trước thao tác ghi, quota riêng và lỗi rõ ràng. | Dùng hai phiên có dữ liệu khác nhau, thử hết quota, yêu cầu vượt quyền, lỗi nguồn và xóa lịch sử. | Kiểm chứng nhà cung cấp đã duyệt trên dữ liệu thử, có giới hạn chi phí, không log prompt hoặc lộ ngữ cảnh. |
| T115 | Vòng đời dữ liệu xác thực và liên kết hết hạn | F02 | T11,T28,T67,T71,T82 | P0 | 12 | BE | Bảo mật | BE, DB, DevOps, Test | T67 và T71 từ chối token hết hạn nhưng chưa có tiêu chí lưu giữ, dọn dữ liệu và phục hồi an toàn. | Chốt thời hạn lưu từng loại. Dọn theo lô có thể thử trước, giữ audit được phép và không ảnh hưởng phiên còn hiệu lực. | Trên DB thử tạo dữ liệu trước và sau hạn, chạy hai lần và khôi phục bản sao. Đối chiếu số lượng và quyền. | Có quy tắc lưu giữ được duyệt, số liệu theo dõi và kiểm chứng token hết hạn không hoạt động lại sau restore. |

T106 và T111 là hai đợt kiểm chứng độc lập, chỉ ghi nhận một lần. Không cộng lại giờ kiểm thử logic của T67 hoặc giờ restore của T79. T107 kế thừa phần tổng quan đã làm. T109 chỉ tính chọn nguồn, kiểm tra quyền sử dụng và độ đúng dữ liệu. T113 tách hai nhà cung cấp khi thực hiện. Ước tính tăng cho T105, T108–T110, T112–T114 vì cần kiểm thử nhiều tài khoản, phiên, lỗi một phần và quyền truy cập.

Các việc giữ trong mã cũ gồm kiểm tra rò cache sau đổi tài khoản (T12, T58), nguồn và độ mới của dữ liệu thời tiết (T53), kiểm soát chi phí và khóa khẩn cấp (T74, T87), loại bỏ subscription vô hiệu (T99), kiểm tra gia hạn TLS và ngưỡng đĩa (T59, T79). T115 tách riêng vì chưa có chủ sở hữu xuyên suốt cho chính sách lưu giữ và phục hồi dữ liệu xác thực.

### Phân rã và bổ sung tiêu chí trong task cũ

- **Bắt buộc còn thiếu** gồm F35, F36, T47–T54, T85–T88 và các bước vận hành trong bảng theo dõi. Không tạo mã mới cho phần đã có task.
- **Trong task cũ** tách kiểm thử T13–T16 cho cả ngày, qua ngày, múi giờ và đổi trạng thái. T37 cần thêm hoạt động tùy ý, sắp xếp, lưu lại. T42–T44 cần thử sửa cùng khoản chi từ hai tài khoản, kiểm tra xung đột và số tiền nguyên. T47–T48 cần quyết định sửa một lần hay cả chuỗi, đồng bộ job khi đổi/hủy.
- **Phụ thuộc đề xuất** chia T39 thành dựng máy, kiểm tra dữ liệu và smoke trên HTTPS sau T18, T38. Chia T74 thành điều khoản/quota trước khi mở tích hợp và tuyển pilot trước T61. T85 tách thống kê, metadata và audit. T87 tách quota, sức khỏe, phản hồi. T55 cần thêm T89, T98 và T103. T103 cần HTTPS thử của T39, T104 xác minh lại trên production trước T60, tránh đợi T59 mới có HTTPS để thử thiết bị.
- **Bảo mật và vận hành** kiểm thử quyền truy cập trực tiếp API, cache theo phiên, phục hồi dữ liệu và chi phí trước khi mở pilot. **Cải tiến** theo dõi dung lượng bundle và kiểm thử bàn phím trong T58.

### Rà soát ngày 19/12/2026 trong T74

Các mã dưới đây chỉ nhận diện đề xuất để thảo luận. Chưa thêm task, giờ, phụ thuộc hay tiêu chí vào kế hoạch. P0 cần giải quyết trước khi mở chức năng có rủi ro cho người thật. P1 cần cho vận hành tin cậy. P2 là cải tiến tùy chọn.

| Đề xuất | Lý do và ảnh hưởng | Mức | Gắn vào mã và phụ thuộc có sẵn | Cần mã task mới | Giờ dự kiến | Cách kiểm chứng nếu duyệt |
|---|---|---|---|---|---:|---|
| DX-AI-01 · Kiểm tra đối tượng, đồng ý và dữ liệu gửi ra ngoài | Khung thời gian, ngân sách và điểm đến có thể tiết lộ lịch riêng. Không thể mặc định gói miễn phí phù hợp cho người dùng thật. | P0 | T74, T87 sau T30 | Không | 4–6 | Khi chưa đủ điều kiện, không gửi HTTP ra ngoài. Kiểm tra từng trường prompt và khả năng từ chối. |
| DX-AI-02 · Giới hạn theo tài khoản, cảnh báo và phục hồi Redis | Cửa sổ UTC khác ngày nhà cung cấp, có TPM và có thể mất bộ đếm khi phục hồi. Nguy cơ vượt hạn mức. | P0 | T74, T87, T79 sau khi xác nhận project | Không | 5–8 | Thử sát mốc đổi ngày, vượt TPM, mất dữ liệu và mở lại có kiểm soát. Đối chiếu số liệu nhà cung cấp. |
| DX-REQ-01 · Chống ghi trùng khi gửi lại từ nhiều tab hoặc mất phản hồi | Chặn bấm đúp trong một form chưa giải quyết phát lại qua mạng. Có thể tạo hai nháp hoặc hai khoản chi. | P1 | T55 sau T36, T42 và T44 | Chỉ khi duyệt thay đổi contract dùng chung | 6–10 | Hai request đồng thời với cùng định danh thao tác chỉ tạo một kết quả. Không tái sử dụng kết quả giữa tài khoản. |
| DX-LOG-01 · Truy vết bền vững, phân quyền và thời hạn xóa | Log máy chủ xoay vòng nên có thể mất liên kết. Mã đối chiếu vẫn là dữ liệu có thể nhận diện gián tiếp. | P1 | T87, T89, T115 sau T74 | Xem xét nếu cần migration | 4–6 | Kiểm tra quyền, thời hạn, nhiều lần tạo lại, thất bại lưu và xóa dữ liệu. Không truy xuất được lịch riêng từ API Admin. |
| DX-WEB-01 · Kiểm kê kết nối trình duyệt tới nguồn ngoài | Ảnh, phông chữ, liên kết bản đồ có thể để lộ metadata hoặc vị trí. Chặn nguồn có thể làm vỡ giao diện. | P1 | T58, T109 sau T34 | Không | 3–5 | Kiểm tra Network với nguồn cho phép và khi chặn CDN. Không gửi tọa độ trước thao tác của người dùng, ảnh lỗi có thay thế. |
| DX-OPS-01 · Đo dung lượng tải và kiểm tra ảnh Docker trong CI | Chunk lớn và lỗi đóng gói có thể chỉ xuất hiện sau khi CI source đã đạt. | P2 | T57, T59 sau T18 | Không | 3–5 | Lưu số đo tải trang đầu theo ngưỡng duyệt, build hai image Linux từ clone sạch và chạy kiểm tra sức khỏe cách ly. |

### Rà soát bổ sung ngày 19/12/2026 trong T85, T86 và áp dụng quy tắc 0 VNĐ

Các đề xuất dưới đây bổ sung cho 6 mã `DX-*` ở trên, chưa tự thêm vào tổng 110 mã hoặc mẫu số 96 cho tới khi chủ dự án duyệt. Mọi phương án đề xuất đều tuân thủ ngân sách **0 VNĐ**.

| Đề xuất | Trạng thái | Lý do và ảnh hưởng | Mức | Gắn vào mã và phụ thuộc có sẵn | Cần mã task mới | Giờ dự kiến | Cách kiểm chứng và phương án 0 VNĐ nếu duyệt |
|---|---|---|---|---|---|---:|---|
| DX-COST-01 · Cờ bảo vệ 0 VNĐ cho cấu hình dịch vụ ngoài & lựa chọn nguồn thời tiết 0 VNĐ | **Hoàn thành phần bảo vệ cấu hình** (phần nguồn thời tiết giữ chờ T53) | `application-prod.yml` trước đây bật mặc định gọi Gemini/Overpass không có cờ opt-in; OpenWeather One Call 4.0 yêu cầu thông tin thanh toán nên vi phạm quy tắc 0 VNĐ. | P0 | T53, T74, T94, T99, T113 | Không | 3–4 | Đã khóa mặc định `*_ALLOW_EXTERNAL_*=false` trên mọi profile, cô lập import `.env` chỉ trong profile `dev` (`spring.profiles.default: dev` + `application-dev.yml`), khóa biến môi trường test trong `maven-surefire-plugin`, bổ sung kiểm tra trực tiếp `allowExternalCalls` trong `OsmPlacesClient` và cơ chế phê duyệt kép `MAIL_ALLOW_EXTERNAL_SMTP` + `MAIL_APPROVED_EXTERNAL_HOSTS` trong `SmtpEmailSender`, xác minh qua `ZeroCostProviderGuardTest` & `SmtpEmailSenderTest` (0 HTTP/SMTP thật). Nguồn thời tiết T53 giữ lại cho lượt T53 (0 VNĐ). |
| DX-FE-01 · Đồng bộ sắp xếp/lọc server-side cho Admin Groups & Audit Logs | **Đã phê duyệt & hoàn thành tích hợp vào T86** | `AdminGroupsPage.tsx` trước đây sort phía client trên 1 trang 10 dòng và chưa gửi `status`/`sort`; `AdminAuditLogsPage.tsx` thiếu lọc `actor`, `targetType`, `from`/`to`. | P1 | T86 sau T85 | Không | 2–3 | Đã triển khai trong T86 (kèm debounce 300ms, `aria-sort`/icon chiều sắp xếp, chuẩn hóa MSW và sửa cảnh báo trùng lặp Dashboard) và xác minh qua `AdminOperations.test.tsx` + `admin-operations-real.spec.ts` trên Spring Boot & MySQL 8.4 thật (0 VNĐ). |
| DX-ADM-01 · Giới hạn tốc độ API quản trị & xác thực IP tin cậy sau Reverse Proxy | **Chờ xem xét** | Nhóm endpoint `/api/v1/admin/**` chưa có rate limit riêng chống quét lặp; `audit_logs.ip_address` cần cấu hình trusted proxy ở Nginx/Tomcat để tránh giả mạo `X-Forwarded-For` khi triển khai sau này. | P1 | T89, T59 sau T85 và T70 | Không | 3–4 | Test vượt ngưỡng trả `429 RATE_LIMITED` bằng Redis local; test header `X-Forwarded-For` giả từ nguồn không tin cậy không ghi đè IP gốc (0 VNĐ). |
| DX-SEC-01 · Tách mã lỗi `TOKEN_EXPIRED` khỏi `UNAUTHORIZED` khi JWT hết hạn | **Chờ xem xét** | `docs/05` và `ErrorCode` có sẵn `TOKEN_EXPIRED (401)`, nhưng `JwtTokenProvider.validateToken` đang gộp `ExpiredJwtException` với lỗi chữ ký thành `UNAUTHORIZED`, khiến client khó phân biệt phiên hết hạn và token hỏng. | P2 | T89 hoặc T105 sau T70 | Không | 2 | Test gửi JWT hết hạn nhận `401 TOKEN_EXPIRED`, JWT sai chữ ký nhận `401 UNAUTHORIZED`, vẫn giữ hành vi refresh an toàn trên frontend (0 VNĐ). |
| DX-COST-02 · Kiểm tra tự động chống rò rỉ cờ bật dịch vụ ngoài | **Đã phê duyệt & hoàn thành** | `ci.yml` và bộ test trước đây chưa kiểm tra tự động xem `application*.yml`, `.env*.example`, `docker-compose*.yml` có vô tình đổi mặc định `*_ALLOW_EXTERNAL_*` thành `true`, rò rỉ `.env` sang `test`/`staging`/`prod`, hay lộ bí mật mẫu hay không. | P1 | T18, T59 sau DX-COST-01 | Không | 2 | Đã triển khai `ZeroCostConfigPolicyTest` tích hợp trực tiếp vào bộ JUnit/Maven test (tự chạy trong CI GitHub Actions repo public 0 VNĐ, tương thích Windows/Linux), bao gồm kiểm chứng nạp profile thực tế trong JVM cách ly và test âm tính phát hiện cấu hình sai trong bộ nhớ. |
| DX-ADM-02 · Hỗ trợ chọn mốc ngày Audit Log theo múi giờ hồ sơ và đồng bộ hiển thị | **Đã phê duyệt & hoàn thành** | Trước đây `AdminAuditLogsPage` lọc `from`/`to` theo ngày UTC trong khi hiển thị giờ thiết bị (UTC+7), gây lệch ngày với thao tác lúc 00:00–06:59 giờ Việt Nam. | P2 | T89, T90 hoặc T107 sau T86 | Không | 2–3 | Đã triển khai quy đổi khoảng ngày địa phương sang mốc ISO-8601 UTC (`localDateToUtcRange`, `formatDateTimeInTimeZone`) và đồng bộ hiển thị theo múi giờ hồ sơ/thiết bị; giữ nguyên lưu UTC ở MySQL và quy ước Dashboard 7 ngày UTC. Đã kiểm thử đủ mốc 00:00, 00:30, 06:59, 07:00, 23:59, chuyển ngày/tháng/năm và `from`-only/`to`-only (0 VNĐ). |
| DX-AUTH-01 · Giữ đích điều hướng `?redirect=` an toàn sau khi đăng nhập lại | **Chờ xem xét** | `ProtectedRoute` đã gắn `?redirect=...` khi chuyển về `/login`, nhưng `LoginPage` hiện luôn chuyển cứng sang `/admin/dashboard` hoặc `/app/dashboard` sau đăng nhập, làm mất URL sâu (ví dụ `/admin/groups/42`) khi phiên hết hạn. | P2 | T58, T90 hoặc T105 sau T12 và T86 | Không | 2 | Chỉ chấp nhận `redirect` nội bộ bắt đầu bằng `/app/` (USER) hoặc `/admin/` (ADMIN), từ chối URL ngoài (`//`, `http://`) chống Open Redirect và kiểm thử bằng Vitest + Playwright (0 VNĐ). |
| DX-DB-01 · Bảo vệ append-only tầng Database cho bảng `audit_logs` | **Mới phát hiện · Chờ xem xét** | Hiện tầng API Audit Log chỉ đọc và ứng dụng tuân theo quy ước chỉ thêm mới (append-only), nhưng ở tầng MySQL tài khoản ứng dụng vẫn chưa có trigger hoặc phân quyền `REVOKE UPDATE, DELETE` trên `audit_logs`. | P1 | T89 hoặc T115 sau T85 | Không | 2–3 | Cân nhắc phân quyền DB user hoặc trigger chặn `UPDATE`/`DELETE` trên `audit_logs` ở migration sau khi chốt T115/T89; kiểm thử trên MySQL 8.4 Testcontainers (0 VNĐ). |
| DX-ITIN-01 · Đánh giá mở rộng trường mục đích chuyến đi cho form tạo lịch trình | **Mới phát hiện · Chờ xem xét** | Đã tạm ẩn 3 trường chưa nối backend trên `ItineraryNewPage.tsx` (`purpose`, `transportMode`, `extraNotes`) để tránh bỏ qua dữ liệu người dùng nhập; `transportMode` giữ chờ F35 (`T93`–`T97`), `extraNotes` tự do không gửi sang Gemini theo `DX-AI-01`. | P2 | T96 hoặc cải tiến sau T37 | Không | 2 | Chỉ bổ sung `purpose` vào API Contract/DTO nếu chủ dự án duyệt mở rộng nghiệp vụ có danh mục chọn cố định (không gửi văn bản tự do chứa PII ra dịch vụ AI, 0 VNĐ). |
