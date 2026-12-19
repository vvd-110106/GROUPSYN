# GROUPSYNC – AI-Powered Collaborative Planning & Scheduling Platform

Nền tảng quản lý thời gian cá nhân, lập lịch nhóm, gợi ý hoạt động & lịch trình AI, quản lý ngân sách, checklist/RSVP, thống kê thời gian và Admin Portal.

## 1. Tài liệu dự án

- [Kế hoạch chính thức](./GROUPSYNC_Master_Production_Ready.xlsx) đã bao gồm T105–T115. Ngày 19/12/2026 có 110 mã duy nhất, loại 14 mã tuần 0. **44/96 mã đủ bằng chứng L7 (45,83%)**, còn 52 mã. Giữ mốc lịch sử **46/85** và [Excel gốc](./GROUPSYNC_Final_Admin_Travel_PWA.xlsx) để đối chiếu. Xem [CI nghiệm thu T18](https://github.com/vvd-110106/GROUPSYN/actions/runs/50494773110) và [bằng chứng tại mục 7](./docs/06-testing-and-progress-tracking.md).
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
  Điền `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD` và `JWT_SECRET` (tối thiểu 32 ký tự) trong `.env`. File `.env` đã được loại trừ trong `.gitignore`. Spring Boot tự động nạp `.env` qua cấu hình chuẩn `spring.config.import: optional:file:.env[.properties],optional:file:../.env[.properties]` trong `backend/src/main/resources/application.yml` (không cần script riêng).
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
- Chỉ cấp biến `STAGING_MAIL_*` khi có SMTP cho phép xác thực và STARTTLS. Thiếu cấu hình thì OTP chưa sẵn sàng. Không cung cấp `STAGING_GEMINI_API_KEY` nếu chưa được phép gọi. Thiếu khóa thì không thể nghiệm thu AI. Các tích hợp ngoài không nằm trong kết quả health.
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

| Dịch vụ | Trạng thái và cấu hình | Giới hạn, chi phí và nghiệm thu |
|---|---|---|
| SMTP | SmtpEmailSender, tài khoản gửi, host/port, username/password, địa chỉ gửi và STARTTLS | Mailpit chỉ thử local. [Gmail cá nhân](https://support.google.com/mail/answer/22839) có thể chặn khi vượt 500 thư/ngày. Kiểm tra inbox, spam, hết hạn và giới hạn gửi lại |
| Gemini | Adapter thật, khóa và model phía backend, T38 đã ghi nhận ở local | [Hạn mức](https://ai.google.dev/gemini-api/docs/rate-limits) theo model và project, kiểm tra [giá](https://ai.google.dev/gemini-api/docs/pricing) trước khi cấp khóa. Mặc định ứng dụng 5 lượt/người/ngày, 40 lượt/ngày và 5 lượt/phút. Không tự bật tính phí |
| OpenStreetMap và Overpass | Adapter tìm quanh Hồ Hoàn Kiếm, ghi [nguồn OSM](https://www.openstreetmap.org/copyright), cache Redis và timeout | [Máy chủ dùng chung](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) khuyến nghị dưới khoảng 10.000 truy vấn và 1 GB/ngày. Không bảo đảm công suất, cần nguồn phù hợp trước khi tăng tải |
| OpenRouteService | T94 chưa triển khai, cần tài khoản HeiGIT, khóa backend và kiểm tra phương tiện | Xem [gói và hạn mức](https://account.heigit.org/info/plans) trên tài khoản, chưa xác nhận quota. Không mặc định hỗ trợ xe máy |
| Thời tiết | T53–T54 chưa có adapter. Chọn sản phẩm, tài khoản, khóa, tọa độ và cache | [One Call 4.0](https://openweathermap.org/price) có 1.000 lượt miễn phí đầu mỗi ngày, có thể tính phí vượt mức. Chưa đăng ký |
| Web Push | T99–T104 chưa tích hợp. Cần HTTPS, cặp VAPID, liên hệ, worker và đăng ký mỗi thiết bị | [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API) phụ thuộc nền tảng. Khóa riêng ở máy chủ. Thử đóng tab, thu hồi, hủy, nhiều thiết bị, dọn 404 và 410 |
| Google và Facebook | T113 chưa có OAuth. Mỗi bên cần ứng dụng riêng, client ID, secret, consent, redirect HTTPS và miền đã xác minh | Kiểm tra [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) và điều kiện Meta trước khi triển khai. Chưa xác minh hạn mức, phí hay xét duyệt |
| Syncy | Widget điều hướng, chưa có dịch vụ hội thoại, quyền ngữ cảnh hoặc quota riêng | T114 đã vào kế hoạch. Cần duyệt nhà cung cấp và hạn mức chi phí |
| Hosting, domain, TLS, monitoring | Chưa chọn nhà cung cấp. Cần máy Linux, DNS, lưu trữ bản sao, đầu mối nhận cảnh báo và kiểm tra từ bên ngoài | Máy chủ, tên miền, lưu trữ, lưu lượng và cảnh báo có thể tính phí. [Let's Encrypt](https://letsencrypt.org/getting-started/) hỗ trợ chứng chỉ miễn phí. Chưa có cam kết chi phí hoặc SLA |
