CREATE TABLE recurrence_rules (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    frequency ENUM('DAILY', 'WEEKLY') NOT NULL,
    interval_value SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    days_of_week VARCHAR(32) NULL,
    max_occurrences SMALLINT UNSIGNED NULL,
    until_date_utc DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_recurrence_user (user_id),
    CONSTRAINT chk_recurrence_interval CHECK (interval_value >= 1),
    CONSTRAINT chk_recurrence_max_occurrences CHECK (max_occurrences IS NULL OR max_occurrences <= 52),
    CONSTRAINT fk_recurrence_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lưu toàn bộ thời gian sự kiện theo UTC; khóa duy nhất (user_id, source_poll_id) đảm bảo đồng bộ poll không bị trùng khi retry.
CREATE TABLE events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    group_id BIGINT UNSIGNED NULL,
    source_poll_id BIGINT UNSIGNED NULL,
    recurrence_rule_id BIGINT UNSIGNED NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    location VARCHAR(255) NULL,
    category ENUM('WORK', 'STUDY', 'PERSONAL', 'GROUP', 'HEALTH', 'OTHER') NOT NULL DEFAULT 'PERSONAL',
    start_time_utc DATETIME(3) NOT NULL,
    end_time_utc DATETIME(3) NOT NULL,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('SCHEDULED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
    reminder_minutes SMALLINT UNSIGNED NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_events_user_source_poll (user_id, source_poll_id),
    KEY idx_events_user_time (user_id, start_time_utc, end_time_utc),
    KEY idx_events_group (group_id),
    CONSTRAINT chk_events_time_order CHECK (end_time_utc > start_time_utc),
    CONSTRAINT fk_events_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_events_recurrence FOREIGN KEY (recurrence_rule_id) REFERENCES recurrence_rules (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE calendar_shares (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    permission ENUM('FREE_BUSY', 'READ_DETAILS') NOT NULL DEFAULT 'FREE_BUSY',
    expires_at DATETIME(3) NULL,
    revoked_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_cal_shares_hash (token_hash),
    KEY idx_cal_shares_user (user_id, revoked_at),
    CONSTRAINT fk_cal_shares_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
