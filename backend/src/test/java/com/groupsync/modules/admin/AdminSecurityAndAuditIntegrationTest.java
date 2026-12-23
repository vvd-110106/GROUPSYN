package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.admin.repository.PilotFeedbackRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_admin_t89_security;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.admin.email=admin.t89@groupsync.test",
        "app.admin.password=SeedAdmin!T89Secret",
        "app.admin.full-name=Quản trị viên T89"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class AdminSecurityAndAuditIntegrationTest {

    private static final String ADMIN_EMAIL = "admin.t89@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!T89Secret";
    private static final String USER_PASSWORD = "UserPass!T89Test";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private UserRepository users;

    @Autowired
    private PilotFeedbackRepository pilotFeedbacks;

    @Autowired
    private AuditLogRepository auditLogs;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void enforcesFullAdminRbacMatrixAcrossAllTwelveAdminEndpoints() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        UserEntity adminEntity = users.findByEmail(ADMIN_EMAIL).orElseThrow();

        MvcResult userSession = register(newEmail("rbac-user"), "Người dùng RBAC");
        String userToken = accessToken(userSession);
        Long targetUserId = userId(userSession);

        Long groupId = createGroup(userToken, "Nhóm kiểm thử RBAC", "Mô tả nội bộ RBAC");
        Long feedbackId = createFeedback(userToken, "Phản hồi phục vụ kiểm thử ma trận phân quyền T89");

        // Token hết hạn được ký hợp lệ bằng cùng khóa để kiểm chứng bước xác thực chữ ký + hạn dùng
        UserPrincipal adminPrincipal = new UserPrincipal(adminEntity.getId(), adminEntity.getEmail(), Role.ADMIN, true);
        String expiredAdminToken = jwtTokenProvider.generateAccessToken(
                adminPrincipal,
                Instant.now().minus(3, ChronoUnit.HOURS)
        );

        byte[] lockUserPayload = json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Kiểm thử ma trận quyền"));
        byte[] patchFeedbackPayload = json.writeValueAsBytes(Map.of("status", "IN_REVIEW", "adminNote", "Ghi chú RBAC"));

        List<Supplier<MockHttpServletRequestBuilder>> allTwelveEndpoints = List.of(
                () -> get("/api/v1/admin/health/ping"),
                () -> get("/api/v1/admin/dashboard"),
                () -> get("/api/v1/admin/users"),
                () -> get("/api/v1/admin/users/{id}", targetUserId),
                () -> patch("/api/v1/admin/users/{id}/status", targetUserId)
                        .contentType(MediaType.APPLICATION_JSON).content(lockUserPayload),
                () -> get("/api/v1/admin/groups"),
                () -> get("/api/v1/admin/groups/{id}", groupId),
                () -> get("/api/v1/admin/audit-logs"),
                () -> get("/api/v1/admin/ai-usage"),
                () -> get("/api/v1/admin/health"),
                () -> get("/api/v1/admin/feedbacks"),
                () -> patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .contentType(MediaType.APPLICATION_JSON).content(patchFeedbackPayload)
        );

        for (Supplier<MockHttpServletRequestBuilder> factory : allTwelveEndpoints) {
            // 1. Khách chưa đăng nhập -> 401 UNAUTHORIZED
            mvc.perform(factory.get())
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            // 2. Chỉ gửi X-Guest-Token -> 401 UNAUTHORIZED
            mvc.perform(factory.get().header("X-Guest-Token", "guest-token-rbac-t89"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            // 3. JWT sai định dạng -> 401 UNAUTHORIZED
            mvc.perform(factory.get().header(HttpHeaders.AUTHORIZATION, "Bearer malformed.jwt.token"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            // 4. JWT đã hết hạn -> 401 UNAUTHORIZED
            mvc.perform(factory.get().header(HttpHeaders.AUTHORIZATION, "Bearer " + expiredAdminToken))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

            // 5. Tài khoản ROLE_USER -> 403 FORBIDDEN
            mvc.perform(factory.get().header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        }

        // Xác minh dữ liệu không bị sửa sau toàn bộ các yêu cầu bị từ chối ở trên
        assertThat(users.findById(targetUserId).orElseThrow().getStatus()).isEqualTo(UserEntity.Status.ACTIVE);
        assertThat(pilotFeedbacks.findById(feedbackId).orElseThrow().getStatus()).isEqualTo(PilotFeedbackEntity.Status.NEW);

        // 6. Tài khoản ROLE_ADMIN hợp lệ -> 200 OK cho đủ 12 endpoint
        for (Supplier<MockHttpServletRequestBuilder> factory : allTwelveEndpoints) {
            mvc.perform(factory.get().header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void rejectsDisallowedHttpMethodsOnAdminEndpointsWith405() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        MvcResult userSession = register(newEmail("method-user"), "Người dùng 405");
        String userToken = accessToken(userSession);
        Long targetUserId = userId(userSession);
        Long groupId = createGroup(userToken, "Nhóm 405", "Mô tả 405");
        Long feedbackId = createFeedback(userToken, "Phản hồi kiểm thử HTTP 405 cho Admin T89");

        List<MockHttpServletRequestBuilder> disallowedRequests = List.of(
                post("/api/v1/admin/dashboard"),
                delete("/api/v1/admin/dashboard"),
                post("/api/v1/admin/groups"),
                delete("/api/v1/admin/groups/{id}", groupId),
                post("/api/v1/admin/audit-logs"),
                delete("/api/v1/admin/audit-logs"),
                post("/api/v1/admin/ai-usage"),
                delete("/api/v1/admin/health"),
                put("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "RESOLVED"))),
                delete("/api/v1/admin/feedbacks/{id}", feedbackId),
                delete("/api/v1/admin/users/{id}", targetUserId)
        );

        for (MockHttpServletRequestBuilder req : disallowedRequests) {
            mvc.perform(req.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                    .andExpect(status().isMethodNotAllowed())
                    .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));
        }

        // Dữ liệu vẫn nguyên vẹn sau các HTTP method không được phép
        assertThat(pilotFeedbacks.findById(feedbackId)).isPresent();
        assertThat(users.findById(targetUserId)).isPresent();
    }

    @Test
    void blocksLockedAdminFromUpdatingPilotFeedbackAndPreservesDataAndAuditIntegrity() throws Exception {
        String primaryAdminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // Tạo quản trị viên phụ thứ 2 để kiểm thử khóa phiên ADMIN (REV-05)
        String secondAdminEmail = newEmail("admin-secondary");
        UserEntity secondAdmin = new UserEntity();
        secondAdmin.setEmail(secondAdminEmail);
        secondAdmin.setPasswordHash(passwordEncoder.encode(ADMIN_PASSWORD));
        secondAdmin.setFullName("Quản trị viên phụ T89");
        secondAdmin.setRole(Role.ADMIN);
        secondAdmin.setStatus(UserEntity.Status.ACTIVE);
        users.saveAndFlush(secondAdmin);

        MvcResult secondAdminLogin = login(secondAdminEmail, ADMIN_PASSWORD);
        String secondAdminPreLockToken = accessToken(secondAdminLogin);
        Cookie secondAdminRefreshCookie = secondAdminLogin.getResponse().getCookie("refresh_token");

        MvcResult userSession = register(newEmail("fb-author"), "Tác giả phản hồi");
        Long feedbackId = createFeedback(accessToken(userSession), "Phản hồi kiểm thử khóa phiên quản trị viên REV-05");

        // Trước khi bị khóa, admin phụ truy cập được danh sách phản hồi
        mvc.perform(get("/api/v1/admin/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminPreLockToken))
                .andExpect(status().isOk());

        // Admin chính khóa tài khoản admin phụ
        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Thu hồi quyền admin phụ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("LOCKED"));

        // 1. Access JWT cũ của admin phụ lập tức bị từ chối 401 trên cả PATCH feedback lẫn GET dashboard
        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminPreLockToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "RESOLVED", "adminNote", "Không được phép lưu"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        mvc.perform(get("/api/v1/admin/dashboard")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminPreLockToken))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        // 2. Refresh token bị thu hồi và đăng nhập mới bị chặn 403 ACCOUNT_LOCKED
        mvc.perform(post("/api/v1/auth/refresh").cookie(secondAdminRefreshCookie))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", secondAdminEmail, "password", ADMIN_PASSWORD))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("ACCOUNT_LOCKED"));

        // 3. Dữ liệu pilot_feedbacks và audit_logs giữ nguyên trạng thái ban đầu
        PilotFeedbackEntity unchanged = pilotFeedbacks.findById(feedbackId).orElseThrow();
        assertThat(unchanged.getStatus()).isEqualTo(PilotFeedbackEntity.Status.NEW);
        assertThat(unchanged.getAdminNote()).isNull();
        boolean hasFeedbackAudit = auditLogs.findAll().stream()
                .anyMatch(log -> "FEEDBACK_UPDATED".equals(log.getAction()) && feedbackId.equals(log.getTargetId()));
        assertThat(hasFeedbackAudit).isFalse();

        // 4. Mở khóa lại admin phụ: JWT cấp trước lúc khóa VẪN bị từ chối 401; phải đăng nhập mới mới cập nhật được
        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Khôi phục quyền quản trị"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACTIVE"));

        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminPreLockToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "RESOLVED", "adminNote", "Token cũ vẫn phải bị chặn"))))
                .andExpect(status().isUnauthorized());

        String freshSecondAdminToken = accessToken(login(secondAdminEmail, ADMIN_PASSWORD));
        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", feedbackId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + freshSecondAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "IN_REVIEW", "adminNote", "Đã xác nhận sau mở khóa"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.data.adminNote").value("Đã xác nhận sau mở khóa"));

        assertThat(auditLogs.findAll().stream()
                .anyMatch(log -> "FEEDBACK_UPDATED".equals(log.getAction())
                        && "PILOT_FEEDBACK".equals(log.getTargetType())
                        && feedbackId.equals(log.getTargetId())))
                .isTrue();
    }

    @Test
    void enforcesResourceOwnershipAndAdminPrivacyIsolationWithoutDataLeakage() throws Exception {
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        MvcResult ownerSession = register(newEmail("owner-a"), "Chủ sở hữu A");
        String ownerToken = accessToken(ownerSession);
        Long ownerId = userId(ownerSession);

        MvcResult outsiderSession = register(newEmail("outsider-b"), "Người lạ B");
        String outsiderToken = accessToken(outsiderSession);

        String secretEventTitle = "Lịch khám riêng tư mật T89";
        String secretGroupDescription = "Mô tả nhóm mật không được lộ sang Admin";
        String secretItineraryNote = "Ghi chú lịch trình riêng tư T89";

        // 1. Chủ sở hữu A tạo tài nguyên cá nhân và nhóm riêng
        Long eventId = createPersonalEvent(ownerToken, secretEventTitle);
        Long groupId = createGroup(ownerToken, "Nhóm riêng tư A", secretGroupDescription);
        Long itineraryId = createItinerary(ownerToken, "Lịch trình riêng tư A", secretItineraryNote);

        // 2. Người dùng lạ B bị từ chối truy cập/sửa/xóa toàn bộ tài nguyên của A (chống IDOR)
        mvc.perform(get("/api/v1/events/{id}", eventId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().is4xxClientError());
        mvc.perform(delete("/api/v1/events/{id}", eventId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().is4xxClientError());
        mvc.perform(get("/api/v1/groups/{id}", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/groups/{id}", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/itineraries/{id}", itineraryId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().is4xxClientError());
        mvc.perform(delete("/api/v1/itineraries/{id}", itineraryId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken))
                .andExpect(status().is4xxClientError());

        // 3. ROLE_ADMIN KHÔNG phải chủ sở hữu/thành viên cũng bị từ chối khi đọc tài nguyên riêng của người dùng
        mvc.perform(get("/api/v1/events/{id}", eventId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().is4xxClientError());
        mvc.perform(get("/api/v1/groups/{id}", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/itineraries/{id}", itineraryId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().is4xxClientError());

        // 4. Các API metadata của Admin chỉ trả đúng phạm vi DTO, tuyệt đối không rò rỉ dữ liệu riêng tư hay bí mật
        String adminUserJson = mvc.perform(get("/api/v1/admin/users/{id}", ownerId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist())
                .andExpect(jsonPath("$.data.refreshToken").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        assertThat(adminUserJson).doesNotContain(secretEventTitle, secretItineraryNote, "$2");

        String adminGroupJson = mvc.perform(get("/api/v1/admin/groups/{id}", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(groupId))
                .andExpect(jsonPath("$.data.description").doesNotExist())
                .andExpect(jsonPath("$.data.members").doesNotExist())
                .andExpect(jsonPath("$.data.polls").doesNotExist())
                .andExpect(jsonPath("$.data.events").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        assertThat(adminGroupJson).doesNotContain(secretGroupDescription);

        // 5. Tài nguyên gốc của chủ sở hữu A vẫn còn nguyên vẹn sau mọi thao tác bị từ chối
        mvc.perform(get("/api/v1/events/{id}", eventId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value(secretEventTitle));
        mvc.perform(get("/api/v1/groups/{id}", groupId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.description").value(secretGroupDescription));
        mvc.perform(get("/api/v1/itineraries/{id}", itineraryId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].notes").value(secretItineraryNote));
    }

    private Long createPersonalEvent(String bearerToken, String title) throws Exception {
        Instant start = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        Instant end = start.plus(1, ChronoUnit.HOURS);
        MvcResult result = mvc.perform(post("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", title,
                                "description", "Nội dung lịch riêng tư",
                                "category", "PERSONAL",
                                "startTimeUtc", start.toString(),
                                "endTimeUtc", end.toString(),
                                "timezone", "Asia/Ho_Chi_Minh",
                                "allDay", false
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/id").asLong();
    }

    private Long createGroup(String bearerToken, String name, String description) throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/groups")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", name, "description", description))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/id").asLong();
    }

    private Long createItinerary(String bearerToken, String title, String note) throws Exception {
        LocalDate planDate = LocalDate.now().plusDays(5);
        Instant start = planDate.atTime(9, 0).atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toInstant();
        Instant end = start.plus(2, ChronoUnit.HOURS);
        MvcResult result = mvc.perform(post("/api/v1/itineraries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", title,
                                "destination", "Đà Nẵng",
                                "planDate", planDate.toString(),
                                "items", List.of(Map.of(
                                        "title", "Hoạt động riêng",
                                        "placeName", "Cầu Rồng",
                                        "startTimeUtc", start.toString(),
                                        "endTimeUtc", end.toString(),
                                        "estimatedCost", 150000,
                                        "notes", note
                                ))
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/id").asLong();
    }

    private Long createFeedback(String bearerToken, String message) throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "category", "UX",
                                "rating", 5,
                                "message", message,
                                "pagePath", "/app/dashboard"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/id").asLong();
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

    private static String newEmail(String prefix) {
        return "t89-" + prefix + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
    }
}
