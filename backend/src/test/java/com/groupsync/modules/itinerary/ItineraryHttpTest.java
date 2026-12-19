package com.groupsync.modules.itinerary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.groupsync.integration.ai.AiClient;
import com.groupsync.integration.ai.MockAiClient;
import com.groupsync.modules.auth.AuthRateLimits;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
        "app.ai.mode=mock", "spring.datasource.url=jdbc:h2:mem:itinerary_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ItineraryHttpTest {
    static final String API = "/api/v1/itineraries";
    static final String PLAN = """
            {"title":"Kế hoạch thử","destination":"Hà Nội","planDate":"2027-01-08","budgetLimit":200000,"interests":["Cà phê"]}
            """;
    static final String THREE_ACTIVITIES = """
            {"title":"Tạo lại lịch trình","destination":"Hà Nội","planDate":"2027-01-08","items":[
             {"title":"Hoạt động đầu","startTimeUtc":"2027-01-08T02:00:00Z","endTimeUtc":"2027-01-08T03:00:00Z","estimatedCost":0},
             {"title":"Hẹn ở thư viện","placeName":"Thư viện Hà Nội","address":"47 Bà Triệu","startTimeUtc":"2027-01-08T03:00:00Z","endTimeUtc":"2027-01-08T04:00:00Z","estimatedCost":0},
             {"title":"Hoạt động cuối","startTimeUtc":"2027-01-08T04:00:00Z","endTimeUtc":"2027-01-08T05:00:00Z","estimatedCost":0}]}
            """;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean AuthRateLimits limits;
    @MockitoSpyBean MockAiClient ai;

    @Test
    void mockGeneratesAndReturnsAValidatedDraftInUtc() throws Exception {
        mvc.perform(post(API + "/generate").header("Authorization", register())
                        .contentType(MediaType.APPLICATION_JSON).content(PLAN))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.status").value("DRAFT"))
                .andExpect(jsonPath("$.data.promptVersion").value("itinerary-v2"))
                .andExpect(jsonPath("$.data.items[0].startTimeUtc").value("2027-01-08T02:00:00Z"))
                .andExpect(jsonPath("$.data.items[0].dataSource").value("Danh mục mẫu GROUPSYNC"));
    }

    @Test
    void mockHonorsRequestedAfternoonWindow() throws Exception {
        String input = PLAN.replaceFirst("\\{", "{\"windowStart\":\"14:00\",\"windowEnd\":\"16:00\",");
        mvc.perform(post(API + "/generate").header("Authorization", register())
                        .contentType(MediaType.APPLICATION_JSON).content(input))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.items[0].startTimeUtc").value("2027-01-08T07:00:00Z"))
                .andExpect(jsonPath("$.data.items[1].endTimeUtc").value("2027-01-08T09:00:00Z"));
    }

    @Test
    void validJsonOutsideTheRequestedWindowUsesValidatedFallback() throws Exception {
        var outside = output("{\"items\":[{\"title\":\"Ngoài khung\",\"start\":\"13:30\",\"end\":\"14:30\"}]}");
        var inside = output("{\"items\":[{\"title\":\"Trong khung\",\"start\":\"14:00\",\"end\":\"15:00\"}]}");
        doReturn(outside, inside).when(ai).generateItinerary(any());
        String input = PLAN.replaceFirst("\\{", "{\"windowStart\":\"14:00\",\"windowEnd\":\"16:00\",");
        mvc.perform(post(API + "/generate").header("Authorization", register()).contentType(MediaType.APPLICATION_JSON).content(input))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.items[0].title").value("Trong khung"))
                .andExpect(jsonPath("$.data.items[0].dataSource").value("Mẫu lịch trình dự phòng"));
    }

    @Test
    void budgetDistinguishesMissingFromZeroAndSharesWholeDong() throws Exception {
        String owner = register();
        var plan = data(mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Ngân sách thử\",\"planDate\":\"2027-01-08\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
        String path = API + "/" + plan.path("id").asLong() + "/budget";
        mvc.perform(put(path).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"budgetLimit\":100001,\"participantCount\":3}")).andExpect(status().isOk());
        var cost = data(mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Cà phê\",\"category\":\"FOOD\",\"estimatedAmount\":100001}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.overBudget").value(false))
                .andExpect(jsonPath("$.data.perPersonEstimated").value(33333)).andExpect(jsonPath("$.data.remainderVnd").value(2))
                .andReturn().getResponse().getContentAsByteArray());
        mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Vé chưa rõ giá\",\"category\":\"TICKET\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.missingEstimateCount").value(1));
        mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Giữ xe miễn phí\",\"category\":\"TRANSPORT\",\"estimatedAmount\":0}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.missingEstimateCount").value(1))
                .andExpect(jsonPath("$.data.items[2].estimatedAmount").value(0));
        mvc.perform(put(path + "/items/" + cost.at("/items/0/id").asLong()).header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Cà phê\",\"category\":\"FOOD\",\"estimatedAmount\":120002,\"actualAmount\":105000}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.totalEstimated").value(120002))
                .andExpect(jsonPath("$.data.totalActual").value(105000)).andExpect(jsonPath("$.data.overBudget").value(true));
        mvc.perform(get(path).header("Authorization", owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.perPersonEstimated").value(40000)).andExpect(jsonPath("$.data.remainderVnd").value(2));
        mvc.perform(get(path).header("Authorization", register())).andExpect(status().isForbidden());
    }

    @Test
    void budgetRecalculatesFromSavedExpensesAndRejectsInvalidInput() throws Exception {
        String owner = register();
        mvc.perform(post(API + "/generate").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content(PLAN.replace("200000", "200000.5"))).andExpect(status().isBadRequest());
        String path = API + "/" + createThreeActivities(owner).get("id") + "/budget";
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).header("Authorization", owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalEstimated").value(0))
                .andExpect(jsonPath("$.data.participantCount").value(1))
                .andExpect(jsonPath("$.data.items").isEmpty());
        for (String settings : new String[]{"{\"participantCount\":1.5}", "{\"participantCount\":0}",
                "{\"participantCount\":32768}", "{\"budgetLimit\":-1}", "{\"budgetLimit\":9007199254740992}", "{}"}) {
            mvc.perform(put(path).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                    .content(settings)).andExpect(status().isBadRequest());
        }
        mvc.perform(put(path).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"budgetLimit\":120000,\"participantCount\":3,\"totalEstimated\":1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.totalEstimated").value(0));
        String expense = "{\"title\":\"Ăn trưa\",\"category\":\"FOOD\",\"estimatedAmount\":100000,\"actualAmount\":0}";
        for (String invalid : new String[]{"-1", "0.9", "9007199254740992", "9223372036854775808"}) {
            mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                    .content(expense.replace("100000", invalid))).andExpect(status().isBadRequest());
        }
        JsonNode saved = data(mvc.perform(post(path + "/items").header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON).content(expense))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.totalEstimated").value(100000))
                .andExpect(jsonPath("$.data.remainingVnd").value(20000)).andExpect(jsonPath("$.data.excessVnd").value(0))
                .andExpect(jsonPath("$.data.usagePercent").value(83.33))
                .andExpect(jsonPath("$.data.perPersonEstimated").value(33333)).andExpect(jsonPath("$.data.remainderVnd").value(1))
                .andReturn().getResponse().getContentAsByteArray());
        String item = path + "/items/" + saved.at("/items/0/id");
        String outsider = register();
        mvc.perform(put(item).header("Authorization", outsider).contentType(MediaType.APPLICATION_JSON)
                .content(expense)).andExpect(status().isForbidden());
        mvc.perform(delete(item).header("Authorization", outsider)).andExpect(status().isForbidden());
        mvc.perform(post(path + "/items").contentType(MediaType.APPLICATION_JSON).content(expense))
                .andExpect(status().isUnauthorized());
        String other = API + "/" + createThreeActivities(owner).get("id") + "/budget/items/" + saved.at("/items/0/id");
        mvc.perform(delete(other).header("Authorization", owner)).andExpect(status().isNotFound());
        mvc.perform(put(item).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(expense.replace("100000", "150000")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.usagePercent").value(125))
                .andExpect(jsonPath("$.data.remainingVnd").value(0)).andExpect(jsonPath("$.data.excessVnd").value(30000));
        mvc.perform(delete(item).header("Authorization", owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalEstimated").value(0)).andExpect(jsonPath("$.data.overBudget").value(false));
        assertThat(readPlan(owner, path).get("items")).isEmpty();
    }

    @Test
    void budgetRejectsOverflowWithoutSavingAnExtraExpense() throws Exception {
        String owner = register();
        String path = API + "/" + createThreeActivities(owner).get("id") + "/budget";
        String input = """
                {"title":"Chi phí lớn","category":"OTHER","estimatedAmount":9007199254740991,"actualAmount":9007199254740991}
                """;
        JsonNode before = data(mvc.perform(post(path + "/items").header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON).content(input))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.overBudget").value(true))
                .andExpect(jsonPath("$.data.perPersonEstimated").value(9007199254740991L))
                .andReturn().getResponse().getContentAsByteArray());
        for (String field : new String[]{"estimatedAmount", "actualAmount"}) {
            mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsBytes(Map.of("title", "Vượt giới hạn", "category", "OTHER", field, 1))))
                    .andExpect(status().isBadRequest());
        }
        assertThat(readPlan(owner, path)).isEqualTo(before);
    }

    @Test
    void invalidModelTimesUseOnlyValidatedFallbackOrLeaveBothTablesUntouched() throws Exception {
        String owner = register();
        var invalid = output("""
                {"items":[{"title":"Sai giờ","start":"11:00","end":"10:00"}]}
                """);
        var valid = output("""
                {"items":[{"title":"Dự phòng hợp lệ","start":"09:00","end":"10:00"}]}
                """);
        doReturn(invalid, valid, invalid, invalid).when(ai).generateItinerary(any());
        mvc.perform(post(API + "/generate").header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON).content(PLAN))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.items[0].title").value("Dự phòng hợp lệ"))
                .andExpect(jsonPath("$.data.items[0].dataSource").value("Mẫu lịch trình dự phòng"));
        long planCount = count("itineraries");
        long itemCount = count("itinerary_items");
        mvc.perform(post(API + "/generate").header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON).content(PLAN))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.error.message").value("Dữ liệu từ AI không hợp lệ."));
        assertThat(count("itineraries")).isEqualTo(planCount);
        assertThat(count("itinerary_items")).isEqualTo(itemCount);
    }

    @Test
    void adjacentSlotsPersistButInvalidBatchAndOverlappingEditDoNotChangeData() throws Exception {
        String owner = register();
        long originalPlans = count("itineraries"), originalItems = count("itinerary_items");
        String batch = """
                {"title":"Hai hoạt động","planDate":"2027-01-08","items":[
                 {"title":"A","startTimeUtc":"2027-01-08T09:00:00+07:00","endTimeUtc":"2027-01-08T10:00:00+07:00","estimatedCost":0},
                 {"title":"B","startTimeUtc":"2027-01-08T10:00:00+07:00","endTimeUtc":"2027-01-08T11:00:00+07:00","estimatedCost":0}]}
                """;
        mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(batch.replace("\"title\":\"B\",", "")))
                .andExpect(status().isBadRequest());
        mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(batch.replace("\"title\":\"B\",\"startTimeUtc\":\"2027-01-08T10", "\"title\":\"B\",\"startTimeUtc\":\"2027-01-08T09")))
                .andExpect(status().isConflict());
        assertThat(count("itineraries")).isEqualTo(originalPlans);
        assertThat(count("itinerary_items")).isEqualTo(originalItems);

        JsonNode created = data(mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON).content(batch))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
        String path = API + "/" + created.path("id").asLong();
        long itemId = created.at("/items/1/id").asLong();
        mvc.perform(get(path).header("Authorization", register())).andExpect(status().isForbidden());
        mvc.perform(put(path + "/items/" + itemId).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2027-01-08T09:30:00+07:00\"}"))
                .andExpect(status().isConflict());
        mvc.perform(put(path).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"CONFIRMED\"}")).andExpect(status().isOk());
        mvc.perform(get(path).header("Authorization", owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andExpect(jsonPath("$.data.items[1].startTimeUtc").value("2027-01-08T03:00:00Z"));
    }

    @Test
    void membersCanEditGroupPlansAndOutsidersCannotReadOrWriteThem() throws Exception {
        String owner = register(), member = register(), outsider = register();
        long groupId = data(mvc.perform(post("/api/v1/groups").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Nhóm lên kế hoạch\"}")).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray())
                .path("id").asLong();
        String groupPlan = PLAN.replaceFirst("\\{", "{\"groupId\":" + groupId + ",");
        mvc.perform(post(API + "/generate").header("Authorization", outsider).contentType(MediaType.APPLICATION_JSON).content(groupPlan))
                .andExpect(status().isForbidden());
        var invite = data(mvc.perform(post("/api/v1/groups/" + groupId + "/invites").header("Authorization", owner)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("inviteType", "MEMBER_JOIN",
                                "expiresAt", java.time.Instant.now().plusSeconds(3600).toString(), "maxUses", 1))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
        String url = invite.path("inviteUrl").asText();
        mvc.perform(post("/api/v1/public/invites/" + url.substring(url.lastIndexOf('/') + 1) + "/accept")
                        .header("Authorization", member)).andExpect(status().isOk());
        var plan = data(mvc.perform(post(API + "/generate").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(groupPlan)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
        String path = API + "/" + plan.path("id").asLong();
        String item = path + "/items/" + plan.at("/items/0/id").asLong();
        String budget = path + "/budget";
        String expense = "{\"title\":\"Vé\",\"category\":\"TICKET\",\"estimatedAmount\":100000}";
        mvc.perform(put(budget).header("Authorization", member).contentType(MediaType.APPLICATION_JSON)
                .content("{\"budgetLimit\":100000}")).andExpect(status().isOk());
        mvc.perform(post(budget + "/items").header("Authorization", member).contentType(MediaType.APPLICATION_JSON)
                .content(expense)).andExpect(status().isCreated());
        JsonNode savedBudget = readPlan(owner, budget);
        assertThat(savedBudget.get("totalEstimated").asLong()).isEqualTo(100000);
        mvc.perform(get(budget).header("Authorization", outsider)).andExpect(status().isForbidden());
        mvc.perform(post(budget + "/items").header("Authorization", outsider).contentType(MediaType.APPLICATION_JSON)
                .content(expense)).andExpect(status().isForbidden());
        mvc.perform(get(path).header("Authorization", member)).andExpect(status().isOk());
        mvc.perform(put(item).header("Authorization", member).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Hoạt động nhóm đã sửa\"}"))
                .andExpect(status().isOk());
        mvc.perform(put(path).header("Authorization", member).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"CONFIRMED\"}")).andExpect(status().isForbidden());
        assertThat(readPlan(member, budget)).isEqualTo(savedBudget);
        mvc.perform(patch(item + "/lock").header("Authorization", member).contentType(MediaType.APPLICATION_JSON)
                .content("{\"locked\":true}")).andExpect(status().isOk());
        mvc.perform(post(path + "/regenerate").header("Authorization", member)).andExpect(status().isOk());
        assertThat(readPlan(owner, budget)).isEqualTo(savedBudget);
        mvc.perform(get(path).header("Authorization", outsider)).andExpect(status().isForbidden());
        mvc.perform(put(item).header("Authorization", outsider).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Sửa trái quyền\"}")).andExpect(status().isForbidden());
    }

    @Test
    void lockAndRegeneratePersistOnlyNewUnlockedContent() throws Exception {
        String owner = register();
        JsonNode created = createThreeActivities(owner);
        String path = API + "/" + created.path("id").asLong();
        String item = path + "/items/" + created.at("/items/1/id").asLong();
        String lock = item + "/lock";
        long firstId = created.at("/items/0/id").asLong();
        long middleId = created.at("/items/1/id").asLong();
        jdbc.update("UPDATE itinerary_items SET latitude = 21, longitude = 105 WHERE id IN (?, ?)", firstId, middleId);

        mvc.perform(patch(lock).header("Authorization", register()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"locked\":true}")).andExpect(status().isForbidden());
        mvc.perform(patch(lock).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isBadRequest());
        JsonNode locked = lockMiddle(owner, lock);
        mvc.perform(put(item).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Sửa hoạt động đã khóa\"}")).andExpect(status().isConflict());
        mvc.perform(delete(item).header("Authorization", owner)).andExpect(status().isConflict());
        mvc.perform(put(path).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"CONFIRMED\"}")).andExpect(status().isOk());
        mvc.perform(post(path + "/regenerate").header("Authorization", register())).andExpect(status().isForbidden());

        JsonNode regenerated = data(mvc.perform(post(path + "/regenerate").header("Authorization", owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.data.items.length()").value(3)).andReturn().getResponse().getContentAsByteArray());
        assertThat(regenerated.at("/items/1")).isEqualTo(locked.at("/items/1"));
        assertThat(regenerated.at("/items/0/title").asText()).isEqualTo("Khám phá Cà phê Yên");
        assertThat(regenerated.at("/items/2/title").asText()).isEqualTo("Khám phá Cà phê Sân Nhỏ (mẫu)");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM itinerary_items WHERE id = ? AND latitude IS NULL AND longitude IS NULL",
                Long.class, firstId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM itinerary_items WHERE id = ? AND latitude = 21 AND longitude = 105",
                Long.class, middleId)).isEqualTo(1);
        assertThat(readPlan(owner, path)).isEqualTo(regenerated);

        mvc.perform(patch(lock).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"isLocked\":false}")).andExpect(status().isOk()).andExpect(jsonPath("$.data.items[1].locked").value(false));
        assertThat(readPlan(owner, path).at("/items/1/locked").asBoolean()).isFalse();
    }

    @Test
    void overlappingRegenerationAndFallbackLeaveSavedTimelineUntouched() throws Exception {
        String owner = register();
        JsonNode created = createThreeActivities(owner);
        String path = API + "/" + created.path("id").asLong();
        JsonNode before = lockMiddle(owner, path + "/items/" + created.at("/items/1/id").asLong() + "/lock");
        var overlapping = output("""
                {"items":[
                 {"title":"Trùng giờ đã khóa","start":"2027-01-08T02:30:00Z","end":"2027-01-08T03:30:00Z"},
                 {"title":"Hoạt động thay thế","start":"2027-01-08T04:00:00Z","end":"2027-01-08T05:00:00Z"}]}
                """);
        doReturn(overlapping).when(ai).generateItinerary(any());

        mvc.perform(post(path + "/regenerate").header("Authorization", owner))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("EXTERNAL_SERVICE_UNAVAILABLE"))
                .andExpect(jsonPath("$.error.message").value("Dữ liệu từ AI không hợp lệ. Lịch trình đã lưu được giữ nguyên."));
        assertThat(readPlan(owner, path)).isEqualTo(before);

        doReturn(overlapping).doCallRealMethod().when(ai).generateItinerary(any());
        JsonNode fallback = data(mvc.perform(post(path + "/regenerate").header("Authorization", owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Dữ liệu từ AI không hợp lệ. Đã dùng phương án dự phòng cho phần chưa khóa."))
                .andReturn().getResponse().getContentAsByteArray());
        assertThat(fallback.at("/items/1")).isEqualTo(before.at("/items/1"));
        assertThat(fallback.at("/items/0/title").asText()).isEqualTo("Khám phá Cà phê Yên");
        assertThat(readPlan(owner, path)).isEqualTo(fallback);
    }

    private JsonNode createThreeActivities(String owner) throws Exception {
        return data(mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content(THREE_ACTIVITIES)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
    }

    private JsonNode lockMiddle(String owner, String lock) throws Exception {
        return data(mvc.perform(patch(lock).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"locked\":true}")).andExpect(status().isOk()).andExpect(jsonPath("$.data.items[1].locked").value(true))
                .andReturn().getResponse().getContentAsByteArray());
    }

    private JsonNode readPlan(String owner, String path) throws Exception {
        return data(mvc.perform(get(path).header("Authorization", owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }

    private AiClient.Output output(String input) throws Exception { return new AiClient.Output(json.readTree(input), 0); }

    private JsonNode data(byte[] input) throws Exception { return json.readTree(input).path("data"); }

    private long count(String table) { return jdbc.queryForObject("SELECT COUNT(*) FROM " + table, Long.class); }

    String register() throws Exception {
        byte[] response = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", UUID.randomUUID() + "@example.test",
                                "password", "Test-" + UUID.randomUUID(), "fullName", "Kiểm thử kế hoạch"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return "Bearer " + json.readTree(response).at("/data/accessToken").asText();
    }
}
