# AGENTS.md — Quy tắc phát triển GROUPSYNC (Codex & Gemini)

## 0. Quy tắc bắt buộc cao nhất — Ngân sách 0 VNĐ
- **Ngân sách toàn dự án là 0 VNĐ:** GROUPSYNC là dự án cá nhân phục vụ học tập, phát triển năng lực và portfolio. Yêu cầu **0 VNĐ** áp dụng xuyên suốt toàn bộ vòng đời dự án, mọi chức năng, mọi task hiện tại và tương lai, quá trình phát triển, kiểm thử, triển khai và vận hành — cho cả Codex và Antigravity.
- **Phạm vi áp dụng toàn diện:** AI và Gemini API, công cụ phát triển, API bên thứ ba, bản đồ và địa điểm, tính toán thời gian di chuyển, thời tiết, email, SMS/OTP, OAuth, Web Push, Database, Redis, Storage, CDN, Hosting, VPS, Domain, SSL, CI/CD, Monitoring, Backup và mọi dịch vụ hiện tại/tương lai khác.
- **Nghiêm cấm tuyệt đối:** kích hoạt billing, liên kết thẻ ngân hàng, thêm phương thức thanh toán, nâng cấp gói trả phí, mua hoặc tự động nạp credits, dùng dịch vụ tính phí theo lượt, dùng free trial có nguy cơ tự gia hạn, dùng API có nguy cơ phát sinh phí vượt hạn mức, tự đăng ký dịch vụ bên ngoài, tự triển khai hạ tầng Internet, tự dùng API key thật để kiểm thử, dùng dịch vụ chưa xác minh chi phí, hoặc tự chuyển từ provider miễn phí sang trả phí khi hết hạn mức/gặp lỗi.
- **Phân loại dịch vụ (5 nhóm):** (1) Miễn phí hoàn toàn; (2) Miễn phí có hạn mức và chặn khi hết; (3) Miễn phí nhưng có nguy cơ tính phí vượt hạn mức; (4) Dùng thử có thời hạn; (5) Dịch vụ trả phí. **Chỉ được dùng nhóm 1 và nhóm 2 sau khi đã xác minh phù hợp.** Giới hạn quota nội bộ trong GROUPSYNC (như Redis `AiQuota`) không đủ để chứng minh tài khoản nhà cung cấp không phát sinh chi phí.
- **Nguyên tắc khi chưa chứng minh được 0 VNĐ:** Không thực hiện thao tác có rủi ro chi phí; thay bằng mock, dữ liệu mẫu có ghi nhãn, dịch vụ local (Docker Compose, Mailpit, H2, Testcontainers), giải pháp mã nguồn mở tự triển khai hoặc đề xuất phương án thay thế miễn phí. Ghi nhận điều kiện còn thiếu và tiếp tục công việc độc lập khác; tuyệt đối không làm giả bằng chứng nghiệm thu và không tự ý xóa chức năng khỏi kế hoạch.

## 1. Nguồn sự thật & Phạm vi
- **Kế hoạch chính thức:** `GROUPSYNC_Master_Production_Ready.xlsx` gồm 23 tính năng bắt buộc và 110 mã duy nhất, đã duyệt T105–T115 gồm cả P2. Loại 14 mã tuần 0 khi tính tiến độ. Ngày 19/12/2026 có **46/96** mã đủ bằng chứng L7 (47,92%), còn 50 mã (đã cộng T85, T86; giữ nguyên T74 ở trạng thái đang làm). Giữ mốc lịch sử **46/85** và giữ nguyên `GROUPSYNC_Final_Admin_Travel_PWA.xlsx`. Không cộng dồn hai mốc. 96 là mẫu số hiện tại, có thể điều chỉnh khi chủ dự án duyệt thay đổi.
- Giữ F21–F33 ngoài phạm vi. F35 là di chuyển thông minh, F36 gồm PWA và Web Push cơ bản. F26 chỉ dành cho nhắc email và tùy chọn push nâng cao.
- Ghi lỗ hổng, task đề xuất có mã riêng, phụ thuộc, phạm vi, ưu tiên, thời lượng và cách nghiệm thu vào docs/01. Chỉ đổi phạm vi và mẫu số khi chủ dự án duyệt.
- Hướng tới sử dụng hằng ngày, ưu tiên giải pháp miễn phí và code dễ học. Nghiệm thu riêng User, Admin, API, dữ liệu, AI, tích hợp, lịch trình, thông báo, PWA và hạ tầng theo điều kiện thực tế. Ẩn chức năng hoặc dùng dữ liệu giả không đủ để nghiệm thu vận hành.
- **UI/UX tham khảo:** Link Figma và báo cáo đối chiếu nằm tại `docs/04-ui-ux-and-design-system.md`. Không tự ý chỉnh sửa Figma.
- **Tài liệu kỹ thuật chuẩn:** `docs/01` đến `docs/06` và `docs/openapi/openapi.yaml`. Không tự ý thay đổi API Contract hoặc Database Schema khi chưa thống nhất.

## 2. Nguyên tắc kỹ thuật, Cấu trúc & Công cụ tiêu chuẩn
- **Đơn giản, thực tế, không overengineering:** Chỉ tạo file khi thực sự triển khai chức năng được giao; không tạo class/interface/component/thư mục rỗng chuẩn bị trước; không tự ý mở rộng cấu trúc dự án.
- **Không tự ý tạo thêm file hỗ trợ:** Tuyệt đối không tạo script tự viết (`.ps1`, `.bat`, `.cmd`, `.sh`), file hướng dẫn Agent riêng (`GEMINI.md`, `CLAUDE.md`), file báo cáo/nhật ký/checklist AI, file Markdown mới, file backup/debug/tạm thời hay cấu hình ngoài bộ tiêu chuẩn đã thống nhất. Nếu thực sự cần bổ sung thành phần hỗ trợ, phải giải thích lý do và hỏi ý kiến người dùng trước.
- **Dùng trực tiếp công cụ chuẩn:** Chỉ sử dụng `docker compose`, `.\mvnw.cmd` / `./mvnw`, `npm`, `npx`, `git`.
- **Môi trường cố định:**
  - **Backend chỉ sử dụng JDK 21 LTS** (Runtime, Compile Target, Maven Wrapper, Testing, CI, Production). Tuyệt đối không dùng JDK 25 (`maven-enforcer-plugin` khóa `[21,22)`).
  - **MySQL 8.4** và **Redis 7.4** chạy bằng Docker Compose (chỉ publish trên `127.0.0.1`); quản lý DB bằng MySQL Workbench.
- **Bảo mật & Toàn vẹn dữ liệu:** Không hardcode mật khẩu, JWT secret, API key; không ghi đè hoặc commit `.env`. Không sửa Flyway Migration đã áp dụng chỉ để đổi format/comment; không xóa Docker Volume hoặc dữ liệu MySQL. Không mở `permitAll()` cho `/api/v1/**` hay `/api/v1/admin/**`. Thời gian lưu **UTC** (`utf8mb4_unicode_ci`), tiền tệ VND lưu số nguyên `BIGINT`. Admin chỉ đọc metadata nhóm và thống kê, tuyệt đối không đọc lịch riêng hay prompt AI.

## 3. Phân quyền thư mục & Phối hợp Git
- **Codex (VS Code):** `backend/**`, `database/**`, `docker-compose.yml`, `.github/**`, `frontend/src/services/**`, `frontend/src/mocks/**`, `frontend/src/types/**`, `frontend/src/stores/**`, `frontend/src/app/router/**`.
- **Gemini Pro (Antigravity):** `frontend/src/styles/**`, `frontend/src/components/**`, `frontend/src/layouts/**`, `frontend/src/pages/**`, `frontend/src/features/**`.
- **Quản lý chung:** `frontend/package.json`, `backend/pom.xml`, `docs/**`, `README.md`, `AGENTS.md`. Không sửa file ngoài nhiệm vụ, không ghi đè công việc của Agent khác.
- **Git Branch & Worktree:** Nhánh chính `main` và `develop`; nhánh tính năng đặt tên `codex/<scope>` hoặc `gemini/<scope>`; khuyến nghị dùng `git worktree` khi chạy song song. Không tự ý `git commit`, `git push`, tạo branch hoặc deploy production khi chưa được người dùng xác nhận.

## 4. Ngôn ngữ, Comment & Clean Code
- **Giao diện (UI):** 100% tiếng Việt có dấu (tiêu đề, nút, nhãn, placeholder, modal, confirm dialog, toast, validation, empty/error state); không dùng `window.alert`/`window.confirm`; Primary Indigo `#4F46E5`, AI Violet `#7C3AED`, font `Be Vietnam Pro`, Light/Dark Mode, responsive `1440×900`, `768×1024`, `390×844`.
- **Đặt tên kỹ thuật:** 100% tiếng Anh chuẩn (file, thư mục, biến, hàm, class, component, hook, bảng/cột DB, API endpoint, DTO, Error Code, env variable, Git branch).
- **Comment (cả code cũ và mới):** Chỉ giữ comment khi thực sự cần giải thích lý do kỹ thuật (nghiệp vụ phức tạp, bảo mật, transaction, concurrency, xung đột lịch, ngân sách, múi giờ, lịch lặp, idempotency) và viết bằng **tiếng Việt có dấu**. Xóa hoàn toàn comment dư thừa (giải thích lệnh cơ bản, chia section, code cũ bị comment, dấu vết AI/emoji). Giữ nguyên ngoại lệ bắt buộc (license, compiler/TS/ESLint directives, file tự sinh như `mockServiceWorker.js`).
- **Clean Code:** Không unused imports/variables, không dead code, không `console.log`/`System.out.println` debug, không `any` tùy tiện, không tắt ESLint/TypeScript để né lỗi.

### Quy ước đọc và bàn giao code từ T11

- Bám cấu trúc và cách viết hiện có. Ở backend, controller nhận request và trả response, service xử lý nghiệp vụ, repository truy cập dữ liệu. Ở frontend, giữ đường đi dễ lần theo từ thao tác trên giao diện đến nơi xử lý và hiển thị kết quả. Chỉ thêm lớp hoặc interface khi có nhu cầu cụ thể.
- Khi hai cách đều đúng, chọn cách dễ đọc hơn. Dùng vòng lặp và biến trung gian có tên rõ nghĩa nếu chuỗi Stream lồng nhau làm khó theo dõi. Đặt tên hàm, biến và tham số bằng tiếng Anh đơn giản, đúng nghiệp vụ.
- Giữ đầy đủ validation, kiểm tra quyền, bảo mật và tính toàn vẹn dữ liệu. Dùng kỹ thuật phù hợp với nghiệp vụ. Ở backend, giải thích ngắn bằng tiếng Việt có dấu khi lý do khó suy ra từ code, ví dụ vì sao phải thu hồi refresh token cũ khi đổi token. Bỏ qua getter/setter và các dòng đã tự giải thích.
- Áp dụng trong phạm vi task đang làm. Khi bàn giao code, chọn một request tiêu biểu và ghi thứ tự file, hàm cần đọc, dữ liệu đi vào ở đâu, được xử lý ở đâu và kết quả trả về ở đâu.

## 5. Kiểm thử & Tiến độ
- Bắt buộc chạy kiểm thử trước khi bàn giao:
  - Frontend: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`.
  - Backend: `.\mvnw.cmd test`, `.\mvnw.cmd package -DskipTests`.
- Không đánh dấu task hoàn thành khi mới có UI hoặc Mock API; theo dõi tiến độ theo 9 mức `L0`–`L8` tại `docs/06-testing-and-progress-tracking.md`. Không báo test PASS nếu chưa thực sự chạy.
- Đối với toàn bộ 12 module, User và Admin, dùng API, dữ liệu và phân quyền thật. Phân biệt đang tải, rỗng, lỗi, chưa khả dụng, ước tính và dự phòng. Chỉ báo thành công sau xác nhận. Kiểm tra tải lại, đăng nhập lại, restart và nhiều tài khoản độc lập.
- Chỉ dùng mock trong DEV hoặc kiểm thử có kiểm soát. Không đưa MSW, dữ liệu mẫu, seed demo, secret frontend hoặc mock provider vào staging và production. Cách ly MySQL, Redis, khóa, tên miền và volume. Không tự gọi API phát sinh chi phí.
- Giữ L0–L8 theo docs/06. Theo dõi riêng tích hợp thật, staging, thiết bị và vận hành. Không cộng tiến độ do sửa tài liệu, chuẩn bị deploy hay chạy hồi quy. T39 cần staging thật và smoke test.
