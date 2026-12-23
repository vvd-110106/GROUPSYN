package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.entity.AuditLogEntity;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

// Không gắn @Transactional ở mức lớp/hàm test để kiểm chứng rollback thực sự của transaction service trên MySQL 8.4 sau khi request kết thúc.
@SpringBootTest(properties = {
        "app.admin.email=admin.rollback.t89@groupsync.test",
        "app.admin.password=SeedAdmin!Rollback89",
        "app.admin.full-name=Quản trị viên Rollback T89"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class AdminAuditRollbackMySqlTest {

    private static final String ADMIN_EMAIL = "admin.rollback.t89@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!Rollback89";
    private static final String USER_PASSWORD = "UserPass!Rollback89";

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4")
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--default-time-zone=+00:00");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> MYSQL.getJdbcUrl() + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC");
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.datasource.driver-class-name", MYSQL::getDriverClassName);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.flyway.enabled", () -> true);
    }

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoSpyBean
    private AuditLogRepository auditLogRepository;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void rollsBackPilotFeedbackUpdateCompletelyWhenAuditLogWriteFailsOnMysql() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        MvcResult userRes = register("rollback-fb-" + shortTag() + "@example.test", "Người dùng Rollback FB");
        String userToken = accessToken(userRes);

        // Tạo phản hồi và chuyển sang IN_REVIEW có ghi chú ban đầu để xác minh trạng thái cũ được bảo toàn sau lỗi
        MvcResult created = mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "category", "BUG",
                                "rating", 4,
                                "message", "Phản hồi kiểm thử transaction rollback trên MySQL 8.4",
                                "pagePath", "/app/calendar"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        long feedbackId = json.readTree(created.getResponse().getContentAsByteArray()).at("/data/id").asLong();

        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "status", "IN_REVIEW",
                                "adminNote", "Ghi chú gốc trước lỗi audit"
                        ))))
                .andExpect(status().isOk());

        long auditCountBefore = countFeedbackAuditLogs(feedbackId);
        assertThat(auditCountBefore).isEqualTo(1L);

        // Giả lập lỗi ghi audit_logs ngay sau khi pilotFeedbacks.saveAndFlush đã đẩy lệnh UPDATE xuống MySQL
        doThrow(new DataAccessResourceFailureException("Simulated audit_logs write failure"))
                .when(auditLogRepository).save(any(AuditLogEntity.class));
        try {
            mvc.perform(patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "status", "RESOLVED",
                                    "adminNote", "Ghi chú mới phải bị rollback hoàn toàn"
                            ))))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        } finally {
            reset(auditLogRepository);
        }

        // Truy vấn trực tiếp MySQL sau khi transaction kết thúc: trạng thái, ghi chú cũ và số audit log phải nguyên vẹn
        Map<String, Object> persistedRow = jdbc.queryForMap(
                "select status, admin_note from pilot_feedbacks where id = ?",
                feedbackId
        );
        assertThat(persistedRow.get("status")).isEqualTo("IN_REVIEW");
        assertThat(persistedRow.get("admin_note")).isEqualTo("Ghi chú gốc trước lỗi audit");
        assertThat(countFeedbackAuditLogs(feedbackId)).isEqualTo(auditCountBefore);
    }

    @Test
    void rollsBackUserLockAndRefreshTokenRevocationWhenAuditLogWriteFailsOnMysql() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        MvcResult victimRes = register("rollback-user-" + shortTag() + "@example.test", "Người dùng Rollback Lock");
        String victimToken = accessToken(victimRes);
        long victimId = userId(victimRes);

        long activeRefreshBefore = jdbc.queryForObject(
                "select count(*) from refresh_tokens where user_id = ? and revoked_at is null",
                Long.class,
                victimId
        );
        assertThat(activeRefreshBefore).isGreaterThanOrEqualTo(1L);

        // Giả lập lỗi ghi audit_logs khi khóa tài khoản USER
        doThrow(new DataAccessResourceFailureException("Simulated audit_logs failure during user lock"))
                .when(auditLogRepository).save(any(AuditLogEntity.class));
        try {
            mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "status", "LOCKED",
                                    "reason", "Lý do khóa phải rollback khi lỗi audit"
                            ))))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        } finally {
            reset(auditLogRepository);
        }

        // Xác minh MySQL đã rollback cả bảng users lẫn refresh_tokens và không tạo audit log sai sự thật
        Map<String, Object> userRow = jdbc.queryForMap(
                "select status, lock_reason from users where id = ?",
                victimId
        );
        assertThat(userRow.get("status")).isEqualTo("ACTIVE");
        assertThat(userRow.get("lock_reason")).isNull();

        long activeRefreshAfter = jdbc.queryForObject(
                "select count(*) from refresh_tokens where user_id = ? and revoked_at is null",
                Long.class,
                victimId
        );
        assertThat(activeRefreshAfter).isEqualTo(activeRefreshBefore);

        long lockAuditCount = jdbc.queryForObject(
                "select count(*) from audit_logs where target_type = 'USER' and target_id = ? and action = 'USER_LOCKED'",
                Long.class,
                victimId
        );
        assertThat(lockAuditCount).isZero();

        // Phiên đang hoạt động của USER vẫn hợp lệ vì lệnh khóa đã rollback hoàn toàn
        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + victimToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(victimId));
    }

    private long countFeedbackAuditLogs(long feedbackId) {
        Long count = jdbc.queryForObject(
                "select count(*) from audit_logs where target_type = 'PILOT_FEEDBACK' and target_id = ?",
                Long.class,
                feedbackId
        );
        return count != null ? count : 0L;
    }

    private MvcResult register(String email, String fullName) throws Exception {
        return mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", USER_PASSWORD,
                                "fullName", fullName
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
    }

    private MvcResult login(String email, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
    }

    private String accessToken(MvcResult result) throws Exception {
        JsonNode root = json.readTree(result.getResponse().getContentAsByteArray());
        return root.at("/data/accessToken").asText();
    }

    private long userId(MvcResult result) throws Exception {
        JsonNode root = json.readTree(result.getResponse().getContentAsByteArray());
        return root.at("/data/user/id").asLong();
    }

    private static String shortTag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
