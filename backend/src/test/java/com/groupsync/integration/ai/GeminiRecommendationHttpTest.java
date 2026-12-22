package com.groupsync.integration.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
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
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties = {
        "app.ai.mode=gemini", "app.ai.allow-external-calls=true",
        "app.ai.gemini-api-key=" + GeminiRecommendationHttpTest.FIXTURE_KEY,
        "app.ai.gemini-model=fixture-model",
        "app.ai.timeout-ms=1200",
        "spring.datasource.url=jdbc:h2:mem:recommendation_http;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(OutputCaptureExtension.class)
class GeminiRecommendationHttpTest {
    static final String FIXTURE_KEY = "AQ.example-test";
    private static final ObjectMapper FIXTURE_JSON = new ObjectMapper();
    private static final AtomicReference<Reply> RESPONSE = new AtomicReference<>();
    private static final AtomicReference<Call> REQUEST = new AtomicReference<>();
    private static final AtomicInteger CALLS = new AtomicInteger();
    private static final HttpServer PROVIDER = startProvider();
    private static final String VALID = "{\"recommendations\":[{\"id\":\"place_1\",\"reason\":\"Lý do thử nghiệm từ Gemini\"}]}";
    private static final String VALID_ITINERARY = """
            {"items":[{"title":"Dạo phố","start":"14:00","end":"15:00"},
                      {"title":"Nghỉ chân","start":"15:00","end":"16:00"}]}
            """;
    private static final String INPUT = """
            {"interest":"Cà phê","maxDistanceKm":2.5,"maxBudgetVnd":70000,"email":"private@example.test","calendarTitle":"Sự kiện riêng tư"}
            """;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private AppProperties properties;
    @Autowired private AiUsageLogRepository usage;
    @Autowired private UserRepository users;
    @Autowired private PlaceDiscovery places;
    @MockitoBean private AuthRateLimits rateLimits;
    @MockitoBean private AiQuota quota;
    @MockitoSpyBean private MockAiClient mock;

    @DynamicPropertySource
    static void providerUrl(DynamicPropertyRegistry registry) {
        registry.add("app.ai.gemini-base-url", () -> providerUri().toString());
    }

    private static URI providerUri() {
        return URI.create("http://127.0.0.1:" + PROVIDER.getAddress().getPort());
    }

    @BeforeEach
    void resetProvider() throws Exception {
        CALLS.set(0);
        REQUEST.set(null);
        RESPONSE.set(new Reply(200, envelope(VALID), 0));
    }

    @AfterAll
    static void stopProvider() {
        PROVIDER.stop(0);
    }

    @Test
    void parsesTheRealRestEnvelopeAndSendsOnlyWhitelistedPromptFields(CapturedOutput logs) throws Exception {
        search(INPUT).andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].aiSource").value("GEMINI"))
                .andExpect(jsonPath("$.data[0].aiReason").value("Lý do thử nghiệm từ Gemini"));

        assertThat(CALLS.get()).isEqualTo(1);
        Call call = REQUEST.get();
        assertThat(call.method()).isEqualTo("POST");
        assertThat(call.target()).isEqualTo("/v1beta/models/fixture-model:generateContent");
        assertThat(FIXTURE_KEY.equals(call.apiKey())).as("Khóa thử đến máy chủ đúng nguyên giá trị").isTrue();
        assertThat(call.body()).doesNotContain(FIXTURE_KEY, "private@example.test", "Sự kiện riêng tư", "Ba Đình");
        JsonNode request = json.readTree(call.body());
        assertThat(request.at("/generationConfig/responseMimeType").asText()).isEqualTo("application/json");
        assertThat(request.at("/generationConfig/responseJsonSchema/required/0").asText()).isEqualTo("recommendations");
        JsonNode prompt = json.readTree(request.at("/contents/0/parts/0/text").asText());
        assertThat(prompt.fieldNames()).toIterable().containsExactlyInAnyOrder("version", "interest", "candidates");
        assertThat(prompt.path("version").asText()).isEqualTo("recommendations-v1");
        assertThat(prompt.at("/candidates/0").fieldNames()).toIterable()
                .containsExactlyInAnyOrder("id", "category", "distanceKm", "estimatedCostVnd", "indoor");

        var entry = lastLog();
        assertThat(entry.getProvider()).isEqualTo(AiUsageLogEntity.Provider.GEMINI);
        assertThat(entry.getPromptVersion()).isEqualTo("recommendations-v1");
        assertThat(entry.getModelName()).isEqualTo("fixture-model");
        assertThat(entry.getEstimatedTokens()).isEqualTo(91);
        assertThat(entry.getErrorCode()).isNull();
        assertThat(logs.getAll()).doesNotContain(FIXTURE_KEY, "private@example.test", "Sự kiện riêng tư");
    }

    @ParameterizedTest(name = "Từ chối khóa không hợp lệ trước HTTP, ca {index}")
    @ValueSource(strings = {"", " fixture-key", "fixture-key ", "fixture key", "fixture\tkey",
            "fixture-key\r", "fixture-key\n", "fixture\u00a0key", "fixture\0key"})
    void rejectsInvalidKeysBeforeMakingAnyProviderRequest(String apiKey) {
        var client = new GeminiAiClient(properties, json, apiKey, providerUri(), "fixture-model", 1200, true);
        var prompt = new AiClient.Prompt("recommendations-v1", "Cà phê", List.of());

        assertThatThrownBy(() -> client.generateRecommendations(prompt))
                .isInstanceOfSatisfying(AiFailure.class,
                        failure -> assertThat(failure.reason()).isEqualTo(AiFailure.Reason.AI_UNAVAILABLE));
        assertThat(CALLS.get()).isZero();
    }

    @Test
    void readsValidItineraryWhenProviderNeedsMoreThanFourSeconds() throws Exception {
        RESPONSE.set(new Reply(200, envelope(VALID_ITINERARY), 4300));
        var client = new GeminiAiClient(properties, json, FIXTURE_KEY, providerUri(), "fixture-model", 8000, true);
        var prompt = new AiClient.ItineraryPrompt("itinerary-v2", "2027-02-19", "14:00", "16:00", null, List.of(), List.of());

        var result = client.generateItinerary(prompt);

        assertThat(result.data()).isEqualTo(json.readTree(VALID_ITINERARY));
        assertThat(CALLS.get()).isEqualTo(1);
    }

    @Test
    void savesFallbackDraftWhenItineraryResponseExceedsTheShortDeadline(CapturedOutput logs) throws Exception {
        RESPONSE.set(new Reply(200, envelope(VALID_ITINERARY), 1800));
        mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, "Bearer " + registerToken())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"title":"Kiểm thử hết hạn","destination":"Địa điểm thử","planDate":"2027-02-19",
                                 "windowStart":"14:00","windowEnd":"16:00"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.status").value("DRAFT"))
                .andExpect(jsonPath("$.data.items[0].dataSource").value("Mẫu lịch trình dự phòng"))
                .andExpect(jsonPath("$.data.items[0].startTimeUtc").value("2027-02-19T07:00:00Z"))
                .andExpect(jsonPath("$.data.items[1].endTimeUtc").value("2027-02-19T09:00:00Z"));

        assertThat(CALLS.get()).isEqualTo(1);
        var entry = lastLog();
        assertThat(entry.getFeatureType()).isEqualTo(AiUsageLogEntity.FeatureType.ITINERARY_GENERATE);
        assertThat(entry.getProvider()).isEqualTo(AiUsageLogEntity.Provider.FALLBACK);
        assertThat(entry.getErrorCode()).isEqualTo("AI_TIMEOUT");
        assertThat(entry.getHttpStatus()).isEqualTo((short) 504);
        assertThat(logs.getAll()).containsAnyOf("Gemini exchange deadline expired after 1200 ms (TimeoutException)",
                "Gemini HTTP client timed out after 1200 ms (HttpTimeoutException)");
    }

    static Stream<Arguments> failures() throws Exception {
        return Stream.of(
                Arguments.of(new Reply(200, envelope("{not-json"), 0), "AI_INVALID_RESPONSE", 502),
                Arguments.of(new Reply(200, envelope("{\"recommendations\":[{\"id\":\"place_1\"}]}"), 0), "AI_INVALID_RESPONSE", 502),
                Arguments.of(new Reply(200, envelope("{\"recommendations\":[{\"id\":\"unknown\",\"reason\":\"Lý do\"}]}"), 0), "AI_INVALID_RESPONSE", 502),
                Arguments.of(new Reply(429, "{\"error\":\"upstream private diagnostics\"}", 0), "GEMINI_RATE_LIMITED", 429),
                Arguments.of(new Reply(503, "upstream private diagnostics", 0), "AI_UNAVAILABLE", 503),
                Arguments.of(new Reply(200, envelope(VALID), 1800), "AI_TIMEOUT", 504));
    }

    @ParameterizedTest
    @MethodSource("failures")
    void returnsValidatedFallbackWithTheActualCause(Reply reply, String cause, int upstreamStatus) throws Exception {
        RESPONSE.set(reply);
        var result = search(INPUT).andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].aiSource").value("FALLBACK"))
                .andExpect(jsonPath("$.data[0].aiStatus").value(cause))
                .andExpect(jsonPath("$.data[0].aiReason").isNotEmpty()).andReturn();
        assertThat(result.getResponse().getContentAsString()).doesNotContain("upstream private diagnostics", FIXTURE_KEY);
        assertThat(CALLS.get()).isEqualTo(1);
        var entry = lastLog();
        assertThat(entry.getProvider()).isEqualTo(AiUsageLogEntity.Provider.FALLBACK);
        assertThat(entry.getErrorCode()).isEqualTo(cause);
        assertThat(entry.getHttpStatus()).isEqualTo((short) upstreamStatus);
    }

    @Test
    void invalidModelOutputStillRecordsReportedTokensWithoutLoggingPrivateContent(CapturedOutput logs) throws Exception {
        RESPONSE.set(new Reply(200, envelope("{private-output"), 0));
        search(INPUT).andExpect(status().isOk()).andExpect(jsonPath("$.data[0].aiSource").value("FALLBACK"));
        assertThat(CALLS.get()).isOne();
        assertThat(lastLog().getEstimatedTokens()).isEqualTo(91);
        assertThat(lastLog().getErrorCode()).isEqualTo("AI_INVALID_RESPONSE");
        assertThat(logs.getAll()).doesNotContain("private-output", FIXTURE_KEY, "private@example.test", "Sự kiện riêng tư");
    }

    @Test
    void rejectedTimelineKeepsUsageAndLinksOnlyTheSavedFallback(CapturedOutput logs) throws Exception {
        RESPONSE.set(new Reply(200, envelope("{\"items\":[]}"), 0));
        var reply = mvc.perform(post("/api/v1/itineraries/generate")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + registerToken())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"title":"Lịch bí mật T74","destination":"Nơi riêng tư","planDate":"2027-02-19",
                                 "windowStart":"14:00","windowEnd":"16:00"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.status").value("DRAFT")).andReturn();
        long id = json.readTree(reply.getResponse().getContentAsByteArray()).at("/data/id").asLong();
        var entry = lastLog();
        assertThat(CALLS.get()).isOne();
        assertThat(entry.getEstimatedTokens()).isEqualTo(91);
        assertThat(entry.getProvider()).isEqualTo(AiUsageLogEntity.Provider.FALLBACK);
        assertThat(logs.getAll()).contains("aiUsageId=" + entry.getId() + " itineraryId=" + id)
                .doesNotContain("Lịch bí mật T74", "Nơi riêng tư", FIXTURE_KEY);
        assertThat(REQUEST.get().body()).doesNotContain("Lịch bí mật T74", "Nơi riêng tư");
    }

    @Test
    void missingKeyDoesNotReserveQuotaOrServeMockWhenFallbackIsDisabled() throws Exception {
        registerToken();
        var client = new GeminiAiClient(properties, json, "", providerUri(), "fixture-model", 1200, true);
        var service = new RecommendationService(properties, "fixture-model", client, Optional.empty(),
                quota, usage, users, places);
        long userId = users.findAll().getFirst().getId();
        assertThatThrownBy(() -> service.search(userId, new RecommendationService.Search("Cà phê", null, null)))
                .isInstanceOf(AppException.class);
        verifyNoInteractions(quota, mock);
        assertThat(CALLS.get()).isZero();
        assertThat(lastLog().getErrorCode()).isEqualTo("AI_NOT_CONFIGURED");
    }

    @Test
    void regenerationChecksAccessBeforeQuotaAndDoesNotRetryAfterRateLimit(CapturedOutput logs) throws Exception {
        String owner = "Bearer " + registerToken();
        RESPONSE.set(new Reply(200, envelope(VALID_ITINERARY), 0));
        var created = mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"title":"Bản nháp riêng","destination":"Nơi riêng tư","planDate":"2027-02-19",
                                 "windowStart":"14:00","windowEnd":"16:00"}
                                """))
                .andExpect(status().isCreated()).andReturn();
        long id = json.readTree(created.getResponse().getContentAsByteArray()).at("/data/id").asLong();
        String path = "/api/v1/itineraries/" + id + "/regenerate";
        assertThat(logs.getAll()).contains("aiUsageId=" + lastLog().getId() + " itineraryId=" + id);
        mvc.perform(post(path).header(HttpHeaders.AUTHORIZATION, "Bearer " + registerToken()))
                .andExpect(status().isForbidden());
        verify(quota).reserve(anyLong());
        assertThat(CALLS.get()).isOne();

        RESPONSE.set(new Reply(429, "private diagnostics", 0));
        mvc.perform(post(path).header(HttpHeaders.AUTHORIZATION, owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(id));
        verify(quota, times(2)).reserve(anyLong());
        assertThat(CALLS.get()).isEqualTo(2);
        var entry = lastLog();
        assertThat(entry.getFeatureType()).isEqualTo(AiUsageLogEntity.FeatureType.ITINERARY_REGENERATE);
        assertThat(entry.getProvider()).isEqualTo(AiUsageLogEntity.Provider.FALLBACK);
        assertThat(entry.getErrorCode()).isEqualTo("GEMINI_RATE_LIMITED");
        assertThat(logs.getAll()).contains("aiUsageId=" + entry.getId() + " itineraryId=" + id)
                .doesNotContain("private diagnostics", owner, FIXTURE_KEY, "Bản nháp riêng");
        assertThat(REQUEST.get().body()).doesNotContain("Dạo phố", "Nghỉ chân", "Bản nháp riêng", "Nơi riêng tư");
    }

    @Test
    void localQuotaRejectsBeforeMakingAnyProviderRequest() throws Exception {
        doThrow(new AiFailure(AiFailure.Reason.AI_QUOTA_EXCEEDED)).when(quota).reserve(anyLong());
        search(INPUT).andExpect(status().isOk()).andExpect(jsonPath("$.data[0].aiSource").value("FALLBACK"))
                .andExpect(jsonPath("$.data[0].aiStatus").value("AI_QUOTA_EXCEEDED"));
        assertThat(CALLS.get()).isZero();
        assertThat(lastLog().getErrorCode()).isEqualTo("AI_QUOTA_EXCEEDED");
    }

    @Test
    void refusesAnInvalidFallbackAndReportsTheProviderFailure() throws Exception {
        RESPONSE.set(new Reply(429, "{}", 0));
        doReturn(new AiClient.Output(json.createObjectNode(), 0)).when(mock).generateRecommendations(any());
        search(INPUT).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.message").value("Gemini đang giới hạn lượt gọi."));
        assertThat(CALLS.get()).isEqualTo(1);
        assertThat(lastLog().getErrorCode()).isEqualTo("GEMINI_RATE_LIMITED");
    }

    private AiUsageLogEntity lastLog() {
        return usage.findAll(Sort.by(Sort.Direction.DESC, "id")).getFirst();
    }

    private ResultActions search(String body) throws Exception {
        return mvc.perform(post("/api/v1/recommendations/search").header(HttpHeaders.AUTHORIZATION, "Bearer " + registerToken())
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private String registerToken() throws Exception {
        byte[] account = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", UUID.randomUUID() + "@example.test",
                                "password", "Recommendation-" + UUID.randomUUID(), "fullName", "Kiểm thử Gemini"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return json.readTree(account).at("/data/accessToken").asText();
    }

    private static String envelope(String modelText) throws Exception {
        return FIXTURE_JSON.writeValueAsString(Map.of("candidates", List.of(Map.of(
                "finishReason", "STOP", "content", Map.of("parts", List.of(
                        Map.of("text", "Phần suy luận không phải kết quả", "thought", true), Map.of("text", modelText))))),
                "usageMetadata", Map.of("totalTokenCount", 91)));
    }

    private static HttpServer startProvider() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/", exchange -> {
                try (exchange) {
                    CALLS.incrementAndGet();
                    REQUEST.set(new Call(exchange.getRequestMethod(), exchange.getRequestURI().toString(),
                            exchange.getRequestHeaders().getFirst("x-goog-api-key"),
                            new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
                    Reply reply = RESPONSE.get();
                    Thread.sleep(reply.delayMs());
                    byte[] body = reply.body().getBytes(StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(reply.status(), body.length);
                    exchange.getResponseBody().write(body);
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
            });
            server.start();
            return server;
        } catch (IOException ex) {
            throw new IllegalStateException("Không khởi động được Gemini giả lập", ex);
        }
    }

    private record Reply(int status, String body, long delayMs) {}
    private record Call(String method, String target, String apiKey, String body) {}
}
