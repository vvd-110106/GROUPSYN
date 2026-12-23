package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.admin.repository.PilotFeedbackRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:admin_monitoring_t87;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AdminMonitoringApiTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository users;

    @Autowired
    private AiUsageLogRepository aiUsageLogs;

    @Autowired
    private PilotFeedbackRepository pilotFeedbacks;

    @Autowired
    private AuditLogRepository auditLogs;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private UserEntity adminUser;
    private UserEntity regularUser;
    private String adminToken;
    private String userToken;

    @BeforeEach
    void setUp() {
        auditLogs.deleteAll();
        pilotFeedbacks.deleteAll();
        aiUsageLogs.deleteAll();
        users.deleteAll();

        adminUser = saveUser("admin.t87@groupsync.test", "Quản trị viên T87", Role.ADMIN, UserEntity.Status.ACTIVE);
        regularUser = saveUser("user.t87@groupsync.test", "Người dùng T87", Role.USER, UserEntity.Status.ACTIVE);
        adminToken = tokenFor(adminUser);
        userToken = tokenFor(regularUser);
    }

    @Test
    void emptyDatabaseReturnsCleanZeroStatsAndEmptyFeedbackList() throws Exception {
        mockMvc.perform(get("/api/v1/admin/ai-usage")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.quotaLimitDaily").value(40))
                .andExpect(jsonPath("$.data.userDailyLimit").value(5))
                .andExpect(jsonPath("$.data.minuteLimit").value(5))
                .andExpect(jsonPath("$.data.usedToday").value(0))
                .andExpect(jsonPath("$.data.totalCalls").value(0))
                .andExpect(jsonPath("$.data.totalCallsToday").value(0))
                .andExpect(jsonPath("$.data.avgLatencyMs").value(0))
                .andExpect(jsonPath("$.data.successRate").value(0.0))
                .andExpect(jsonPath("$.data.errorCount").value(0))
                .andExpect(jsonPath("$.data.rateLimitErrorCount").value(0))
                .andExpect(jsonPath("$.data.fallbackCount").value(0))
                .andExpect(jsonPath("$.data.fallbackRate").value(0.0))
                .andExpect(jsonPath("$.data.totalEstimatedTokens").value(0))
                .andExpect(jsonPath("$.data.configuredMode").value("mock"))
                .andExpect(jsonPath("$.data.externalCallsAllowed").value(false))
                .andExpect(jsonPath("$.data.quotaStoreStatus").value("UNAVAILABLE"))
                .andExpect(jsonPath("$.data.windowDays").value(7))
                .andExpect(jsonPath("$.data.timezone").value("UTC"))
                .andExpect(jsonPath("$.data.byProvider", hasSize(3)))
                .andExpect(jsonPath("$.data.byProvider[0].provider").value("GEMINI"))
                .andExpect(jsonPath("$.data.byProvider[0].count").value(0))
                .andExpect(jsonPath("$.data.byProvider[1].provider").value("MOCK"))
                .andExpect(jsonPath("$.data.byProvider[1].count").value(0))
                .andExpect(jsonPath("$.data.byProvider[2].provider").value("FALLBACK"))
                .andExpect(jsonPath("$.data.byProvider[2].count").value(0))
                .andExpect(jsonPath("$.data.dailySeries", hasSize(7)))
                .andExpect(jsonPath("$.data.recentLogs", hasSize(0)));

        mockMvc.perform(get("/api/v1/admin/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.data.items", hasSize(0)))
                .andExpect(jsonPath("$.data.totalItems").value(0))
                .andExpect(jsonPath("$.data.totalPages").value(0));
    }

    @Test
    void authenticationAuthorizationAndReadOnlyMethodsEnforcedOnAllT87Endpoints() throws Exception {
        for (String path : new String[]{"/api/v1/admin/ai-usage", "/api/v1/admin/health", "/api/v1/admin/feedbacks"}) {
            mockMvc.perform(get(path))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mockMvc.perform(get(path).header("X-Guest-Token", "guest-token-demo"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mockMvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer malformed.jwt.value"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mockMvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        }

        // Endpoint gửi phản hồi yêu cầu đăng nhập (chặn khách chưa đăng nhập bằng 401)
        mockMvc.perform(post("/api/v1/feedbacks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "category", "UX",
                                "rating", 5,
                                "message", "Phản hồi thử nghiệm hợp lệ đủ mười ký tự"
                        ))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(patch("/api/v1/admin/feedbacks/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("status", "RESOLVED"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // Admin bị khóa mất quyền truy cập ngay lập tức (401)
        UserEntity lockedAdmin = saveUser("locked.admin.t87@groupsync.test", "Admin bị khóa", Role.ADMIN, UserEntity.Status.LOCKED);
        mockMvc.perform(get("/api/v1/admin/ai-usage")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(lockedAdmin)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        // Phương thức ghi không được hỗ trợ trả 405 METHOD_NOT_ALLOWED
        mockMvc.perform(post("/api/v1/admin/ai-usage")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));

        mockMvc.perform(delete("/api/v1/admin/health")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));

        mockMvc.perform(delete("/api/v1/admin/feedbacks/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));

        mockMvc.perform(put("/api/v1/admin/feedbacks/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));
    }

    @Test
    void aiUsageDistinguishesProvidersCountsErrorsAndValidatesFilters() throws Exception {
        Instant todayStart = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC);

        insertAiLog(regularUser, AiUsageLogEntity.FeatureType.ITINERARY_GENERATE,
                AiUsageLogEntity.Provider.GEMINI, "gemini-3.1-flash-lite", "itinerary-v2",
                (short) 200, 800, 120, null, todayStart.plusSeconds(3600));
        insertAiLog(regularUser, AiUsageLogEntity.FeatureType.RECOMMENDATION,
                AiUsageLogEntity.Provider.MOCK, "mock", "rec-v1",
                (short) 200, 10, 0, null, todayStart.plusSeconds(7200));
        insertAiLog(regularUser, AiUsageLogEntity.FeatureType.ITINERARY_GENERATE,
                AiUsageLogEntity.Provider.FALLBACK, "gemini-3.1-flash-lite", "itinerary-v2",
                (short) 429, 50, 45, "GEMINI_RATE_LIMITED", todayStart.plusSeconds(10_800));
        insertAiLog(regularUser, AiUsageLogEntity.FeatureType.ITINERARY_REGENERATE,
                AiUsageLogEntity.Provider.FALLBACK, "gemini-3.1-flash-lite", "itinerary-regenerate-v1",
                (short) 503, 4000, 0, "AI_TIMEOUT", todayStart.minus(2, ChronoUnit.DAYS).plusSeconds(3600));
        // Bản ghi cũ 10 ngày nằm ngoài cửa sổ mặc định 7 ngày
        insertAiLog(regularUser, AiUsageLogEntity.FeatureType.RECOMMENDATION,
                AiUsageLogEntity.Provider.GEMINI, "gemini-3.1-flash-lite", "rec-v1",
                (short) 200, 500, 80, null, todayStart.minus(10, ChronoUnit.DAYS).plusSeconds(3600));

        MvcResult res = mockMvc.perform(get("/api/v1/admin/ai-usage")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCalls").value(4))
                .andExpect(jsonPath("$.data.totalCallsToday").value(3))
                // usedToday chỉ tính lượt Gemini hôm nay (không trộn lượt MOCK)
                .andExpect(jsonPath("$.data.usedToday").value(1))
                .andExpect(jsonPath("$.data.avgLatencyMs").value(1215))
                .andExpect(jsonPath("$.data.successRate").value(50.0))
                .andExpect(jsonPath("$.data.errorCount").value(2))
                .andExpect(jsonPath("$.data.rateLimitErrorCount").value(1))
                .andExpect(jsonPath("$.data.fallbackCount").value(2))
                .andExpect(jsonPath("$.data.fallbackRate").value(50.0))
                .andExpect(jsonPath("$.data.totalEstimatedTokens").value(165))
                .andExpect(jsonPath("$.data.byProvider[0].provider").value("GEMINI"))
                .andExpect(jsonPath("$.data.byProvider[0].count").value(1))
                .andExpect(jsonPath("$.data.byProvider[1].provider").value("MOCK"))
                .andExpect(jsonPath("$.data.byProvider[1].count").value(1))
                .andExpect(jsonPath("$.data.byProvider[2].provider").value("FALLBACK"))
                .andExpect(jsonPath("$.data.byProvider[2].count").value(2))
                .andExpect(jsonPath("$.data.dailySeries", hasSize(7)))
                .andExpect(jsonPath("$.data.dailySeries[6].gemini").value(1))
                .andExpect(jsonPath("$.data.dailySeries[6].mock").value(1))
                .andExpect(jsonPath("$.data.dailySeries[6].fallback").value(1))
                .andExpect(jsonPath("$.data.dailySeries[6].errorCount").value(1))
                .andExpect(jsonPath("$.data.recentLogs", hasSize(4)))
                .andExpect(jsonPath("$.data.recentLogs[0].errorCode").value("GEMINI_RATE_LIMITED"))
                .andReturn();

        String body = res.getResponse().getContentAsString();
        assertThat(body).doesNotContain(regularUser.getEmail());
        assertThat(body).doesNotContain("passwordHash");
        assertThat(body).doesNotContain("userId");

        // Cửa sổ 14 ngày bao gồm cả bản ghi cách đây 10 ngày
        mockMvc.perform(get("/api/v1/admin/ai-usage")
                        .param("days", "14")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.windowDays").value(14))
                .andExpect(jsonPath("$.data.totalCalls").value(5))
                .andExpect(jsonPath("$.data.byProvider[0].count").value(2))
                .andExpect(jsonPath("$.data.dailySeries", hasSize(14)));

        // Lọc recentLogs theo provider, featureType và recentLimit
        mockMvc.perform(get("/api/v1/admin/ai-usage")
                        .param("provider", "FALLBACK")
                        .param("featureType", "ITINERARY_GENERATE")
                        .param("recentLimit", "1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.recentLogs", hasSize(1)))
                .andExpect(jsonPath("$.data.recentLogs[0].provider").value("FALLBACK"))
                .andExpect(jsonPath("$.data.recentLogs[0].featureType").value("ITINERARY_GENERATE"));

        // Tham số sai biên hoặc không hợp lệ trả 400 VALIDATION_ERROR
        for (String badQuery : new String[]{
                "?days=0", "?days=31", "?recentLimit=0", "?recentLimit=101",
                "?provider=OPENAI", "?featureType=UNKNOWN"
        }) {
            mockMvc.perform(get("/api/v1/admin/ai-usage" + badQuery)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
    }

    @Test
    void systemHealthReportsHonestStatusesWithoutSecretsOrExternalCalls() throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/admin/health")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data", hasSize(8)))
                .andExpect(jsonPath("$.data[?(@.code == 'backend')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'database')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'redis')].status").value("DOWN"))
                .andExpect(jsonPath("$.data[?(@.code == 'ai_gateway')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'places_provider')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'email_smtp')].status").value("UP"))
                .andExpect(jsonPath("$.data[?(@.code == 'weather_provider')].status").value("DEGRADED"))
                .andExpect(jsonPath("$.data[0].uptimePercent").value(nullValue()))
                .andReturn();

        String raw = res.getResponse().getContentAsString();
        assertThat(raw).doesNotContain("jdbc:");
        assertThat(raw).doesNotContain("test-only-jwt-secret");
        assertThat(raw).doesNotContain("password");
        assertThat(raw).doesNotContain("AIza");
    }

    @Test
    void pilotFeedbackSubmissionFilteringSortingAndStatusUpdateWithAuditLog() throws Exception {
        // 1. User gửi phản hồi qua đường dẫn chuẩn /feedbacks (làm sạch query/fragment trong pagePath)
        MvcResult createdRes = mockMvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "category", "BUG",
                                "rating", 4,
                                "message", "  Lỗi hiển thị 100% khung giờ bị lệch khi đổi tuần  ",
                                "pagePath", "/app/calendar?token=secret-jwt#section"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.data.category").value("BUG"))
                .andExpect(jsonPath("$.data.rating").value(4))
                .andExpect(jsonPath("$.data.message").value("Lỗi hiển thị 100% khung giờ bị lệch khi đổi tuần"))
                .andExpect(jsonPath("$.data.pagePath").value("/app/calendar"))
                .andExpect(jsonPath("$.data.status").value("NEW"))
                .andExpect(jsonPath("$.data.adminNote").value(nullValue()))
                .andExpect(jsonPath("$.data.userEmail").value(regularUser.getEmail()))
                .andReturn();
        long feedbackId = objectMapper.readTree(createdRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        // 2. Đường dẫn tương thích ngược /feedback (mặc định category=OTHER, rating=null)
        mockMvc.perform(post("/api/v1/feedback")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "Góp ý chung về tốc độ tải danh sách nhóm rất tốt"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.category").value("OTHER"))
                .andExpect(jsonPath("$.data.rating").value(nullValue()))
                .andExpect(jsonPath("$.data.status").value("NEW"));

        // 3. Tạo thêm phản hồi không gắn user (mô phỏng user đã xóa với ON DELETE SET NULL) tại cuối ngày UTC
        PilotFeedbackEntity anonymousFeedback = new PilotFeedbackEntity();
        anonymousFeedback.setUser(null);
        anonymousFeedback.setCategory(PilotFeedbackEntity.Category.UX);
        anonymousFeedback.setRating((byte) 5);
        anonymousFeedback.setMessage("Phản hồi ẩn danh lúc sát cuối ngày UTC");
        anonymousFeedback.setPagePath("/app/groups");
        anonymousFeedback.setStatus(PilotFeedbackEntity.Status.IN_REVIEW);
        anonymousFeedback = pilotFeedbacks.saveAndFlush(anonymousFeedback);
        Instant lateBoundary = Instant.parse("2026-12-10T23:59:59.999500Z");
        jdbcTemplate.update("UPDATE pilot_feedbacks SET created_at = ?, updated_at = ? WHERE id = ?",
                Timestamp.from(lateBoundary), Timestamp.from(lateBoundary), anonymousFeedback.getId());

        // 4. Kiểm tra validation khi gửi phản hồi không hợp lệ
        for (String invalidPayload : new String[]{
                "{\"message\":\"Ngắn\"}",
                "{\"message\":\"\"}",
                "{\"category\":\"BUG\",\"rating\":0,\"message\":\"Nội dung đủ mười ký tự hợp lệ\"}",
                "{\"category\":\"BUG\",\"rating\":6,\"message\":\"Nội dung đủ mười ký tự hợp lệ\"}",
                "{\"category\":\"INVALID\",\"message\":\"Nội dung đủ mười ký tự hợp lệ\"}",
                "{\"message\":\"Nội dung đủ mười ký tự hợp lệ\",\"pagePath\":\"https://evil.example/phish\"}"
        }) {
            mockMvc.perform(post("/api/v1/feedbacks")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(invalidPayload))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 5. Admin lọc theo search (có escape '%'), category, rating, khoảng ngày nửa mở và sort whitelist
        mockMvc.perform(get("/api/v1/admin/feedbacks")
                        .param("search", "100%")
                        .param("category", "BUG")
                        .param("rating", "4")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(feedbackId));

        // Biên ngày nửa mở YYYY-MM-DD phải giữ được bản ghi 23:59:59.999500Z và phản hồi ẩn danh userEmail=null
        mockMvc.perform(get("/api/v1/admin/feedbacks")
                        .param("from", "2026-12-10")
                        .param("to", "2026-12-10")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(anonymousFeedback.getId()))
                .andExpect(jsonPath("$.data.items[0].userEmail").value(nullValue()));

        // Kiểm tra sort whitelist
        for (String sortParam : new String[]{"createdAt,asc", "updatedAt,desc", "status,asc", "category,desc", "rating,desc"}) {
            mockMvc.perform(get("/api/v1/admin/feedbacks")
                            .param("sort", sortParam)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.totalItems").value(3));
        }

        // Tham số lọc/sắp xếp không hợp lệ trả 400 VALIDATION_ERROR
        for (String badQuery : new String[]{
                "?status=UNKNOWN", "?category=INVALID", "?rating=0", "?rating=6",
                "?page=-1", "?size=0", "?size=101", "?sort=passwordHash,asc",
                "?from=2026-12-12&to=2026-12-10", "?from=bad-date",
                "?search=" + "a".repeat(256)
        }) {
            mockMvc.perform(get("/api/v1/admin/feedbacks" + badQuery)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 6. Admin cập nhật trạng thái phản hồi + ghi chú -> sinh Audit Log FEEDBACK_UPDATED
        mockMvc.perform(patch("/api/v1/admin/feedbacks/" + feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "status", "RESOLVED",
                                "adminNote", "Đã xác nhận và lên lịch sửa trong sprint tới"
                        ))))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.data.id").value(feedbackId))
                .andExpect(jsonPath("$.data.status").value("RESOLVED"))
                .andExpect(jsonPath("$.data.adminNote").value("Đã xác nhận và lên lịch sửa trong sprint tới"));

        // Kiểm tra Audit Log được ghi nhất quán trong cùng giao dịch
        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .param("action", "FEEDBACK_UPDATED")
                        .param("targetType", "PILOT_FEEDBACK")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].actorEmail").value(adminUser.getEmail()))
                .andExpect(jsonPath("$.data.items[0].targetId").value(feedbackId))
                .andExpect(jsonPath("$.data.items[0].reason", containsString("NEW -> RESOLVED")));

        // Kiểm tra dashboard cập nhật newFeedbackCount (còn 1 bản NEW là bản thứ 2)
        mockMvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.newFeedbackCount").value(1));

        // 6b. Kiểm tra ngữ nghĩa PATCH từng phần: bỏ trống trường adminNote -> giữ nguyên ghi chú cũ; gửi "" -> xóa ghi chú
        mockMvc.perform(patch("/api/v1/admin/feedbacks/" + feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("status", "IN_REVIEW"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.data.adminNote").value("Đã xác nhận và lên lịch sửa trong sprint tới"));

        mockMvc.perform(patch("/api/v1/admin/feedbacks/" + feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("status", "RESOLVED", "adminNote", "   "))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("RESOLVED"))
                .andExpect(jsonPath("$.data.adminNote").value(nullValue()));

        // 7. PATCH lỗi 400 (thiếu status hoặc note > 500) và 404 (id không tồn tại)
        mockMvc.perform(patch("/api/v1/admin/feedbacks/" + feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        mockMvc.perform(patch("/api/v1/admin/feedbacks/" + feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "status", "DISMISSED",
                                "adminNote", "x".repeat(501)
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        mockMvc.perform(patch("/api/v1/admin/feedbacks/999999")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("status", "IN_REVIEW"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
    }

    private UserEntity saveUser(String email, String fullName, Role role, UserEntity.Status status) {
        UserEntity user = new UserEntity();
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode("StrongPass!T87#2026"));
        user.setFullName(fullName);
        user.setRole(role);
        user.setStatus(status);
        return users.saveAndFlush(user);
    }

    private String tokenFor(UserEntity user) {
        return jwtTokenProvider.generateAccessToken(
                new UserPrincipal(user.getId(), user.getEmail(), user.getRole(), user.getStatus() == UserEntity.Status.ACTIVE)
        );
    }

    private void insertAiLog(
            UserEntity user,
            AiUsageLogEntity.FeatureType featureType,
            AiUsageLogEntity.Provider provider,
            String modelName,
            String promptVersion,
            short httpStatus,
            int latencyMs,
            int estimatedTokens,
            String errorCode,
            Instant createdAtUtc
    ) {
        AiUsageLogEntity log = new AiUsageLogEntity();
        log.setUser(user);
        log.setFeatureType(featureType);
        log.setProvider(provider);
        log.setModelName(modelName);
        log.setPromptVersion(promptVersion);
        log.setHttpStatus(httpStatus);
        log.setLatencyMs(latencyMs);
        log.setEstimatedTokens(estimatedTokens);
        log.setErrorCode(errorCode);
        AiUsageLogEntity saved = aiUsageLogs.saveAndFlush(log);
        jdbcTemplate.update("UPDATE ai_usage_logs SET created_at = ? WHERE id = ?",
                Timestamp.from(createdAtUtc), saved.getId());
    }
}
