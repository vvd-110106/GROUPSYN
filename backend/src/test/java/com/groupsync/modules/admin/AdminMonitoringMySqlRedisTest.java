package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.persistence.EntityManagerFactory;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "logging.level.org.hibernate.engine.internal.StatisticalLoggingSessionEventListener=WARN",
        "app.admin.email=admin.mysql.t87@groupsync.test",
        "app.admin.password=SeedAdmin!MySQL87",
        "app.admin.full-name=Quản trị viên MySQL T87"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
@Import(AdminMonitoringMySqlRedisTest.RedisTestConfig.class)
class AdminMonitoringMySqlRedisTest {

    private static final String ADMIN_EMAIL = "admin.mysql.t87@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!MySQL87";
    private static final String USER_PASSWORD = "UserPass!MySQL87";
    private static final String EMERGENCY_STOP_KEY = "groupsync:{ai-quota}:disabled";

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4")
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--default-time-zone=+00:00");

    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4").withExposedPorts(6379);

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
    private UserRepository users;

    @Autowired
    private AiUsageLogRepository aiUsageLogs;

    @Autowired
    private AiQuota aiQuota;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void verifiesAiUsageRedisQuotaSystemHealthAndFeedbackCrudOnMysqlAndRedisWithoutNPlusOne() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // 1. Health check trên MySQL 8.4 + Redis 7.4 thật báo UP cho backend, database, redis
        mvc.perform(get("/api/v1/admin/health")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(8)))
                .andExpect(jsonPath("$.data[?(@.code == 'backend')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'database')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'redis')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'ai_gateway')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'places_provider')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'email_smtp')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'weather_provider')].status").value("DEGRADED"));

        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult userRes = register("pilot-user-" + tag + "@example.test", "Người dùng Pilot");
        String userToken = accessToken(userRes);
        Long userId = userId(userRes);

        // 2. Đặt quota thật qua Redis và kiểm tra AI Usage phản ánh chính xác quotaStoreStatus=UP, usedToday, minuteUsedCurrent
        aiQuota.reserve(userId);
        aiQuota.reserve(userId);

        Instant todayStartUtc = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC);
        for (int i = 0; i < 6; i++) {
            AiUsageLogEntity entry = new AiUsageLogEntity();
            entry.setUser(users.getReferenceById(userId));
            entry.setFeatureType(i % 2 == 0
                    ? AiUsageLogEntity.FeatureType.ITINERARY_GENERATE
                    : AiUsageLogEntity.FeatureType.RECOMMENDATION);
            entry.setProvider(i < 2
                    ? AiUsageLogEntity.Provider.GEMINI
                    : (i < 4 ? AiUsageLogEntity.Provider.MOCK : AiUsageLogEntity.Provider.FALLBACK));
            entry.setModelName(i < 2 ? "gemini-3.1-flash-lite" : "mock");
            entry.setPromptVersion("itinerary-v2");
            entry.setHttpStatus((short) (i == 5 ? 429 : 200));
            entry.setLatencyMs(100 + i * 50);
            entry.setEstimatedTokens(i < 2 ? 150 : 0);
            entry.setErrorCode(i == 5 ? "GEMINI_RATE_LIMITED" : null);
            Long savedId = aiUsageLogs.saveAndFlush(entry).getId();
            Instant createdAt = todayStartUtc.plus(i, ChronoUnit.HOURS);
            jdbc.update("update ai_usage_logs set created_at = ? where id = ?", Timestamp.from(createdAt), savedId);
        }

        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();

        stats.clear();
        mvc.perform(get("/api/v1/admin/ai-usage")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.quotaStoreStatus").value("UP"))
                .andExpect(jsonPath("$.data.usedToday").value(2))
                .andExpect(jsonPath("$.data.minuteUsedCurrent").value(2))
                .andExpect(jsonPath("$.data.emergencyStopActive").value(false))
                .andExpect(jsonPath("$.data.totalCalls").value(6))
                .andExpect(jsonPath("$.data.totalCallsToday").value(6))
                .andExpect(jsonPath("$.data.rateLimitErrorCount").value(1))
                .andExpect(jsonPath("$.data.totalEstimatedTokens").value(300))
                .andExpect(jsonPath("$.data.recentLogs", hasSize(6)));
        long aiQueryCount = stats.getPrepareStatementCount();
        // Tối đa 3 truy vấn JWT/user + 3 truy vấn cố định của AI Usage (summary, daily rows, recent logs) -> không N+1.
        assertThat(aiQueryCount).as("GET /admin/ai-usage với 6 bản ghi không được phát sinh N+1 query").isLessThanOrEqualTo(6);

        // 3. Bật khóa khẩn cấp AI trong Redis -> cả /admin/ai-usage và /admin/health đều phản ánh ngay
        redis.opsForValue().set(EMERGENCY_STOP_KEY, "1");
        try {
            mvc.perform(get("/api/v1/admin/ai-usage")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.emergencyStopActive").value(true));

            mvc.perform(get("/api/v1/admin/health")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data[?(@.code == 'ai_gateway')].status").value("DEGRADED"));
        } finally {
            redis.delete(EMERGENCY_STOP_KEY);
        }

        // 4. Tạo 6 phản hồi pilot trên MySQL 8.4 và xác minh phân trang + tìm kiếm không phát sinh N+1
        long firstFeedbackId = 0L;
        for (int i = 1; i <= 6; i++) {
            MvcResult created = mvc.perform(post("/api/v1/feedbacks")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "category", i % 2 == 0 ? "UX" : "BUG",
                                    "rating", (i % 5) + 1,
                                    "message", "Phản hồi kiểm thử MySQL số " + i + " mã " + tag,
                                    "pagePath", "/app/groups?token=secret-" + i
                            ))))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.data.pagePath").value("/app/groups"))
                    .andReturn();
            if (i == 1) {
                firstFeedbackId = json.readTree(created.getResponse().getContentAsByteArray()).at("/data/id").asLong();
            }
        }

        stats.clear();
        mvc.perform(get("/api/v1/admin/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "0")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(6))
                .andExpect(jsonPath("$.data.items", hasSize(6)))
                .andExpect(jsonPath("$.data.items[0].userEmail").value("pilot-user-" + tag + "@example.test"));
        long feedbackQueryCount = stats.getPrepareStatementCount();
        assertThat(feedbackQueryCount).as("GET /admin/feedbacks với 6 bản ghi không được phát sinh N+1 query").isLessThanOrEqualTo(5);

        // 5. Biên cuối ngày nửa mở DATETIME(3) trên MySQL 8.4 (23:59:59.999Z vs 00:00:00.000Z ngày kế tiếp)
        jdbc.update("""
                insert into pilot_feedbacks (user_id, category, rating, message, page_path, status, created_at, updated_at)
                values (null, 'FEATURE', 5, ?, '/app/itineraries', 'NEW', ?, ?)
                """, "Biên cuối ngày MySQL " + tag,
                Timestamp.from(Instant.parse("2026-11-20T23:59:59.999Z")),
                Timestamp.from(Instant.parse("2026-11-20T23:59:59.999Z")));
        jdbc.update("""
                insert into pilot_feedbacks (user_id, category, rating, message, page_path, status, created_at, updated_at)
                values (null, 'FEATURE', 5, ?, '/app/itineraries', 'NEW', ?, ?)
                """, "Biên ngày kế tiếp MySQL " + tag,
                Timestamp.from(Instant.parse("2026-11-21T00:00:00.000Z")),
                Timestamp.from(Instant.parse("2026-11-21T00:00:00.000Z")));

        mvc.perform(get("/api/v1/admin/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "2026-11-20")
                        .param("to", "2026-11-20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].message").value("Biên cuối ngày MySQL " + tag));

        // 6. PATCH trạng thái phản hồi trên MySQL 8.4 -> cập nhật dữ liệu và sinh Audit Log FEEDBACK_UPDATED
        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", firstFeedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "status", "IN_REVIEW",
                                "adminNote", "Đang kiểm tra trên MySQL 8.4"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.data.adminNote").value("Đang kiểm tra trên MySQL 8.4"));

        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("action", "FEEDBACK_UPDATED")
                        .param("targetType", "PILOT_FEEDBACK"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].targetId").value(firstFeedbackId))
                .andExpect(jsonPath("$.data.items[0].reason", containsString("NEW -> IN_REVIEW")));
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

    private Long userId(MvcResult result) throws Exception {
        JsonNode root = json.readTree(result.getResponse().getContentAsByteArray());
        return root.at("/data/user/id").asLong();
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class RedisTestConfig {
        @Bean
        LettuceConnectionFactory monitoringTestRedisFactory() {
            return new LettuceConnectionFactory(REDIS.getHost(), REDIS.getMappedPort(6379));
        }

        @Bean
        StringRedisTemplate monitoringTestRedisTemplate(LettuceConnectionFactory factory) {
            return new StringRedisTemplate(factory);
        }
    }
}
