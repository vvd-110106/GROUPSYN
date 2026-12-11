# GROUPSYNC – AI-Powered Collaborative Planning & Scheduling Platform

Nền tảng quản lý thời gian cá nhân, lập lịch nhóm, gợi ý hoạt động & lịch trình AI, quản lý ngân sách, checklist/RSVP, thống kê thời gian và Admin Portal.

## 1. Tài liệu dự án

- [docs/01-scope-and-task-matrix.md](./docs/01-scope-and-task-matrix.md) — Phạm vi 12 module + Admin và bảng đối chiếu 85 Task ID (`T01`–`T90`).
- [docs/02-architecture-and-tech-stack.md](./docs/02-architecture-and-tech-stack.md) — Kiến trúc Modular Monolith và công nghệ.
- [docs/03-database-design-mysql.md](./docs/03-database-design-mysql.md) — Thiết kế 24 bảng MySQL 8.4, ERD, Flyway (`backend/src/main/resources/db/migration/`) và Dev Seed (`database/seed/dev_seed.sql`).
- [docs/04-ui-ux-and-design-system.md](./docs/04-ui-ux-and-design-system.md) — Link Figma chính thức, đánh giá UI/UX, Design System và Shared Components.
- [docs/05-api-contract-and-mock-strategy.md](./docs/05-api-contract-and-mock-strategy.md) & [docs/openapi/openapi.yaml](./docs/openapi/openapi.yaml) — REST API Contract & chiến lược MSW Mock API.
- [docs/06-testing-and-progress-tracking.md](./docs/06-testing-and-progress-tracking.md) — Chiến lược kiểm thử, tiến độ `L0`–`L8` và lộ trình 5 tuần.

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
  Copy-Item .env.example .env
  ```
  Điền `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD` và `JWT_SECRET` (tối thiểu 32 ký tự) trong `.env`. File `.env` đã được loại trừ trong `.gitignore`. Spring Boot tự động nạp `.env` qua cấu hình chuẩn `spring.config.import: optional:file:.env[.properties],optional:file:../.env[.properties]` trong `backend/src/main/resources/application.yml` (không cần script riêng).
- **Frontend `frontend/.env.local` (tùy chọn ghi đè cấu hình mặc định trong `frontend/.env.example`):**
  ```powershell
  Copy-Item frontend\.env.example frontend\.env.local
  ```
  - Chạy với **MSW Mock API**: đặt `VITE_API_MODE=mock` (mặc định).
  - Chạy với **Backend thực tế**: đặt `VITE_API_MODE=real` và `VITE_API_BASE_URL=http://localhost:8080/api/v1`.

---

## 4. Khởi động dự án bằng câu lệnh chuẩn

### Bước 1: Khởi động MySQL 8.4 & Redis 7.4 (Docker Compose)
Mở **Docker Desktop** (trạng thái *Engine running*), sau đó chạy tại thư mục gốc:
```powershell
docker compose up -d
docker compose ps
```
Kiểm tra Redis `PING/PONG` (thay `<REDIS_PASSWORD>` bằng giá trị trong `.env`):
```powershell
docker exec groupsync-redis redis-cli -a <REDIS_PASSWORD> ping
```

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

---

## 5. Kết nối MySQL Workbench

Tạo kết nối riêng (không ghi đè `Local instance MySQL80`):
- **Connection Name:** `GROUPSYNC - MySQL Docker`
- **Connection Method:** `Standard TCP/IP`
- **Hostname:** `127.0.0.1` · **Port:** `3306`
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
.\mvnw.cmd test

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

# Chạy E2E Smoke Test (Playwright)
npx playwright test

# Build Production
npm run build
```

### Dừng ứng dụng & Infrastructure
- Dừng Backend / Frontend: nhấn `Ctrl + C` tại cửa sổ Terminal đang chạy `mvnw spring-boot:run` hoặc `npm run dev`.
- Dừng MySQL & Redis an toàn (giữ nguyên volume và dữ liệu — **không dùng `-v`**):
  ```powershell
  docker compose down
  ```

---

## 7. Xử lý lỗi thường gặp

- **Maven Enforcer báo sai phiên bản Java (`[21,22)`):** Kiểm tra `java -version` và trỏ `JAVA_HOME` về thư mục JDK 21 LTS.
- **Docker báo `read-only file system` / thiếu dung lượng:** Giải phóng dung lượng ổ `C:` (>= 10GB) và khởi động lại Docker Desktop.
- **Xung đột cổng 3306:** Đổi `MYSQL_PORT=3307` trong `.env`, chạy lại `docker compose up -d` và cập nhật cổng `3307` trong MySQL Workbench.
