# GROUPSYNC – AI-Powered Collaborative Planning & Scheduling Platform

Nền tảng quản lý thời gian cá nhân, lập lịch nhóm, gợi ý hoạt động & lịch trình AI, quản lý ngân sách, checklist/RSVP, thống kê thời gian và Admin Portal.

## 1. Tài liệu dự án

- [Kế hoạch chính thức](./GROUPSYNC_Master_Production_Ready.xlsx) đã bao gồm T105–T115. Ngày 23/12/2026 có 110 mã duy nhất, loại 14 mã tuần 0. **50/96 mã đủ bằng chứng L7 (52,08%)**, còn 46 mã (T85 đạt L7 ở [mục 9](./docs/06-testing-and-progress-tracking.md), T86 đạt L7 ở [mục 10](./docs/06-testing-and-progress-tracking.md), T87 đạt L7 ở [mục 12](./docs/06-testing-and-progress-tracking.md), T88 đạt L7 ở [mục 13](./docs/06-testing-and-progress-tracking.md), T89 đạt L7 ở [mục 14](./docs/06-testing-and-progress-tracking.md), T90 đạt L7 ở [mục 15](./docs/06-testing-and-progress-tracking.md), T74 giữ trạng thái đang làm). Giữ mốc lịch sử **46/85** và [Excel gốc](./GROUPSYNC_Final_Admin_Travel_PWA.xlsx) để đối chiếu. Xem [CI nghiệm thu T18](https://github.com/vvd-110106/GROUPSYN/actions/runs/50494773110) và [bằng chứng tại mục 7](./docs/06-testing-and-progress-tracking.md).
- [docs/01-scope-and-task-matrix.md](./docs/01-scope-and-task-matrix.md) — 12 module và Admin, 99 mã gốc ở mục 4 và 11 mã bổ sung ở mục 7. Có thể bổ sung nghiệp vụ và điều chỉnh mẫu số khi chủ dự án duyệt.
- [docs/02-architecture-and-tech-stack.md](./docs/02-architecture-and-tech-stack.md) — Kiến trúc Modular Monolith và công nghệ.
- [docs/03-database-design-mysql.md](./docs/03-database-design-mysql.md) — Thiết kế 24 bảng MySQL 8.4, ERD, Flyway (`backend/src/main/resources/db/migration/`) và Dev Seed (`database/seed/dev_seed.sql`).
- [docs/04-ui-ux-and-design-system.md](./docs/04-ui-ux-and-design-system.md) — Link Figma chính thức, đánh giá UI/UX, Design System và Shared Components.
- [docs/05-api-contract-and-mock-strategy.md](./docs/05-api-contract-and-mock-strategy.md) & [docs/openapi/openapi.yaml](./docs/openapi/openapi.yaml) — REST API Contract & chiến lược MSW Mock API.
- [docs/06-testing-and-progress-tracking.md](./docs/06-testing-and-progress-tracking.md) — Chiến lược kiểm thử, tiến độ `L0`–`L8` và bằng chứng nghiệm thu. L7 theo từng mã chưa xác nhận khả năng vận hành hằng ngày.

Ưu tiên giải pháp miễn phí. Kiểm tra User, Admin, API, cơ sở dữ liệu, AI và tích hợp ngoài, lịch trình, thông báo, PWA và hạ tầng trong môi trường phù hợp. Chỉ dùng mock để phát triển hoặc kiểm thử có kiểm soát. Không tính hoàn thành khi ẩn chức năng.

---

## 2. Yêu cầu môi trường & Kiểm tra công cụ

- **JDK 21 LTS** (Eclipse Temurin 21 hoặc Microsoft Build of OpenJDK 21 — bắt buộc, `maven-enforcer-plugin` khóa `[21,22)`, không dùng JDK 25).
- **Node.js 22 LTS** (`>= 20.19`) và `npm`.
- **Docker Desktop** (MySQL 8.4 & Redis 7.4).
- **MySQL Workbench 8.0+** (quản lý Database GROUPSYNC).

Kiểm tra nhanh công cụ bằng Terminal:

```powershell
# Kiểm tra Java 21 (nếu máy cài nhiều JDK, trỏ JAVA_HOME tới thư mục JDK 21 trước)
# $env:JAVA_HOME = "<đường-dẫn-thư-mục-jdk-21>"
# $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
java -version
javac -version

# Kiểm tra Maven Wrapper
cd backend
.\mvnw.cmd -version
cd ..

# Kiểm tra Node.js và npm
node -v
npm -v
```

---

## 3. Cấu hình Environment Variables

- **Root `.env` (dùng cho Docker Compose và Backend):**
  ```powershell
  if (-not (Test-Path .env)) { Copy-Item .env.example .env }
  ```
  Điền `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD` và `JWT_SECRET` (tối thiểu 32 ký tự) trong `.env`. File `.env` đã được loại trừ trong `.gitignore`. Spring Boot mặc định dùng profile `dev` (`spring.profiles.default: dev` trong `application.yml`) và chỉ nạp `.env` / `../.env` trong `backend/src/main/resources/application-dev.yml` (không tự nạp `.env` dev sang `test`, `staging` hoặc `prod`).
- **Frontend `frontend/.env.local` (tùy chọn ghi đè cấu hình mặc định trong `frontend/.env.example`):**
  ```powershell
  if (-not (Test-Path frontend\.env.local)) { Copy-Item frontend\.env.example frontend\.env.local }
  ```
  - Chạy với **MSW Mock API**: đặt `VITE_API_MODE=mock` (mặc định).
  - Chạy với **Backend thực tế**: đặt `VITE_API_MODE=real` và `VITE_API_BASE_URL=http://localhost:8080/api/v1`.

---

## 4. Khởi động dự án bằng câu lệnh chuẩn

| Dịch vụ local | Địa chỉ sử dụng trên Windows |
|---|---|
| Frontend Vite | `http://localhost:5173` |
| Backend Spring Boot | `http://localhost:8080` |
| MySQL Docker (Workbench và backend) | `127.0.0.1:3307` |
| Redis Docker | `127.0.0.1:6379` |
| Mailpit (SMTP kiểm thử) | `127.0.0.1:1025` |
| Mailpit (hộp thư kiểm thử) | `http://localhost:8025` |

Docker ánh xạ cổng Windows `3307` tới cổng MySQL `3306` bên trong container. Cấu hình production kết nối MySQL theo địa chỉ của môi trường triển khai.

### Bước 1: Khởi động MySQL 8.4 & Redis 7.4 (Docker Compose)
Mở **Docker Desktop** (trạng thái *Engine running*), sau đó chạy tại thư mục gốc:
```powershell
docker compose up -d
docker compose ps
```
Kiểm tra cả hai dịch vụ báo healthy. Không nhập mật khẩu Redis trực tiếp vào dòng lệnh.

### Bước 2: Khởi động Backend (Spring Boot + JDK 21)
Spring Boot tự động nạp `../.env` và chạy Flyway Migration `V1`–`V5` lên MySQL 8.4:
```powershell
cd backend
.\mvnw.cmd spring-boot:run
```
Kiểm tra các endpoint nền tảng:
- Health Check: `http://localhost:8080/api/v1/health`
- Actuator Health (MySQL & Redis): `http://localhost:8080/actuator/health`
- Swagger UI: `http://localhost:8080/swagger-ui.html`

### Bước 3: Khởi động Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
Mở trình duyệt tại `http://localhost:5173`.
- **Chế độ MSW Mock API (mặc định trong DEV):** chạy trực tiếp `npm run dev` với `VITE_API_MODE=mock`.
- **Chế độ Backend thực tế:** khởi động Docker + Backend trước, đặt `VITE_API_MODE=real` trong `frontend/.env.local` (hoặc chạy `$env:VITE_API_MODE="real"; npm run dev`).

### Gửi mã quên mật khẩu qua Gmail cá nhân

1. Bật [Xác minh 2 bước](https://myaccount.google.com/signinoptions/two-step-verification) cho tài khoản Gmail cá nhân dùng để gửi. Tạo [Mật khẩu ứng dụng](https://myaccount.google.com/apppasswords) cho GROUPSYNC.
2. Điền các dòng dưới đây trong file `.env` ở thư mục gốc. Dùng cùng địa chỉ Gmail cho `MAIL_USERNAME` và `MAIL_FROM`. Điền Mật khẩu ứng dụng vào `MAIL_PASSWORD`, nhập liền 16 ký tự.

```dotenv
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USERNAME=your_account@gmail.com
MAIL_PASSWORD=
MAIL_FROM=your_account@gmail.com
MAIL_SMTP_AUTH=true
MAIL_SMTP_STARTTLS=true
# Chỉ bật đồng thời hai biến dưới đây sau khi xác minh hạn mức miễn phí của hộp thư dùng thử (mặc định khóa để bảo vệ 0 VNĐ)
MAIL_ALLOW_EXTERNAL_SMTP=true
MAIL_APPROVED_EXTERNAL_HOSTS=smtp.gmail.com
```

3. Dừng phiên backend đang chạy rồi chạy lại `.\mvnw.cmd spring-boot:run` từ thư mục `backend`. Kiểm tra dòng `SMTP đang dùng smtp.gmail.com:587` lúc khởi động. Các biến môi trường đã đặt trong cửa sổ PowerShell có thể ghi đè giá trị trong `.env`.
4. Để Auth gọi Spring Boot và các module chưa có backend tiếp tục dùng MSW, chạy Vite từ `frontend` với `VITE_API_MODE=mock`, `VITE_MOCK_PASSTHROUGH=auth,calendar,groups` và `VITE_API_BASE_URL=http://localhost:8080/api/v1`. Mở `http://localhost:5173/login` rồi bấm **Quên mật khẩu?** và nhập địa chỉ đã đăng ký của tài khoản thử GROUPSYNC.

Dòng `SMTP smtp.gmail.com đã chấp nhận thư` xác nhận Gmail đã tiếp nhận yêu cầu gửi. Kiểm tra hộp thư hoặc thư rác của người nhận để xác nhận thư đã đến. Tài khoản Gmail cá nhân chịu [hạn mức gửi của Gmail](https://support.google.com/mail/answer/22839). GROUPSYNC dùng duy nhất máy chủ SMTP đã cấu hình.

### Thử gửi mã quên mật khẩu với Mailpit

Tại thư mục gốc, chạy `docker compose --profile mail up -d`. Để chọn Mailpit, dùng `MAIL_HOST=localhost`, `MAIL_PORT=1025`, `MAIL_FROM=no-reply@groupsync.local`, để trống `MAIL_USERNAME`, `MAIL_PASSWORD` và đặt `MAIL_SMTP_AUTH=false`, `MAIL_SMTP_STARTTLS=false`. Khởi động lại backend, dùng cùng cấu hình frontend và xem mã ở `http://localhost:8025`. Docker dùng `MAILPIT_SMTP_PORT` để ánh xạ cổng SMTP của Mailpit trên Windows.

---

## 5. Kết nối MySQL Workbench

Tạo kết nối riêng (không ghi đè `Local instance MySQL80`):
- **Connection Name:** `GROUPSYNC - MySQL Docker`
- **Connection Method:** `Standard TCP/IP`
- **Hostname** `127.0.0.1` · **Port** `3307`
- **Username:** `groupsync_user` · **Default Schema:** `groupsync`
- **Password:** Giá trị `MYSQL_PASSWORD` trong file `.env` cục bộ

Truy vấn kiểm tra nhanh:
```sql
SELECT VERSION(), DATABASE(), @@time_zone;
SHOW TABLES;
SELECT installed_rank, version, description, success FROM flyway_schema_history ORDER BY installed_rank;
```

---

## 6. Kiểm thử, Build & Dừng dịch vụ

### Backend (Unit Test, Integration Test & Build)
```powershell
cd backend
# Chạy toàn bộ Unit Test & Integration Test (Spring Boot context, JPA EntityMapping, Security, Health)
.\mvnw.cmd test "-Dapi.version=1.44"

# Build Production JAR (bỏ qua test khi đã chạy bước trên)
.\mvnw.cmd package -DskipTests
```

### Frontend (Typecheck, Lint, Unit/Component/Mock Test, E2E & Build)
```powershell
cd frontend
# Kiểm tra TypeScript & ESLint
npm run typecheck
npm run lint

# Chạy Unit Test, Component Test & MSW Mock API Test (Vitest)
npm run test

# Smoke có MSW chỉ dành cho DEV. Test thật cần biến bật tương ứng trong từng spec.
npx playwright test smoke.spec.ts

# Build Production
npm run build
```

### Dừng ứng dụng & Infrastructure
- Dừng Backend / Frontend: nhấn `Ctrl + C` tại cửa sổ Terminal đang chạy `mvnw spring-boot:run` hoặc `npm run dev`.
- Dừng MySQL & Redis an toàn (giữ nguyên volume và dữ liệu — **không dùng `-v`**):
  ```powershell
  docker compose stop
  ```

---

## 7. Xử lý lỗi thường gặp

- **Maven Enforcer báo sai phiên bản Java (`[21,22)`):** Kiểm tra `java -version` và trỏ `JAVA_HOME` về thư mục JDK 21 LTS.
- **Docker báo `read-only file system` / thiếu dung lượng:** Giải phóng dung lượng ổ `C:` (>= 10GB) và khởi động lại Docker Desktop.
- **Workbench đang dùng cổng 3306:** Sửa kết nối `GROUPSYNC - MySQL Docker` sang `127.0.0.1:3307`.

## 8. Staging Alpha

T39 chưa nghiệm thu. Chạy local và smoke trên máy triển khai độc lập là hai bước riêng. Chỉ thử tài khoản do nhóm kiểm soát. Không dùng secrets, DB, volume hoặc dữ liệu người dùng dev. Mỗi môi trường có project Compose, nguồn bí mật và bản sao lưu riêng. Giữ kết quả kiểm thử ngoài Git.

### Chuẩn bị

- Dùng máy Linux có Docker Compose. Tạo tệp cấu hình riêng ngoài repository theo [mẫu](.env.staging.example), chỉ tài khoản triển khai được đọc. Không dùng lại tên project dev. Dùng mật khẩu ngẫu nhiên riêng cho MySQL root, user ứng dụng và Redis, JWT ngẫu nhiên tối thiểu 32 byte. Lưu lại an toàn. Biến môi trường shell ưu tiên hơn tệp. Tránh in `docker compose config` đầy đủ.
- Chọn `STAGING_ORIGIN` đúng origin trình duyệt, không thêm dấu gạch cuối. Chỉ dùng `http://localhost:18080` để thử tại máy. Người dùng từ thiết bị khác cần tên miền HTTPS. Cookie refresh là HttpOnly, Secure, SameSite=Lax, giới hạn đường dẫn xác thực. Không hạ Secure. Không tự tạo admin hoặc tài khoản mẫu. Khi cần admin, sử dụng cơ chế bootstrap đã duyệt và bỏ thông tin bootstrap ngay sau khi cấp.
- Chỉ cấp biến `STAGING_MAIL_*` khi có SMTP cho phép xác thực và STARTTLS. Thiếu cấu hình hoặc giữ `STAGING_MAIL_ALLOW_EXTERNAL_SMTP=false` (mặc định) thì OTP ngoài chưa được gửi. Không cung cấp `STAGING_GEMINI_API_KEY` và giữ `STAGING_AI_ALLOW_EXTERNAL_CALLS=false`, `STAGING_PLACES_ALLOW_EXTERNAL_CALLS=false` (mặc định) nếu chưa xác minh điều kiện 0 VNĐ và chưa được phép gọi. Sự tồn tại của API key không tự kích hoạt lời gọi dịch vụ ngoài. Các tích hợp ngoài không nằm trong kết quả health.
- Backend Dockerfile dùng JDK 21 và Maven Wrapper để đóng gói, chép JAR vào JRE 21 chạy bằng UID 10001. Frontend dùng Node 22, npm ci, tsc và Vite staging, chép dist vào Nginx. Hai .dockerignore chỉ cho phép đầu vào build. Không chép .env. Không đặt khóa phía máy chủ vào biến VITE.
- Nginx trả index.html cho đường dẫn SPA, 404 cho tài nguyên thiếu và mockServiceWorker.js. /api/ được chuyển nguyên đường dẫn qua DNS của Docker tới backend:8080. Trình duyệt dùng /api/v1 cùng origin. Không cache HTML lâu hoặc ghi URL chứa token mời vào access log.

Ví dụ cho máy thử riêng, thay đường dẫn tệp và dùng cùng tên project trong mọi lệnh.

```sh
docker compose --env-file /etc/groupsync/staging.env -p groupsync-staging -f docker-compose.staging.yml config --quiet
docker compose --env-file /etc/groupsync/staging.env -p groupsync-staging -f docker-compose.staging.yml up -d --build --wait --wait-timeout 240
docker compose --env-file /etc/groupsync/staging.env -p groupsync-staging -f docker-compose.staging.yml ps
```

Compose chỉ công bố HTTP trên loopback. MySQL 8.4 dùng schema groupsync_staging, Redis 7.4 bật AOF. Các volume đặt theo project. Flyway chạy V1–V5 rồi Hibernate kiểm tra lược đồ. Profile staging nhập thiết lập chung từ prod, tài liệu YAML thứ hai đặt lại JDBC và Redis cho staging. Chỉ chạy profile này trong stack cách ly. Ứng dụng chờ cả hai dịch vụ healthy. Log local xoay 3 tệp 10 MB mỗi container. Chính sách unless-stopped phục hồi khi tiến trình thoát, không tự khắc phục trạng thái unhealthy.

### Trước khi mở cho người thử

1. Chọn DNS và máy chủ, cấp chứng chỉ, xác minh gia hạn. Nginx hỗ trợ gắn thư mục chỉ đọc /etc/nginx/tls có tệp .conf chứa listen 443 ssl, ssl_certificate và ssl_certificate_key trỏ tới chứng chỉ ngoài image. Khai báo mount và ánh xạ cổng TLS trên máy triển khai sau khi duyệt hạ tầng. Chỉ mở HTTPS cho nhóm thử. Nếu kết thúc TLS tại proxy khác, phải cấu hình lại nguồn tin cậy, IP khách và giao thức chuyển tiếp. Thử rate limit từ hai IP trước khi mở.
2. Kiểm tra /api/v1/health qua proxy và trong mạng Docker. Khi MySQL, Redis, ổ đĩa hoặc job không sẵn sàng, điều tra lỗi bằng trace ID. Job quét mỗi 15 giây, tối đa 100 mục, cảnh báo qua health sau 60 giây không hoàn tất lô thành công. Theo dõi thêm backlog, lỗi từng mục, dung lượng, chứng chỉ và độ trễ. Chưa có cảnh báo gửi ra ngoài. Không ghi cookie, mật khẩu, OTP, prompt hay URL nhạy cảm.
3. Tạo dữ liệu thử. Kiểm tra đăng nhập, refresh, link mời, QR, ICS, đọc nhắc lịch, khóa tài khoản và quyền truy cập bằng hai phiên độc lập. Thử tải lại đường dẫn sâu, mất mạng và khởi động lại. DevTools phải thấy API cùng origin, không có MSW hoặc dữ liệu giả. Dùng tài khoản riêng cho OTP thật. Không dùng tài khoản người khác.
4. Sao lưu trước đổi phiên bản và theo lịch. Dùng mysqldump với single-transaction, routines, triggers, events và thông tin kết nối lấy từ kho bí mật. Mã hóa bản sao ngoài máy chủ, kiểm tra khả năng đọc và thời gian lưu. Bảo toàn AOF Redis đồng nhất nếu cần phục hồi quota và trạng thái tạm. Đặt thời hạn phục hồi và mức mất dữ liệu chấp nhận được trước pilot.
5. Phục hồi trên project và volume mới, ngắt gửi email và AI. Xác minh lịch sử Flyway, số bản ghi, quyền, thời gian UTC, nhắc lịch và khóa chống trùng. Không đưa OTP hay phiên hết hạn trở lại sử dụng. Chỉ chuyển lưu lượng sau khi smoke đạt.
6. Dùng RELEASE_TAG bất biến theo bản phát hành cho cả hai image. Khi cần rollback, dừng ghi, chọn cặp image cũ đã kiểm tra tương thích schema rồi chạy up với --no-build. Nếu không tương thích, phục hồi bản sao vào stack mới. Không sửa migration đã áp dụng. Đo thời gian phục hồi, kiểm tra lại health và nghiệp vụ trước khi mở ghi.

### Luồng đọc code

Từ DashboardPage, query lịch gọi eventsApi.list trong services/endpoints/events.api.ts với from và to theo cửa sổ bảy ngày của trình duyệt. services/apiClient.ts lấy baseURL từ app/env.ts, gắn JWT và phối hợp refresh. Nginx chuyển GET /api/v1/events tới EventController.list. EventService.list nhận userId từ principal, kiểm tra khoảng thời gian rồi gọi EventRepository.findInRange. MySQL lọc theo chủ sở hữu và hai mốc giao nhau. EventResponse được bọc trong ApiResponse. React Query lưu theo tài khoản và khoảng thời gian. Dashboard lọc lịch hủy, xác định lịch hôm nay và mở CalendarPage bằng eventId. Múi giờ hồ sơ khác trình duyệt cần nghiệm thu riêng.

## 9. Dịch vụ và điều kiện vận hành

> **Ràng buộc ngân sách bắt buộc — 0 VNĐ:** GROUPSYNC là dự án cá nhân học tập/portfolio với ngân sách **0 VNĐ** xuyên suốt vòng đời. Chỉ sử dụng dịch vụ **nhóm 1 (miễn phí hoàn toàn)** hoặc **nhóm 2 (miễn phí có hạn mức và chặn khi hết)** sau khi xác minh; nghiêm cấm bật billing, thêm thẻ thanh toán, dùng gói vượt mức/trial tự gia hạn, hoặc dùng API key thật khi chạy kiểm thử (xem chi tiết tại [AGENTS.md](AGENTS.md#0-quy-tắc-bắt-buộc-cao-nhất--ngân-sách-0-vnđ)). Giới hạn quota nội bộ không thay thế xác minh chi phí từ nhà cung cấp.

Đối chiếu T74 ngày 19/12/2026. Các con số dưới đây là mức công bố hoặc cấu hình ứng dụng. Chưa xác nhận hạn mức, billing hay chi phí tài khoản GROUPSYNC. Mục tiêu không phát sinh phí, giữ các tích hợp có rủi ro tính phí ở trạng thái chưa cấp khóa cho pilot. Xem [bằng chứng và kế hoạch thử ở mục 8](docs/06-testing-and-progress-tracking.md).

| Dịch vụ và vị trí | Trạng thái, giới hạn và điều kiện sử dụng | Dữ liệu, dự phòng và chi phí |
|---|---|---|
| Gemini · `GeminiAiClient`, `RecommendationService`, `ItineraryGenerator` | T38 có lần sinh lịch thật với `gemini-3.1-flash-lite`. [Giới hạn](https://ai.google.dev/gemini-api/docs/rate-limits) theo project, model và tier, RPD đổi ngày lúc 00:00 giờ Thái Bình Dương. [Giá Standard](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) có mức miễn phí, mức trả phí cho một triệu token văn bản là 0,25 USD đầu vào và 1,50 USD đầu ra kể cả suy luận. | [Điều khoản](https://ai.google.dev/gemini-api/terms) giới hạn tuổi, mục đích và khu vực. Dữ liệu miễn phí có thể được dùng để cải thiện dịch vụ và được người đánh giá đọc. Không gửi dữ liệu cá nhân, nhạy cảm hoặc bí mật. Chưa đủ điều kiện mở cho người dùng thật. [Giới hạn chi tiêu](https://ai.google.dev/gemini-api/docs/billing#project-spend-caps) có độ trễ. |
| Địa điểm · `OsmPlacesClient`, `PlaceDiscovery`, `DiscoverPage` | Adapter Overpass quanh Hồ Hoàn Kiếm bán kính 10 km, chưa kiểm chứng máy chủ thật. Hiển thị [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright). [Máy chủ công cộng](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) hướng dẫn khoảng 10.000 truy vấn và dưới 1 GB/ngày, có thể từ chối tải. | Chỉ gửi vùng cố định và danh mục. Redis lưu kết quả 24 giờ, lỗi nguồn 1 phút. Dev có danh mục mẫu ghi nhãn. Staging và prod dùng `osm-live`, báo lỗi khi nguồn hỏng. Chọn nguồn được phép hoặc tự vận hành trước khi dùng làm backend thường xuyên, dự trù chi phí riêng. |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) và [tile OSM](https://operations.osmfoundation.org/policies/tiles/) | Không tìm thấy tích hợp. Máy chủ Nominatim công cộng tối đa 1 yêu cầu/giây toàn ứng dụng, nhận diện client, ghi công, cache và cấm autocomplete. | Không gửi địa chỉ riêng. Nếu dùng tile công cộng phải ghi công, tôn trọng cache HTTP hoặc tối thiểu 7 ngày khi không đọc được header, không tải hàng loạt. Không mặc định được phục vụ lâu dài. |
| Di chuyển · `travelUtils.ts`, T94 | [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) mở chỉ đường ngoài bằng điểm đi và đến, không cần API key. Chưa có adapter định tuyến OpenRouteService. | Chỉ mở liên kết khi người dùng chọn. Trước khi gửi tọa độ cho ORS cần xác nhận [gói HeiGIT](https://account.heigit.org/info/plans), [điều khoản](https://account.heigit.org/info/tos), hạn mức Directions, quyền lưu, ghi công ORS và OSM, phương tiện hỗ trợ và phí. Chưa xác nhận tài khoản. Dự phòng ETA thủ công theo T94. |
| Thời tiết · T53–T54 | Chưa có adapter. [OpenWeather One Call](https://openweathermap.org/price) công bố 1.000 lượt đầu mỗi ngày miễn phí, sau đó thu theo lượt. [FAQ](https://openweathermap.org/faq) yêu cầu thông tin thanh toán khi đăng ký gói này. | Chưa đăng ký. Không gửi vị trí chính xác khi không cần. Chốt giấy phép, ghi công, thời hạn cache, nguồn và giờ cập nhật trước khi tích hợp. Khi lỗi phải báo chưa có dự báo hoặc dữ liệu đã cũ. |
| Email · `SmtpEmailSender`, Compose profile mail | Có adapter SMTP và thử OTP với [Mailpit](https://mailpit.axllent.org/docs/configuration/runtime-options/) local. Chưa nghiệm thu thư Internet. [Gmail cá nhân](https://support.google.com/mail/answer/22839) có thể chặn khi vượt 500 thư/ngày, chưa xác định nhà cung cấp của dự án. | Mailpit mặc định giữ tối đa 500 thư, có thể chứa OTP, chỉ dùng riêng tại máy. Không relay. SMTP thật cần STARTTLS, kiểm tra hạn mức, phí, chống spam và lưu giữ của nhà cung cấp. Lỗi thì báo chưa gửi được, không ghi nội dung thư. |
| Google và Facebook · T113 | Chưa có OAuth. Đối chiếu [Google OAuth](https://developers.google.com/identity/protocols/oauth2/policies) và [Facebook Login](https://developers.facebook.com/docs/facebook-login/overview/). Chưa xác nhận quota, phí, xét duyệt hoặc đầy đủ điều khoản Meta. | Cần redirect HTTPS, consent, phạm vi tối thiểu, chính sách dữ liệu và quy trình hủy liên kết, xóa token. Duy trì đăng nhập nội bộ. |
| Web Push · T99–T104 | Chưa triển khai. [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API) cần HTTPS, worker, quyền thông báo và đăng ký theo thiết bị. Không có quota chung được xác minh cho mọi trình duyệt. | Giữ bí mật endpoint và khóa VAPID riêng. Thu hồi đăng ký, dọn 404/410, không đưa lịch riêng vào thông báo màn hình khóa. Duy trì thông báo trong ứng dụng. Kiểm tra hạn mức và phí của nền tảng được chọn. |
| Giao diện · `mediaCatalog.ts`, `SmartImage`, `index.html` | URL ảnh Unsplash cố định, phông Be Vietnam Pro qua [Google Fonts](https://developers.google.com/fonts/faq/privacy). Không thấy lệnh tìm ảnh bằng API. Kiểm tra [giấy phép ảnh](https://unsplash.com/license) và [quy tắc API](https://unsplash.com/documentation) riêng trước khi đổi cách lấy ảnh. | Ảnh minh họa không chứng minh địa điểm. Trình duyệt kết nối bên thứ ba, có thể lộ IP và metadata HTTP. Dùng ảnh thay thế và phông hệ thống khi lỗi. Kiểm tra quyền từng ảnh, cache HTTP và khả năng tự lưu tài nguyên khi cần. |
| Hạ tầng · T18, T39, T59 | [GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions) đã chạy runner chuẩn của repository public. Chưa chọn máy chủ, DNS, backup hoặc monitoring. | Runner lớn, lưu trữ, máy chủ và lưu lượng có thể mất phí. [Let's Encrypt](https://letsencrypt.org/about/) có chứng chỉ miễn phí. Không deploy tự động. |

Syncy hiện là widget điều hướng. T114 cần duyệt quyền ngữ cảnh và quota riêng trước khi mở hội thoại.

### Điều khiển AI tại backend

- **Bảo vệ cấu hình 0 VNĐ (`DX-COST-01` & `DX-COST-02`):** Mặc định `dev` và `test` dùng `AI_PROVIDER_MODE=mock`, `PLACES_SOURCE=catalog`, `MAIL_HOST=localhost:1025` (Mailpit) và khóa mặc định toàn bộ dịch vụ ngoài (`AI_ALLOW_EXTERNAL_CALLS=false`, `PLACES_ALLOW_EXTERNAL_CALLS=false`, `MAIL_ALLOW_EXTERNAL_SMTP=false`, `MAIL_APPROVED_EXTERNAL_HOSTS=`) trên mọi profile (`dev`, `test`, `staging`, `prod`). File `.env` chỉ được nạp trong profile `dev` (`application-dev.yml`), không rò rỉ sang `test`/`staging`/`prod`, và `maven-surefire-plugin` cô lập các biến môi trường bên ngoài trong quá trình kiểm thử. Sự tồn tại của `GEMINI_API_KEY` hay trạng thái Redis không đủ để gửi HTTP ra ngoài: `GeminiAiClient` chặn với mã `AI_EXTERNAL_BLOCKED`, `OsmPlacesClient` và `PlaceDiscovery` chặn trực tiếp tại adapter lẫn service, `SmtpEmailSender` yêu cầu đồng thời cờ cho phép và host đã phê duyệt rõ ràng (`MAIL_APPROVED_EXTERNAL_HOSTS`) trong khi vẫn giữ Mailpit cục bộ. Toàn bộ quy tắc cấu hình được kiểm thử tự động trong `ZeroCostProviderGuardTest`, `SmtpEmailSenderTest` và `ZeroCostConfigPolicyTest` (chạy tự động trong Maven test và CI).
- Chỉ `dev` và `test` được dùng `MockAiClient`. Khi có mock, lỗi Gemini có thể dùng `FALLBACK` sau khi kiểm tra đầu ra. Khi không có mock, hết quota ứng dụng trả 429, lỗi dịch vụ trả 503. Không ghi đè lịch cũ khi tạo lại thất bại.
- Kiểm tra khóa trước khi giữ lượt. `AiQuota` dùng Lua xét đồng thời khóa dừng, người dùng/ngày, ứng dụng/ngày và ứng dụng/phút. Mặc định `AI_USER_DAILY_LIMIT=5`, `AI_DAILY_LIMIT=40`, `AI_MINUTE_LIMIT=5`, `AI_TIMEOUT_MS=4000`. Đây là trần nội bộ của ba chức năng dùng chung. Mốc ngày là 00:00 UTC (07:00 Việt Nam), phút là cửa sổ cố định. TTL chỉ để dọn khóa cũ. Hạn mức này không bảo đảm TPM, RPD theo giờ của Google hoặc tổng lượt từ client khác.
- Khi cần dừng khẩn cấp, người vận hành đã xác thực vào **đúng Redis của môi trường** chạy `SET groupsync:{ai-quota}:disabled 1`, xác nhận `EXISTS groupsync:{ai-quota}:disabled` bằng 1. Mọi giá trị tồn tại, kể cả 0, đều chặn giữ lượt mới. Không hủy được yêu cầu đã giữ lượt. Khi Redis mất dữ liệu, kiểm tra lại khóa và bộ đếm trước khi cấp quyền gọi. Để dừng dài hạn, không cấp khóa Gemini. Chỉ sau phê duyệt mới dùng `DEL groupsync:{ai-quota}:disabled` để mở lại, không xóa bộ đếm.
- Mất Redis, lỗi bộ đếm hoặc khóa dừng đều chặn cuộc gọi. Không trả lại lượt khi timeout, 429, 5xx hoặc dữ liệu lỗi vì nhà cung cấp có thể đã xử lý. Backend không tự lặp lại yêu cầu. Thao tác đổi bộ lọc hoặc gửi lại có thể dùng lượt mới. Kiểm tra cả `error_code` và `provider` để phân biệt lỗi trước HTTP với phản hồi từ nhà cung cấp.
- `ai_usage_logs` lưu metadata. `estimated_tokens` lấy tổng token do dịch vụ báo, kể cả khi đầu ra bị loại. Theo schema hiện tại, 0 còn có thể là thiếu số liệu. Không quy đổi tổng này thành chi phí. Dùng báo cáo billing của đúng project. Khi lưu lịch thành công, log máy chủ chỉ nối `aiUsageId` và `itineraryId` với trace hiện có. Hạn chế quyền đọc và thời gian lưu vì có thể đối chiếu ngược sang dữ liệu riêng. Không xuất log thô cho người thử.
