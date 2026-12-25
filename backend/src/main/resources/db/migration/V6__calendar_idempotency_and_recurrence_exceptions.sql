-- Bổ sung cờ theo dõi buổi đã xóa riêng lẻ (DEC-06) và bảng khóa idempotency nguyên tử cho POST /events (VAL-012).
ALTER TABLE recurrence_rules
    ADD COLUMN has_deleted_occurrences BOOLEAN NOT NULL DEFAULT FALSE AFTER until_date_utc;

CREATE TABLE event_idempotency_keys (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    operation VARCHAR(32) NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    event_id BIGINT UNSIGNED NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_event_idempotency_scope (user_id, operation, idempotency_key),
    KEY idx_event_idempotency_expires (expires_at),
    CONSTRAINT fk_event_idempotency_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_event_idempotency_event FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
