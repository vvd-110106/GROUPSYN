package com.groupsync.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.integration.ai.GeminiAiClient;
import com.groupsync.integration.email.SmtpEmailSender;
import com.groupsync.integration.places.OsmPlacesClient;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.recommendation.PlaceDiscovery;
import com.groupsync.modules.recommendation.RecommendationService;
import com.groupsync.modules.user.repository.UserRepository;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.data.domain.Sort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
        "app.ai.mode=gemini",
        "app.ai.gemini-api-key=AQ.simulated-key-must-never-call-http",
        "app.ai.gemini-model=fixture-model",
        "app.places.mode=osm",
        "spring.datasource.url=jdbc:h2:mem:zero_cost_guard_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ZeroCostProviderGuardTest {

    private static final AtomicInteger GEMINI_HTTP_CALLS = new AtomicInteger();
    private static final AtomicInteger OVERPASS_HTTP_CALLS = new AtomicInteger();
    private static final HttpServer LOOPBACK_SERVER = startLoopbackServer();

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private Environment environment;
    @Autowired private AppProperties properties;
    @Autowired private GeminiAiClient geminiClient;
    @Autowired private AiUsageLogRepository aiUsageLogs;
    @Autowired private UserRepository users;
    @Autowired private PlaceDiscovery placeDiscovery;
    @MockitoBean private AuthRateLimits rateLimits;
    @MockitoBean private AiQuota aiQuota;

    @DynamicPropertySource
    static void loopbackEndpoints(DynamicPropertyRegistry registry) {
        String base = "http://127.0.0.1:" + LOOPBACK_SERVER.getAddress().getPort();
        registry.add("app.ai.gemini-base-url", () -> base);
        registry.add("app.places.overpass-url", () -> base + "/api/interpreter");
    }

    @BeforeEach
    void resetCounters() {
        GEMINI_HTTP_CALLS.set(0);
        OVERPASS_HTTP_CALLS.set(0);
    }

    @AfterAll
    static void stopServer() {
        LOOPBACK_SERVER.stop(0);
    }

    @Test
    void testProfileDoesNotInheritExternalCredentialsOrEnableExternalCalls() {
        assertThat(environment.getProperty("app.ai.allow-external-calls", Boolean.class)).isFalse();
        assertThat(environment.getProperty("app.places.allow-external-calls", Boolean.class)).isFalse();
        assertThat(environment.getProperty("app.mail.allow-external-smtp", Boolean.class)).isFalse();
        assertThat(environment.getProperty("app.mail.approved-external-hosts", "")).isEmpty();
        assertThat(environment.getProperty("spring.mail.host")).isEqualTo("localhost");
        assertThat(environment.getProperty("app.admin.email")).isEmpty();
        assertThat(environment.getProperty("app.admin.password")).isEmpty();
    }

    @Test
    void blocksGeminiAndOverpassHttpEvenWithSimulatedApiKeyWhileKeepingIndependentFeaturesWorking() throws Exception {
        String token = registerUser();

        // Discover: cả Gemini (có API key mô phỏng) lẫn Overpass đều bị chặn, trả danh mục mẫu & lý do dự phòng rõ nhãn.
        mvc.perform(post("/api/v1/recommendations/search")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":100000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].dataSource").value("Danh mục mẫu GROUPSYNC"))
                .andExpect(jsonPath("$.data[0].aiSource").value("FALLBACK"))
                .andExpect(jsonPath("$.data[0].aiStatus").value("AI_UNAVAILABLE"));

        // Sinh lịch trình: vẫn không gọi HTTP tới Gemini khi cờ cho phép chưa bật.
        mvc.perform(post("/api/v1/itineraries/generate")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Kế hoạch kiểm tra bảo vệ 0 VND","destination":"Hà Nội",
                                 "planDate":"2027-02-20","windowStart":"09:00","windowEnd":"11:00"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.status").value("DRAFT"));

        assertThat(GEMINI_HTTP_CALLS.get()).isZero();
        assertThat(OVERPASS_HTTP_CALLS.get()).isZero();
        verifyNoInteractions(aiQuota);

        var latestLog = aiUsageLogs.findAll(Sort.by(Sort.Direction.DESC, "id")).getFirst();
        assertThat(latestLog.getProvider()).isEqualTo(AiUsageLogEntity.Provider.FALLBACK);
        assertThat(latestLog.getErrorCode()).isEqualTo("AI_EXTERNAL_BLOCKED");

        // Các chức năng độc lập (lịch cá nhân, sức khỏe hệ thống) vẫn hoạt động bình thường.
        mvc.perform(get("/api/v1/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .param("from", "2027-02-01T00:00:00Z")
                        .param("to", "2027-02-28T23:59:59Z"))
                .andExpect(status().isOk());
    }

    @Test
    void blocksGeminiWithoutFallbackInStrictDeploymentModeEvenWhenRedisIsMissing() throws Exception {
        registerUser();
        Long userId = users.findAll().getFirst().getId();
        var missingRedisQuota = new AiQuota(new StaticListableBeanFactory().getBeanProvider(StringRedisTemplate.class), 5, 40, 5);
        var strictService = new RecommendationService(
                properties,
                "fixture-model",
                geminiClient,
                Optional.empty(),
                missingRedisQuota,
                aiUsageLogs,
                users,
                placeDiscovery
        );

        assertThatThrownBy(() -> strictService.search(userId, new RecommendationService.Search("Cà phê", null, null)))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));

        assertThat(GEMINI_HTTP_CALLS.get()).isZero();
        assertThat(OVERPASS_HTTP_CALLS.get()).isZero();
        var latestLog = aiUsageLogs.findAll(Sort.by(Sort.Direction.DESC, "id")).getFirst();
        assertThat(latestLog.getErrorCode()).isEqualTo("AI_EXTERNAL_BLOCKED");

        // Chế độ osm-live (staging/prod) bị chặn phải báo 503, không trả danh mục mẫu và không gọi HTTP.
        var osmAdapter = new OsmPlacesClient(
                json,
                URI.create("http://127.0.0.1:" + LOOPBACK_SERVER.getAddress().getPort() + "/api/interpreter"),
                3000
        );
        var strictPlaces = new PlaceDiscovery(
                osmAdapter,
                new StaticListableBeanFactory().getBeanProvider(StringRedisTemplate.class),
                json,
                "osm-live",
                false
        );
        assertThatThrownBy(strictPlaces::itineraryPlaces)
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        assertThat(OVERPASS_HTTP_CALLS.get()).isZero();
    }

    @Test
    void blocksDirectOsmPlacesClientAndGeminiClientCallsWhenExternalCallsAreDisabled() {
        URI loopbackOverpass = URI.create("http://127.0.0.1:" + LOOPBACK_SERVER.getAddress().getPort() + "/api/interpreter");
        var directOsm = new OsmPlacesClient(json, loopbackOverpass, 3000);
        assertThatThrownBy(() -> directOsm.search("Cà phê"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        assertThat(OVERPASS_HTTP_CALLS.get()).isZero();

        var externalOverpass = new OsmPlacesClient(json, URI.create("https://overpass-api.de/api/interpreter"), 3000);
        assertThatThrownBy(() -> externalOverpass.search("Cà phê"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        assertThat(OVERPASS_HTTP_CALLS.get()).isZero();

        var allowedLocalOsm = new OsmPlacesClient(json, loopbackOverpass, 3000, true);
        assertThat(allowedLocalOsm.search("Cà phê")).isEmpty();
        assertThat(OVERPASS_HTTP_CALLS.get()).isEqualTo(1);

        assertThatThrownBy(() -> geminiClient.generateRecommendations(
                new com.groupsync.integration.ai.AiClient.Prompt("recommendations-v1", "Cà phê", java.util.List.of())))
                .isInstanceOf(com.groupsync.integration.ai.AiFailure.class)
                .satisfies(ex -> assertThat(((com.groupsync.integration.ai.AiFailure) ex).logCode()).isEqualTo("AI_EXTERNAL_BLOCKED"));
        assertThat(GEMINI_HTTP_CALLS.get()).isZero();
    }

    @Test
    void rejectsUnverifiedPlacesHostAndBlocksExternalSmtpByDefaultWhileAllowingLocalMailpit() {
        assertThatThrownBy(() -> new OsmPlacesClient(json, URI.create("https://paid-maps.example.test/api"), 3000))
                .isInstanceOf(IllegalArgumentException.class);

        JavaMailSender externalMail = mock(JavaMailSender.class);
        MailProperties externalSmtp = new MailProperties();
        externalSmtp.setHost("smtp.gmail.com");
        externalSmtp.setPort(587);
        externalSmtp.setUsername("sender@gmail.com");
        externalSmtp.setPassword("unused-app-password");
        externalSmtp.getProperties().put("mail.smtp.auth", "true");
        externalSmtp.getProperties().put("mail.smtp.starttls.enable", "true");
        externalSmtp.getProperties().put("mail.smtp.starttls.required", "true");

        SmtpEmailSender blockedSender = new SmtpEmailSender(externalMail, externalSmtp, "sender@gmail.com");
        assertThatThrownBy(() -> blockedSender.sendPasswordResetEmail("user@example.test", "123456"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        verifyNoInteractions(externalMail);

        JavaMailSender localMail = mock(JavaMailSender.class);
        MailProperties localSmtp = new MailProperties();
        localSmtp.setHost("localhost");
        localSmtp.setPort(1025);
        SmtpEmailSender mailpitSender = new SmtpEmailSender(localMail, localSmtp, "no-reply@groupsync.local");
        mailpitSender.sendPasswordResetEmail("user@example.test", "654321");
        verify(localMail).send(org.mockito.ArgumentMatchers.any(SimpleMailMessage.class));
    }

    private String registerUser() throws Exception {
        byte[] body = mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", "zero-cost-" + UUID.randomUUID() + "@example.test",
                                "password", "ZeroCost!Pass2026",
                                "fullName", "Kiểm thử ngân sách 0 VNĐ"
                        ))))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsByteArray();
        return json.readTree(body).at("/data/accessToken").asText();
    }

    private static HttpServer startLoopbackServer() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/v1beta/", exchange -> {
                try (exchange) {
                    GEMINI_HTTP_CALLS.incrementAndGet();
                    byte[] body = "{\"error\":\"should-not-be-called\"}".getBytes(StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(500, body.length);
                    exchange.getResponseBody().write(body);
                }
            });
            server.createContext("/api/interpreter", exchange -> {
                try (exchange) {
                    OVERPASS_HTTP_CALLS.incrementAndGet();
                    byte[] body = "{\"elements\":[]}".getBytes(StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(200, body.length);
                    exchange.getResponseBody().write(body);
                }
            });
            server.start();
            return server;
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
