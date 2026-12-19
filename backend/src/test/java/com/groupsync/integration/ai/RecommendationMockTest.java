package com.groupsync.integration.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.ai.mode=mock",
        "app.ai.gemini-api-key=fixture-load-key",
        "app.ai.gemini-base-url=http://127.0.0.1:9",
        "spring.datasource.url=jdbc:h2:mem:recommendation_mock;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RecommendationMockTest {
    @LocalServerPort private int port;
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @MockitoBean private AuthRateLimits rateLimits;
    @MockitoSpyBean private GeminiAiClient gemini;

    @Test
    void discoverReturnsValidatedSuggestionsFromTheBackendMock() throws Exception {
        mvc.perform(post("/api/v1/recommendations/search").header(HttpHeaders.AUTHORIZATION, register())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"interest\":\"Cà phê\",\"maxBudgetVnd\":70000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].name").isNotEmpty())
                .andExpect(jsonPath("$.data[0].dataSource").value("Danh mục mẫu GROUPSYNC"))
                .andExpect(jsonPath("$.data[0].aiSource").value("MOCK"))
                .andExpect(jsonPath("$.data[0].aiReason").isNotEmpty());
    }

    @Test
    void ranksTheNearerCafeFirstUntilTheBudgetMakesTheCheaperCafeBetter() throws Exception {
        String auth = register();
        mvc.perform(post("/api/v1/recommendations/search").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":200000}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].id").value("place_1"));
        mvc.perform(post("/api/v1/recommendations/search").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":70000}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data[0].id").value("sample-cafe"));
    }

    @Test
    void concurrentHttpLoadInMockModeNeverReachesGeminiTransport() throws Exception {
        int count = 120;
        int workers = 8;
        doThrow(new AssertionError("Chế độ mock đã đi vào điểm gửi HTTP của Gemini."))
                .when(gemini).send(any());
        String auth = register();
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/recommendations/search"))
                .timeout(Duration.ofSeconds(15)).header(HttpHeaders.AUTHORIZATION, auth)
                .header(HttpHeaders.CONTENT_TYPE, "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"interest\":\"Cà phê\"}")).build();
        try (var pool = Executors.newFixedThreadPool(workers); var http = HttpClient.newHttpClient()) {
            var requests = new ArrayList<Future<HttpResponse<String>>>(count);
            for (int i = 0; i < count; i++) {
                requests.add(pool.submit(() -> http.send(request, HttpResponse.BodyHandlers.ofString())));
            }
            for (var pending : requests) {
                var response = pending.get(20, TimeUnit.SECONDS);
                assertThat(response.statusCode()).isEqualTo(200);
                assertThat(json.readTree(response.body()).at("/data/0/aiSource").asText()).isEqualTo("MOCK");
            }
        }
        verify(gemini, never()).generateRecommendations(any());
        verify(gemini, never()).send(any());
        LoggerFactory.getLogger(getClass()).info("Tải mock: {} yêu cầu HTTP đạt, {} luồng, 0 lần gửi HTTP đến Gemini.", count, workers);
    }

    private String register() throws Exception {
        byte[] account = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", UUID.randomUUID() + "@example.test",
                                "password", "Recommendation-" + UUID.randomUUID(), "fullName", "Kiểm thử gợi ý"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return "Bearer " + json.readTree(account).at("/data/accessToken").asText();
    }
}
