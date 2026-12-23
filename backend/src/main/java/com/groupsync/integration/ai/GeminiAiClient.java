package com.groupsync.integration.ai;

import static com.groupsync.integration.ai.AiFailure.Reason.AI_TIMEOUT;
import static com.groupsync.integration.ai.AiFailure.Reason.AI_UNAVAILABLE;
import static com.groupsync.integration.ai.AiFailure.Reason.GEMINI_RATE_LIMITED;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.groupsync.config.AppProperties;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class GeminiAiClient implements AiClient {
    private static final Logger log = LoggerFactory.getLogger(GeminiAiClient.class);
    private static final String GOOGLE_HOST = "generativelanguage.googleapis.com";
    private static final String INSTRUCTIONS = """
            Viết một lý do ngắn bằng tiếng Việt, tối đa 220 ký tự, cho từng lựa chọn có sẵn.
            Dùng đúng từng ID và chỉ dựa vào thông tin trong yêu cầu. Không thêm địa điểm hay dữ kiện mới.
            Nếu giá hoặc khoảng cách là null, ghi rõ chưa biết và không suy đoán.
            """;
    private static final Map<String, Object> RECOMMENDATION_SCHEMA = Map.of(
            "type", "object", "required", List.of("recommendations"),
            "properties", Map.of("recommendations", Map.of("type", "array", "items", Map.of(
                    "type", "object", "required", List.of("id", "reason"),
                    "properties", Map.of("id", Map.of("type", "string"), "reason", Map.of("type", "string"))))));
    private static Map<String, Object> itinerarySchema(int maxItems) {
        return Map.of(
            "type", "object", "required", List.of("items"),
            "properties", Map.of("items", Map.of("type", "array", "minItems", 1, "maxItems", maxItems, "items", Map.of(
                    "type", "object", "required", List.of("title", "start", "end"),
                    "properties", Map.of("title", Map.of("type", "string"), "start", Map.of("type", "string"),
                            "end", Map.of("type", "string"), "placeId", Map.of("type", "string"))))));
    }
    private static final String ITINERARY_INSTRUCTIONS = """
            Lập lịch một ngày bằng tiếng Việt. Mỗi mục cần title, start và end theo HH:mm của Việt Nam.
            Các hoạt động phải nằm trong khung windowStart–windowEnd. Xếp theo giờ tăng dần, kết thúc sau bắt đầu, không chồng giờ.
            Chỉ dùng placeId trong danh sách và dùng mỗi địa điểm tối đa một lần.
            Nếu thiếu địa điểm hoặc hết ngân sách, đề xuất hoạt động chung miễn phí và bỏ placeId. Không bịa địa điểm, giá hoặc địa chỉ.
            """;
    private static final String REGENERATION_INSTRUCTIONS = """
            Đề xuất một hoạt động mới bằng tiếng Việt cho từng khung giờ trong slots, theo đúng thứ tự đã cho.
            Mỗi mục cần title và hai mốc start, end theo ISO 8601 UTC, nằm trong khung giờ tương ứng và không chồng nhau.
            Chỉ dùng placeId trong danh sách và dùng mỗi địa điểm tối đa một lần.
            Nếu thiếu địa điểm, đề xuất hoạt động chung miễn phí và bỏ placeId. Không bịa địa điểm, giá hoặc địa chỉ.
            """;

    private final boolean enabled;
    private final boolean allowExternalCalls;
    private final String apiKey;
    private final URI endpoint;
    private final Duration timeout;
    private final ObjectMapper json;
    private final ObjectReader reader;
    private final HttpClient http;

    @Autowired
    public GeminiAiClient(AppProperties properties, ObjectMapper json,
                          @Value("${app.ai.gemini-api-key:}") String apiKey,
                          @Value("${app.ai.gemini-base-url:https://generativelanguage.googleapis.com}") URI baseUrl,
                          @Value("${app.ai.gemini-model}") String model,
                          @Value("${app.ai.timeout-ms}") long timeoutMs,
                          @Value("${app.ai.allow-external-calls:false}") boolean allowExternalCalls) {
        this.enabled = "gemini".equalsIgnoreCase(properties.ai().mode());
        this.allowExternalCalls = allowExternalCalls;
        this.apiKey = apiKey;
        this.endpoint = endpoint(baseUrl, model);
        this.timeout = Duration.ofMillis(timeoutMs);
        this.json = json;
        this.reader = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
    }

    @Override
    public Output generateRecommendations(Prompt prompt) {
        return generate(prompt, INSTRUCTIONS, RECOMMENDATION_SCHEMA);
    }

    @Override
    public Output generateItinerary(ItineraryPrompt prompt) {
        if (prompt.slots().isEmpty()) {
            return generate(prompt, ITINERARY_INSTRUCTIONS, itinerarySchema(12));
        }
        return generate(prompt, REGENERATION_INSTRUCTIONS, itinerarySchema(prompt.slots().size()));
    }

    public boolean isEnabled() {
        return enabled;
    }

    public boolean isExternalCallsAllowed() {
        return allowExternalCalls;
    }

    // Chỉ trả trạng thái khóa API hợp lệ dạng boolean để lớp giám sát không bao giờ tiếp cận chuỗi khóa thật.
    public boolean hasValidApiKey() {
        return !apiKey.isEmpty() && apiKey.chars().noneMatch(c -> c < 33 || c > 126);
    }

    public void checkConfiguration() {
        // Chặn gọi Gemini khi chưa bật cờ xác nhận 0 VNĐ, không phụ thuộc Redis hay sự tồn tại của API key.
        if (!enabled) {
            throw AiFailure.unavailable("AI_NOT_CONFIGURED");
        }
        if (!allowExternalCalls) {
            throw AiFailure.unavailable("AI_EXTERNAL_BLOCKED");
        }
        if (!hasValidApiKey()) {
            throw AiFailure.unavailable("AI_NOT_CONFIGURED");
        }
    }

    private Output generate(Object prompt, String instructions, Map<String, Object> schema) {
        checkConfiguration();

        var requestBuilder = HttpRequest.newBuilder(endpoint).timeout(timeout)
                .header("Content-Type", "application/json");
        try {
            requestBuilder.header("x-goog-api-key", apiKey);
        } catch (IllegalArgumentException ex) {
            // Thông báo lỗi của JDK có thể chứa giá trị header.
            throw new AiFailure(AI_UNAVAILABLE);
        }
        var request = requestBuilder.POST(HttpRequest.BodyPublishers.ofString(requestBody(prompt, instructions, schema))).build();
        var outcome = send(request);
        try {
            return parse(outcome.get(timeout.toMillis(), TimeUnit.MILLISECONDS));
        } catch (TimeoutException ex) {
            outcome.cancel(true);
            log.warn("Gemini exchange deadline expired after {} ms (TimeoutException)", timeout.toMillis());
            throw new AiFailure(AI_TIMEOUT);
        } catch (InterruptedException ex) {
            outcome.cancel(true);
            Thread.currentThread().interrupt();
            throw new AiFailure(AI_UNAVAILABLE);
        } catch (ExecutionException ex) {
            if (ex.getCause() instanceof HttpTimeoutException timeoutFailure) {
                log.warn("Gemini HTTP client timed out after {} ms ({})",
                        timeout.toMillis(), timeoutFailure.getClass().getSimpleName());
                throw new AiFailure(AI_TIMEOUT);
            }
            throw new AiFailure(AI_UNAVAILABLE);
        }
    }

    CompletableFuture<HttpResponse<String>> send(HttpRequest request) {
        return http.sendAsync(request, HttpResponse.BodyHandlers.ofString());
    }

    private String requestBody(Object prompt, String instructions, Map<String, Object> schema) {
        try {
            return json.writeValueAsString(Map.of(
                    "systemInstruction", Map.of("parts", List.of(Map.of("text", instructions))),
                    "contents", List.of(Map.of("parts", List.of(Map.of("text", json.writeValueAsString(prompt))))),
                    "generationConfig", Map.of("responseMimeType", "application/json",
                            "responseJsonSchema", schema, "maxOutputTokens", 2048)));
        } catch (JsonProcessingException ex) {
            throw new AiFailure(AI_UNAVAILABLE);
        }
    }

    private Output parse(HttpResponse<String> response) {
        int status = response.statusCode();
        if (status == 429) throw new AiFailure(GEMINI_RATE_LIMITED);
        if (status != 200) throw new AiFailure(AI_UNAVAILABLE, status);
        int tokens = 0;
        try {
            JsonNode envelope = reader.readTree(response.body());
            JsonNode count = envelope.path("usageMetadata").path("totalTokenCount");
            if (count.isIntegralNumber() && count.canConvertToInt() && count.intValue() > 0) {
                tokens = count.intValue();
            }
            JsonNode candidate = envelope.path("candidates").path(0);
            if (!"STOP".equals(candidate.path("finishReason").asText())) throw AiFailure.invalidResponse(tokens);

            var text = new StringBuilder();
            for (JsonNode part : candidate.path("content").path("parts")) {
                if (!part.path("thought").asBoolean() && part.path("text").isTextual()) {
                    text.append(part.path("text").textValue());
                }
            }
            if (text.isEmpty()) throw AiFailure.invalidResponse(tokens);
            return new Output(reader.readTree(text.toString()), tokens);
        } catch (JsonProcessingException ex) {
            throw AiFailure.invalidResponse(tokens);
        }
    }

    private static URI endpoint(URI baseUrl, String model) {
        String host = baseUrl.getHost();
        boolean google = "https".equals(baseUrl.getScheme()) && GOOGLE_HOST.equals(host);
        boolean local = host != null && "http".equals(baseUrl.getScheme())
                && Set.of("127.0.0.1", "localhost").contains(host);
        if ((!google && !local) || baseUrl.getUserInfo() != null || !model.matches("[a-zA-Z0-9._-]{1,64}")) {
            throw new IllegalArgumentException("Cấu hình endpoint hoặc model Gemini không hợp lệ.");
        }
        return baseUrl.resolve("/v1beta/models/" + model + ":generateContent");
    }
}
