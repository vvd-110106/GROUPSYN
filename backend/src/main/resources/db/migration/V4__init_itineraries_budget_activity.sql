CREATE TABLE itineraries (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    group_id BIGINT UNSIGNED NULL,
    owner_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(200) NOT NULL,
    destination VARCHAR(200) NULL,
    plan_date DATE NOT NULL,
    status ENUM('DRAFT', 'CONFIRMED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
    prompt_version VARCHAR(32) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_itineraries_owner (owner_id, plan_date),
    KEY idx_itineraries_group (group_id),
    CONSTRAINT fk_itineraries_group FOREIGN KEY (group_id) REFERENCES `groups` (id) ON DELETE SET NULL,
    CONSTRAINT fk_itineraries_owner FOREIGN KEY (owner_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE itinerary_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    itinerary_id BIGINT UNSIGNED NOT NULL,
    sort_order SMALLINT UNSIGNED NOT NULL,
    title VARCHAR(200) NOT NULL,
    place_name VARCHAR(200) NULL,
    address VARCHAR(300) NULL,
    latitude DECIMAL(10, 7) NULL,
    longitude DECIMAL(10, 7) NULL,
    start_time_utc DATETIME(3) NOT NULL,
    end_time_utc DATETIME(3) NOT NULL,
    estimated_cost BIGINT UNSIGNED NOT NULL DEFAULT 0,
    cost_is_estimated BOOLEAN NOT NULL DEFAULT TRUE,
    data_source VARCHAR(100) NULL,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT NULL,
    PRIMARY KEY (id),
    KEY idx_itin_items_itin_order (itinerary_id, sort_order),
    CONSTRAINT chk_itin_item_time_order CHECK (end_time_utc > start_time_utc),
    CONSTRAINT fk_itin_items_itinerary FOREIGN KEY (itinerary_id) REFERENCES itineraries (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lưu tiền tệ VND bằng số nguyên BIGINT để tránh sai số dấu phẩy động khi tổng hợp và chia đầu người.
CREATE TABLE budget_plans (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    itinerary_id BIGINT UNSIGNED NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'VND',
    budget_limit BIGINT UNSIGNED NOT NULL DEFAULT 0,
    participant_count SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_budget_plans_itinerary (itinerary_id),
    CONSTRAINT chk_budget_participants CHECK (participant_count >= 1),
    CONSTRAINT fk_budget_plans_itinerary FOREIGN KEY (itinerary_id) REFERENCES itineraries (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE budget_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    budget_plan_id BIGINT UNSIGNED NOT NULL,
    itinerary_item_id BIGINT UNSIGNED NULL,
    title VARCHAR(200) NOT NULL,
    category ENUM('FOOD', 'TRANSPORT', 'TICKET', 'ACCOMMODATION', 'OTHER') NOT NULL DEFAULT 'OTHER',
    estimated_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
    actual_amount BIGINT UNSIGNED NULL,
    is_estimated BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_budget_items_plan (budget_plan_id),
    CONSTRAINT fk_budget_items_plan FOREIGN KEY (budget_plan_id) REFERENCES budget_plans (id) ON DELETE CASCADE,
    CONSTRAINT fk_budget_items_itin_item FOREIGN KEY (itinerary_item_id) REFERENCES itinerary_items (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE checklist_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    itinerary_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(255) NOT NULL,
    assignee_user_id BIGINT UNSIGNED NULL,
    is_done BOOLEAN NOT NULL DEFAULT FALSE,
    due_at_utc DATETIME(3) NULL,
    created_by BIGINT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_checklist_itin (itinerary_id, is_done),
    KEY idx_checklist_assignee (assignee_user_id),
    CONSTRAINT fk_checklist_itinerary FOREIGN KEY (itinerary_id) REFERENCES itineraries (id) ON DELETE CASCADE,
    CONSTRAINT fk_checklist_assignee FOREIGN KEY (assignee_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_checklist_creator FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE activity_rsvps (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    itinerary_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    response ENUM('GOING', 'MAYBE', 'DECLINED', 'PENDING') NOT NULL DEFAULT 'PENDING',
    note VARCHAR(255) NULL,
    responded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_rsvp_itin_user (itinerary_id, user_id),
    CONSTRAINT fk_rsvp_itinerary FOREIGN KEY (itinerary_id) REFERENCES itineraries (id) ON DELETE CASCADE,
    CONSTRAINT fk_rsvp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
