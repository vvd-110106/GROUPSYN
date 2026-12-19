package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_admin_t82_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.admin.email=admin.bootstrap@groupsync.test",
        "app.admin.password=SeedAdmin!2026#Secret",
        "app.admin.full-name=Quản trị viên Khởi tạo"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@ExtendWith(OutputCaptureExtension.class)
class AdminRbacAndSessionTest {

    private static final String ADMIN_EMAIL = "admin.bootstrap@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!2026#Secret";
    private static final String USER_PASSWORD = "UserPass!2026#Test";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private UserRepository users;

    @Autowired
    private AuditLogRepository auditLogs;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private AdminBootstrapRunner bootstrapRunner;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void seedsFirstAdminIdempotentlyWithBcryptAndWithoutLoggingSecrets(CapturedOutput output) {
        UserEntity admin = users.findByEmail(ADMIN_EMAIL).orElseThrow();
        assertThat(admin.getRole()).isEqualTo(Role.ADMIN);
        assertThat(admin.getStatus()).isEqualTo(UserEntity.Status.ACTIVE);
        assertThat(admin.getFullName()).isEqualTo("Quản trị viên Khởi tạo");
        assertThat(admin.getPasswordHash()).startsWith("$2");
        assertThat(passwordEncoder.matches(ADMIN_PASSWORD, admin.getPasswordHash())).isTrue();

        String originalHash = admin.getPasswordHash();
        bootstrapRunner.run(new DefaultApplicationArguments());
        assertThat(users.findByEmail(ADMIN_EMAIL).orElseThrow().getPasswordHash()).isEqualTo(originalHash);
        assertThat(output.getAll()).doesNotContain(ADMIN_EMAIL, ADMIN_PASSWORD, originalHash);
    }

    @Test
    void bootstrapRejectsIncompleteOrWeakConfigAndNeverPromotesExistingUser() throws Exception {
        String existingUserEmail = newEmail("existing-user");
        registerUser(existingUserEmail);

        AdminBootstrapRunner partialConfig = new AdminBootstrapRunner(
                users, passwordEncoder, "only.email@groupsync.test", "", "Admin"
        );
        assertThatThrownBy(() -> partialConfig.run(new DefaultApplicationArguments()))
                .isInstanceOf(IllegalStateException.class);

        AdminBootstrapRunner weakPassword = new AdminBootstrapRunner(
                users, passwordEncoder, "weak@groupsync.test", "1234567", "Admin"
        );
        assertThatThrownBy(() -> weakPassword.run(new DefaultApplicationArguments()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageNotContaining("1234567");

        AdminBootstrapRunner sameAsUser = new AdminBootstrapRunner(
                users, passwordEncoder, existingUserEmail, "StrongAdmin!2026", "Admin"
        );
        sameAsUser.run(new DefaultApplicationArguments());
        assertThat(users.findByEmail(existingUserEmail).orElseThrow().getRole()).isEqualTo(Role.USER);
    }

    @Test
    void blocksPublicRegistrationAsAdminAndEnforcesRoleOnAdminEndpoints() throws Exception {
        String userEmail = newEmail("regular");
        MvcResult userSession = registerUser(userEmail);
        String userToken = accessToken(userSession);
        Long userId = userId(userSession);
        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // 1. Khách chưa đăng nhập -> 401
        mvc.perform(get("/api/v1/admin/health/ping"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
        mvc.perform(patch("/api/v1/admin/users/{id}/status", userId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Vi phạm"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        // 2. Khách chỉ gửi X-Guest-Token không thể vào API Admin -> 401
        mvc.perform(get("/api/v1/admin/health/ping")
                        .header("X-Guest-Token", "guest-token-sample"))
                .andExpect(status().isUnauthorized());

        // 3. USER đã đăng nhập -> 403 trên cả GET ping và PATCH status
        mvc.perform(get("/api/v1/admin/health/ping")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mvc.perform(patch("/api/v1/admin/users/{id}/status", userId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Tự khóa"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // 4. ADMIN hợp lệ -> 200
        mvc.perform(get("/api/v1/admin/health/ping")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("ADMIN"));
    }

    @Test
    void lockingUserImmediatelyRevokesActiveAccessAndRefreshTokensAndPreventsLockingLastAdmin() throws Exception {
        String userEmail = newEmail("victim");
        MvcResult registered = registerUser(userEmail);
        String existingAccessToken = accessToken(registered);
        Cookie existingRefreshCookie = registered.getResponse().getCookie("refresh_token");
        Long targetUserId = userId(registered);

        // Xác nhận phiên cũ hoạt động bình thường trước khi khóa (cả hồ sơ lẫn tài nguyên sự kiện)
        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + existingAccessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(userEmail));
        mvc.perform(get("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + existingAccessToken))
                .andExpect(status().isOk());

        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        Long adminId = users.findByEmail(ADMIN_EMAIL).orElseThrow().getId();

        // Lý do trống bị từ chối -> 400
        mvc.perform(patch("/api/v1/admin/users/{id}/status", targetUserId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "   "))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Không được khóa Admin hoạt động cuối cùng -> 403
        mvc.perform(patch("/api/v1/admin/users/{id}/status", adminId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Thử khóa admin cuối"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // Admin khóa tài khoản USER -> 200, không lộ passwordHash/token, ghi audit log
        mvc.perform(patch("/api/v1/admin/users/{id}/status", targetUserId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Vi phạm quy định cộng đồng"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(targetUserId))
                .andExpect(jsonPath("$.data.status").value("LOCKED"))
                .andExpect(jsonPath("$.data.lockReason").value("Vi phạm quy định cộng đồng"))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist())
                .andExpect(jsonPath("$.data.refreshToken").doesNotExist());

        assertThat(auditLogs.findAll().stream()
                .anyMatch(log -> "USER_LOCKED".equals(log.getAction())
                        && "USER".equals(log.getTargetType())
                        && targetUserId.equals(log.getTargetId())
                        && "Vi phạm quy định cộng đồng".equals(log.getReason())))
                .isTrue();

        // Access token đã cấp trước khi khóa lập tức bị từ chối ở cả /users/me lẫn /events -> 401
        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + existingAccessToken))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
        mvc.perform(get("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + existingAccessToken))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        // Refresh token đã cấp trước khi khóa lập tức bị từ chối -> 401
        mvc.perform(post("/api/v1/auth/refresh").cookie(existingRefreshCookie))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        // Đăng nhập mới khi đang bị khóa -> 403 ACCOUNT_LOCKED
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", userEmail, "password", USER_PASSWORD))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("ACCOUNT_LOCKED"));

        // Admin mở khóa lại -> token cũ từ trước lúc khóa VẪN vô hiệu, đăng nhập mới hoạt động
        mvc.perform(patch("/api/v1/admin/users/{id}/status", targetUserId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Đã xác minh xong"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACTIVE"));

        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + existingAccessToken))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/refresh").cookie(existingRefreshCookie))
                .andExpect(status().isUnauthorized());

        String freshAccessToken = accessToken(login(userEmail, USER_PASSWORD));
        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + freshAccessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(userEmail));
    }

    private MvcResult registerUser(String email) throws Exception {
        return mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", USER_PASSWORD,
                                "fullName", "Người dùng thử",
                                "role", "ADMIN"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.user.role").value("USER"))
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
        return "t82-" + prefix + "-" + UUID.randomUUID() + "@example.test";
    }
}
