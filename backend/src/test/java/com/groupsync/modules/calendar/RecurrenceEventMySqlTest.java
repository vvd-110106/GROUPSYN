package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.HashMap;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class RecurrenceEventMySqlTest extends RecurrenceEventApiTest {

    @Container
    static final MySQLContainer<?> MY_SQL = new MySQLContainer<>("mysql:8.4");

    @DynamicPropertySource
    static void configureDatabase(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MY_SQL::getJdbcUrl);
        registry.add("spring.datasource.username", MY_SQL::getUsername);
        registry.add("spring.datasource.password", MY_SQL::getPassword);
        registry.add("spring.datasource.driver-class-name", MY_SQL::getDriverClassName);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.flyway.enabled", () -> true);
    }

    @Test
    void upgradesPopulatedV5SchemaToV6PreservingAllExistingDataAndChecksums() throws Exception {
        String upgradeSchema = "groupsync_v5_to_v6_test";
        String baseUrl = MY_SQL.getJdbcUrl();
        String upgradeUrl = baseUrl.replace("/" + MY_SQL.getDatabaseName(), "/" + upgradeSchema);

        // Dùng root chỉ trên container Testcontainers tạm để tạo schema cô lập kiểm thử nâng cấp V5 -> V6.
        try (Connection adminConn = DriverManager.getConnection(baseUrl, "root", MY_SQL.getPassword());
             Statement st = adminConn.createStatement()) {
            st.execute("DROP DATABASE IF EXISTS " + upgradeSchema);
            st.execute("CREATE DATABASE " + upgradeSchema + " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            st.execute("GRANT ALL PRIVILEGES ON " + upgradeSchema + ".* TO '" + MY_SQL.getUsername() + "'@'%'");
            st.execute("FLUSH PRIVILEGES");
        }

        // 1. Chạy Flyway V1 -> V5 và kiểm tra checksum bản gốc trước khi nâng cấp
        Flyway flywayV5 = Flyway.configure()
                .dataSource(upgradeUrl, MY_SQL.getUsername(), MY_SQL.getPassword())
                .locations("classpath:db/migration")
                .target("5")
                .load();
        assertThat(flywayV5.migrate().migrationsExecuted).isEqualTo(5);

        Map<String, Integer> v1ToV5ChecksumsBefore = new HashMap<>();
        long seededUserId;
        long seededRuleId;
        long seededEvent1Id;
        long seededEvent2Id;
        try (Connection conn = DriverManager.getConnection(upgradeUrl, MY_SQL.getUsername(), MY_SQL.getPassword())) {
            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery("SELECT version, checksum FROM flyway_schema_history WHERE version IS NOT NULL")) {
                while (rs.next()) {
                    v1ToV5ChecksumsBefore.put(rs.getString("version"), rs.getInt("checksum"));
                }
            }
            assertThat(v1ToV5ChecksumsBefore.keySet()).containsExactlyInAnyOrder("1", "2", "3", "4", "5");

            // 2. Chèn dữ liệu người dùng, chuỗi lặp, sự kiện và reminder (SENT + PENDING) ở trạng thái V5
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users (email, password_hash, full_name, role, status, timezone) VALUES (?, ?, ?, 'USER', 'ACTIVE', 'Asia/Ho_Chi_Minh')",
                    Statement.RETURN_GENERATED_KEYS)) {
                ps.setString(1, "legacy-v5@example.test");
                ps.setString(2, "$2a$10$7EqJtq98hPqEX7fNZaFWoOHi7mP9xQ4G6G6xM9xN8V7xK5Z3K1L2m");
                ps.setString(3, "Người dùng trước V6");
                ps.executeUpdate();
                try (ResultSet keys = ps.getGeneratedKeys()) {
                    assertThat(keys.next()).isTrue();
                    seededUserId = keys.getLong(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO recurrence_rules (user_id, frequency, interval_value, max_occurrences) VALUES (?, 'DAILY', 1, 2)",
                    Statement.RETURN_GENERATED_KEYS)) {
                ps.setLong(1, seededUserId);
                ps.executeUpdate();
                try (ResultSet keys = ps.getGeneratedKeys()) {
                    assertThat(keys.next()).isTrue();
                    seededRuleId = keys.getLong(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO events (user_id, recurrence_rule_id, title, category, start_time_utc, end_time_utc, timezone, status, reminder_minutes) "
                            + "VALUES (?, ?, ?, 'WORK', ?, ?, 'Asia/Ho_Chi_Minh', ?, 15)",
                    Statement.RETURN_GENERATED_KEYS)) {
                ps.setLong(1, seededUserId);
                ps.setLong(2, seededRuleId);
                ps.setString(3, "Buổi V5 đã hoàn thành");
                ps.setString(4, "2026-12-20 02:00:00.000");
                ps.setString(5, "2026-12-20 03:00:00.000");
                ps.setString(6, "COMPLETED");
                ps.executeUpdate();
                try (ResultSet keys = ps.getGeneratedKeys()) {
                    assertThat(keys.next()).isTrue();
                    seededEvent1Id = keys.getLong(1);
                }

                ps.setString(3, "Buổi V5 tương lai");
                ps.setString(4, "2035-01-10 02:00:00.000");
                ps.setString(5, "2035-01-10 03:00:00.000");
                ps.setString(6, "SCHEDULED");
                ps.executeUpdate();
                try (ResultSet keys = ps.getGeneratedKeys()) {
                    assertThat(keys.next()).isTrue();
                    seededEvent2Id = keys.getLong(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO event_reminders (event_id, user_id, remind_at_utc, status, sent_at_utc) VALUES (?, ?, ?, ?, ?)")) {
                ps.setLong(1, seededEvent1Id);
                ps.setLong(2, seededUserId);
                ps.setString(3, "2026-12-20 01:45:00.000");
                ps.setString(4, "SENT");
                ps.setString(5, "2026-12-20 01:45:05.000");
                ps.executeUpdate();

                ps.setLong(1, seededEvent2Id);
                ps.setLong(2, seededUserId);
                ps.setString(3, "2035-01-10 01:45:00.000");
                ps.setString(4, "PENDING");
                ps.setObject(5, null);
                ps.executeUpdate();
            }
        }

        // 3. Nâng cấp trực tiếp từ V5 lên V6 trên dữ liệu đang có và xác minh toàn vẹn
        Flyway flywayV6 = Flyway.configure()
                .dataSource(upgradeUrl, MY_SQL.getUsername(), MY_SQL.getPassword())
                .locations("classpath:db/migration")
                .target("6")
                .load();
        assertThat(flywayV6.migrate().migrationsExecuted).isEqualTo(1);
        flywayV6.validate();

        try (Connection conn = DriverManager.getConnection(upgradeUrl, MY_SQL.getUsername(), MY_SQL.getPassword());
             Statement st = conn.createStatement()) {
            // Checksum V1-V5 giữ nguyên tuyệt đối
            try (ResultSet rs = st.executeQuery("SELECT version, checksum FROM flyway_schema_history WHERE version IN ('1','2','3','4','5')")) {
                int matched = 0;
                while (rs.next()) {
                    assertThat(rs.getInt("checksum")).isEqualTo(v1ToV5ChecksumsBefore.get(rs.getString("version")));
                    matched++;
                }
                assertThat(matched).isEqualTo(5);
            }

            // Toàn bộ dữ liệu cũ không bị mất và cột mới has_deleted_occurrences nhận DEFAULT FALSE
            try (ResultSet rs = st.executeQuery("SELECT has_deleted_occurrences FROM recurrence_rules WHERE id = " + seededRuleId)) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getBoolean("has_deleted_occurrences")).isFalse();
            }
            try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM events WHERE user_id = " + seededUserId)) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt(1)).isEqualTo(2);
            }
            try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM event_reminders WHERE user_id = " + seededUserId)) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt(1)).isEqualTo(2);
            }

            // Bảng event_idempotency_keys tồn tại với đủ UNIQUE, FK ON DELETE CASCADE & ON DELETE SET NULL
            try (ResultSet rs = st.executeQuery(
                    "SELECT CONSTRAINT_NAME, DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS "
                            + "WHERE CONSTRAINT_SCHEMA = '" + upgradeSchema + "' AND TABLE_NAME = 'event_idempotency_keys'")) {
                Map<String, String> fkRules = new HashMap<>();
                while (rs.next()) {
                    fkRules.put(rs.getString("CONSTRAINT_NAME"), rs.getString("DELETE_RULE"));
                }
                assertThat(fkRules).containsEntry("fk_event_idempotency_user", "CASCADE")
                        .containsEntry("fk_event_idempotency_event", "SET NULL");
            }
            try (ResultSet rs = st.executeQuery(
                    "SELECT COUNT(*) FROM information_schema.STATISTICS "
                            + "WHERE TABLE_SCHEMA = '" + upgradeSchema + "' AND TABLE_NAME = 'event_idempotency_keys' "
                            + "AND INDEX_NAME = 'uk_event_idempotency_scope' AND NON_UNIQUE = 0")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt(1)).isEqualTo(3);
            }
        }
    }
}
