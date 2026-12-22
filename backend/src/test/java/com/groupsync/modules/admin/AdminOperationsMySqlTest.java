package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import jakarta.persistence.EntityManagerFactory;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "logging.level.org.hibernate.engine.internal.StatisticalLoggingSessionEventListener=WARN",
        "app.admin.email=admin.mysql.t85@groupsync.test",
        "app.admin.password=SeedAdmin!MySQL85",
        "app.admin.full-name=Quản trị viên MySQL T85"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class AdminOperationsMySqlTest {

    private static final String ADMIN_EMAIL = "admin.mysql.t85@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!MySQL85";
    private static final String USER_PASSWORD = "UserPass!MySQL85";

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
    private UserRepository users;

    @Autowired
    private AiUsageLogRepository aiUsageLogs;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void executesAdminMetadataDashboardAndAuditQueriesOnMysqlWithoutNPlusOne() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // 0. Kiểm tra trạng thái cơ sở dữ liệu MySQL 8.4 trống nhóm, audit log, AI log và phản hồi
        mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalUsers").value(1))
                .andExpect(jsonPath("$.data.activeUsers").value(1))
                .andExpect(jsonPath("$.data.lockedUsers").value(0))
                .andExpect(jsonPath("$.data.totalGroups").value(0))
                .andExpect(jsonPath("$.data.aiCallsToday").value(0))
                .andExpect(jsonPath("$.data.newFeedbackCount").value(0))
                .andExpect(jsonPath("$.data.dailyTrend.length()").value(7));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));

        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult owner1 = register("mysql-owner1-" + tag + "@example.test", "Trưởng nhóm 1");
        MvcResult owner2 = register("mysql-owner2-" + tag + "@example.test", "Trưởng nhóm 2");
        MvcResult member = register("mysql-member-" + tag + "@example.test", "Thành viên chung");
        String owner1Token = accessToken(owner1);
        String owner2Token = accessToken(owner2);
        String memberToken = accessToken(member);

        // Tạo 6 nhóm thật trên MySQL 8.4 để xác minh không phát sinh truy vấn N+1
        long firstGroupId = 0L;
        for (int i = 1; i <= 6; i++) {
            String token = (i % 2 == 0) ? owner2Token : owner1Token;
            long gid = createGroup(token, "Nhóm MySQL " + i + " " + tag);
            if (i == 1) {
                firstGroupId = gid;
                String inviteUrl = createMemberInvite(owner1Token, gid);
                String inviteToken = inviteUrl.substring(inviteUrl.lastIndexOf('/') + 1);
                mvc.perform(post("/api/v1/public/invites/{token}/accept", inviteToken)
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                        .andExpect(status().isOk());
            }
        }

        Long memberId = userId(member);

        // Tạo 4 audit log thật để kiểm tra truy vấn phân trang không bị N+1 khi đọc actor.email
        for (int i = 1; i <= 2; i++) {
            mvc.perform(patch("/api/v1/admin/users/{id}/status", memberId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa lần " + i))))
                    .andExpect(status().isOk());
            mvc.perform(patch("/api/v1/admin/users/{id}/status", memberId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở lần " + i))))
                    .andExpect(status().isOk());
        }

        // Ghi nhận AI usage ở mốc cuối ngày UTC (23:30 UTC) để chứng minh không lệch sang ngày kế tiếp ở UTC+7
        Instant todayLateUtc = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC)
                .plus(23, ChronoUnit.HOURS).plus(30, ChronoUnit.MINUTES);
        AiUsageLogEntity aiLog = new AiUsageLogEntity();
        aiLog.setUser(users.getReferenceById(userId(owner1)));
        aiLog.setFeatureType(AiUsageLogEntity.FeatureType.ITINERARY_GENERATE);
        aiLog.setProvider(AiUsageLogEntity.Provider.MOCK);
        aiLog.setModelName("mock");
        aiLog.setPromptVersion("itinerary-v2");
        aiLog.setHttpStatus((short) 200);
        aiLog.setLatencyMs(180);
        aiLog.setEstimatedTokens(120);
        Long aiLogId = aiUsageLogs.saveAndFlush(aiLog).getId();
        jdbc.update("update ai_usage_logs set created_at = ? where id = ?", Timestamp.from(todayLateUtc), aiLogId);

        Timestamp now = Timestamp.from(Instant.now());
        jdbc.update("""
                insert into pilot_feedbacks (user_id, category, rating, message, page_path, status, created_at, updated_at)
                values (?, 'FEATURE', 4, 'Góp ý MySQL T85', '/app/groups', 'NEW', ?, ?)
                """, userId(owner1), now, now);

        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();

        // 1. Kiểm tra danh sách 6 nhóm: trừ các truy vấn xác thực JWT (tối đa 3), số câu SQL cho nghiệp vụ nhóm phải cố định <= 2
        stats.clear();
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "0")
                        .param("size", "10")
                        .param("sort", "memberCount,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(6))
                .andExpect(jsonPath("$.data.items.length()").value(6))
                .andExpect(jsonPath("$.data.items[0].id").value(firstGroupId))
                .andExpect(jsonPath("$.data.items[0].memberCount").value(2));
        long groupQueryCount = stats.getPrepareStatementCount();
        assertThat(groupQueryCount).as("Danh sách 6 nhóm không được phát sinh N+1 query").isLessThanOrEqualTo(5);

        // 2. Kiểm tra chi tiết 1 nhóm trên MySQL 8.4
        stats.clear();
        mvc.perform(get("/api/v1/admin/groups/{id}", firstGroupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(firstGroupId))
                .andExpect(jsonPath("$.data.ownerEmail").value("mysql-owner1-" + tag + "@example.test"))
                .andExpect(jsonPath("$.data.memberCount").value(2));
        assertThat(stats.getPrepareStatementCount()).isLessThanOrEqualTo(4);

        // 3. Kiểm tra danh sách 4 audit log: không phát sinh N+1 khi đọc actorEmail
        stats.clear();
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "0")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(4))
                .andExpect(jsonPath("$.data.items.length()").value(4))
                .andExpect(jsonPath("$.data.items[0].actorEmail").value(ADMIN_EMAIL));
        long auditQueryCount = stats.getPrepareStatementCount();
        assertThat(auditQueryCount).as("Danh sách 4 audit log không được phát sinh N+1 query").isLessThanOrEqualTo(5);

        // 4. Kiểm tra thống kê dashboard trên MySQL 8.4 ở múi giờ UTC
        mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalUsers").value(4))
                .andExpect(jsonPath("$.data.activeUsers").value(4))
                .andExpect(jsonPath("$.data.lockedUsers").value(0))
                .andExpect(jsonPath("$.data.totalGroups").value(6))
                .andExpect(jsonPath("$.data.aiCallsToday").value(1))
                .andExpect(jsonPath("$.data.newFeedbackCount").value(1))
                .andExpect(jsonPath("$.data.dailyTrend.length()").value(7))
                .andExpect(jsonPath("$.data.dailyTrend[6].aiCalls").value(1));

        // 5. Kiểm tra biên cuối ngày nửa mở trên MySQL 8.4 (DATETIME(3)) với mốc 23:59:59.999Z và 00:00:00.000Z ngày kế tiếp.
        Long adminId = users.findByEmail(ADMIN_EMAIL).orElseThrow().getId();
        jdbc.update("""
                insert into audit_logs (actor_user_id, action, target_type, target_id, reason, created_at)
                values (?, 'USER_LOCKED', 'USER', 501, ?, ?)
                """, adminId, "MySQL cuối ngày " + tag, Timestamp.from(Instant.parse("2026-10-10T23:59:59.999Z")));
        jdbc.update("""
                insert into audit_logs (actor_user_id, action, target_type, target_id, reason, created_at)
                values (?, 'USER_UNLOCKED', 'USER', 502, ?, ?)
                """, adminId, "MySQL ngày kế tiếp " + tag, Timestamp.from(Instant.parse("2026-10-11T00:00:00.000Z")));

        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "2026-10-10")
                        .param("to", "2026-10-10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].reason").value("MySQL cuối ngày " + tag));

        // 6. Kiểm tra khóa đồng thời 2 tài khoản ADMIN trên MySQL 8.4: đúng 1 yêu cầu thành công (200), 1 bị chặn (403) để luôn còn ít nhất 1 ADMIN hoạt động.
        UserEntity secondAdmin = new UserEntity();
        String secondAdminEmail = "admin2.mysql." + tag + "@groupsync.test";
        secondAdmin.setEmail(secondAdminEmail);
        secondAdmin.setPasswordHash(passwordEncoder.encode(ADMIN_PASSWORD));
        secondAdmin.setFullName("Quản trị viên phụ MySQL");
        secondAdmin.setRole(Role.ADMIN);
        secondAdmin.setStatus(UserEntity.Status.ACTIVE);
        users.saveAndFlush(secondAdmin);
        String secondAdminToken = accessToken(login(secondAdminEmail, ADMIN_PASSWORD));

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<Integer> lockSecond = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa đồng thời A"))))
                        .andReturn().getResponse().getStatus();
            });
            Future<Integer> lockFirst = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mvc.perform(patch("/api/v1/admin/users/{id}/status", adminId)
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminToken)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa đồng thời B"))))
                        .andReturn().getResponse().getStatus();
            });
            ready.await();
            start.countDown();

            List<Integer> statuses = List.of(lockFirst.get(), lockSecond.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 403);
            long remainingActiveAdmins = jdbc.queryForObject(
                    "select count(*) from users where role = 'ADMIN' and status = 'ACTIVE'", Long.class);
            assertThat(remainingActiveAdmins).isEqualTo(1L);
        } finally {
            pool.shutdownNow();
        }
    }

    private long createGroup(String bearerToken, String name) throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", name))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/id").asLong();
    }

    private String createMemberInvite(String bearerToken, long groupId) throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/groups/{groupId}/invites", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "inviteType", "MEMBER_JOIN",
                                "expiresAt", Instant.now().plus(1, ChronoUnit.DAYS).toString()
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/inviteUrl").asText();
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
}
