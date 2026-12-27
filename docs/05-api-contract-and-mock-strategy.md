# 05. API Contract & Chiến lược Mock API Tập trung

> Hợp đồng REST cho 12 module và Admin Portal. MSW hỗ trợ phát triển và kiểm thử giao diện. Chỉ nghiệm thu kết nối khi có bằng chứng từ backend và kho dữ liệu tương ứng.

> [OpenAPI](openapi/openapi.yaml) liệt kê phương thức và đường dẫn đã có controller. Các dòng chưa có controller là thiết kế. Đối chiếu DTO chi tiết với Springdoc dev trước khi sinh client.
>
> Đã chốt đường dẫn phản hồi pilot ở T87: đường dẫn chuẩn là `POST /feedbacks` và hỗ trợ tương thích ngược `POST /feedback`. Còn chưa thống nhất thời tiết (FE dùng GET /itineraries/:id/weather, thiết kế /weather/forecast) — T53 phải chốt trước khi triển khai. /travel/estimate, /users/me/places và /users/me/notification-preferences chỉ thuộc giao diện thử. Chưa có API Web Push. T99 phải duyệt quyền đăng ký, xóa và xử lý thiết bị hết hạn. F26 nâng cao tách khỏi F36 cơ bản.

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
- **Bộ mã lỗi chuẩn (`error.code`):** `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `TOKEN_EXPIRED` (401), `ACCOUNT_LOCKED` (403), `FORBIDDEN` (403), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `CONFLICT` (409), `POLL_CLOSED` (409), `SHARE_EXPIRED` (410), `SHARE_REVOKED` (410), `UNSUPPORTED_MEDIA_TYPE` (415), `AI_QUOTA_EXCEEDED` (429), `RATE_LIMITED` (429), `EXTERNAL_SERVICE_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

---

## 2. Danh sách API Endpoints theo Module (Full MVP Contract)

### 2.1. Authentication & User Profile (`F02`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `POST` | `/auth/register` | Public | Đăng ký (`email` tự trim và chuẩn hóa chữ thường, `password` 8–72 byte UTF-8 không tự trim, `fullName` 2–120 ký tự sau trim) — luôn gán `ROLE_USER` |
| `POST` | `/auth/login` | Public | Đăng nhập (`email` tự trim, `password` không tự trim), trả `accessToken` + user info + set Refresh Cookie |
| `POST` | `/auth/refresh` | Public (Cookie) | Cấp mới Access Token (rotate Refresh Token) |
| `POST` | `/auth/logout` | User/Admin | Thu hồi Refresh Token hiện tại |
| `POST` | `/auth/forgot-password` | Public | Nhận `email` (tự trim), trả 200 với thông báo chung và `retryAfterSeconds`. Trả 429 với `Retry-After` khi quá giới hạn, áp dụng cho mọi email. |
| `POST` | `/auth/verify-reset-code` | Public | Nhận `email` và `code` gồm 6 chữ số. Khi hợp lệ, tiêu thụ OTP và trả `data.token`. Trả 429 với `Retry-After` khi IP quá giới hạn. |
| `POST` | `/auth/reset-password` | Public | Nhận `token` từ bước xác minh và `newPassword` (8–72 byte UTF-8). Tiêu thụ quyền đặt lại, thu hồi phiên cũ và gửi email thông báo. |
| `GET` | `/users/me` | User/Admin | Lấy thông tin hồ sơ hiện tại |
| `PUT` | `/users/me` | User/Admin | Cập nhật `fullName` (`2–120` ký tự sau trim), `timezone`, `themePreference` |
| `PUT` | `/users/me/password` | User/Admin | Đổi mật khẩu (`currentPassword`, `newPassword` `8–72` byte UTF-8 và phải khác mật khẩu hiện tại; trả `400 VALIDATION_ERROR` kèm `fieldErrors` tiếng Việt nếu sai hoặc trùng) |

### 2.2. Personal Timeline, Recurring & Conflict Detection (`F03`, `F07`, `F15`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/events?from=...&to=...` | User | Lấy danh sách sự kiện cá nhân (gồm sự kiện đơn và các buổi lịch lặp kèm `recurrenceRuleId`, `recurrenceRule`, `seriesCount`) trong khoảng ngày UTC (`from < to`, tối đa 5 năm = `1830` ngày `366 × 5` theo `EventService.MAX_LIST_RANGE`, phân biệt có chủ đích với giới hạn lịch sử `1827` ngày tại Admin; không chặn truy vấn lịch sử). Áp dụng `DEC-07`: ẩn sự kiện nhóm tương lai (`startTimeUtc > now`) của nhóm đã rời/bị xóa/giải tán, vẫn giữ sự kiện nhóm lịch sử (`startTimeUtc <= now`) ở chế độ chỉ đọc |
| `POST` | `/events` | User | Tạo sự kiện đơn tương lai (`startTimeUtc > now`, thời lượng `<= 720 giờ`, `status=SCHEDULED`, `reminderMinutes` nguyên `0–10080` với `0` là nhắc đúng giờ và không quá hạn) hoặc chuỗi lịch lặp `DAILY`/`WEEKLY` (`intervalValue` 1–30, `daysOfWeek` cho tuần, bắt buộc giới hạn `maxOccurrences` 2–52 tối đa 366 ngày địa phương hoặc `untilDateUtc` tối đa 90 ngày địa phương, tối thiểu 2 buổi, cấm tự chồng lấn). Hỗ trợ header `Idempotency-Key` (tối đa 128 ký tự, TTL 24 giờ, trả `409 IDEMPOTENCY_CONFLICT` nếu khác payload). Định tuyến di chuyển, `ONLINE` và nhắc xuất phát chưa được hỗ trợ ở chế độ dữ liệu thật |
| `GET` | `/events/:id` | Owner | Chi tiết sự kiện (kèm quy tắc lặp và số buổi trong chuỗi nếu có). Theo `DEC-07`, trả `403 FORBIDDEN` cho sự kiện nhóm tương lai của nhóm đã rời/bị xóa/giải tán, vẫn cho đọc (`200`) sự kiện nhóm lịch sử |
| `PUT` | `/events/:id?scope=SINGLE\|SERIES&confirmRegenerate=false` | Owner | Cập nhật sự kiện (mặc định `scope=SINGLE` chỉ sửa 1 buổi, chặn đổi giờ sự kiện đã bắt đầu, chặn dời tương lai về quá khứ, chặn chồng buổi khác cùng chuỗi; `scope=SERIES` chỉ cập nhật/tái sinh các buổi tương lai `SCHEDULED`, bảo toàn nguyên vẹn buổi quá khứ/đang diễn ra/`COMPLETED`/`CANCELLED` và reminder `SENT`, bảo toàn giờ địa phương qua DST, trả `409 NO_FUTURE_OCCURRENCES` nếu hết buổi tương lai, trả `409 RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED` khi đổi quy tắc trên chuỗi có buổi đã xóa riêng mà chưa gửi `confirmRegenerate=true`). Sự kiện thuộc nhóm đã rời/bị xóa/giải tán trả `403 FORBIDDEN` |
| `DELETE` | `/events/:id?scope=SINGLE\|SERIES` | Owner | Xóa một sự kiện (`SINGLE`, mặc định; đánh dấu ngoại lệ chuỗi nếu còn buổi khác) hoặc xóa các buổi tương lai `SCHEDULED` của chuỗi lặp (`SERIES`), bảo toàn buổi lịch sử/đã đóng & reminder `SENT`, tự dọn `event_reminders` và bản ghi `recurrence_rules` mồ côi (`409 NO_FUTURE_OCCURRENCES` nếu không còn buổi tương lai). Sự kiện thuộc nhóm đã rời/bị xóa/giải tán trả `403 FORBIDDEN` |
| `POST` | `/events/check-conflicts` | User | Kiểm tra lịch của người đăng nhập cho sự kiện đơn hoặc từng buổi của `recurrenceRule` (`@Valid` kiểm tra `startTimeUtc`, `endTimeUtc`, `end > start`, thời lượng `<= 720 giờ`), bỏ qua sự kiện đã hủy, sự kiện nhóm tương lai của nhóm đã rời/bị xóa/giải tán (`DEC-07`), `excludeEventId` (sửa đơn) và `excludeRecurrenceRuleId` (sửa chuỗi). Nếu giao nhau, trả `conflicts`, `conflictingOccurrenceCount` và tối đa 2 khung trống sớm nhất (`> now`) cùng thời lượng trong 24 giờ cho buổi trùng đầu tiên. Hai khoảng chỉ chạm đầu mút không xung đột. |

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
| `GET` | `/groups/:groupId/members` | Member | Danh sách thành viên, vai trò và `joinedAt` |
| `PUT` / `DELETE` | `/groups/:groupId` | Group Owner | Cập nhật / Giải tán nhóm (`DELETE` tự động hủy các reminder `PENDING` tương lai của sự kiện nhóm và bảo toàn lịch sử đã diễn ra theo `DEC-07`) |
| `POST` | `/groups/:groupId/leave` | Member | Rời nhóm (thu hồi quyền truy cập lịch nhóm tương lai, hủy ngay reminder `PENDING` tương lai của người rời, giữ nguyên lịch của các thành viên còn lại và lịch sử cá nhân đã diễn ra theo `DEC-07`) |
| `DELETE` | `/groups/:groupId/members/:userId` | Group Owner | Xóa thành viên khỏi nhóm (áp dụng cùng quy tắc thu hồi quyền và hủy reminder tương lai `DEC-07`) |
| `POST` | `/groups/:groupId/invites` | Group Owner | Tạo token mời (`MEMBER_JOIN` hoặc `GUEST_ACCESS`, bắt buộc `expiresAt > now`) |
| `GET` | `/groups/:groupId/invites` | Group Owner | Danh sách lời mời đang hoạt động |
| `DELETE` | `/groups/:groupId/invites/:inviteId` | Group Owner | Thu hồi lời mời |
| `GET` | `/public/invites/:token` | Public/Guest | Xác thực token mời, trả thông tin nhóm tối thiểu cho màn hình khách |
| `POST` | `/public/invites/:token/accept` | User | Thành viên đã đăng nhập tham gia nhóm (khôi phục lại reminder tương lai nếu tham gia lại nhóm đã rời) |
| `PUT` | `/groups/:groupId/availability` | Member | Lưu khung giờ rảnh theo ngày `Asia/Ho_Chi_Minh` (yêu cầu JWT thành viên). Chặn ngày quá khứ (`400`); trong ngày hôm nay bảo toàn nguyên bản các dòng lịch sử/đang diễn ra (`startTimeUtc <= now`) không gộp vào khoảng tương lai mới, chỉ cho thêm/sửa khoảng mới với `startTimeUtc > now` |
| `GET` | `/groups/:groupId/common-slots` | Member | Tính & trả Heatmap toàn ngày + `rankedSlots` chỉ gồm các khung tương lai (`start > now`, tự cắt phần đã trôi qua của khoảng đang diễn ra sang mốc 15 phút kế tiếp; yêu cầu JWT thành viên) |
| `GET` / `POST` | `/groups/:groupId/polls` | Member / Owner | Danh sách / Tạo phiên bình chọn (`title` 2–200 ký tự sau trim; 2–50 phương án tương lai `startTimeUtc > now`, thời lượng `<= 720 giờ`, không trùng `(startTimeUtc, endTimeUtc)` trong cùng poll; hạn nhận phiếu bắt buộc `now < closesAt < earliestOptionStart`) |
| `PUT` | `/polls/:pollId/votes` | Member / Guest | Thay tập `optionIds` của người bỏ phiếu trong một giao dịch. Chặn khi poll đã qua hạn/đóng/hủy hoặc phương án đã qua giờ (`startTimeUtc <= now`). Khách dùng `X-Guest-Token` và cookie phiên HttpOnly. |
| `POST` | `/polls/:pollId/finalize` | Group Owner | Chốt khung giờ thắng (hỗ trợ truyền `winningOptionId` khi đồng phiếu; chặn chốt phương án đã qua `startTimeUtc <= now` bằng `409 CONFLICT`; retry idempotent trả `200`; không tạo reminder quá hạn nếu còn `<= 15 phút`) & đồng bộ lịch cá nhân nguyên tử |
| `POST` | `/polls/:pollId/cancel` | Group Owner | Hủy phiên bình chọn |
| `GET` / `POST` | `/polls/:pollId/invites` | Group Owner | Xem / tạo link dành riêng cho poll (`expiresAt > now`). Thu hồi qua API lời mời của nhóm. |
| `GET` | `/public/polls/:pollId` | Guest | Đọc poll đúng phạm vi `X-Guest-Token` và phục hồi lựa chọn nếu có cookie phiên. |
| `POST` | `/public/polls/:pollId/session` | Guest | Dùng `X-Guest-Token` và `displayName` (`2–100` ký tự sau trim) để cấp hoặc dùng lại cookie phiên riêng trong trình duyệt. |

### 2.5. Smart Recommendation, Itinerary, Weather, Budget & Activity (`F09`–`F13`, `F16`, `F18`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `POST` | `/recommendations/search` | User | Lọc địa điểm/hoạt động theo sở thích, khoảng cách và ngân sách. Trả danh sách có điểm, `dataSource`, nhãn ước tính, `aiReason`, `aiSource` và `aiStatus` khi dùng dự phòng. |
| `GET` | `/weather/forecast?lat=...&lng=...&date=...` | User | Lấy dự báo thời tiết (cache Redis + fallback nếu lỗi API ngoài)  · **Chưa có controller** |
| `GET` / `POST` | `/itineraries` | User | Danh sách / Tạo lịch trình thủ công |
| `POST` | `/itineraries/generate` | User | Gọi AI Gateway sinh lịch trình có cấu trúc + validator (kiểm tra quota, fallback 429) |
| `GET` / `PUT` / `DELETE` | `/itineraries/:id` | Owner/Member | Xem / Cập nhật / Xóa lịch trình |
| `POST` | `/itineraries/:id/items` | Owner/Member | Thêm hoạt động với giờ UTC và chi phí nguyên VND |
| `PUT` | `/itineraries/:id/items/:itemId` | Owner/Member | Chỉnh sửa 1 hoạt động |
| `DELETE` | `/itineraries/:id/items/:itemId` | Owner/Member | Xóa hoạt động |
| `PUT` | `/itineraries/:id/items/reorder` | Owner/Member | Cập nhật thứ tự hiển thị từ `itemIds` |
| `PATCH` | `/itineraries/:id/items/:itemId/lock` | Owner/Member | Khóa / Mở khóa hoạt động (`isLocked`) |
| `POST` | `/itineraries/:id/regenerate` | Owner/Member | Tái tạo AI chỉ phần **chưa khóa** (giữ nguyên 100% hoạt động đã khóa) |
| `GET` / `PUT` / `PATCH` | `/itineraries/:id/budget` | Owner/Member | Xem tổng ngân sách, chia đầu người, cảnh báo vượt mức / Cập nhật hạn mức & số người |
| `POST` / `PUT` / `DELETE` | `/itineraries/:id/budget/items(/:itemId)` | Owner/Member | CRUD hạng mục chi phí |
| `GET` / `POST` | `/itineraries/:id/checklist` | Owner/Member | Danh sách / Tạo công việc checklist  · **Chưa có controller** |
| `PATCH` / `DELETE` | `/itineraries/:id/checklist/:itemId` | Owner/Member | Giao việc, đánh dấu hoàn thành, xóa  · **Chưa có controller** |
| `GET` / `PUT` | `/itineraries/:id/rsvp` | Owner/Member | Danh sách RSVP / Xác nhận tham gia (`GOING`, `MAYBE`, `DECLINED`)  · **Chưa có controller** |

Discover dùng OpenStreetMap qua Overpass quanh Hồ Hoàn Kiếm, bán kính đường chim bay tối đa 10 km. Kết quả nguồn được cache theo nhóm sở thích trong Redis 24 giờ, kể cả danh sách rỗng. Khoảng cách và ngân sách lọc trên danh sách đã cache. Chỉ trong DEV, khi nguồn lỗi, API trả kết quả từ Danh mục mẫu GROUPSYNC cùng `message`. Có thể chọn nguồn mẫu chủ động bằng `PLACES_SOURCE=catalog` ở backend dev. Điểm tối đa gồm 50 cho nhóm sở thích, 30 cho khoảng cách và 20 cho chi phí. Điểm khoảng cách và chi phí giảm theo tỷ lệ so với giới hạn. `distanceKm` và `estimatedCostVnd` có thể là `null`. Khi có giới hạn khoảng cách, loại mục chưa biết khoảng cách. Mục chưa biết giá vẫn hiển thị có nhãn, không được cộng điểm chi phí. Nguồn OSM có ghi công và liên kết giấy phép trên giao diện.

Gemini chỉ nhận mã lựa chọn, nhóm sở thích, khoảng cách, chi phí ước tính và loại không gian. `dataSource` là nguồn địa điểm. `aiSource` là nguồn của lý do đề xuất, có thể là `GEMINI`, `MOCK` hoặc `FALLBACK`. `aiStatus` phân biệt `AI_QUOTA_EXCEEDED` của GROUPSYNC, `GEMINI_RATE_LIMITED` từ HTTP 429 của Gemini, `AI_INVALID_RESPONSE`, `AI_TIMEOUT` và `AI_UNAVAILABLE`. `message` giải thích lý do dự phòng. Nếu không có bản dự phòng hợp lệ, API trả `429 AI_QUOTA_EXCEEDED` hoặc `503 EXTERNAL_SERVICE_UNAVAILABLE` kèm lý do.

Backend dev mặc định dùng `AI_PROVIDER_MODE=mock`. Chế độ `gemini` đọc `GEMINI_API_KEY` và `GEMINI_MODEL` ở backend. `AI_USER_DAILY_LIMIT`, `AI_DAILY_LIMIT`, `AI_MINUTE_LIMIT` là giới hạn của ứng dụng tính theo mốc UTC. `AI_TIMEOUT_MS` áp dụng cho vòng gọi HTTP. Log chỉ ghi metadata, gồm phiên bản prompt, nguồn, trạng thái, độ trễ, số token và mã lỗi.

Staging và prod dùng Gemini và osm-live. Nếu không có nguồn thật, trả lỗi có kiểm soát. MockAiClient không có trong hai profile này. Không đưa khóa vào build frontend.

Lịch trình AI có phiên bản prompt `itinerary-v2`. `windowStart` và `windowEnd` là khung giờ yêu cầu theo `HH:mm` giờ Việt Nam (`Asia/Ho_Chi_Minh`). Backend dùng `Clock` UTC để chặn `planDate` quá khứ, chặn `windowStart <= now` (không tự ý dịch khung giờ người dùng chọn), chặn thêm hoạt động quá khứ / dời hoạt động về quá khứ / đổi giờ mục đã bắt đầu và chặn xác nhận `DRAFT → CONFIRMED` khi lịch trình đã quá hạn. Backend kiểm định đầy đủ kết quả AI và bản dự phòng (tiêu đề sau trim `1..200`, `start > now`, `end > start`, không chồng giờ, chi phí lấy từ nguồn ứng viên Backend `0..MAX_VND`) trước khi chuyển sang UTC và lưu. Hai hoạt động liền kề hợp lệ. Hoạt động chồng giờ trả `409 CONFLICT`. Trạng thái `COMPLETED` khóa toàn bộ chỉnh sửa/tái tạo hoạt động (`409 CONFLICT`) nhưng vẫn giữ mở tab Ngân sách để ghi nhận thực chi sau chuyến đi; trạng thái `CANCELLED` khóa cả hoạt động lẫn ngân sách (`409 CONFLICT`) và giữ quyền đọc lịch sử. DEV/test dùng danh mục mẫu Hà Nội. Staging và prod lấy địa điểm Hà Nội có chi phí từ Overpass, tối đa 12 ứng viên; dữ liệu nguồn/cache lỗi hoặc trùng lặp bị lọc bỏ trước khi lưu Redis. `POST /recommendations/search` yêu cầu `maxDistanceKm > 0` và `<= 10`, `maxBudgetVnd` là số nguyên `0..MAX_VND`; bản MVP cố định tâm tìm kiếm quanh Hồ Hoàn Kiếm (`21.0287, 105.8523`), từ chối tường minh (`400`) tọa độ thiếu cặp, vượt miền hoặc tọa độ tùy chỉnh ngoài tâm mặc định thay vì âm thầm bỏ qua.

Ngân sách tính tổng từ các khoản chi đã nhập ở tab Ngân sách. `estimatedAmount: null` nghĩa là chưa biết giá, `0` nghĩa là đã xác nhận miễn phí. Tổng dự kiến bỏ qua giá chưa nhập và báo `missingEstimateCount`. `totalActual` cộng riêng các khoản có thực chi. `perPersonEstimated` là thương nguyên và `remainderVnd` là số đồng còn dư, lần lượt cộng thêm 1 ₫ cho từng người đến hết phần dư. Theo `DEC-08`, hệ thống tách riêng cảnh báo vượt dự kiến (`overBudget`, `remainingVnd`, `excessVnd`, `usagePercent`) và cảnh báo vượt chi tiêu thực tế (`actualOverBudget`, `actualRemainingVnd`, `actualExcessVnd`, `actualUsagePercent`); mỗi cảnh báo chỉ bật khi tổng tương ứng lớn hơn hẳn hạn mức (`==` không vượt), không bao giờ chặn lưu khoản chi thực tế vượt hạn mức. Kế hoạch mới tạo bằng AI lấy hạn mức và số người từ form. Kế hoạch cũ chưa có cấu hình dùng mặc định 0 ₫ và 1 người cho tới khi cập nhật.

Nếu frontend đặt riêng `VITE_MOCK_PASSTHROUGH`, thêm `recommendations` vào danh sách để màn Khám phá gọi Spring Boot với chế độ AI do backend chọn.

### 2.6. Notification, Analytics & Pilot Feedback (`F14`, `F17`, `T61`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/notifications` | User | Danh sách thông báo (filter `unreadOnly`, trả kèm `unreadCount`) |
| `PATCH` | `/notifications/:id/read` | Owner | Đánh dấu 1 thông báo đã đọc |
| `PATCH` | `/notifications/read-all` | User | Đánh dấu tất cả đã đọc |
| `GET` | `/analytics/summary?from=...&to=...` | User | Tổng thời gian theo danh mục/nhóm & tỷ lệ hoàn thành  · **Chưa có controller** |
| `POST` | `/feedbacks` (alias `/feedback`) | User/Admin | Gửi phản hồi pilot (`category` mặc định `OTHER`, `rating` 1..5 tùy chọn, `message` 10..2000 ký tự, `pagePath` tương đối tối đa 200 ký tự tự động bỏ `?query`/`#fragment`, trả `201 Created` và `Cache-Control: no-store`) |

### 2.7. Admin Portal & System Health (`F34`)
| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/health` | Public | Actuator tổng hợp, 200 UP hoặc 503 DOWN. Không trả chi tiết phụ thuộc, không kiểm tra SMTP, AI hoặc OSM |
| `GET` | `/admin/health/ping` | ADMIN | Xác minh RBAC |
| `GET` | `/admin/dashboard` | `ROLE_ADMIN` | KPIs tổng quan (tổng user, active/locked, tổng nhóm, AI calls hôm nay, feedback mới, xu hướng 7 ngày UTC) |
| `GET` | `/admin/users` | `ROLE_ADMIN` | Danh sách user (search, filter role/status, sort, pagination) |
| `GET` | `/admin/users/:id` | `ROLE_ADMIN` | Chi tiết user (không lộ `passwordHash`, token hay lịch cá nhân) |
| `PATCH` | `/admin/users/:id/status` | `ROLE_ADMIN` | Khóa / Mở khóa user (`status`, `reason` bắt buộc; chặn khóa admin cuối; thu hồi phiên ngay; ghi Audit Log) |
| `GET` | `/admin/groups` | `ROLE_ADMIN` | Danh sách metadata nhóm chỉ đọc (chỉ tên, owner, số thành viên, ngày tạo, trạng thái; `search <= 255` ký tự, lọc `status`, sắp xếp whitelist, phân trang; phương thức ghi trả `405 METHOD_NOT_ALLOWED`) |
| `GET` | `/admin/groups/:id` | `ROLE_ADMIN` | Chi tiết metadata nhóm chỉ đọc (không trả events/itineraries/polls; phương thức ghi trả `405 METHOD_NOT_ALLOWED`) |
| `GET` | `/admin/audit-logs` | `ROLE_ADMIN` | Tra cứu nhật ký kiểm toán chỉ đọc (ứng dụng ghi theo quy ước chỉ thêm mới, chưa khóa bất biến bằng trigger/quyền tầng DB; lọc `actor <= 255`, `action <= 80`, `targetType <= 50`, `from`/`to` theo ISO-8601 UTC hoặc `YYYY-MM-DD` nửa mở `< ngày kế tiếp`, phân trang; `POST`/`PUT`/`DELETE` trả `405 METHOD_NOT_ALLOWED`) |
| `GET` | `/admin/ai-usage` | `ROLE_ADMIN` | Thống kê lượt gọi AI theo cửa sổ `days` (`1..30`, mặc định 7 ngày UTC), quota Redis sống (`usedToday` chỉ tính hạn mức Gemini, không trộn `MOCK`), khóa khẩn cấp, lỗi/429, tỷ lệ fallback, phân bổ provider và danh sách `recentLogs` metadata (không trả `userId`, email hay prompt; phương thức ghi trả `405`) |
| `GET` | `/admin/health` | `ROLE_ADMIN` | Trạng thái 8 thành phần hệ thống (`backend`, `database`, `redis`, `reminders`, `ai_gateway`, `places_provider`, `email_smtp`, `weather_provider`): probe trực tiếp cục bộ DB/Redis/Reminders, đánh giá cấu hình nội bộ cho dịch vụ ngoài (**0 gọi mạng ngoài**, không bịa `uptimePercent`, không lộ chuỗi kết nối/bí mật; luôn trả `200` kèm trạng thái từng thành phần `UP`/`DEGRADED`/`DOWN`) |
| `GET` / `PATCH` | `/admin/feedbacks(/:id)` | `ROLE_ADMIN` | Danh sách phản hồi pilot có tìm kiếm (escape `%`/`_`), lọc `status`/`category`/`rating`/`from`/`to` (nửa mở `< ngày kế tiếp` cho `YYYY-MM-DD`), sắp xếp whitelist và phân trang (`LEFT JOIN` giữ phản hồi ẩn danh); `PATCH` cập nhật trạng thái (`NEW`, `IN_REVIEW`, `RESOLVED`, `DISMISSED`) + `adminNote` (`<= 500` ký tự, bỏ qua trường giữ nguyên, `""` xóa ghi chú) và ghi Audit Log `FEEDBACK_UPDATED` trong cùng giao dịch (`PUT`/`DELETE` trả `405`) |

---

## 3. Chiến lược Mock API Tập trung (Frontend-First Development)

### 3.1. Kiến trúc chuyển đổi không chạm code Component
- Mọi Component chỉ gọi các hook TanStack Query → các hàm trong `frontend/src/services/endpoints/*.api.ts` → `apiClient` (Axios).
- **Tuyệt đối cấm** hardcode dữ liệu giả trực tiếp trong các file `.tsx` của trang hay component.
- Lớp Mock tập trung tại `frontend/src/mocks/` sử dụng **MSW (Mock Service Worker)** chặn ở tầng network đúng các URL `/api/v1/*`:
  - Trong `src/main.tsx`:
    ```ts
    if (import.meta.env.DEV && import.meta.env.MODE === 'development' && env.apiMode === 'mock') {
      const { worker } = await import('@/mocks/browser');
      await worker.start({ onUnhandledRequest: 'bypass' });
    }
    ```
  - Staging và production luôn gọi `/api/v1` cùng origin. Vite chỉ đưa biểu tượng và manifest từ public vào bản dựng. Nginx trả 404 cho `/mockServiceWorker.js`. Kiểm tra lại cả bundle và Network sau mỗi lần thay cấu hình.
  - Với development, đặt `VITE_API_MODE=real` trong `.env.local` để gọi backend. Khi dùng mock, xem `VITE_MOCK_PASSTHROUGH` và các quy tắc chuyển tiếp của từng module trong `src/mocks`. Vitest khởi động MSW riêng trong tiến trình kiểm thử.

### 3.2. Khả năng mô phỏng của Mock API
- **In-memory Stateful Store (`mocks/db.ts`):** Seed sẵn đầy đủ tài khoản mẫu (`user@groupsync.vn`, `admin@groupsync.vn`), sự kiện cá nhân, nhóm, lời mời khách, heatmap, poll, kết quả Discover, lịch trình AI, ngân sách, checklist, thông báo, audit logs, AI usage và phản hồi pilot — hỗ trợ CRUD thật trong phiên trình duyệt (tạo/sửa/xóa/vote/khóa user phản ánh ngay lập tức).
- **Mô phỏng trạng thái đặc thù qua Query/Header hoặc Dev Controls nhỏ (chỉ hiện ở `DEV`):**
  - Độ trễ mạng giả lập (`300–600ms`) để test Skeleton & Submitting state.
  - Kịch bản lỗi: `empty` (danh sách rỗng), `400` (validation fieldErrors), `401` (session expired), `403` (permission denied), `409` (conflict / poll đã chốt), `429` (AI hết quota → test UI fallback), `network-error` (mất mạng → test Retry).
  - Kịch bản nghiệp vụ đặc thù: kiểm tra xung đột trả giờ thay thế, khóa hoạt động rồi regenerate chỉ đổi mục chưa khóa, Admin không thể tự khóa Admin cuối cùng.
