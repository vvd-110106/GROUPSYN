-- Dữ liệu mẫu chỉ dùng cho môi trường phát triển cục bộ (dev). Không chạy trên production.
-- Tài khoản Admin không được seed mật khẩu cố định tại đây; tạo qua biến môi trường khi khởi động ứng dụng.

INSERT IGNORE INTO users (id, email, password_hash, full_name, role, status, timezone, theme_preference)
VALUES
    (1, 'minh@groupsync.vn', '$2a$12$devOnlyPlaceholderHashNotForProductionUse000000000000000', 'Minh Nguyễn', 'USER', 'ACTIVE', 'Asia/Ho_Chi_Minh', 'LIGHT'),
    (2, 'lan@groupsync.vn', '$2a$12$devOnlyPlaceholderHashNotForProductionUse000000000000000', 'Lan Anh', 'USER', 'ACTIVE', 'Asia/Ho_Chi_Minh', 'SYSTEM'),
    (3, 'nam@groupsync.vn', '$2a$12$devOnlyPlaceholderHashNotForProductionUse000000000000000', 'Hoàng Nam', 'USER', 'ACTIVE', 'Asia/Ho_Chi_Minh', 'DARK');

INSERT IGNORE INTO `groups` (id, name, description, owner_id, status)
VALUES
    (1, 'GROUPSYNC Dev Team', 'Nhóm xây dựng MVP trong 5 tuần', 1, 'ACTIVE'),
    (2, 'Weekend Explorers', 'Lên lịch đi chơi cuối tuần cùng bạn bè', 1, 'ACTIVE');

INSERT IGNORE INTO group_members (group_id, user_id, role)
VALUES
    (1, 1, 'OWNER'),
    (1, 2, 'MEMBER'),
    (1, 3, 'MEMBER'),
    (2, 1, 'OWNER'),
    (2, 2, 'MEMBER');

INSERT IGNORE INTO events (id, user_id, group_id, title, location, category, start_time_utc, end_time_utc, timezone, status, reminder_minutes)
VALUES
    (1, 1, 1, 'Họp Sprint Planning Tuần 1', 'Phòng họp A2', 'GROUP', '2026-12-15 02:00:00.000', '2026-12-15 03:30:00.000', 'Asia/Ho_Chi_Minh', 'SCHEDULED', 30),
    (2, 1, NULL, 'Ôn tập Spring Security & JPA', 'Thư viện', 'STUDY', '2026-12-15 07:00:00.000', '2026-12-15 09:00:00.000', 'Asia/Ho_Chi_Minh', 'SCHEDULED', 15);
