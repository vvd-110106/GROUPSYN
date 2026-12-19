package com.groupsync.modules.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
        "spring.datasource.url=jdbc:h2:mem:groupsync_auth_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.cors.allowed-origins=http://localhost:5173"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class AuthControllerTest {

    private static final String COOKIE = "refresh_token";
    private static final String PASSWORD = "password-" + UUID.randomUUID();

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
    void onlyAllowsCredentialedLoginFromConfiguredOrigin() throws Exception {
        mvc.perform(options("/api/v1/auth/login")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:5173"))
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS, "true"));
        mvc.perform(options("/api/v1/auth/login")
                        .header(HttpHeaders.ORIGIN, "https://untrusted.example")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST"))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN));
        mvc.perform(post("/api/v1/auth/login")
                        .header(HttpHeaders.ORIGIN, "https://untrusted.example")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", newEmail(), "password", PASSWORD))))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
    }

    @Test
    void registrationOpensAUserSessionAndStoresABcryptHash() throws Exception {
        String email = newEmail();
        MvcResult registration = register(email);
        String storedHash = users.findByEmail(email).orElseThrow().getPasswordHash();

        assertThat(storedHash.startsWith("$2") && passwordEncoder.matches(PASSWORD, storedHash)).isTrue();
        assertProfile(accessToken(registration), email);

        mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email, "password", PASSWORD, "fullName", "Kiểm thử"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));
    }

    @Test
    void loginChecksPasswordAndMeUsesTheAuthenticatedUser() throws Exception {
        String email = newEmail();
        register(email);

        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email, "password", PASSWORD + "-sai"
                        ))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"))
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));

        MvcResult login = mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andExpect(cookie().exists(COOKIE))
                .andReturn();
        assertProfile(accessToken(login), email);
        mvc.perform(get("/api/v1/users/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void updatesOnlyTheAuthenticatedProfileFields() throws Exception {
        String email = newEmail();
        String bearer = "Bearer " + accessToken(register(email));
        mvc.perform(put("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "fullName", "Tên hồ sơ mới", "timezone", "UTC", "themePreference", "DARK",
                                "email", newEmail(), "role", "ADMIN"
                        ))))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fullName").value("Tên hồ sơ mới"))
                .andExpect(jsonPath("$.data.timezone").value("UTC"))
                .andExpect(jsonPath("$.data.themePreference").value("DARK"))
                .andExpect(jsonPath("$.data.email").value(email))
                .andExpect(jsonPath("$.data.role").value("USER"));
    }

    @Test
    void changesPasswordOnlyAfterVerifyingTheCurrentPassword() throws Exception {
        String email = newEmail();
        String bearer = "Bearer " + accessToken(register(email));
        String newPassword = "new-" + UUID.randomUUID();

        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", PASSWORD + "-wrong", "newPassword", newPassword
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(put("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "currentPassword", PASSWORD, "newPassword", newPassword
                        ))))
                .andExpect(status().isOk());
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", PASSWORD))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", newPassword))))
                .andExpect(status().isOk());
    }

    @Test
    void rotatingAndLoggingOutRevokeOnlyTheOwnersRefreshToken() throws Exception {
        String emailA = newEmail();
        String emailB = newEmail();
        MvcResult a = register(emailA);
        MvcResult b = register(emailB);
        Cookie originalA = refreshCookie(a);
        Cookie originalB = refreshCookie(b);
        assertProfile(accessToken(a), emailA);
        assertProfile(accessToken(b), emailB);

        mvc.perform(post("/api/v1/auth/logout").cookie(originalA))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/logout")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(b))
                        .cookie(originalA))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        MvcResult refreshedA = mvc.perform(post("/api/v1/auth/refresh").cookie(originalA))
                .andExpect(status().isOk())
                .andExpect(cookie().httpOnly(COOKIE, true))
                .andReturn();
        Cookie rotatedA = refreshCookie(refreshedA);
        assertThat(originalA.getValue().equals(rotatedA.getValue())).isFalse();
        assertThat(accessToken(a).equals(accessToken(refreshedA))).isFalse();
        assertProfile(accessToken(refreshedA), emailA);
        assertRefreshRejected(originalA);

        mvc.perform(post("/api/v1/auth/logout")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(refreshedA))
                        .cookie(rotatedA))
                .andExpect(status().isOk())
                .andExpect(cookie().maxAge(COOKIE, 0));
        assertRefreshRejected(rotatedA);

        MvcResult refreshedB = mvc.perform(post("/api/v1/auth/refresh").cookie(originalB))
                .andExpect(status().isOk())
                .andReturn();
        assertProfile(accessToken(refreshedB), emailB);
    }

    @Test
    void concurrentRefreshRequestsCanConsumeTheCookieOnlyOnce() throws Exception {
        Cookie original = refreshCookie(register(newEmail()));
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Integer> refresh = () -> {
            ready.countDown();
            if (!start.await(5, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Hết thời gian chờ yêu cầu kiểm thử đồng thời");
            }
            return mvc.perform(post("/api/v1/auth/refresh").cookie(original))
                    .andReturn().getResponse().getStatus();
        };

        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(refresh);
            var second = executor.submit(refresh);
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            assertThat(List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 401);
        }
    }

    private MvcResult register(String email) throws Exception {
        return mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email, "password", PASSWORD, "fullName", "Kiểm thử", "role", "ADMIN"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.user.role").value("USER"))
                .andExpect(jsonPath("$.data.refreshToken").doesNotExist())
                .andExpect(cookie().httpOnly(COOKIE, true))
                .andExpect(cookie().secure(COOKIE, true))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("SameSite=Lax")))
                .andExpect(cookie().path(COOKIE, "/api/v1/auth"))
                .andReturn();
    }

    private void assertProfile(String bearer, String email) throws Exception {
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(email))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist());
    }

    private void assertRefreshRejected(Cookie token) throws Exception {
        mvc.perform(post("/api/v1/auth/refresh").cookie(token))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"))
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE));
    }

    private String accessToken(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/accessToken").asText();
    }

    private static Cookie refreshCookie(MvcResult result) {
        return result.getResponse().getCookie(COOKIE);
    }

    private static String newEmail() {
        return "t11-" + UUID.randomUUID() + "@example.test";
    }
}
