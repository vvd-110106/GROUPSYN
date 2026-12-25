package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import java.util.Map;
import java.util.UUID;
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

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_admin_t83_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.admin.email=admin.t83@groupsync.test",
        "app.admin.password=SeedAdmin!T83#2026",
        "app.admin.full-name=Quản trị viên T83"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class AdminUsersApiTest {

    private static final String ADMIN_EMAIL = "admin.t83@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!T83#2026";
    private static final String USER_PASSWORD = "UserPass!T83#2026";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private UserRepository users;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void enforcesRoleOnUserListAndDetailEndpoints() throws Exception {
        MvcResult userReg = register("t83-rbac-" + UUID.randomUUID() + "@example.test", "Người dùng thường");
        String userToken = accessToken(userReg);
        Long userId = userId(userReg);

        mvc.perform(get("/api/v1/admin/users"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
        mvc.perform(get("/api/v1/admin/users/{id}", userId))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));

        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
        mvc.perform(get("/api/v1/admin/users/{id}", userId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
    }

    @Test
    void listsSearchesFiltersPaginatesAndSortsUsersWithoutLeakingSecretsOrPrivateData() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult alpha = register("alpha-" + tag + "@example.test", "Nguyễn An " + tag);
        MvcResult beta = register("beta-" + tag + "@example.test", "Trần Bình " + tag);
        MvcResult literalPercent = register("gamma-" + tag + "@example.test", "Lê 100%_Match " + tag);
        Long betaId = userId(beta);

        // Tạo một sự kiện cá nhân tương lai cho user để chắc chắn API Admin không lộ lịch riêng tư
        java.time.Instant futureStart = java.time.Instant.now().plus(2, java.time.temporal.ChronoUnit.DAYS)
                .truncatedTo(java.time.temporal.ChronoUnit.MINUTES);
        mvc.perform(post("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(alpha))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Lịch riêng tư không được lộ " + tag,
                                "startTimeUtc", futureStart.toString(),
                                "endTimeUtc", futureStart.plus(1, java.time.temporal.ChronoUnit.HOURS).toString(),
                                "timezone", "Asia/Ho_Chi_Minh"
                        ))))
                .andExpect(status().isCreated());

        String adminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // Khóa beta để kiểm tra lọc status LOCKED / ACTIVE
        mvc.perform(patch("/api/v1/admin/users/{id}/status", betaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Vi phạm kiểm thử T83"))))
                .andExpect(status().isOk());

        // Phân trang + tìm kiếm theo tag chung (3 user) với size=2, sort theo fullName tăng dần
        MvcResult page0 = mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "0")
                        .param("size", "2")
                        .param("sort", "fullName,asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.page").value(0))
                .andExpect(jsonPath("$.data.size").value(2))
                .andExpect(jsonPath("$.data.totalItems").value(3))
                .andExpect(jsonPath("$.data.totalPages").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andReturn();

        String page0Raw = page0.getResponse().getContentAsString();
        assertNoSensitiveFields(page0Raw, tag);

        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("page", "1")
                        .param("size", "2")
                        .param("sort", "fullName,asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.items.length()").value(1));

        // Ký tự % và _ trong search phải được escape, chỉ khớp đúng user có "100%_"
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "100%_Match " + tag))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(userId(literalPercent)));

        // Lọc theo status=LOCKED kết hợp search
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", tag)
                        .param("status", "LOCKED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(betaId))
                .andExpect(jsonPath("$.data.items[0].lockReason").value("Vi phạm kiểm thử T83"));

        // Lọc theo role=ADMIN
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("role", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[?(@.email == '" + ADMIN_EMAIL + "')]").exists());

        // Chi tiết user + không lộ trường nhạy cảm + 404 khi không tồn tại
        MvcResult detail = mvc.perform(get("/api/v1/admin/users/{id}", betaId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(betaId))
                .andExpect(jsonPath("$.data.email").value("beta-" + tag + "@example.test"))
                .andExpect(jsonPath("$.data.status").value("LOCKED"))
                .andExpect(jsonPath("$.data.lockReason").value("Vi phạm kiểm thử T83"))
                .andReturn();
        assertNoSensitiveFields(detail.getResponse().getContentAsString(), tag);

        mvc.perform(get("/api/v1/admin/users/{id}", 9999999L)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // Tham số phân trang / sort không hợp lệ trả 400 VALIDATION_ERROR
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("size", "101"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("sort", "passwordHash,asc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void allowsLockingSecondAdminWhenAnotherActiveAdminRemainsThenProtectsTheLastOne() throws Exception {
        UserEntity secondAdmin = new UserEntity();
        secondAdmin.setEmail("admin2-" + UUID.randomUUID() + "@groupsync.test");
        secondAdmin.setPasswordHash(passwordEncoder.encode("SecondAdmin!2026"));
        secondAdmin.setFullName("Quản trị viên phụ");
        secondAdmin.setRole(Role.ADMIN);
        secondAdmin.setStatus(UserEntity.Status.ACTIVE);
        users.saveAndFlush(secondAdmin);

        String primaryAdminToken = accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
        Long primaryAdminId = users.findByEmail(ADMIN_EMAIL).orElseThrow().getId();

        // Khi còn 2 ADMIN hoạt động -> khóa ADMIN thứ hai hợp lệ (200)
        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Bàn giao quyền quản trị"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("LOCKED"));

        // Khi chỉ còn 1 ADMIN hoạt động cuối cùng (dù vẫn có 1 ADMIN khác đang LOCKED) -> không thể khóa (403)
        mvc.perform(patch("/api/v1/admin/users/{id}/status", primaryAdminId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa admin cuối"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        // Mở khóa lại ADMIN thứ hai -> hệ thống có lại 2 ADMIN hoạt động và có thể khóa USER bình thường
        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Khôi phục quyền quản trị"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACTIVE"));

        // Phiên cũ của secondAdmin phải bị thu hồi; đăng nhập mới hoạt động trở lại
        String secondAdminToken = accessToken(login(secondAdmin.getEmail(), "SecondAdmin!2026"));
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + secondAdminToken))
                .andExpect(status().isOk());

        // Từ khóa tìm kiếm vượt 255 ký tự trả 400 VALIDATION_ERROR
        mvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .param("search", "a".repeat(256)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Khóa lại secondAdmin để giữ sạch trạng thái 1 Admin hoạt động cho các ca khác
        mvc.perform(patch("/api/v1/admin/users/{id}/status", secondAdmin.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + primaryAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Thu hồi sau kiểm thử"))))
                .andExpect(status().isOk());
    }

    private void assertNoSensitiveFields(String rawJson, String tag) {
        assertThat(rawJson).doesNotContain("passwordHash", "refreshToken", "tokenHash", "Lịch riêng tư không được lộ " + tag);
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
