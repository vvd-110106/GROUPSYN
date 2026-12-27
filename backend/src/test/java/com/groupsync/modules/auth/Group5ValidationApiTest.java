package com.groupsync.modules.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.user.repository.UserRepository;
import java.nio.charset.StandardCharsets;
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
        "spring.datasource.url=jdbc:h2:mem:groupsync_val_group5_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class Group5ValidationApiTest {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private UserRepository users;
    @Autowired private PasswordEncoder passwordEncoder;
    @MockitoBean private AuthRateLimits rateLimits;

    @Test
    void val015EnforcesEmailNormalizationFullNameBoundsAndVietnameseMessages() throws Exception {
        String rawEmail = "  VAL015-" + UUID.randomUUID() + "@Example.Test  ";
        String normalizedEmail = rawEmail.strip().toLowerCase();
        String password = "Pass-" + UUID.randomUUID();

        // 1. Họ tên 1 ký tự hoặc chỉ khoảng trắng -> 400 VALIDATION_ERROR với thông báo tiếng Việt (không tiếng Anh)
        for (String badName : new String[]{"", "   ", "A", "  A  ", "x".repeat(121)}) {
            MvcResult res = mvc.perform(post("/api/v1/auth/register")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "email", "badname-" + UUID.randomUUID() + "@example.test",
                                    "password", password,
                                    "fullName", badName
                            ))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andReturn();
            String body = res.getResponse().getContentAsString(StandardCharsets.UTF_8);
            assertThat(body).doesNotContain("must not be blank", "size must be between", "must be a well-formed");
        }

        // 2. Email sai định dạng, có khoảng trắng ở giữa, quá 255 ký tự hoặc JSON sai kiểu -> 400 tiếng Việt
        for (String badJson : new String[]{
                "{\"email\":\"\",\"password\":\"password123\",\"fullName\":\"An\"}",
                "{\"email\":\"   \",\"password\":\"password123\",\"fullName\":\"An\"}",
                "{\"email\":\"user name@example.test\",\"password\":\"password123\",\"fullName\":\"An\"}",
                "{\"email\":\"khong-phai-email\",\"password\":\"password123\",\"fullName\":\"An\"}",
                "{\"email\":12345,\"password\":\"password123\",\"fullName\":\"An\"}",
                "{\"email\":\"ok@example.test\",\"password\":12345678,\"fullName\":\"An\"}",
                "{\"email\":\"ok@example.test\",\"password\":\"password123\",\"fullName\":true}"
        }) {
            MvcResult res = mvc.perform(post("/api/v1/auth/register")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badJson))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andReturn();
            String body = res.getResponse().getContentAsString(StandardCharsets.UTF_8);
            assertThat(body).doesNotContain("must not be blank", "must be a well-formed", "size must be between");
        }

        // 3. Đăng ký với email có khoảng trắng đầu/cuối + chữ hoa + họ tên đúng biên 2 ký tự tiếng Việt -> 201
        MvcResult registered = mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", rawEmail,
                                "password", password,
                                "fullName", "  An  "
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.user.email").value(normalizedEmail))
                .andExpect(jsonPath("$.data.user.fullName").value("An"))
                .andReturn();
        String bearer = "Bearer " + json.readTree(registered.getResponse().getContentAsByteArray()).at("/data/accessToken").asText();

        // 4. Đăng nhập với email có khoảng trắng đầu/cuối và chữ hoa khác nhau -> 200 (không trim mật khẩu)
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", "  " + normalizedEmail.toUpperCase() + "  ",
                                "password", password
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.email").value(normalizedEmail));

        // Mật khẩu có khoảng trắng thêm ở đầu/cuối không bị trim âm thầm -> 401
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", normalizedEmail,
                                "password", " " + password + " "
                        ))))
                .andExpect(status().isUnauthorized());

        // 5. PUT /users/me: từ chối họ tên 1 ký tự, chỉ khoảng trắng, >120 ký tự; chấp nhận đúng 2 ký tự & đúng 120 ký tự
        for (String invalidProfileName : new String[]{"", "   ", "B", " B ", "a".repeat(121)}) {
            MvcResult res = mvc.perform(put("/api/v1/users/me")
                            .header(HttpHeaders.AUTHORIZATION, bearer)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "fullName", invalidProfileName,
                                    "timezone", "Asia/Ho_Chi_Minh"
                            ))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andReturn();
            assertThat(res.getResponse().getContentAsString(StandardCharsets.UTF_8))
                    .doesNotContain("must not be blank", "size must be between");
        }

        mvc.perform(put("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "fullName", "  Lê  ",
                                "timezone", "Asia/Ho_Chi_Minh"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fullName").value("Lê"));

        String maxName = "Nguyễn " + "a".repeat(113);
        assertThat(maxName).hasSize(120);
        mvc.perform(put("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "fullName", maxName,
                                "timezone", "UTC"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fullName").value(maxName));
    }

    @Test
    void val016RejectsSameNewPasswordAndUpdatesHashOnlyWhenValid() throws Exception {
        String email = "val016-" + UUID.randomUUID() + "@example.test";
        String initialPassword = "Old-" + UUID.randomUUID();
        String newPassword = "New-" + UUID.randomUUID();

        MvcResult reg = mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", initialPassword,
                                "fullName", "Người dùng đổi mật khẩu"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        String bearer = "Bearer " + json.readTree(reg.getResponse().getContentAsByteArray()).at("/data/accessToken").asText();
        String initialHash = users.findByEmail(email).orElseThrow().getPasswordHash();

        // 1. Chưa xác thực -> 401
        mvc.perform(put("/api/v1/users/me/password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", newPassword
                        ))))
                .andExpect(status().isUnauthorized());

        // 2. Sai mật khẩu hiện tại -> 400 VALIDATION_ERROR, hash DB không đổi
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword + "-sai",
                                "newPassword", newPassword
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        assertThat(users.findByEmail(email).orElseThrow().getPasswordHash()).isEqualTo(initialHash);

        // 3. Mật khẩu mới trùng mật khẩu hiện tại -> 400 VALIDATION_ERROR trên field newPassword, hash DB không đổi
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", initialPassword
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.fieldErrors[0].field").value("newPassword"))
                .andExpect(jsonPath("$.error.message").value("Mật khẩu mới phải khác mật khẩu hiện tại."));
        assertThat(users.findByEmail(email).orElseThrow().getPasswordHash()).isEqualTo(initialHash);

        // 4. Mật khẩu mới: phân biệt độ dài ký tự (>= 8) với giới hạn 72 byte UTF-8 (BCrypt)
        // 7 ký tự tiếng Việt có dấu = 21 byte UTF-8 nhưng < 8 ký tự -> bị từ chối
        String sevenVietnameseChars = "ệ".repeat(7);
        assertThat(sevenVietnameseChars).hasSize(7);
        assertThat(sevenVietnameseChars.getBytes(StandardCharsets.UTF_8)).hasSize(21);
        MvcResult shortRes = mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", sevenVietnameseChars
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andReturn();
        assertThat(shortRes.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .doesNotContain("size must be between", "must not be blank");

        // Toàn khoảng trắng (8 dấu cách) -> bị từ chối bởi @NotBlank tiếng Việt
        MvcResult blankPwRes = mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", "        "
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andReturn();
        assertThat(blankPwRes.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .doesNotContain("must not be blank");

        // 73 byte UTF-8 (24 ký tự 'ệ' = 72 byte + 'a' = 73 byte, chỉ 25 ký tự) -> bị chặn bởi giới hạn 72 byte BCrypt
        String seventyThreeUtf8Bytes = "ệ".repeat(24) + "a";
        assertThat(seventyThreeUtf8Bytes).hasSize(25);
        assertThat(seventyThreeUtf8Bytes.getBytes(StandardCharsets.UTF_8)).hasSize(73);
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", seventyThreeUtf8Bytes
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.error.fieldErrors[0].field").value("newPassword"));

        // Đúng biên 71 byte UTF-8 (23 ký tự 'ệ' = 69 byte + "ab" = 71 byte) -> hợp lệ (200)
        String seventyOneUtf8Bytes = "ệ".repeat(23) + "ab";
        assertThat(seventyOneUtf8Bytes.getBytes(StandardCharsets.UTF_8)).hasSize(71);
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", initialPassword,
                                "newPassword", seventyOneUtf8Bytes
                        ))))
                .andExpect(status().isOk());

        // Đúng biên 72 byte UTF-8 (24 ký tự 'ệ' = 72 byte) -> hợp lệ (200)
        String seventyTwoUtf8Bytes = "ệ".repeat(24);
        assertThat(seventyTwoUtf8Bytes.getBytes(StandardCharsets.UTF_8)).hasSize(72);
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", seventyOneUtf8Bytes,
                                "newPassword", seventyTwoUtf8Bytes
                        ))))
                .andExpect(status().isOk());

        // Đúng biên 8 ký tự tiếng Việt có dấu ("mật khẩu" = 8 ký tự, 10 byte UTF-8) -> hợp lệ (200)
        String eightVietnameseChars = "mật khẩu";
        assertThat(eightVietnameseChars).hasSize(8);
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", seventyTwoUtf8Bytes,
                                "newPassword", eightVietnameseChars
                        ))))
                .andExpect(status().isOk());

        // 5. Đổi mật khẩu sang newPassword (có khoảng trắng có chủ ý đầu/cuối không bị trim) -> 200
        String spacedNewPassword = "  " + newPassword + "  ";
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", eightVietnameseChars,
                                "newPassword", spacedNewPassword
                        ))))
                .andExpect(status().isOk());

        String updatedHash = users.findByEmail(email).orElseThrow().getPasswordHash();
        assertThat(updatedHash).isNotEqualTo(initialHash);
        assertThat(passwordEncoder.matches(spacedNewPassword, updatedHash)).isTrue();
        assertThat(passwordEncoder.matches(newPassword, updatedHash)).isFalse();
        assertThat(passwordEncoder.matches(initialPassword, updatedHash)).isFalse();

        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", initialPassword))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", newPassword))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", spacedNewPassword))))
                .andExpect(status().isOk());

        // 6. Xác minh các DTO Auth còn lại (forgot-password, verify-reset-code, reset-password) trả lỗi tiếng Việt, không lộ tiếng Anh
        for (String[] req : new String[][]{
                {"/api/v1/auth/forgot-password", "{\"email\":\"khong-hop-le\"}"},
                {"/api/v1/auth/verify-reset-code", "{\"email\":\"ok@example.test\",\"code\":\"abc\"}"},
                {"/api/v1/auth/reset-password", "{\"token\":\"\",\"newPassword\":\"123\"}"}
        }) {
            MvcResult res = mvc.perform(post(req[0])
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(req[1]))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andReturn();
            assertThat(res.getResponse().getContentAsString(StandardCharsets.UTF_8))
                    .doesNotContain("must not be blank", "must be a well-formed", "size must be between", "must match");
        }
    }

    @Test
    void val033VerifiesConflictValidationAndEventsDateRangeBoundaries() throws Exception {
        String email = "val033-" + UUID.randomUUID() + "@example.test";
        MvcResult reg = mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", "Val033Pass!2026",
                                "fullName", "Kiểm thử lịch"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode regBody = json.readTree(reg.getResponse().getContentAsByteArray());
        String bearer = "Bearer " + regBody.at("/data/accessToken").asText();

        // 1. POST /events/check-conflicts thiếu startTimeUtc hoặc endTimeUtc -> 400 nhờ @Valid + @NotNull
        mvc.perform(post("/api/v1/events/check-conflicts")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // end <= start -> 400
        mvc.perform(post("/api/v1/events/check-conflicts")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2027-01-10T10:00:00Z\",\"endTimeUtc\":\"2027-01-10T10:00:00Z\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // 2. GET /events: kiểm tra chính xác biên MAX_LIST_RANGE = 1830 ngày (366 * 5 ngày UTC)
        // 2020-01-01T00:00:00Z + 1830 ngày = 2025-01-04T00:00:00Z
        // Biên - 1ms (1830 ngày - 1ms) -> 200 OK
        mvc.perform(get("/api/v1/events?from=2020-01-01T00:00:00Z&to=2025-01-03T23:59:59.999Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
        // Đúng biên (1830 ngày) -> 200 OK
        mvc.perform(get("/api/v1/events?from=2020-01-01T00:00:00Z&to=2025-01-04T00:00:00Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
        // Biên + 1ms (1830 ngày + 1ms) -> 400 VALIDATION_ERROR
        mvc.perform(get("/api/v1/events?from=2020-01-01T00:00:00Z&to=2025-01-04T00:00:00.001Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        // Biên + 1 giây -> 400 VALIDATION_ERROR
        mvc.perform(get("/api/v1/events?from=2020-01-01T00:00:00Z&to=2025-01-04T00:00:01Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/events?from=2026-05-01T00:00:00Z&to=2026-05-01T00:00:00Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/events?from=2026-05-10T00:00:00Z&to=2026-05-01T00:00:00Z")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get("/api/v1/events?from=not-a-date")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }
}
