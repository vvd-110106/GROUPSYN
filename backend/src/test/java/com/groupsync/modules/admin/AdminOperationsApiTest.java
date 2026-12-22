package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_admin_t85_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.admin.email=admin.t85@groupsync.test",
        "app.admin.password=SeedAdmin!T85#2026",
        "app.admin.full-name=Quản trị viên T85"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class AdminOperationsApiTest {

    private static final String ADMIN_EMAIL = "admin.t85@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!T85#2026";
    private static final String USER_PASSWORD = "UserPass!T85#2026";
    private static final DateTimeFormatter TREND_DATE = DateTimeFormatter.ofPattern("dd/MM");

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
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    @Order(1)
    void handlesEmptyCollectionsAndBaselineMetricsCleanly() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        LocalDate todayUtc = LocalDate.now(ZoneOffset.UTC);

        mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.data.totalUsers").value(1))
                .andExpect(jsonPath("$.data.activeUsers").value(1))
                .andExpect(jsonPath("$.data.lockedUsers").value(0))
                .andExpect(jsonPath("$.data.totalGroups").value(0))
                .andExpect(jsonPath("$.data.aiCallsToday").value(0))
                .andExpect(jsonPath("$.data.newFeedbackCount").value(0))
                .andExpect(jsonPath("$.data.dailyTrend.length()").value(7))
                .andExpect(jsonPath("$.data.dailyTrend[6].date").value(TREND_DATE.format(todayUtc)))
                .andExpect(jsonPath("$.data.dailyTrend[6].newUsers").value(1))
                .andExpect(jsonPath("$.data.dailyTrend[6].aiCalls").value(0));

        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.data.items.length()").value(0))
                .andExpect(jsonPath("$.data.page").value(0))
                .andExpect(jsonPath("$.data.size").value(20))
                .andExpect(jsonPath("$.data.totalItems").value(0))
                .andExpect(jsonPath("$.data.totalPages").value(0));

        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.data.items.length()").value(0))
                .andExpect(jsonPath("$.data.totalItems").value(0))
                .andExpect(jsonPath("$.data.totalPages").value(0));
    }

    @Test
    @Order(2)
    void enforcesAuthenticationInvalidExpiredTokensAndAdminRoleAcrossT85Endpoints() throws Exception {
        MvcResult userSession = register("t85-rbac-" + UUID.randomUUID() + "@example.test", "Người dùng thường");
        String userToken = accessToken(userSession);
        UserEntity admin = users.findByEmail(ADMIN_EMAIL).orElseThrow();
        UserPrincipal adminPrincipal = new UserPrincipal(admin.getId(), admin.getEmail(), Role.ADMIN, true);
        String expiredAdminToken = jwtTokenProvider.generateAccessToken(
                adminPrincipal,
                Instant.now().minus(2, ChronoUnit.HOURS)
        );
        String invalidToken = "not-a-valid-jwt-token";

        List<String> paths = List.of(
                "/api/v1/admin/dashboard",
                "/api/v1/admin/groups",
                "/api/v1/admin/groups/1",
                "/api/v1/admin/audit-logs"
        );

        for (String path : paths) {
            mvc.perform(get(path))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mvc.perform(get(path).header("X-Guest-Token", "guest-token-t85"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + invalidToken))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + expiredAdminToken))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        }
    }

    @Test
    @Order(3)
    void returnsReadOnlyGroupMetadataWithSearchFilterSortPaginationAndNoPrivateLeak() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult ownerA = register("owner-a-" + tag + "@example.test", "Trưởng nhóm A");
        MvcResult memberB = register("member-b-" + tag + "@example.test", "Thành viên B");
        MvcResult ownerC = register("owner-c-" + tag + "@example.test", "Trưởng nhóm C");

        String ownerAToken = accessToken(ownerA);
        String memberBToken = accessToken(memberB);
        String ownerCToken = accessToken(ownerC);

        long groupAlphaId = createGroup(ownerAToken, "Nhóm Alpha " + tag, "Mô tả nội bộ nhạy cảm " + tag);
        long groupPercentId = createGroup(ownerCToken, "Nhóm 100%_Escape " + tag, "Ghi chú riêng " + tag);
        long groupArchivedId = createGroup(ownerCToken, "Nhóm Lưu trữ " + tag, "Bí mật lưu trữ " + tag);

        // Thêm thành viên B vào nhóm Alpha qua link mời thật (T19)
        String inviteUrl = createMemberInvite(ownerAToken, groupAlphaId);
        String inviteToken = inviteUrl.substring(inviteUrl.lastIndexOf('/') + 1);
        mvc.perform(post("/api/v1/public/invites/{token}/accept", inviteToken)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberBToken))
                .andExpect(status().isOk());

        // Tạo sự kiện riêng tư và poll nội bộ để đảm bảo Admin API tuyệt đối không trả về dữ liệu riêng tư
        mvc.perform(post("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Lịch khám bệnh mật " + tag,
                                "startTimeUtc", "2027-01-10T09:00:00Z",
                                "endTimeUtc", "2027-01-10T10:00:00Z",
                                "timezone", "Asia/Ho_Chi_Minh"
                        ))))
                .andExpect(status().isCreated());

        mvc.perform(post("/api/v1/groups/{groupId}/polls", groupAlphaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Poll nội bộ bí mật " + tag,
                                "closesAt", Instant.now().plus(2, ChronoUnit.DAYS).toString(),
                                "options", List.of(
                                        Map.of(
                                                "startTimeUtc", "2027-01-11T09:00:00Z",
                                                "endTimeUtc", "2027-01-11T10:00:00Z"
                                        ),
                                        Map.of(
                                                "startTimeUtc", "2027-01-11T14:00:00Z",
                                                "endTimeUtc", "2027-01-11T15:00:00Z"
                                        )
                                )
                        ))))
                .andExpect(status().isCreated());

        // Giải tán nhóm lưu trữ (status -> ARCHIVED, deleted_at != null)
        mvc.perform(delete("/api/v1/groups/{groupId}", groupArchivedId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerCToken))
                .andExpect(status().isOk());

        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // 1. Phân trang + sắp xếp theo memberCount giảm dần (Nhóm Alpha có 2 thành viên đứng đầu)
        MvcResult listPage0 = mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "0")
                        .param("size", "2")
                        .param("sort", "memberCount,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.page").value(0))
                .andExpect(jsonPath("$.data.size").value(2))
                .andExpect(jsonPath("$.data.totalItems").value(3))
                .andExpect(jsonPath("$.data.totalPages").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andExpect(jsonPath("$.data.items[0].id").value(groupAlphaId))
                .andExpect(jsonPath("$.data.items[0].name").value("Nhóm Alpha " + tag))
                .andExpect(jsonPath("$.data.items[0].ownerEmail").value("owner-a-" + tag + "@example.test"))
                .andExpect(jsonPath("$.data.items[0].memberCount").value(2))
                .andExpect(jsonPath("$.data.items[0].status").value("ACTIVE"))
                .andExpect(jsonPath("$.data.items[0].createdAt").isNotEmpty())
                .andReturn();

        assertGroupMetadataOnly(listPage0.getResponse().getContentAsString(), tag);

        // 2. Tìm kiếm theo email trưởng nhóm
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "owner-a-" + tag))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(groupAlphaId));

        // 3. Escape ký tự LIKE % và _
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "100%_Escape " + tag))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(groupPercentId));

        // 4. Lọc theo status=ARCHIVED và status=ACTIVE
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("status", "ARCHIVED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(groupArchivedId))
                .andExpect(jsonPath("$.data.items[0].status").value("ARCHIVED"));

        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("status", "ACTIVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(2));

        // 5. Chi tiết nhóm chỉ đọc metadata + 404 khi không tồn tại
        MvcResult detail = mvc.perform(get("/api/v1/admin/groups/{id}", groupAlphaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(groupAlphaId))
                .andExpect(jsonPath("$.data.name").value("Nhóm Alpha " + tag))
                .andExpect(jsonPath("$.data.ownerEmail").value("owner-a-" + tag + "@example.test"))
                .andExpect(jsonPath("$.data.memberCount").value(2))
                .andExpect(jsonPath("$.data.status").value("ACTIVE"))
                .andExpect(jsonPath("$.data.description").doesNotExist())
                .andExpect(jsonPath("$.data.members").doesNotExist())
                .andExpect(jsonPath("$.data.events").doesNotExist())
                .andExpect(jsonPath("$.data.polls").doesNotExist())
                .andExpect(jsonPath("$.data.invites").doesNotExist())
                .andReturn();
        assertGroupMetadataOnly(detail.getResponse().getContentAsString(), tag);

        mvc.perform(get("/api/v1/admin/groups/{id}", 9999999L)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // 6. Không cho phép thao tác ghi trên API metadata nhóm của Admin
        mvc.perform(delete("/api/v1/admin/groups/{id}", groupAlphaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed());
        mvc.perform(put("/api/v1/admin/groups/{id}", groupAlphaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Đổi tên trái phép\"}"))
                .andExpect(status().isMethodNotAllowed());
    }

    @Test
    @Order(4)
    void computesAccurateDashboardKpisAndSevenDayUtcTrend() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult targetUser = register("dash-user-" + tag + "@example.test", "Người dùng Dashboard");
        Long targetUserId = userId(targetUser);
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // Khóa 1 user để xác minh lockedUsers tăng chính xác và ghi audit log
        mvc.perform(patch("/api/v1/admin/users/{id}/status", targetUserId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Kiểm thử KPI T85"))))
                .andExpect(status().isOk());

        // Ghi nhận AI usage logs: 2 bản ghi hôm nay (UTC), 1 bản ghi 2 ngày trước, 1 bản ghi 8 ngày trước (ngoài 7 ngày)
        Instant todayStartUtc = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC);
        insertAiLog(targetUserId, todayStartUtc.plus(1, ChronoUnit.HOURS));
        insertAiLog(targetUserId, todayStartUtc.plus(22, ChronoUnit.HOURS).plus(30, ChronoUnit.MINUTES));
        insertAiLog(targetUserId, todayStartUtc.minus(2, ChronoUnit.DAYS).plus(10, ChronoUnit.HOURS));
        insertAiLog(targetUserId, todayStartUtc.minus(8, ChronoUnit.DAYS).plus(5, ChronoUnit.HOURS));

        // Ghi nhận phản hồi pilot: 2 bản ghi NEW và 1 bản ghi RESOLVED (chỉ đếm NEW)
        insertFeedback(targetUserId, "NEW", "Phản hồi mới 1");
        insertFeedback(targetUserId, "NEW", "Phản hồi mới 2");
        insertFeedback(targetUserId, "RESOLVED", "Phản hồi đã xử lý");

        long expectedTotalUsers = jdbc.queryForObject("select count(*) from users", Long.class);
        long expectedActiveUsers = jdbc.queryForObject("select count(*) from users where status = 'ACTIVE'", Long.class);
        long expectedLockedUsers = jdbc.queryForObject("select count(*) from users where status = 'LOCKED'", Long.class);
        long expectedTotalGroups = jdbc.queryForObject("select count(*) from `groups`", Long.class);

        LocalDate todayUtc = LocalDate.now(ZoneOffset.UTC);
        MvcResult response = mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalUsers").value(expectedTotalUsers))
                .andExpect(jsonPath("$.data.activeUsers").value(expectedActiveUsers))
                .andExpect(jsonPath("$.data.lockedUsers").value(expectedLockedUsers))
                .andExpect(jsonPath("$.data.totalGroups").value(expectedTotalGroups))
                .andExpect(jsonPath("$.data.aiCallsToday").value(2))
                .andExpect(jsonPath("$.data.newFeedbackCount").value(2))
                .andExpect(jsonPath("$.data.dailyTrend.length()").value(7))
                .andExpect(jsonPath("$.data.dailyTrend[4].date").value(TREND_DATE.format(todayUtc.minusDays(2))))
                .andExpect(jsonPath("$.data.dailyTrend[4].aiCalls").value(1))
                .andExpect(jsonPath("$.data.dailyTrend[6].date").value(TREND_DATE.format(todayUtc)))
                .andExpect(jsonPath("$.data.dailyTrend[6].aiCalls").value(2))
                .andReturn();

        assertThat(response.getResponse().getContentAsString())
                .doesNotContain("passwordHash", "refreshToken", "tokenHash", "Phản hồi mới 1");
    }

    @Test
    @Order(5)
    void queriesImmutableAuditLogsWithPaginationActionActorDateFiltersAndValidation() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult victim = register("audit-target-" + tag + "@example.test", "Người bị kiểm toán");
        Long victimId = userId(victim);
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        Instant beforeActions = Instant.now().minusSeconds(2).truncatedTo(ChronoUnit.SECONDS);

        mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa kiểm thử audit " + tag))))
                .andExpect(status().isOk());

        mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở khóa kiểm thử audit " + tag))))
                .andExpect(status().isOk());

        Instant afterActions = Instant.now().plusSeconds(2).truncatedTo(ChronoUnit.SECONDS);

        // 1. Lấy danh sách audit log phân trang, kiểm tra đủ actorEmail, action, targetType, targetId, reason, createdAt
        MvcResult page0 = mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "0")
                        .param("size", "2")
                        .param("sort", "createdAt,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.page").value(0))
                .andExpect(jsonPath("$.data.size").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andExpect(jsonPath("$.data.items[0].actorEmail").value(ADMIN_EMAIL))
                .andExpect(jsonPath("$.data.items[0].action").value("USER_UNLOCKED"))
                .andExpect(jsonPath("$.data.items[0].targetType").value("USER"))
                .andExpect(jsonPath("$.data.items[0].targetId").value(victimId))
                .andExpect(jsonPath("$.data.items[0].reason").value("Mở khóa kiểm thử audit " + tag))
                .andExpect(jsonPath("$.data.items[0].createdAt").isNotEmpty())
                .andReturn();

        assertThat(page0.getResponse().getContentAsString())
                .doesNotContain("passwordHash", "refreshToken", "tokenHash", "ipAddress");

        // 2. Lọc theo action + actor + khoảng thời gian UTC (cả ISO-8601 lẫn ngày YYYY-MM-DD)
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("action", "USER_LOCKED")
                        .param("actor", "admin.t85")
                        .param("targetType", "USER")
                        .param("from", beforeActions.toString())
                        .param("to", afterActions.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[?(@.reason == 'Khóa kiểm thử audit " + tag + "')]").exists())
                .andExpect(jsonPath("$.data.items[?(@.action == 'USER_UNLOCKED')]").doesNotExist());

        String todayUtcStr = LocalDate.now(ZoneOffset.UTC).toString();
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("action", "USER_UNLOCKED")
                        .param("from", todayUtcStr)
                        .param("to", todayUtcStr))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[?(@.reason == 'Mở khóa kiểm thử audit " + tag + "')]").exists());

        // Escape ký tự LIKE % trong bộ lọc actor không được khớp mọi bản ghi
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("actor", "%"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));

        // 3. Khoảng thời gian không có bản ghi trả danh sách rỗng hợp lệ
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "2020-01-01T00:00:00Z")
                        .param("to", "2020-01-02T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0))
                .andExpect(jsonPath("$.data.items.length()").value(0));

        // 4. Nhật ký bất biến: không cho phép POST/DELETE
        mvc.perform(post("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isMethodNotAllowed());
        mvc.perform(delete("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed());

        // 5. Validation các tham số đầu vào sai -> 400 VALIDATION_ERROR
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("size", "101"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("status", "UNKNOWN"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("sort", "owner.passwordHash,asc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/groups/not-a-number")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "invalid-date"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "2026-12-20T00:00:00Z")
                        .param("to", "2026-12-19T00:00:00Z"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("sort", "actor.passwordHash,desc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    @Order(6)
    void blocksRevokedAdminTokenAcrossT85EndpointsImmediatelyAfterLocking() throws Exception {
        UserEntity secondaryAdmin = new UserEntity();
        String secondaryEmail = "admin2-t85-" + UUID.randomUUID() + "@groupsync.test";
        secondaryAdmin.setEmail(secondaryEmail);
        secondaryAdmin.setPasswordHash(passwordEncoder.encode(ADMIN_PASSWORD));
        secondaryAdmin.setFullName("Quản trị viên phụ T85");
        secondaryAdmin.setRole(Role.ADMIN);
        secondaryAdmin.setStatus(UserEntity.Status.ACTIVE);
        users.saveAndFlush(secondaryAdmin);

        String secondaryToken = accessToken(login(secondaryEmail, ADMIN_PASSWORD));
        String primaryToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondaryToken))
                .andExpect(status().isOk());

        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondaryAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Thu hồi phiên quản trị phụ"))))
                .andExpect(status().isOk());

        for (String path : List.of("/api/v1/admin/dashboard", "/api/v1/admin/groups", "/api/v1/admin/audit-logs")) {
            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + secondaryToken))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
        }
    }

    @Test
    @Order(7)
    void enforcesQueryLengthLimitsHalfOpenEndOfDayBoundaryAndFullWhitelistSortingWithStablePagination() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult owner = register("sort-owner-" + tag + "@example.test", "Chủ nhóm sắp xếp");
        String ownerToken = accessToken(owner);
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        Long adminId = users.findByEmail(ADMIN_EMAIL).orElseThrow().getId();

        // Tạo 4 nhóm có giá trị trùng nhau (memberCount=1, status ACTIVE/ARCHIVED) và ký tự tiếng Việt để kiểm tra sort & phân trang ổn định.
        long g1 = createGroup(ownerToken, "Nhóm Cà Phê B " + tag, "d1");
        long g2 = createGroup(ownerToken, "Nhóm Cà Phê A " + tag, "d2");
        long g3 = createGroup(ownerToken, "Nhóm Cà Phê C " + tag, "d3");
        long g4 = createGroup(ownerToken, "Nhóm Cà Phê D " + tag, "d4");
        mvc.perform(delete("/api/v1/groups/{groupId}", g3)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk());

        // Kiểm tra giới hạn độ dài: email hợp lệ 254 ký tự được chấp nhận; >255 ký tự hoặc targetType >50 ký tự bị từ chối 400.
        String valid254Email = "a".repeat(240) + "@groupsync.vn";
        assertThat(valid254Email.length()).isLessThanOrEqualTo(254);
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", valid254Email))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("actor", valid254Email))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));

        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "x".repeat(256)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("actor", "x".repeat(256)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("action", "A".repeat(81)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("targetType", "T".repeat(51)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Kiểm tra tất cả trường sort whitelist của groups (asc & desc), phân trang ổn định không trùng và trang vượt phạm vi.
        for (String field : List.of("name", "status", "memberCount", "createdAt")) {
            for (String dir : List.of("asc", "desc")) {
                MvcResult p0 = mvc.perform(get("/api/v1/admin/groups")
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                                .param("search", tag)
                                .param("page", "0")
                                .param("size", "2")
                                .param("sort", field + "," + dir))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.items.length()").value(2))
                        .andReturn();
                MvcResult p1 = mvc.perform(get("/api/v1/admin/groups")
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                                .param("search", tag)
                                .param("page", "1")
                                .param("size", "2")
                                .param("sort", field + "," + dir))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.items.length()").value(2))
                        .andReturn();

                List<Long> ids = new java.util.ArrayList<>();
                for (MvcResult res : List.of(p0, p1)) {
                    for (JsonNode item : json.readTree(res.getResponse().getContentAsByteArray()).at("/data/items")) {
                        ids.add(item.path("id").asLong());
                    }
                }
                assertThat(ids).containsExactlyInAnyOrder(g1, g2, g3, g4);
            }
        }

        // Kiểm tra cụ thể thứ tự name asc/desc, tìm tiếng Việt, khoảng trắng và trang vượt phạm vi.
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "  Cà Phê " )
                        .param("status", "ACTIVE")
                        .param("sort", "name,asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].id").value(g2));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "99")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items.length()").value(0))
                .andExpect(jsonPath("$.data.totalItems").value(4));
        mvc.perform(get("/api/v1/admin/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("sort", "name,sideways"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Kiểm tra biên cuối ngày nửa mở [start, nextDayStart) cho Audit Log không mất bản ghi ở 23:59:59.999500Z.
        Instant startOfDay = Instant.parse("2026-11-15T00:00:00Z");
        Instant endOfDaySubMs = Instant.parse("2026-11-15T23:59:59.999500Z");
        Instant nextDayStart = Instant.parse("2026-11-16T00:00:00Z");
        insertAuditLogAt(adminId, "USER_LOCKED", "USER", 101L, "Đầu ngày " + tag, startOfDay);
        insertAuditLogAt(adminId, "SESSION_REVOKED", "USER", 102L, "Cuối ngày dưới 1ms " + tag, endOfDaySubMs);
        insertAuditLogAt(adminId, "USER_UNLOCKED", "GROUP", 103L, "Đầu ngày kế tiếp " + tag, nextDayStart);

        mvc.perform(get("/api/v1/admin/audit-logs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", "2026-11-15")
                        .param("to", "2026-11-15")
                        .param("sort", "createdAt,asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(2))
                .andExpect(jsonPath("$.data.items[0].reason").value("Đầu ngày " + tag))
                .andExpect(jsonPath("$.data.items[1].reason").value("Cuối ngày dưới 1ms " + tag));

        // Kiểm tra sort theo action & targetType (asc & desc) trên cùng tập biên.
        for (String field : List.of("createdAt", "action", "targetType")) {
            for (String dir : List.of("asc", "desc")) {
                mvc.perform(get("/api/v1/admin/audit-logs")
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                                .param("from", "2026-11-15")
                                .param("to", "2026-11-16")
                                .param("sort", field + "," + dir))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.totalItems").value(3));
            }
        }
    }

    private void insertAuditLogAt(Long actorId, String action, String targetType, Long targetId, String reason, Instant createdAt) {
        Timestamp ts = Timestamp.from(createdAt);
        jdbc.update("""
                insert into audit_logs (actor_user_id, action, target_type, target_id, reason, created_at)
                values (?, ?, ?, ?, ?, ?)
                """, actorId, action, targetType, targetId, reason, ts);
    }

    private void insertAiLog(Long userId, Instant createdAt) {
        AiUsageLogEntity entry = new AiUsageLogEntity();
        entry.setUser(users.getReferenceById(userId));
        entry.setFeatureType(AiUsageLogEntity.FeatureType.RECOMMENDATION);
        entry.setProvider(AiUsageLogEntity.Provider.MOCK);
        entry.setModelName("mock");
        entry.setPromptVersion("rec-v1");
        entry.setHttpStatus((short) 200);
        entry.setLatencyMs(120);
        entry.setEstimatedTokens(50);
        Long savedId = aiUsageLogs.saveAndFlush(entry).getId();
        jdbc.update("update ai_usage_logs set created_at = ? where id = ?", Timestamp.from(createdAt), savedId);
    }

    private void insertFeedback(Long userId, String status, String message) {
        Timestamp now = Timestamp.from(Instant.now());
        jdbc.update("""
                insert into pilot_feedbacks (user_id, category, rating, message, page_path, status, created_at, updated_at)
                values (?, 'UX', 5, ?, '/app/dashboard', ?, ?, ?)
                """, userId, message, status, now, now);
    }

    private long createGroup(String bearerToken, String name, String description) throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", name, "description", description))))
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

    private void assertGroupMetadataOnly(String rawJson, String tag) {
        assertThat(rawJson).doesNotContain(
                "passwordHash",
                "refreshToken",
                "tokenHash",
                "Mô tả nội bộ nhạy cảm " + tag,
                "Lịch khám bệnh mật " + tag,
                "Poll nội bộ bí mật " + tag
        );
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
