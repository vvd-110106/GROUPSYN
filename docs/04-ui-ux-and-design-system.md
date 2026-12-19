# 04. Báo cáo Đánh giá Thực tế Figma, Tối ưu UI/UX, Design System & Modal/Popup

> Nhận xét Figma mô tả thiết kế. Kiểm chứng bản chạy riêng theo docs/06. F35 (T91, T93–T98) chỉ hiện ETA khi có nguồn hoặc người dùng nhập, phân biệt khoảng trống với thời gian đi đường. F36 (T92, T99–T104) tách quyền trình duyệt, đăng ký push và trạng thái cài đặt. Chỉ báo đã cài sau tín hiệu từ thiết bị.
>
> Kiểm tra hai giao diện trên ba kích thước. Khi tải lỗi không hiện số 0 hoặc tên mẫu. Phân biệt chưa có dữ liệu và chưa khả dụng. Xác nhận khi đăng xuất, xóa, rời nhóm, hủy hoặc thu hồi. Đổi mật khẩu xác minh bằng mật khẩu hiện tại, đặt lại cần OTP và nhập hai lần.

> **Link Figma chính thức:** `https://www.figma.com/design/JgyV6HAnloj3al1ICyFBPT/UI%5CUX_Chinh?node-id=1-3&p=f`
> **Trạng thái truy cập Figma:** **ĐÃ TRUY CẬP & QUÉT ĐẦY ĐỦ 100% QUA FIGMA MCP** (`fileKey: JgyV6HAnloj3al1ICyFBPT`, file `UI\UX_Chinh`).  
> **Phạm vi đã kiểm tra:** Toàn bộ `Page (1:3)` gồm **37,788 nodes**, **46 top-level screen frames** (mỗi frame chứa **2 bản Light/Dark × 3 kích thước Desktop `1440×900`, Tablet `768×1024`, Mobile `390×844`**), kèm kiểm tra trực quan bằng ảnh render thực tế từ Figma.

---

## 1. Kết quả Kiểm toán Thực tế File Figma (`UI\UX_Chinh`)

### 1.1. Tổng quan cấu trúc file Figma
- **Số Pages:** `1` (`Page`, id `1:3`). **Số Sections:** `0`.
- **Số Figma Components / Component Sets / Variables:** **`0`** (toàn bộ 37,788 nodes gồm `25,608 frame`, `11,810 text`, `370 vector` — file được export phẳng từ prototype, chưa xây dựng thành Figma Component Library).
- **Số màn hình (Top-level Frames):** **`46` màn hình** đầy đủ **Light Mode + Dark Mode** và **3 kích thước responsive (`1440`, `768`, `390`)**.
- **Số Modal / Dialog / Popup / Drawer / Toast / Confirm Dialog:** **`0` frame riêng** (đã quét toàn bộ 37,788 nodes: 0 `modal`, 0 `dialog`, 0 `popup`, 0 `toast`, 0 `drawer`, 0 `xác nhận xóa`).
- **Node rác trên canvas:** `16` node `Text` rỗng (`0×21px`) nằm ngoài các frame (`34:50`, `45:161`...).

### 1.2. Phát hiện UI/UX Nghiêm trọng cần Tối ưu (Đo trực tiếp từ Figma)

| # | Vấn đề phát hiện trong Figma | Vị trí cụ thể | Tác động UX & Phương án tối ưu (giữ phong cách gốc) |
|---|---|---|---|
| **1** | **Sai khác màu chủ đạo (Brand Color)** | Toàn bộ 46 frame Figma dùng **Teal / Xanh lục đậm (`~#0F6B5B`)** + AI Violet gradient; yêu cầu thiết kế đề bài ghi **Indigo `#4F46E5`** + AI Violet `#7C3AED` | **Cần bạn chốt 1 màu chủ đạo duy nhất** (Teal theo Figma gốc hay Indigo `#4F46E5` theo đề bài). Mọi màu sẽ đưa về CSS Tokens trong `tokens.css` để đồng nhất 100%. |
| **2** | **Không đồng nhất Header, Sidebar & Logo giữa 3 nhóm màn hình** | • `07`–`31` (Tuần 1–2): Sidebar `248px` (7 mục, icon `G`), Header phẳng `64px` (Moon + Bell + Avatar `MN`)<br>• `52`–`80` (Tuần 3–4): Sidebar `248px` (8 mục, thêm `Thông báo`), Header thẻ bo tròn nổi `78px`, **mất Avatar `MN`**<br>• `A01`–`A09` (Admin): Sidebar `230px` (logo hình thoi), Header `68px` chỉ có `AD`, **mất Theme Toggle & Logout** | Thống nhất **1 chuẩn `UserLayout`** (Sidebar `240px` collapsible + Header phẳng `60px` có đủ Theme Toggle, Bell Popover, Nút Phản hồi, Avatar Dropdown) và **1 chuẩn `AdminLayout`** (Sidebar `240px` + Header `60px` có đủ Hamburger Mobile, Theme Toggle, Avatar Dropdown). Thống nhất 1 biểu tượng logo duy nhất toàn hệ thống. |
| **3** | **Trùng lặp nội dung nặng & Cuộn quá dài trên `07. Dashboard`** | Desktop cao **`1787px`** (~2× màn hình), Tablet `2693px`, Mobile **`3079px`** (3.65× màn hình):<br>• Lặp **2 lời chào** liên tiếp (`"Chào Minh..."` banner + `"Chào bạn, Minh Nguyễn!"`)<br>• Lặp **4 khối lịch** chồng chéo (`Lịch trình hôm nay`, `Sắp tới`, `Lịch sắp tới`, `Không gian hôm nay`)<br>• Card AI ghi **"Sắp ra mắt"** (sai so với MVP `F11`)<br>• Có nút **Chatbot nổi** góc phải dưới (không thuộc MVP) | Gộp còn **1 lời chào gọn** + **4 KPI compact (`88–104px`)** + **Grid 2 cột**: Trái = *Lịch hôm nay & Sắp tới* (1 khối thống nhất có tab/link "Xem lịch"), Phải = *Biểu đồ tuần + Hành động nhanh AI & Bình chọn*. Đưa chiều cao Desktop về `~900–1050px` (không bị che cuối trang). Bỏ nút Chatbot nổi (thay bằng nút gửi Phản hồi Pilot ở Header/Sidebar). |
| **4** | **Trùng lặp 3 lần khối Hoạt động trên `26. Không gian nhóm`** | Desktop cao **`1881px`**, Mobile **`2451px`**:<br>• Lặp **3 lần** cùng 1 nội dung (`Hoạt động gần đây` → `Hoạt động nhóm` dạng 3 card → `Hoạt động nhóm` dạng list có phân trang 1–3/4)<br>• Lặp **2 lần** khối `Thành viên` và `Thành viên và phản hồi` | Giữ duy nhất **1 khối Thành viên & trạng thái phản hồi** + **1 khối Hoạt động gần đây** (gọn 5 dòng + "Xem tất cả"). Tích hợp 4 Tabs (`Tổng quan`, `Giờ rảnh & Heatmap`, `Bình chọn`, `Chia sẻ/Lịch trình`) gọn trong `~950px` Desktop. |
| **5** | **Nút rỗng & lặp danh sách trên `73. Lịch trình và khóa hoạt động`** | Desktop `1342px`, Mobile `2589px`:<br>• Cuối card `"Lịch trình trong ngày"` có **1 nút trắng rỗng không có nhãn**<br>• Lặp danh sách 3 hoạt động giữa `"Lịch trình trong ngày"` (trên) và `"Chi tiết hoạt động"` (dưới)<br>• Card `"Tổng quan kế hoạch"` thừa khoảng trắng lớn | Điền rõ nút CTA chính **`"Tạo lại phần chưa khóa (AI)"`** (màu AI Violet), xóa khối `"Chi tiết hoạt động"` bị lặp bên dưới, thu gọn card `"Tổng quan kế hoạch"` (bổ sung tóm tắt ngân sách ước tính + cảnh báo thời tiết). |
| **6** | **Lỗi Responsive thực tế trên Admin `A01`–`A09`** | • **Tablet `768×1024`**: 4 KPI card ép thành 4 cột hẹp làm **icon đè lên chữ** (`Người dùng`, `Tài khoản bị khóa`, `Lượt gọi AI`)<br>• **Mobile `390×844`**: Sidebar biến mất nhưng **không có nút Hamburger mở menu**, biểu đồ `"Xu hướng 7 ngày"` bị ẩn mất<br>• Còn chữ kỹ thuật `"ADMIN PORTAL · T83–T84"`, `"Dữ liệu minh họa"` và nút `"Tìm kiếm / Lọc"` chưa phải ô input thật | Đổi KPI grid Tablet sang **2×2 (`grid-cols-2`)**, bổ sung **Hamburger Drawer** trên Mobile & Tablet cho Admin, giữ biểu đồ responsive trên Mobile, thay nút `"Tìm kiếm / Lọc"` bằng **SearchInput + Filter Dropdown + Pagination thật**, xóa mã task `T83–T88` khỏi giao diện thật. |
| **7** | **Nút CTA Mobile bị rớt dòng xấu trên `06. Trang giới thiệu`** | Mobile `390×844`: Hai nút `"Đăng nhập"` và `"Bắt đầu miễn phí"` trên thanh điều hướng bị ép rớt thành 2 dòng | Dùng `whitespace-nowrap`, rút gọn nhãn Mobile thành `"Đăng nhập"` + `"Bắt đầu"` hoặc dùng icon menu gọn. Landing Desktop (`1448px`) giữ nguyên cấu trúc rất đẹp và súc tích của Figma. |
| **8** | **Các trang lỗi `95`–`98` bị gắn cứng Sidebar User** | `95. 403`, `96. 404`, `97. 500`, `98. 503` đều vẽ kèm Sidebar `248px` của User | Hỗ trợ hiển thị **độc lập (centered full-page)** khi chưa đăng nhập và **nhúng trong layout** khi đã đăng nhập. |

---

## 2. Bảng Đối chiếu Toàn bộ 46 Màn hình Figma với Phạm vi MVP Excel

| Phân vùng | Mã & Tên Frame trong Figma | Chiều cao D / T / M | Task / Feature Excel | Đánh giá & Hướng triển khai |
|---|---|---|---|---|
| **Auth (5)** | `01. Đăng ký`, `02. Đăng nhập`, `03. Quên mật khẩu`, `04. Kiểm tra email`, `05. Đặt lại mật khẩu` | `932 / 1056 / 876px` | `F02` (`T12`, `T68`) | **Đầy đủ & đẹp.** T113 yêu cầu nghiệm thu đăng nhập Google và Facebook riêng cho từng nhà cung cấp. Giữ `04. Kiểm tra email` làm trạng thái sau khi gửi reset. |
| **Public (3)** | `06. Trang giới thiệu`, `32. Lịch công khai`, `29. Khách tham gia`, `30. Không gian khách` | `944–1448px` | `F01`, `F04/T20`, `F08/T29` | **Đầy đủ!** Fix wrap nút Mobile ở `06`. Gộp `29` → `30` thành luồng 2 bước trên `/guest/invite/:token` (nhập tên khách → vào không gian chọn giờ & vote). |
| **User Core (5)** | `07. Dashboard`, `09. Lịch – Tháng`, `10. Lịch – Tuần`, `11. Lịch – Ngày`, `16. Hồ sơ và cài đặt` | `944–1787px` | `F02/T68`, `F03/T14–15` | **Có đủ view.** Tối ưu mạnh `07. Dashboard` theo T107, bỏ các khối lịch lặp. T114 yêu cầu kiểm tra phân quyền hội thoại Syncy. Gộp `09/10/11` thành 1 trang `/app/calendar` (FullCalendar switch Tháng/Tuần/Ngày) + nút nhanh Chia sẻ & Lịch lặp. |
| **Group (5)** | `25. Nhóm của tôi`, `26. Không gian nhóm`, `27. Giờ rảnh và heatmap`, `28. Bình chọn`, `31. Chia sẻ lịch` | `944–1881px` | `F04`, `F05`, `F06`, `F07`, `F08` | **Đầy đủ chức năng.** Gộp `26/27/28` thành **1 Workspace nhóm có Tabs** (`/app/groups/:id`), xóa lặp 3 lần khối Hoạt động ở `26`. `31. Chia sẻ lịch` có thể vừa là trang `/app/calendar/share` vừa là Modal gọi nhanh từ Calendar. |
| **Discover & AI Plan (9)** | `52. Khám phá`, `53. Kết quả đề xuất`, `54. Kế hoạch của tôi`, `55. Tạo kế hoạch AI`, `56. Chi tiết lịch trình`, `73. Lịch trình và khóa hoạt động`, `74. Ngân sách`, `75. Checklist`, `76. Xác nhận tham gia`, `77. Dự báo thời tiết` | `960–1510px` | `F09`, `F10`, `F11`, `F12`, `F13`, `F16`, `F18` | **Phân mảnh nhẹ — cần gom hợp lý:**<br>• Gộp `52 + 53` thành 1 trang `/app/discover` (Bộ lọc + Kết quả ngay bên dưới/bên phải).<br>• Gộp `56 + 73 + 74 + 75 + 76 + 77` thành **1 Workspace Chi tiết Lịch trình** (`/app/itineraries/:id`) với 5 Tabs đúng như thanh tab Figma đã vẽ (`Lịch trình`, `Ngân sách`, `Checklist`, `RSVP`, `Thời tiết`).<br>• Giữ `54` (`/app/itineraries`) và `55` (trang hoặc Modal `/app/itineraries/new`). |
| **Notif / Analytics / Recurring (3)** | `78. Thông báo`, `79. Thống kê thời gian`, `80. Lịch lặp và nhắc lịch` | `1019–1681px` | `F14`, `F15`, `F17` | **Đầy đủ!** Rút gọn mật độ thẻ của `78. Thông báo` (`1681px` → dùng Filter Tabs + Load More 20 mục). Gắn form `80. Lịch lặp` cả trong Event Modal lẫn trang quản lý chuỗi lặp. |
| **Errors (4)** | `95. 403`, `96. 404`, `97. 500`, `98. 503` | `932px` | Base FE | **Đầy đủ cả 4 trạng thái lỗi** (tách khỏi sidebar cứng để dùng được cả Public & Auth). |
| **Admin Portal (9)** | `A01. Tổng quan`, `A02. Quản lý người dùng`, `A03. Chi tiết người dùng`, `A04. Quản lý nhóm`, `A05. Chi tiết nhóm`, `A06. Nhật ký quản trị`, `A07. AI Usage`, `A08. Trạng thái dịch vụ`, `A09. Phản hồi pilot` | `968–1031px` | `F34` (`T81`–`T90`) | **Đầy đủ 100% màn hình Admin!** Fix KPI Tablet overlap, thêm Hamburger Mobile, thêm Search/Filter/Pagination thật & xóa chữ dev `T83–T88`. |
| **Ngoài MVP (1)** | `108. Tính năng sắp ra mắt` | `1475px` | Post-MVP (`F21`–`F33`) | Không thuộc 23 tính năng bắt buộc; đề xuất ẩn khỏi menu chính hoặc chỉ giữ link phụ trong Settings/Footer. |
| **CÒN THIẾU (0% trong Figma)** | **Toàn bộ Modal, Popup, Drawer, Confirm Dialog, Toast, Loading Skeleton, Empty State, Error State, Session Expired, Pilot Feedback Form (User side)** | `0 frames` | Toàn bộ 12 module + Admin | **Bắt buộc tự thiết kế & triển khai đồng bộ theo Design System** (chi tiết ở Mục 4 bên dưới). |

---

## 3. Design System Thống nhất (`frontend/src/styles/tokens.css`)

### 3.1. Color Tokens (Light Mode & Dark Mode)
> **Lưu ý quyết định màu chính:** Bảng dưới ghi nhận **Phương án A (Indigo `#4F46E5` theo đề bài)** và **Phương án B (Teal `#0F6B5B` theo Figma gốc)** — chỉ cần đổi đúng 2 biến `--color-primary` & `--color-primary-hover` khi bạn chốt!

| Token | Light Mode (PA A: Indigo / PA B: Teal Figma) | Dark Mode | Mục đích |
|---|---|---|---|
| `--color-primary` | `#4F46E5` *(hoặc `#0F6B5B`)* | `#6366F1` *(hoặc `#14B8A6`)* | CTA chính, active nav, focus ring |
| `--color-primary-hover` | `#4338CA` *(hoặc `#115E59`)* | `#818CF8` *(hoặc `#2DD4BF`)* | Hover CTA chính |
| `--color-ai-accent` | `#7C3AED` (Violet 600) | `#8B5CF6` (Violet 500) | AI Discover, Generate/Regenerate, AI Badge |
| `--color-bg-canvas` | `#F8FAFC` (Slate 50) | `#0B1120` (Slate 950) | Nền ứng dụng |
| `--color-bg-surface` | `#FFFFFF` | `#111827` (Slate 900) | Card, Sidebar, Header, Modal |
| `--color-bg-elevated` | `#F1F5F9` (Slate 100) | `#1E293B` (Slate 800) | Hover row, input phụ, popover |
| `--color-border` | `#E2E8F0` (Slate 200) | `#1F2937` (Slate 800) | Viền mảnh 1px |
| `--color-text-primary` | `#0F172A` (Slate 900) | `#F8FAFC` (Slate 50) | Tiêu đề, nội dung chính |
| `--color-text-secondary` | `#475569` (Slate 600) | `#94A3B8` (Slate 400) | Nhãn phụ, metadata |
| `--color-success` / `warning` / `danger` / `info` | `#16A34A` / `#D97706` / `#DC2626` / `#0284C7` | `#22C55E` / `#F59E0B` / `#EF4444` / `#38BDF8` | Trạng thái nghiệp vụ |

### 3.2. Typography, Spacing, Radius, Breakpoints & Pagination
- **Font:** `Be Vietnam Pro` (`400, 500, 600, 700`), Tiếng Việt 100%, `tabular-nums` cho số liệu/tiền tệ/bảng.
- **Kích thước Shell thống nhất:** Sidebar Desktop `240px` (collapse `64px`), Header `60px` cho cả User & Admin; Mobile Bottom Nav `56px` cho User + Hamburger Drawer cho cả User & Admin.
- **Breakpoints kiểm thử:** Desktop `1440×900`, Tablet `768×1024`, Mobile `390×844`.
- **Chiến lược Phân trang (không áp dụng máy móc):**
  - *Server-side Pagination:* Admin Users (`20`), Admin Groups (`20`), Admin Audit (`25`), Admin Feedbacks (`20`), User Groups (`12` khi >12), User Itineraries (`12` khi >12).
  - *Load More:* Discover Results (`12`/lần), Notifications Page (`20`/lần; Popover chỉ `5` mục + "Xem tất cả").
  - *Không phân trang:* Dashboard Widgets (tối đa 5 mục + "Xem tất cả"), Checklist, Budget Items, Poll Options, Thành viên nhóm (dùng filter tại chỗ).

---

## 4. Danh sách đầy đủ Modal, Popup, Drawer & 17 Trạng thái Phụ (Bổ sung 100% vì Figma chưa có)

> **Quy tắc:** Không dùng `window.alert()` / `window.confirm()`. Mọi Modal responsive, `max-h-[90vh]` cuộn body độc lập, hỗ trợ phím `Esc`, focus trap và khóa nút khi submitting.

### 4.1. 24 Nhóm Modal / Drawer / Popover
| Nhóm | Thành phần | Loại | Nghiệp vụ |
|---|---|---|---|
| **Lịch cá nhân** | Tạo / Sửa Sự kiện (kèm cấu hình Lịch lặp `F15`) | Modal (`md`) | `T14`, `T48` |
| **Lịch cá nhân** | Xem nhanh chi tiết Sự kiện | Popover / Modal (`sm`) | `T15` |
| **Xung đột & Chia sẻ** | Cảnh báo Xung đột & Chọn khung giờ thay thế | Modal (`md`) | `T26`, `T29` |
| **Xung đột & Chia sẻ** | Chia sẻ Lịch (Free/Busy vs Chi tiết, Link, QR, `.ics`, Thu hồi) | Modal (`md`) | `T28`, `T29` |
| **Nhóm & Bình chọn** | Tạo / Sửa Nhóm | Modal (`sm`) | `T20` |
| **Nhóm & Bình chọn** | Mời Thành viên / Tạo Link Khách có hạn & Thu hồi | Modal (`md`) | `T19`, `T20` |
| **Nhóm & Bình chọn** | Tạo Phiên Bình chọn (từ Top khung giờ rảnh chung) | Modal (`md`) | `T25` |
| **Nhóm & Bình chọn** | Chốt Lịch (chọn phương án khi đồng phiếu) / Hủy Bình chọn | ConfirmDialog (`md`) | `T25`, `T71` |
| **Discover & AI** | Chi tiết Địa điểm (nguồn dữ liệu, khoảng cách, giá ước tính, thời tiết) | Drawer (phải) | `T34`, `T54` |
| **Discover & AI** | Thêm địa điểm vào Lịch trình | Modal (`sm`) | `T34` |
| **Discover & AI** | Sinh Lịch trình AI (nhập ngày, ngân sách, sở thích, số người) | Modal (`md`) | `T37` |
| **Lịch trình** | Sửa Hoạt động trong Timeline | Modal (`md`) | `T37`, `T41` |
| **Lịch trình** | Tái tạo phần chưa khóa (Regenerate Options) | Modal (`sm`) | `T41` |
| **Ngân sách & Checklist** | Thêm / Sửa Hạng mục Ngân sách & Thiết lập Hạn mức | Modal (`sm`) | `T43` |
| **Ngân sách & Checklist** | Thêm / Sửa Công việc Checklist & Giao người phụ trách | Modal (`sm`) | `T50` |
| **User System** | Notification Bell Popover (5 mục mới nhất) | Popover | `T46` |
| **User System** | Đổi Mật khẩu | Modal (`sm`) | `T68` |
| **User System** | **Gửi Phản hồi Pilot** (loại, rating 1–5, nội dung) — *bổ sung cho `T61`/`T87`* | Modal (`sm`) | `T61`, `T87` |
| **Admin Portal** | **Khóa / Mở khóa Tài khoản User** (bắt buộc nhập lý do, cảnh báo thu hồi phiên) | Modal (`md`) | `T83`, `T84` |
| **Admin Portal** | Chi tiết Metadata Nhóm (Read-only) | Drawer (phải) | `T86` |
| **Admin Portal** | Chi tiết Audit Log (JSON metadata formatted) | Modal (`md`) | `T86` |
| **Admin Portal** | Xem & Cập nhật Trạng thái Phản hồi Pilot + Ghi chú Admin | Modal (`md`) | `T88` |
| **Chung** | Xác nhận Xóa / Rời nhóm / Thu hồi link / Hủy thay đổi chưa lưu | ConfirmDialog | Toàn hệ thống |
| **Chung** | Phiên đăng nhập hết hạn (Session Expired) | Modal (`sm`, non-dismissible) | `T12` |

### 4.2. 17 Trạng thái Phản hồi UI Bắt buộc
Success/Error/Warning/Info Toast · Confirm Dialog · Loading Spinner · Skeleton Loader (Card/Table/Calendar/Timeline) · Empty State · Error State + Retry · Inline Validation Error · Network Error Banner · Permission Denied (403) · Session Expired (401) · Disabled State · Submitting State · Unsaved Changes Guard.

---

## 5. Danh mục Shared Components (`frontend/src/components/`)
- **UI Primitives (`ui/`):** `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `MultiSelect`, `Checkbox`, `Radio`, `Switch`, `DatePicker`, `TimePicker`, `DateRangePicker`, `SearchInput`, `FilterBar`, `DropdownMenu`, `Popover`, `Tooltip`, `Card`, `Badge`, `Avatar`, `AvatarGroup`, `Tabs`, `Accordion`, `Breadcrumb`, `Table`, `Pagination`, `Modal`, `Drawer`, `ToastProvider`, `AlertBanner`, `Spinner`, `Skeleton`, `ProgressBar`.
- **Feedback (`feedback/`):** `ConfirmDialog`, `EmptyState`, `ErrorState`, `ErrorBoundary`, `UnsavedChangesDialog`, `SessionExpiredModal`.
- **Layout (`layout/`):** `PublicLayout`, `AuthLayout`, `UserLayout`, `AdminLayout`, `Sidebar`, `TopHeader`, `PageHeader`, `MobileBottomNav`.
- **Domain (`domain/`):** `CalendarWrapper`, `AvailabilityHeatmap`, `ConflictAlertCard`, `AiBadge`, `AiQuotaIndicator`, `ItineraryTimelineItem`, `BudgetSummaryBar`, `WeatherForecastChip`, `RsvpStatusPills`.
