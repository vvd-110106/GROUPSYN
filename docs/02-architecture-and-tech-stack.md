# 02. Kiến trúc Hệ thống, Công nghệ & Kế hoạch Base Frontend / Backend

> **Nguồn tham chiếu:** `GROUPSYNC_Master_Production_Ready.xlsx` (Sheet `Tài nguyên`, `Task theo tuần` — đặc biệt `T07`, `T10`, `T11`, `T12`, `T18`, `T82`).
> **Mục tiêu:** Kiến trúc **Modular Monolith** gọn, rõ ràng, dễ bảo trì, phù hợp với phạm vi hiện tại và hỗ trợ Frontend & Backend phát triển song song không xung đột.

---

## 1. Kiến trúc tổng thể đề xuất: Modular Monolith (Tách biệt FE / BE / DB)

Không sử dụng Microservices (tránh overengineering, độ trễ mạng nội bộ, phân tán transaction và tốn thời gian DevOps). Thay vào đó áp dụng **Modular Monolith**:

```mermaid
flowchart TB
  subgraph Client["Client (Browser: Desktop / Tablet / Mobile)"]
    FE["React + TypeScript SPA\n(Public / Auth / User / Admin)"]
    Mock["Mock API Layer (Dev only)\nVITE_API_MODE=mock"]
  end

  subgraph Edge["Edge / Reverse Proxy (Staging & Prod)"]
    Nginx["Nginx (HTTPS TLS, Static FE, Reverse Proxy /api)"]
  end

  subgraph Backend["Spring Boot Modular Monolith (REST API /api/v1)"]
    Sec["Security & RBAC Filter\n(JWT, Refresh, Guest Token, Rate Limit)"]
    ModCore["Module: auth & user"]
    ModCal["Module: calendar & recurring & sharing"]
    ModGrp["Module: group & availability & poll & conflict"]
    ModAI["Module: ai_gateway & recommendation & weather"]
    ModPlan["Module: itinerary & budget & activity"]
    ModNotif["Module: notification & analytics"]
    ModAdmin["Module: admin & audit & feedback"]
  end

  subgraph Data["Data & External Services"]
    MySQL[("MySQL 8.4\n(Primary Relational DB + Flyway)")]
    Redis[("Redis\n(Cache Places/Weather, Rate Limit, Token Blacklist)")]
    SMTP["SMTP Sandbox / Mailpit (Reset Password)"]
    Ext["External APIs (Free Tier)\nGemini API · OSM/ORS · OpenWeather"]
  end

  FE -->|Dev Mock| Mock
  FE -->|HTTP/HTTPS JSON| Nginx
  Nginx --> Sec
  Sec --> ModCore & ModCal & ModGrp & ModAI & ModPlan & ModNotif & ModAdmin
  ModCore & ModCal & ModGrp & ModAI & ModPlan & ModNotif & ModAdmin --> MySQL
  ModCore & ModAI --> Redis
  ModCore --> SMTP
  ModAI --> Ext
```

### Nguyên tắc kiến trúc cốt lõi
1. **Tách biệt theo Domain Module (Package-by-Feature):** Mỗi module nghiệp vụ trong Backend chứa đủ `controller`, `service`, `repository`, `entity`, `dto`, `mapper` và chỉ giao tiếp với module khác qua Service/Facade public (không gọi chéo Repository của module khác).
2. **Tách biệt hoàn toàn Public / Auth / User / Admin** ở cả Routing Frontend và Security Filter Backend (`/api/v1/public/**`, `/api/v1/auth/**`, `/api/v1/**`, `/api/v1/admin/**`).
3. **Contract-First giữa FE và BE:** Mọi DTO & Endpoint được chốt trong `docs/05-api-contract-and-mock-strategy.md` và OpenAPI YAML để Frontend chạy trên Mock API tập trung trước khi Backend hoàn thành nghiệp vụ.
4. **Dịch vụ ngoài.** Hiện có SMTP, Gemini và OSM qua Overpass. ORS, thời tiết, Web Push và OAuth chưa tích hợp.

### Phân tách môi trường

| Môi trường | Frontend | Spring Boot và dữ liệu |
|---|---|---|
| DEV | Vite 5173, real hoặc MSW chuyển tiếp | dev, MySQL 3307 và Redis 6379 trên loopback |
| Test | Vitest và MSW trong Node, E2E chọn URL riêng | test, H2 hoặc Testcontainers, HTTP kiểm soát |
| Staging | Vite build staging, Nginx phục vụ SPA và API | staging, MySQL groupsync_staging và Redis riêng theo project Compose, không seed |
| Production | Build cùng nguồn với API, HTTPS | prod, hạ tầng và khóa riêng, không dùng volume staging |

Xem [hướng dẫn vận hành](../README.md#8-staging-alpha). Không nghiệm thu dịch vụ ngoài bằng mock.

---

## 2. Công nghệ & Thư viện đề xuất

### 2.1. Công nghệ ĐÃ XÁC ĐỊNH trong Excel (`Tài nguyên` & `Task theo tuần`)

| Thành phần | Công nghệ chính thức | Ghi chú |
|---|---|---|
| Backend Framework | **Spring Boot + Spring Security** | Đã ghi rõ ở `T10`, `Tài nguyên` |
| Database | **MySQL 8.4** | Bắt buộc theo đề bài & `Tài nguyên` |
| DB Migration | **Flyway** | Đã ghi rõ ở `T10`, `Tài nguyên` |
| Cache & Rate Limit | **Redis** | Đã ghi rõ ở `Tài nguyên` (cache địa điểm, thời tiết, rate limit auth) |
| Frontend Framework | **React + TypeScript** | Đã ghi rõ ở `T12`, `Tài nguyên` |
| Server State / Data Fetching | **TanStack Query (React Query)** | Đã ghi rõ ở `Tài nguyên` |
| HTTP Client | **Axios** | Đã ghi rõ ở `T12` |
| Calendar UI | **FullCalendar** | Đã ghi rõ ở `T14`, `Tài nguyên` |
| AI & External APIs | **Gemini API (Free tier)**, **OpenStreetMap**, **OpenRouteService**, **OpenWeather** | Đã ghi rõ ở `Tài nguyên`, `T30`, `T32`, `T53` |
| Container & CI | **Docker / Docker Compose**, **GitHub Actions** | Đã ghi rõ ở `T18`, `Tài nguyên` |
| Integration & Load Test | **Testcontainers (MySQL)**, **k6** | Đã ghi rõ ở `Tài nguyên`, `T57` |

### 2.2. Thư viện bổ trợ ĐỀ XUẤT (Cần bạn xác nhận trước khi khởi tạo)

| Thành phần | Phương án đề xuất | Lý do lựa chọn | Phương án thay thế |
|---|---|---|---|
| **Java / Spring Boot version** | **Java 21 LTS + Spring Boot 3.5.0** (Build: Maven Wrapper `./mvnw`) | Ổn định, được khóa cứng bằng `maven-enforcer-plugin` `[21,22)` (không dùng JDK 25) | Gradle Wrapper `./gradlew` |
| **Frontend Build Tool** | **Vite** | Khởi động nhanh, cấu hình nhẹ, chuẩn công nghiệp cho React SPA | — |
| **Styling & Design System** | **Tailwind CSS** + CSS Variables (`Light/Dark` tokens) | Đã được nhắc trong `T66` ("Prototype HTML/Tailwind"), triển khai Design System cực nhanh, responsive chuẩn | — |
| **Client State Management** | **Zustand** (chỉ cho Auth session, Theme, Sidebar UI state) | Nhẹ, không boilerplate; toàn bộ server data giao cho TanStack Query | React Context |
| **Routing** | **React Router v6/v7** | Hỗ trợ nested layouts (`PublicLayout`, `AuthLayout`, `UserLayout`, `AdminLayout`) và route guards chuẩn | TanStack Router |
| **Form & Validation** | **React Hook Form + Zod** | Type-safe, hiệu năng cao, tái sử dụng schema validation | Formik + Yup |
| **Icons** | **Lucide React** | Bộ icon mảnh, nhất quán, phong cách Premium SaaS, nhẹ | Heroicons |
| **Charts (Analytics & Admin)** | **Recharts** | Thuần React, responsive tốt cho Bar/Donut/Area chart (`F17`, `F34`) | Chart.js |
| **QR Code & Date Utils** | **qrcode.react** + **date-fns** (hoặc **dayjs** + timezone plugin) | Tạo QR nhẹ ở client cho `F08`; xử lý timezone UTC↔Local an toàn | — |
| **Mock API (Dev/Test)** | **MSW (Mock Service Worker)** hoặc **Axios Mock Adapter tập trung** | Chặn đúng request `/api/v1/*` không đổi code gọi API ở component; dễ tắt hoàn toàn ở production build | Axios Mock Adapter |
| **OpenAPI / Swagger (BE)** | **springdoc-openapi-starter-webmvc-ui** | Tự sinh Swagger UI tại `/swagger-ui` phục vụ `T63` | — |
| **FE Testing** | **Vitest + React Testing Library + Playwright (E2E)** | Đồng bộ hoàn hảo với Vite, chạy nhanh, Playwright test được cả Responsive & Light/Dark | Cypress |
| **SMTP Dev Sandbox** | **Mailpit** (chạy trong Docker Compose) | Test email quên mật khẩu (`T67`) 100% local, miễn phí, không lộ mail thật | Mailtrap |

---

## 3. Cây thư mục chuẩn (Monorepo)

```text
GROUPSYNC/
├── .github/
│   └── workflows/
│       └── ci.yml                      # CI: FE lint/typecheck/test/build + BE test/build
├── backend/                            # Spring Boot 3 Modular Monolith (JDK 21 LTS)
│   ├── .mvn/wrapper/
│   ├── mvnw & mvnw.cmd
│   ├── pom.xml
│   └── src/
│       ├── main/
│       │   ├── java/com/groupsync/
│       │   │   ├── GroupsyncApplication.java
│       │   │   ├── common/             # health, response (ApiResponse/PageResponse/ErrorResponse), web (TraceIdFilter)
│       │   │   ├── config/             # SecurityConfig, CorsConfig, JpaConfig, OpenApiConfig, RedisConfig, AppProperties
│       │   │   ├── exception/          # AppException, ErrorCode, GlobalExceptionHandler
│       │   │   ├── security/           # JwtTokenProvider, JwtAuthenticationFilter, Role, UserPrincipal, handlers
│       │   │   ├── integration/        # Adapter dịch vụ ngoài (ai, email, notification)
│       │   │   └── modules/            # auth, user, calendar, group, notification, itinerary, budget, activity, admin
│       │   └── resources/
│       │       ├── application.yml
│       │       ├── application-dev.yml
│       │       ├── application-test.yml
│       │       ├── application-prod.yml
│       │       └── db/migration/       # Flyway SQL scripts (V1–V5)
│       └── test/
│           └── java/com/groupsync/     # Unit tests, Integration tests, Persistence & Security tests
├── frontend/                           # React + TypeScript + Vite SPA (Feature-based)
│   ├── public/mockServiceWorker.js
│   ├── e2e/smoke.spec.ts
│   ├── .env.example                    # VITE_APP_NAME, VITE_API_BASE_URL, VITE_API_MODE=mock|real
│   ├── index.html                      # Nạp font Be Vietnam Pro
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── src/
│       ├── app/                        # App.tsx, env.ts, providers/, router/ (ProtectedRoute, RoleRoute)
│       ├── components/
│       │   ├── ui/                     # Button, FormControls, DataControls, Display, Overlay, Table
│       │   └── feedback/               # ConfirmDialog, EmptyState, ErrorState, ErrorBoundary, GlobalLoader, ToastProvider
│       ├── layouts/                    # PublicLayout, AuthLayout, GuestLayout, UserLayout, AdminLayout
│       ├── pages/                      # PlaceholderPage & errors/ (ForbiddenPage, NotFoundPage, SystemErrorPage)
│       ├── features/                   # Tạo từng module khi thực sự triển khai nghiệp vụ
│       ├── services/
│       │   ├── apiClient.ts            # Axios instance, JWT attach, error normalize
│       │   └── endpoints/              # admin.api.ts, auth.api.ts, events.api.ts, groups.api.ts, itineraries.api.ts, health.api.ts
│       ├── constants/                  # routes.ts
│       ├── hooks/                      # useDebounce, useDisclosure, useUnsavedChanges
│       ├── stores/                     # Zustand stores (authStore, themeStore)
│       ├── schemas/                    # Zod validation schemas (common.ts)
│       ├── types/                      # Shared TypeScript DTOs & API Response types
│       ├── utils/                      # format.ts (date/timezone, VND currency)
│       ├── mocks/                      # MSW Mock API (browser.ts, db.ts, handlers.ts — chỉ load khi DEV & mock)
│       ├── styles/                     # index.css, tokens.css (Light/Dark)
│       └── test/                       # Vitest setup, router/component/mock-api tests
├── database/
│   └── seed/dev_seed.sql               # Dev Seed Data
├── docs/                               # Tài liệu chuẩn (Single Source of Truth)
│   ├── openapi/openapi.yaml
│   ├── 01-scope-and-task-matrix.md
│   ├── 02-architecture-and-tech-stack.md
│   ├── 03-database-design-mysql.md
│   ├── 04-ui-ux-and-design-system.md
│   ├── 05-api-contract-and-mock-strategy.md
│   └── 06-testing-and-progress-tracking.md
├── .editorconfig
├── .env.example
├── .gitignore
├── docker-compose.yml                  # MySQL 8.4 & Redis 7.4 (chỉ publish trên 127.0.0.1)
├── GROUPSYNC_Master_Production_Ready.xlsx         # Quản lý công việc chính thức
├── GROUPSYNC_Final_Admin_Travel_PWA.xlsx          # Bản gốc để đối chiếu lịch sử
└── README.md                           # Hướng dẫn cấu hình, chạy & kiểm thử bằng câu lệnh chuẩn
```

---

## 4. Kế hoạch Base Frontend (Giai đoạn Nền tảng)

**Phân biệt rõ:** Base Frontend xây dựng **khung ứng dụng, layout, design system, routing, auth/api/mock foundation và toàn bộ màn hình chạy với Mock API** — chưa phụ thuộc Backend nghiệp vụ thật.

| STT | Hạng mục Base Frontend | Trách nhiệm cụ thể |
|---|---|---|
| 1 | **Project Configuration** | Vite + React + TypeScript (`strict: true`), path aliases (`@/`), ESLint, Prettier, Tailwind CSS |
| 2 | **Routing & Code Splitting** | React Router với lazy-loading theo phân vùng (`Public`, `Auth`, `User`, `Admin`) |
| 3 | **4 Layouts chuẩn** | `PublicLayout` (navbar gọn + footer), `AuthLayout` (split card hiện đại), `UserLayout` (collapsible sidebar 240px + top header 60px + mobile bottom/drawer nav), `AdminLayout` (sidebar quản trị riêng, badge môi trường/vai trò rõ ràng) |
| 4 | **State Management** | `TanStack Query` (server cache, retry, invalidation) + `Zustand` (`authStore`, `themeStore`, `uiStore`) |
| 5 | **API Client Foundation** | `Axios` instance chuẩn: tự gắn `Authorization: Bearer`, tự động refresh token khi gặp `401` (có queue chống gọi refresh song song), chuẩn hóa error object theo `ErrorResponse` |
| 6 | **Mock API Foundation** | MSW worker tập trung bật bằng `VITE_API_MODE=mock`, có in-memory store, mô phỏng độ trễ, lỗi validation, 403, 429, mạng lỗi và trạng thái rỗng; **tree-shaken khỏi production bundle** |
| 7 | **Authentication Foundation** | Luồng init session (`/auth/me`), login/logout, session expired modal, clear cache khi logout |
| 8 | **Protected & Role-based Routes** | `ProtectedRoute` (chặn chưa đăng nhập → `/login?redirect=...`), `RoleRoute` (`ROLE_ADMIN` cho `/admin/*`, user thường → `/403`), `GuestRoute` (đã login thì redirect về `/app/dashboard` hoặc `/admin`) |
| 9 | **Theme Management** | Light / Dark / System mode lưu `localStorage`, đồng bộ class `.dark` trên `<html>`, không chớp sáng (FOUC) khi load |
| 10 | **Error Boundary & Error Handling** | Global React `ErrorBoundary` bắt lỗi runtime + Global Toast/Banner xử lý lỗi API chuẩn hóa |
| 11 | **Environment Configuration** | Validate biến môi trường lúc khởi động (`VITE_API_BASE_URL`, `VITE_API_MODE`, `VITE_APP_NAME`) |
| 12 | **Loading & Skeleton States** | PageLoader, CardSkeleton, TableSkeleton, CalendarSkeleton thống nhất |
| 13 | **System Error Pages** | Trang `403 Forbidden`, `404 Not Found`, `500 System Error` với nút điều hướng quay về an toàn |
| 14 | **Lint, Format, Build & Testing** | Scripts `lint`, `format`, `typecheck`, `test`, `test:e2e`, `build` tích hợp sẵn vào CI |

---

## 5. Kế hoạch Base Backend (Giai đoạn Nền tảng)

**Phân biệt rõ Base Code vs Nghiệp vụ thực tế:**
- **Base Backend (làm ở giai đoạn chuẩn bị):** Chỉ thiết lập khung Spring Boot, kết nối MySQL 8.4 + Flyway chạy toàn bộ schema migration, Security/JWT/RBAC skeleton, Global Exception Handler, Validation, Logging, CORS, Swagger, Healthcheck, Integration Adapter interfaces (AI/Email/Weather/Places dạng mock/stub) và khung Testcontainers.
- **Nghiệp vụ Backend thực tế (làm ở giai đoạn sau theo từng Task ID):** Triển khai chi tiết CRUD sự kiện, thuật toán BitSet/Interval, transaction vote/chốt, Gemini prompt thực tế, OSM/ORS ranking, OpenWeather, tính ngân sách, job nhắc lịch, SQL thống kê và các API vận hành Admin.

| STT | Hạng mục Base Backend | Trách nhiệm cụ thể |
|---|---|---|
| 1 | **Project Configuration** | Spring Boot 3.4.x, Maven Wrapper (`./mvnw`), Java 21+, cấu trúc package `common`, `infrastructure`, `modules` |
| 2 | **Environment Profiles** | `application.yml` + profiles `dev`, `test`, `prod`; đọc toàn bộ secrets từ biến môi trường (`.env`) |
| 3 | **MySQL 8.4 Connection** | HikariCP connection pool, `serverTimezone=UTC`, `utf8mb4_unicode_ci`, tắt `ddl-auto` (`validate` only) |
| 4 | **Database Migration (Flyway)** | Toàn bộ SQL migration chuẩn hóa (`V1__...` đến `V6__...`), validate tự động khi start app |
| 5 | **Security Foundation** | Spring Security stateless filter chain, BCrypt password encoder, phân tách public/auth/user/admin paths |
| 6 | **Authentication Foundation** | `JwtProvider` (Access Token ngắn hạn 15m), cấu trúc Refresh Token (lưu SHA-256 hash trong DB, hỗ trợ thu hồi ngay khi khóa user), `GuestTokenFilter` cho khách mời |
| 7 | **Role & Permission (RBAC)** | `@PreAuthorize("hasRole('ADMIN')")` cho `/api/v1/admin/**`, chặn hoàn toàn việc tự đăng ký `ROLE_ADMIN`, helper kiểm tra quyền sở hữu tài nguyên (Ownership / Group Role) |
| 8 | **API Response Convention** | Chuẩn hóa `ApiResponse<T>` (`success`, `data`, `message`, `timestamp`, `traceId`) và `PageResponse<T>` |
| 9 | **Global Exception Handler** | `@RestControllerAdvice` ánh xạ `MethodArgumentNotValidException`, `AccessDeniedException`, `AppException`, `OptimisticLockingFailureException` → JSON lỗi chuẩn kèm mã lỗi (`errorCode`) |
| 10 | **Request Validation** | Bean Validation (`jakarta.validation`) trên mọi Request DTO, trả chi tiết lỗi từng field (`fieldErrors`) |
| 11 | **Structured Logging** | SLF4J + Logback JSON/pattern có `traceId`, **masking filter cấm tuyệt đối ghi password, JWT, refresh token, prompt riêng tư vào log** |
| 12 | **CORS & Rate Limiting** | Whitelist origin theo profile + Rate limit filter (Redis) cho nhóm `/api/v1/auth/**` và AI endpoints |
| 13 | **OpenAPI / Swagger** | `springdoc-openapi` cấu hình sẵn Bearer JWT security scheme tại `/swagger-ui.html` |
| 14 | **Health Check** | `/api/v1/health` tổng hợp, `/api/v1/admin/health/ping` kiểm tra quyền. Chi tiết dịch vụ thuộc T87 |
| 15 | **Testing Configuration** | JUnit 5 + Mockito + MockMvc + **Testcontainers (MySQL 8.4)** base test class dùng chung |
| 16 | **Tích hợp** | Adapter theo nhu cầu. Mock chỉ trong kiểm thử và DEV. |
