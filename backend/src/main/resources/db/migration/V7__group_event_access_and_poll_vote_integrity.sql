-- Bổ sung cờ thu hồi quyền truy cập sự kiện nhóm theo thời điểm rời nhóm (DEC-07)
-- và dấu vết vô hiệu hóa phiếu của thành viên đã rời trên poll đang mở mà vẫn bảo toàn lịch sử DB.
ALTER TABLE events
    ADD COLUMN membership_revoked BOOLEAN NOT NULL DEFAULT FALSE AFTER reminder_minutes;

ALTER TABLE poll_votes
    ADD COLUMN revoked_at DATETIME(3) NULL AFTER voted_at;
