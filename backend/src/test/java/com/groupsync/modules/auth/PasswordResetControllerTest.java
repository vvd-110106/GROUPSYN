package com.groupsync.modules.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.config.AppProperties;
import com.groupsync.integration.email.EmailSender;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_reset_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
@Import(PasswordResetControllerTest.RedisTestConfig.class)
@ExtendWith(OutputCaptureExtension.class)
class PasswordResetControllerTest {

    private static final String OLD_PASSWORD = "old-" + UUID.randomUUID();
    private static final String NEW_PASSWORD = "new-" + UUID.randomUUID();
    private static final String FORGOT_PATH = "/api/v1/auth/forgot-password";
    private static final String VERIFY_PATH = "/api/v1/auth/verify-reset-code";
    private static final String RESET_PATH = "/api/v1/auth/reset-password";
    private static final String LOGIN_PATH = "/api/v1/auth/login";

    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4").withExposedPorts(6379);

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private PasswordResetCodes resetCodes;

    @Autowired
    private AuthRateLimits rateLimits;

    @Autowired
    private AppProperties appProperties;

    @MockitoBean
    private EmailSender emailSender;

    @Test
    void loginSharesAnEmailLimitAcrossAddressesAndReturnsRetryAfter(CapturedOutput output) throws Exception {
        String email = registerTestUser();
        String incorrectPassword = "wrong-" + UUID.randomUUID();
        for (int attempt = 1; attempt <= 5; attempt++) {
            String caseVariant = attempt % 2 == 0 ? email.toUpperCase(Locale.ROOT) : email;
            performPostFrom("192.0.2." + attempt, LOGIN_PATH,
                    Map.of("email", caseVariant, "password", incorrectPassword))
                    .andExpect(status().isUnauthorized());
        }

        String wait = performPostFrom("192.0.2.6", LOGIN_PATH, Map.of("email", email, "password", OLD_PASSWORD))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"))
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE))
                .andReturn().getResponse().getHeader(HttpHeaders.RETRY_AFTER);
        assertThat(Integer.parseInt(wait)).isBetween(1, 60);

        String otherEmail = registerTestUser();
        performPostFrom("192.0.2.6", LOGIN_PATH, Map.of("email", otherEmail, "password", OLD_PASSWORD))
                .andExpect(status().isOk());
        assertThat(output.getAll()).doesNotContain(incorrectPassword, OLD_PASSWORD,
                appProperties.security().jwt().secret());
    }

    @Test
    void loginLimitsOneAddressAcrossDifferentEmails() throws Exception {
        String address = "192.0.2.100";
        for (int attempt = 0; attempt < 60; attempt++) {
            assertThat(rateLimits.acquireLogin(address, newEmail())).isZero();
        }
        String email = registerTestUser();
        performPostFrom(address, LOGIN_PATH, Map.of("email", email, "password", OLD_PASSWORD))
                .andExpect(status().isTooManyRequests());
        login(email, OLD_PASSWORD).andExpect(status().isOk());
    }

    @Test
    void forgotPasswordReturnsTheSamePublicReplyForRegisteredAndUnknownEmails() throws Exception {
        String email = registerTestUser();
        JsonNode registered = responseBody(performPost(FORGOT_PATH, Map.of("email", email))
                .andExpect(status().isOk()));
        JsonNode unknown = responseBody(performPost(FORGOT_PATH, Map.of("email", newEmail()))
                .andExpect(status().isOk()));

        assertThat(registered.path("success").asBoolean()).isTrue();
        assertThat(registered.path("message").asText()).isEqualTo(unknown.path("message").asText());
        assertThat(registered.path("data")).isEqualTo(unknown.path("data"));
        assertThat(readCodeFromEmail(email, 1).matches("[0-9]{6}")).isTrue();
    }

    @Test
    void resetChangesPasswordAndRejectsReplay(CapturedOutput output) throws Exception {
        String email = registerTestUser();
        String token = requestReset(email);
        allowResend(email);
        performPost(FORGOT_PATH, Map.of("email", email)).andExpect(status().isOk());
        String secondToken = verifyCode(email, readCodeFromEmail(email, 2));
        var session = login(email, OLD_PASSWORD).andExpect(status().isOk()).andReturn();
        String accessToken = json.readTree(session.getResponse().getContentAsByteArray()).path("data").path("accessToken").asText();
        Cookie refreshToken = session.getResponse().getCookie("refresh_token");
        allowResend(email);
        performPost(FORGOT_PATH, Map.of("email", email)).andExpect(status().isOk());
        String outstandingCode = readCodeFromEmail(email, 3);

        performPost(RESET_PATH, Map.of("token", token, "newPassword", NEW_PASSWORD))
                .andExpect(status().isOk());
        verify(emailSender, timeout(5000)).sendPasswordChangedEmail(email);
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/refresh").cookie(refreshToken)).andExpect(status().isUnauthorized());
        performPost(VERIFY_PATH, Map.of("email", email, "code", outstandingCode))
                .andExpect(status().isUnauthorized());
        performPost(RESET_PATH, Map.of("token", secondToken, "newPassword", OLD_PASSWORD))
                .andExpect(status().isUnauthorized());
        login(email, NEW_PASSWORD).andExpect(status().isOk());
        login(email, OLD_PASSWORD).andExpect(status().isUnauthorized());

        performPost(RESET_PATH, Map.of("token", token, "newPassword", OLD_PASSWORD))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
        login(email, NEW_PASSWORD).andExpect(status().isOk());
        assertThat(output.getAll()).doesNotContain(token, secondToken, accessToken, refreshToken.getValue(),
                NEW_PASSWORD, appProperties.security().jwt().secret());
    }

    @Test
    void expiredTokenLeavesPasswordUnchanged() throws Exception {
        String email = registerTestUser();
        String token = requestReset(email);
        int updated = jdbc.update(
                "update password_reset_tokens set expires_at = ? where user_id = (select id from users where email = ?)",
                Timestamp.from(Instant.now().minusSeconds(60)), email
        );
        assertThat(updated).isEqualTo(1);

        performPost(RESET_PATH, Map.of("token", token, "newPassword", NEW_PASSWORD))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("TOKEN_EXPIRED"));
        login(email, OLD_PASSWORD).andExpect(status().isOk());
        login(email, NEW_PASSWORD).andExpect(status().isUnauthorized());
    }

    @Test
    void concurrentRequestsCanUseTheResetTokenOnlyOnce() throws Exception {
        String email = registerTestUser();
        String token = requestReset(email);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Integer> reset = () -> {
            ready.countDown();
            if (!start.await(5, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Hết thời gian chờ yêu cầu kiểm thử đồng thời");
            }
            return performPost(RESET_PATH, Map.of("token", token, "newPassword", NEW_PASSWORD))
                    .andReturn().getResponse().getStatus();
        };

        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(reset);
            var second = executor.submit(reset);
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            assertThat(List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 401);
        }
    }

    @Test
    void concurrentVerificationsCanConsumeTheOtpOnlyOnce() throws Exception {
        String email = registerTestUser();
        performPost(FORGOT_PATH, Map.of("email", email)).andExpect(status().isOk());
        String code = readCodeFromEmail(email, 1);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Integer> verifyOtp = () -> {
            assertThat(start.await(5, TimeUnit.SECONDS)).isTrue();
            return performPost(VERIFY_PATH, Map.of("email", email, "code", code))
                    .andReturn().getResponse().getStatus();
        };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(verifyOtp);
            var second = executor.submit(verifyOtp);
            start.countDown();
            assertThat(List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 401);
        }
    }

    @Test
    void rejectsEarlyResendAndOldCodesAndCapsHourlySends() throws Exception {
        String email = registerTestUser();
        Map<String, String> body = Map.of("email", email);
        performPost(FORGOT_PATH, body).andExpect(status().isOk());
        String oldCode = readCodeFromEmail(email, 1);
        performPost(FORGOT_PATH, body).andExpect(status().isTooManyRequests())
                .andExpect(result -> assertThat(Long.parseLong(result.getResponse().getHeader("Retry-After"))).isBetween(1L, 60L));
        for (int sent = 2; sent <= 5; sent++) {
            allowResend(email);
            performPost(FORGOT_PATH, body).andExpect(status().isOk());
            if (sent == 2) {
                assertThat(readCodeFromEmail(email, sent).equals(oldCode)).isFalse();
                performPost(VERIFY_PATH, Map.of("email", email, "code", oldCode))
                        .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.message")
                                .value("Mã xác minh không đúng. Vui lòng nhập lại."));
            }
        }
        allowResend(email);
        performPost(FORGOT_PATH, body).andExpect(status().isTooManyRequests())
                .andExpect(result -> assertThat(Long.parseLong(result.getResponse().getHeader("Retry-After"))).isGreaterThan(60L));
    }

    @Test
    void expiresCodesAndInvalidatesAfterFiveWrongAttempts() throws Exception {
        String email = registerTestUser();
        Map<String, String> body = Map.of("email", email);
        performPost(FORGOT_PATH, body).andExpect(status().isOk());
        String first = readCodeFromEmail(email, 1);
        assertThat(redis.getExpire(resetCodes.key(email))).isBetween(585L, 600L);
        redis.expire(resetCodes.key(email), Duration.ZERO);
        performPost(VERIFY_PATH, Map.of("email", email, "code", first))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.code").value("TOKEN_EXPIRED"));
        allowResend(email);
        performPost(FORGOT_PATH, body).andExpect(status().isOk());
        String current = readCodeFromEmail(email, 2);
        String wrong = current.equals("012345") ? "543210" : "012345";
        for (int attempt = 1; attempt < 5; attempt++) {
            performPost(VERIFY_PATH, Map.of("email", email, "code", wrong))
                    .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.message")
                            .value("Mã xác minh không đúng. Vui lòng nhập lại."));
        }
        performPost(VERIFY_PATH, Map.of("email", email, "code", wrong))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.message")
                        .value("Bạn đã nhập sai 5 lần. Vui lòng yêu cầu mã mới."));
        performPost(VERIFY_PATH, Map.of("email", email, "code", current))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.code").value("TOKEN_EXPIRED"));
        performPost(RESET_PATH, Map.of("token", current, "newPassword", NEW_PASSWORD))
                .andExpect(status().isUnauthorized());
        login(email, OLD_PASSWORD).andExpect(status().isOk());
    }

    @Test
    void limitsSendingAndVerificationByAddressWithoutBlockingLogin() throws Exception {
        String email = registerTestUser();
        for (int attempt = 0; attempt < 30; attempt++) {
            performPostFrom("203.0.113.42", FORGOT_PATH, Map.of("email", newEmail())).andExpect(status().isOk());
            performPostFrom("203.0.113.42", VERIFY_PATH, Map.of("email", newEmail(), "code", "012345"))
                    .andExpect(status().isUnauthorized());
        }
        performPostFrom("203.0.113.42", FORGOT_PATH, Map.of("email", email)).andExpect(status().isTooManyRequests());
        performPostFrom("203.0.113.42", VERIFY_PATH, Map.of("email", email, "code", "012345"))
                .andExpect(status().isTooManyRequests());
        performPostFrom("203.0.113.42", "/api/v1/auth/login", Map.of("email", email, "password", OLD_PASSWORD))
                .andExpect(status().isOk());
    }

    private String registerTestUser() throws Exception {
        String email = newEmail();
        performPost("/api/v1/auth/register", Map.of("email", email, "password", OLD_PASSWORD, "fullName", "Kiểm thử"))
                .andExpect(status().isCreated());
        return email;
    }

    private String requestReset(String email) throws Exception {
        performPost(FORGOT_PATH, Map.of("email", email)).andExpect(status().isOk());
        return verifyCode(email, readCodeFromEmail(email, 1));
    }

    private String verifyCode(String email, String code) throws Exception {
        return responseBody(performPost(VERIFY_PATH, Map.of("email", email, "code", code)).andExpect(status().isOk()))
                .path("data").path("token").asText();
    }

    private String readCodeFromEmail(String email, int count) {
        ArgumentCaptor<String> codes = ArgumentCaptor.forClass(String.class);
        verify(emailSender, timeout(5000).times(count)).sendPasswordResetEmail(eq(email), codes.capture());
        return codes.getAllValues().get(count - 1);
    }

    private void allowResend(String email) {
        redis.delete(resetCodes.key(email) + ":sent");
    }

    private ResultActions login(String email, String password) throws Exception {
        return performPost("/api/v1/auth/login", Map.of("email", email, "password", password));
    }

    private ResultActions performPost(String path, Map<String, String> body) throws Exception {
        return performPostFrom("127.0.0.1", path, body);
    }

    private ResultActions performPostFrom(String address, String path, Map<String, String> body) throws Exception {
        return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body))
                .with(request -> { request.setRemoteAddr(address); return request; }));
    }

    private JsonNode responseBody(ResultActions response) throws Exception {
        return json.readTree(response.andReturn().getResponse().getContentAsByteArray());
    }

    private static String newEmail() {
        return "t67-" + UUID.randomUUID() + "@example.test";
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class RedisTestConfig {
        @Bean
        LettuceConnectionFactory resetTestRedisFactory() {
            return new LettuceConnectionFactory(REDIS.getHost(), REDIS.getMappedPort(6379));
        }

        @Bean
        StringRedisTemplate resetTestRedisTemplate(LettuceConnectionFactory factory) {
            return new StringRedisTemplate(factory);
        }
    }
}
