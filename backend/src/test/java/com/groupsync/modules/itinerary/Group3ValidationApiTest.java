package com.groupsync.modules.itinerary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.integration.ai.AiClient;
import com.groupsync.integration.ai.AiFailure;
import com.groupsync.integration.ai.MockAiClient;
import com.groupsync.modules.auth.AuthRateLimits;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
        "app.ai.mode=mock",
        "app.places.mode=catalog",
        "spring.datasource.url=jdbc:h2:mem:group3_validation_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class Group3ValidationApiTest {

    // Mốc chuẩn bắt buộc: 15:00 ngày 25/12/2026 theo Asia/Ho_Chi_Minh = 2026-12-25T08:00:00Z
    private static final Instant FIXED_15_VN = Instant.parse("2026-12-25T08:00:00Z");

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private AuthRateLimits rateLimits;
    @MockitoBean private Clock clock;
    @MockitoSpyBean private MockAiClient ai;

    @BeforeEach
    void setup() {
        reset(ai);
        pinClock(FIXED_15_VN);
    }

    private void pinClock(Instant instant) {
        Clock fixed = Clock.fixed(instant, ZoneOffset.UTC);
        org.mockito.Mockito.doReturn(instant).when(clock).instant();
        org.mockito.Mockito.doReturn(ZoneOffset.UTC).when(clock).getZone();
        org.mockito.Mockito.doAnswer(inv -> fixed.withZone(inv.getArgument(0))).when(clock).withZone(any());
    }

    @Test
    void enforcesDiscoverRadiusBudgetCoordinatesAndCategoryValidationVal024() throws Exception {
        String auth = register();
        String url = "/api/v1/recommendations/search";

        // Bán kính <= 0 hoặc > 10, ngân sách âm/thập phân/vượt MAX_VND, sở thích lạ, tọa độ thiếu cặp, ngoài [-90,90]/[-180,180], hoặc tọa độ tùy chỉnh ngoài tâm MVP (0, 0)
        List<String> invalidPayloads = List.of(
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":0,\"maxBudgetVnd\":200000}",
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":-2,\"maxBudgetVnd\":200000}",
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":10.1,\"maxBudgetVnd\":200000}",
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":-1}",
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":100000.5}",
                "{\"interest\":\"Cà phê\",\"maxDistanceKm\":5,\"maxBudgetVnd\":9007199254740992}",
                "{\"interest\":\"Không tồn tại\",\"maxDistanceKm\":5,\"maxBudgetVnd\":200000}",
                "{\"interest\":\"Cà phê\",\"latitude\":21.02}",
                "{\"interest\":\"Cà phê\",\"longitude\":105.85}",
                "{\"interest\":\"Cà phê\",\"latitude\":91.0,\"longitude\":105.85}",
                "{\"interest\":\"Cà phê\",\"latitude\":21.02,\"longitude\":-181.0}",
                "{\"interest\":\"Ngoài trời\",\"maxDistanceKm\":5.5,\"maxBudgetVnd\":0,\"latitude\":0,\"longitude\":0}"
        );
        for (String payload : invalidPayloads) {
            mvc.perform(post(url).header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON).content(payload))
                    .andExpect(status().isBadRequest());
        }

        // Hợp lệ: bỏ trống tọa độ hoặc gửi đúng tâm Hồ Hoàn Kiếm mặc định (21.0287, 105.8523), bán kính thập phân 5.5 km, ngân sách 0đ (địa điểm miễn phí)
        mvc.perform(post(url).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"interest\":\"Ngoài trời\",\"maxDistanceKm\":5.5,\"maxBudgetVnd\":0,\"latitude\":21.0287,\"longitude\":105.8523}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].name").value("Công viên Thống Nhất"))
                .andExpect(jsonPath("$.data[0].estimatedCostVnd").value(0));
    }

    @Test
    void enforcesItineraryTimeGuardsAtFixed15VnClockAndValidatesAiOutputsVal025() throws Exception {
        String auth = register();

        // 1. Mốc 15:00 ngày 25/12/2026 VN: chặn ngày quá khứ (23/12, 24/12), ngày không tồn tại 29/02 năm thường, khung giờ đã qua/đúng hiện tại
        for (String badGen : List.of(
                "{\"title\":\"Quá khứ 1\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-23\",\"windowStart\":\"09:00\",\"windowEnd\":\"12:00\"}",
                "{\"title\":\"Quá khứ 2\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-24\",\"windowStart\":\"09:00\",\"windowEnd\":\"12:00\"}",
                "{\"title\":\"Sáng hôm nay\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"08:00\",\"windowEnd\":\"12:00\"}",
                "{\"title\":\"Đang diễn ra\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"14:00\",\"windowEnd\":\"18:00\"}",
                "{\"title\":\"Đúng 15:00\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"15:00\",\"windowEnd\":\"18:00\"}",
                "{\"title\":\"Ngày 29/02 sai\",\"destination\":\"Hà Nội\",\"planDate\":\"2027-02-29\",\"windowStart\":\"09:00\",\"windowEnd\":\"12:00\"}"
        )) {
            mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON).content(badGen))
                    .andExpect(status().isBadRequest());
        }

        // 2. Hợp lệ: 25/12 không gửi windowStart (tự lấy từ 15:01 trở đi), 15:01–18:00, 16:00–20:00, 26/12, và 29/02/2028 năm nhuận
        JsonNode defaultToday = data(mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Hôm nay không gửi khung giờ\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"interests\":[\"Cà phê\"]}"))
                .andExpect(status().isCreated()).andReturn());
        assertThat(Instant.parse(defaultToday.at("/items/0/startTimeUtc").asText())).isAfter(FIXED_15_VN);

        // 2b. Biên 23:59 VN chuyển sang 00:00 hôm sau -> không còn đủ thời gian trong ngày hôm nay (400)
        pinClock(Instant.parse("2026-12-25T16:59:00Z"));
        mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Quá 23:59 hôm nay\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"interests\":[\"Cà phê\"]}"))
                .andExpect(status().isBadRequest());
        pinClock(FIXED_15_VN);

        for (String goodGen : List.of(
                "{\"title\":\"Sau 1 phút\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"15:01\",\"windowEnd\":\"18:00\",\"interests\":[\"Cà phê\"]}",
                "{\"title\":\"Chiều tối\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"16:00\",\"windowEnd\":\"20:00\",\"interests\":[\"Cà phê\"]}",
                "{\"title\":\"Ngày mai\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-26\",\"windowStart\":\"09:00\",\"windowEnd\":\"17:00\",\"interests\":[\"Cà phê\"]}",
                "{\"title\":\"Năm nhuận\",\"destination\":\"Hà Nội\",\"planDate\":\"2028-02-29\",\"windowStart\":\"09:00\",\"windowEnd\":\"12:00\",\"interests\":[\"Cà phê\"]}"
        )) {
            mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON).content(goodGen))
                    .andExpect(status().isCreated());
        }

        // 3. Kiểm tra now - 1s, now, now + 1s khi thêm hoạt động + chặn xác nhận bản nháp quá hạn + chặn dời hoạt động về quá khứ
        JsonNode todayPlan = data(mvc.perform(post("/api/v1/itineraries").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Nháp hôm nay\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\"}"))
                .andExpect(status().isCreated()).andReturn());
        long planId = todayPlan.path("id").asLong();

        // now - 1s (07:59:59Z) và đúng now (08:00:00Z) -> 400
        for (String pastStart : List.of("2026-12-25T07:59:59Z", "2026-12-25T08:00:00Z")) {
            mvc.perform(post("/api/v1/itineraries/" + planId + "/items").header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of(
                                    "title", "Hoạt động trễ", "startTimeUtc", pastStart,
                                    "endTimeUtc", "2026-12-25T09:00:00Z", "estimatedCost", 0))))
                    .andExpect(status().isBadRequest());
        }
        // now + 1s (08:00:01Z) -> 201
        JsonNode added = data(mvc.perform(post("/api/v1/itineraries/" + planId + "/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Hoạt động hợp lệ", "startTimeUtc", "2026-12-25T08:00:01Z",
                                "endTimeUtc", "2026-12-25T09:00:00Z", "estimatedCost", 50000))))
                .andExpect(status().isCreated()).andReturn());
        long itemId = added.at("/items/0/id").asLong();

        // Dời hoạt động tương lai về quá khứ -> 400
        mvc.perform(put("/api/v1/itineraries/" + planId + "/items/" + itemId).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2026-12-25T07:30:00Z\",\"endTimeUtc\":\"2026-12-25T08:30:00Z\"}"))
                .andExpect(status().isBadRequest());

        // Thời gian trôi qua 08:15Z -> hoạt động đã bắt đầu: cấm đổi giờ (400), vẫn cho sửa tiêu đề/ghi chú (200), cấm xác nhận nháp quá hạn (409)
        pinClock(Instant.parse("2026-12-25T08:15:00Z"));
        mvc.perform(put("/api/v1/itineraries/" + planId + "/items/" + itemId).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2026-12-25T08:30:00Z\",\"endTimeUtc\":\"2026-12-25T09:30:00Z\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/v1/itineraries/" + planId + "/items/" + itemId).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Cập nhật ghi chú hợp lệ\",\"notes\":\"Đang tham gia\"}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/v1/itineraries/" + planId).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isConflict());

        // 4. AI trả dữ liệu sai cấu trúc / quá khứ / trùng placeId / timeout -> không lưu dữ liệu rác
        pinClock(FIXED_15_VN);
        long plansBefore = jdbc.queryForObject("select count(*) from itineraries", Long.class);
        long itemsBefore = jdbc.queryForObject("select count(*) from itinerary_items", Long.class);
        var pastAiOutput = new AiClient.Output(json.readTree(
                "{\"items\":[{\"title\":\"AI trả quá khứ\",\"start\":\"14:00\",\"end\":\"15:00\"}]}"), 0);
        doReturn(pastAiOutput).when(ai).generateItinerary(any());
        mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"AI sai giờ\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"16:00\",\"windowEnd\":\"18:00\"}"))
                .andExpect(status().isServiceUnavailable());
        doThrow(new AiFailure(AiFailure.Reason.AI_TIMEOUT)).when(ai).generateItinerary(any());
        mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"AI timeout\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-26\",\"windowStart\":\"09:00\",\"windowEnd\":\"12:00\"}"))
                .andExpect(status().isServiceUnavailable());
        assertThat(jdbc.queryForObject("select count(*) from itineraries", Long.class)).isEqualTo(plansBefore);
        assertThat(jdbc.queryForObject("select count(*) from itinerary_items", Long.class)).isEqualTo(itemsBefore);

        // 5. AI xử lý chậm khiến thời điểm bắt đầu đã trôi qua trước lúc lưu (generate & regenerate đều phải chặn sạch!)
        reset(ai);
        pinClock(FIXED_15_VN);
        doAnswer(inv -> {
            // Đồng hồ nhảy qua 16:05 VN (09:05Z) trong lúc AI xử lý -> hoạt động 16:00 VN đã quá hạn khi lưu
            pinClock(Instant.parse("2026-12-25T09:05:00Z"));
            return new AiClient.Output(json.readTree(
                    "{\"items\":[{\"title\":\"Hoạt động bị trễ\",\"start\":\"16:00\",\"end\":\"17:00\"}]}"), 0);
        }).when(ai).generateItinerary(any());
        mvc.perform(post("/api/v1/itineraries/generate").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"AI chậm quá giờ\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"windowStart\":\"16:00\",\"windowEnd\":\"18:00\"}"))
                .andExpect(status().isServiceUnavailable());
        assertThat(jdbc.queryForObject("select count(*) from itineraries", Long.class)).isEqualTo(plansBefore);

        // Regenerate khi AI chậm khiến hoạt động đã bắt đầu lúc lưu -> 409 CONFLICT và dữ liệu gốc giữ nguyên
        reset(ai);
        pinClock(FIXED_15_VN);
        JsonNode slowPlan = data(mvc.perform(post("/api/v1/itineraries").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Chờ tái tạo\",\"destination\":\"Hà Nội\",\"planDate\":\"2026-12-25\",\"items\":["
                                + "{\"title\":\"Mục gốc\",\"startTimeUtc\":\"2026-12-25T09:00:00Z\",\"endTimeUtc\":\"2026-12-25T10:00:00Z\",\"estimatedCost\":0}]}"))
                .andExpect(status().isCreated()).andReturn());
        long slowPlanId = slowPlan.path("id").asLong();
        doAnswer(inv -> {
            pinClock(Instant.parse("2026-12-25T09:05:00Z"));
            return new AiClient.Output(json.readTree(
                    "{\"items\":[{\"title\":\"Mục mới\",\"start\":\"2026-12-25T09:00:00Z\",\"end\":\"2026-12-25T10:00:00Z\"}]}"), 0);
        }).when(ai).generateItinerary(any());
        mvc.perform(post("/api/v1/itineraries/" + slowPlanId + "/regenerate").header(HttpHeaders.AUTHORIZATION, auth))
                .andExpect(status().isServiceUnavailable());
        mvc.perform(get("/api/v1/itineraries/" + slowPlanId).header(HttpHeaders.AUTHORIZATION, auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].title").value("Mục gốc"));
    }

    @Test
    void enforcesItineraryStatusMatrixActivityCostValidationAndDec08BudgetWarningsVal026() throws Exception {
        String auth = register();
        String createBody = """
                {"title":"Kế hoạch trạng thái","destination":"Hà Nội","planDate":"2026-12-28","items":[
                 {"title":"Mục 1","startTimeUtc":"2026-12-28T02:00:00Z","endTimeUtc":"2026-12-28T03:00:00Z","estimatedCost":50000},
                 {"title":"Mục 2","startTimeUtc":"2026-12-28T04:00:00Z","endTimeUtc":"2026-12-28T05:00:00Z","estimatedCost":60000}]}
                """;
        // Chặn chi phí hoạt động thập phân, âm hoặc > MAX_VND (VAL-026)
        for (String badCost : List.of("50000.5", "-100", "9007199254740992")) {
            mvc.perform(post("/api/v1/itineraries").header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON).content(createBody.replace("50000", badCost)))
                    .andExpect(status().isBadRequest());
        }

        JsonNode created = data(mvc.perform(post("/api/v1/itineraries").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content(createBody))
                .andExpect(status().isCreated()).andReturn());
        long planId = created.path("id").asLong();
        long item1 = created.at("/items/0/id").asLong();
        long item2 = created.at("/items/1/id").asLong();
        String base = "/api/v1/itineraries/" + planId;

        // Không thể chuyển thẳng DRAFT -> COMPLETED (409)
        mvc.perform(put(base).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"COMPLETED\"}"))
                .andExpect(status().isConflict());
        // DRAFT -> CONFIRMED -> COMPLETED
        mvc.perform(put(base).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isOk());
        mvc.perform(put(base).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"COMPLETED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"));

        // COMPLETED khóa toàn bộ thao tác thay đổi timeline (409) nhưng vẫn cho phép đọc và ghi chi tiêu thực tế (DEC-08)!
        mvc.perform(put(base).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Đổi tên sau hoàn thành\"}"))
                .andExpect(status().isConflict());
        mvc.perform(post(base + "/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Thêm mới\",\"startTimeUtc\":\"2026-12-28T06:00:00Z\",\"endTimeUtc\":\"2026-12-28T07:00:00Z\",\"estimatedCost\":0}"))
                .andExpect(status().isConflict());
        mvc.perform(put(base + "/items/" + item1).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Sửa\"}"))
                .andExpect(status().isConflict());
        mvc.perform(patch(base + "/items/" + item1 + "/lock").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"locked\":true}"))
                .andExpect(status().isConflict());
        mvc.perform(put(base + "/items/reorder").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("itemIds", List.of(item2, item1)))))
                .andExpect(status().isConflict());
        mvc.perform(delete(base + "/items/" + item1).header(HttpHeaders.AUTHORIZATION, auth))
                .andExpect(status().isConflict());
        mvc.perform(post(base + "/regenerate").header(HttpHeaders.AUTHORIZATION, auth))
                .andExpect(status().isConflict());

        // Ghi nhận ngân sách & chi tiêu thực tế trên kế hoạch COMPLETED -> kiểm chứng DEC-08 vượt thực tế không bị chặn!
        mvc.perform(put(base + "/budget").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"budgetLimit\":1000000,\"participantCount\":3}"))
                .andExpect(status().isOk());
        mvc.perform(post(base + "/budget/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Ăn tối tổng kết\",\"category\":\"FOOD\",\"estimatedAmount\":800000,\"actualAmount\":1100000}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.overBudget").value(false))
                .andExpect(jsonPath("$.data.remainingVnd").value(200000))
                .andExpect(jsonPath("$.data.actualOverBudget").value(true))
                .andExpect(jsonPath("$.data.actualExcessVnd").value(100000))
                .andExpect(jsonPath("$.data.actualRemainingVnd").value(0));

        // Kế hoạch CANCELLED khóa cả timeline lẫn ghi ngân sách (409), nhưng vẫn bảo toàn lịch sử chi tiêu ở chế độ chỉ đọc (200)
        JsonNode cancelPlan = data(mvc.perform(post("/api/v1/itineraries").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content(createBody))
                .andExpect(status().isCreated()).andReturn());
        String cancelBase = "/api/v1/itineraries/" + cancelPlan.path("id").asLong();
        mvc.perform(post(cancelBase + "/budget/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Đặt cọc\",\"category\":\"OTHER\",\"estimatedAmount\":100000,\"actualAmount\":100000}"))
                .andExpect(status().isCreated());
        mvc.perform(put(cancelBase).header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"CANCELLED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CANCELLED"));
        mvc.perform(post(cancelBase + "/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Thêm sau hủy\",\"startTimeUtc\":\"2026-12-28T06:00:00Z\",\"endTimeUtc\":\"2026-12-28T07:00:00Z\",\"estimatedCost\":0}"))
                .andExpect(status().isConflict());
        mvc.perform(post(cancelBase + "/budget/items").header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Thêm chi sau hủy\",\"category\":\"OTHER\",\"estimatedAmount\":50000}"))
                .andExpect(status().isConflict());
        // Vẫn xem lại được lịch trình & chi tiêu đã phát sinh
        mvc.perform(get(cancelBase).header(HttpHeaders.AUTHORIZATION, auth)).andExpect(status().isOk());
        mvc.perform(get(cancelBase + "/budget").header(HttpHeaders.AUTHORIZATION, auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items.length()").value(1));
    }

    private JsonNode data(org.springframework.test.web.servlet.MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).path("data");
    }

    private String register() throws Exception {
        byte[] response = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", "g3-" + UUID.randomUUID() + "@example.test",
                                "password", "Test-" + UUID.randomUUID(),
                                "fullName", "Kiểm thử Nhóm 3"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return "Bearer " + json.readTree(response).at("/data/accessToken").asText();
    }
}
