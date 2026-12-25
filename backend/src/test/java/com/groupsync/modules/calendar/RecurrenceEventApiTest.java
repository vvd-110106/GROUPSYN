package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.repository.EventRepository;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_recurrence_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class RecurrenceEventApiTest {

    private static final String EVENTS = "/api/v1/events";

    @Autowired
    protected MockMvc mvc;

    @Autowired
    protected ObjectMapper json;

    @Autowired
    protected JdbcTemplate jdbc;

    @Autowired
    protected EventRepository eventRepository;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @Test
    void createsDailyAndWeeklySeriesWithRemindersAndQueriesRangeWithoutDuplicates() throws Exception {
        String owner = register();
        // Lặp hằng tuần T2 & T4 lúc 19:00-21:00 giờ VN (12:00Z-14:00Z), 4 buổi
        byte[] payload = recurringEvent(
                "Họp nhóm tuần", "2035-01-01T12:00:00Z", "2035-01-01T14:00:00Z",
                Map.of("frequency", "WEEKLY", "intervalValue", 1,
                        "daysOfWeek", List.of("MON", "WED"), "maxOccurrences", 4));

        byte[] createdBytes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.seriesCount").value(4))
                .andExpect(jsonPath("$.data.recurrenceRule.frequency").value("WEEKLY"))
                .andExpect(jsonPath("$.data.recurrenceRule.daysOfWeek[0]").value("MON"))
                .andExpect(jsonPath("$.data.recurrenceRule.daysOfWeek[1]").value("WED"))
                .andReturn().getResponse().getContentAsByteArray();

        long ruleId = json.readTree(createdBytes).at("/data/recurrenceRuleId").asLong();
        assertThat(ruleId).isPositive();

        // Xác minh 4 bản ghi sự kiện & 4 lời nhắc PENDING trong DB
        Integer eventCount = jdbc.queryForObject(
                "select count(*) from events where recurrence_rule_id = ?", Integer.class, ruleId);
        Integer reminderCount = jdbc.queryForObject(
                "select count(*) from event_reminders r join events e on e.id = r.event_id "
                        + "where e.recurrence_rule_id = ? and r.status = 'PENDING'",
                Integer.class, ruleId);
        assertThat(eventCount).isEqualTo(4);
        assertThat(reminderCount).isEqualTo(4);

        // Truy vấn chỉ chứa 2 buổi đầu (2035-01-01 là Thứ Hai, 01-03 là Thứ Tư, 01-08 là Thứ Hai tuần sau)
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2035-01-01T00:00:00Z")
                        .param("to", "2035-01-05T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].startTimeUtc").value("2035-01-01T12:00:00Z"))
                .andExpect(jsonPath("$.data[1].startTimeUtc").value("2035-01-03T12:00:00Z"))
                .andExpect(jsonPath("$.data[0].seriesCount").value(4));

        // Khoảng trống không chứa lần xuất hiện nào
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2035-02-01T00:00:00Z")
                        .param("to", "2035-02-05T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));

        // Chạm đúng biên kết thúc buổi 1 (14:00Z) không trả về buổi 1
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2035-01-01T14:00:00Z")
                        .param("to", "2035-01-03T12:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
    }

    @Test
    void handlesOvernightAcrossMonthYearAndLeapYearAndUntilDateInclusive() throws Exception {
        String owner = register();
        // 23:30-01:15 VN (16:30Z-18:15Z) lặp hằng ngày từ 2028-02-28 đến hết 2028-03-01 (qua 29/02 nhuận)
        byte[] payload = recurringEvent(
                "Trực đêm", "2028-02-28T16:30:00Z", "2028-02-28T18:15:00Z",
                Map.of("frequency", "DAILY", "intervalValue", 1, "untilDateUtc", "2028-03-01T16:59:59Z"));

        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.seriesCount").value(3));

        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2028-02-28T00:00:00Z")
                        .param("to", "2028-03-03T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3))
                .andExpect(jsonPath("$.data[0].startTimeUtc").value("2028-02-28T16:30:00Z"))
                .andExpect(jsonPath("$.data[0].endTimeUtc").value("2028-02-28T18:15:00Z"))
                .andExpect(jsonPath("$.data[1].startTimeUtc").value("2028-02-29T16:30:00Z"))
                .andExpect(jsonPath("$.data[1].endTimeUtc").value("2028-02-29T18:15:00Z"))
                .andExpect(jsonPath("$.data[2].startTimeUtc").value("2028-03-01T16:30:00Z"))
                .andExpect(jsonPath("$.data[2].endTimeUtc").value("2028-03-01T18:15:00Z"));
    }

    @Test
    void enforcesSingleVsSeriesUpdateAndDeleteWithoutAffectingSiblingsUnintentionally() throws Exception {
        String owner = register();
        String other = register();

        byte[] createdBytes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Học ngoại ngữ", "2035-03-01T01:00:00Z", "2035-03-01T02:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsByteArray();

        long ruleId = json.readTree(createdBytes).at("/data/recurrenceRuleId").asLong();
        JsonNode list = json.readTree(mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).at("/data");
        long id1 = list.get(0).get("id").asLong();
        long id2 = list.get(1).get("id").asLong();
        long id3 = list.get(2).get("id").asLong();

        // Tài khoản khác bị chặn 403 trên cả SINGLE và SERIES
        mvc.perform(put(EVENTS + "/{id}", id2).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, other)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Sửa trái phép\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(delete(EVENTS + "/{id}", id2).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isForbidden());

        // Sửa mặc định (SINGLE) trên buổi 2 không đổi buổi 1 & buổi 3
        mvc.perform(put(EVENTS + "/{id}", id2).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Buổi 2 riêng\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Buổi 2 riêng"))
                .andExpect(jsonPath("$.data.seriesCount").value(3));
        mvc.perform(get(EVENTS + "/{id}", id1).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Học ngoại ngữ"));

        // Sửa SERIES đổi tiêu đề + dịch giờ thêm 30 phút (giữ nguyên rule không đẩy ngày buổi 1)
        mvc.perform(put(EVENTS + "/{id}", id2).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Học tiếng Anh\",\"startTimeUtc\":\"2035-03-02T01:30:00Z\","
                                + "\"endTimeUtc\":\"2035-03-02T03:00:00Z\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(3));

        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].title").value("Học tiếng Anh"))
                .andExpect(jsonPath("$.data[0].startTimeUtc").value("2035-03-01T01:30:00Z"))
                .andExpect(jsonPath("$.data[0].endTimeUtc").value("2035-03-01T03:00:00Z"))
                .andExpect(jsonPath("$.data[2].startTimeUtc").value("2035-03-03T01:30:00Z"));

        // Xóa SINGLE buổi 2 -> còn 2 buổi và rule vẫn tồn tại
        mvc.perform(delete(EVENTS + "/{id}", id2).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deletedCount").value(1));
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?", Integer.class, ruleId))
                .isEqualTo(2);

        // Xóa SERIES từ buổi 1 -> xóa sạch 2 buổi còn lại, xóa hết reminder và dọn recurrence_rules
        mvc.perform(delete(EVENTS + "/{id}", id1).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deletedCount").value(2));
        assertThat(jdbc.queryForObject("select count(*) from events where id in (?, ?)", Integer.class, id1, id3)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from recurrence_rules where id = ?", Integer.class, ruleId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id in (?, ?, ?)",
                Integer.class, id1, id2, id3)).isZero();
    }

    @Test
    void detectsConflictsAcrossRecurringOccurrencesAndSupportsExcludingOwnSeries() throws Exception {
        String owner = register();
        // Tạo sự kiện bận vào buổi thứ 2 của chuỗi dự kiến (2035-05-02 09:00-10:00 VN = 02:00Z-03:00Z)
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Lịch cố định buổi 2",
                                "category", "WORK",
                                "startTimeUtc", "2035-05-02T02:00:00Z",
                                "endTimeUtc", "2035-05-02T03:00:00Z",
                                "timezone", "Asia/Ho_Chi_Minh",
                                "allDay", false))))
                .andExpect(status().isCreated());

        // Kiểm tra xung đột chuỗi 3 ngày liên tiếp 02:30Z-03:30Z -> chỉ buổi 2 bị trùng!
        Map<String, Object> conflictReq = new HashMap<>();
        conflictReq.put("startTimeUtc", "2035-05-01T02:30:00Z");
        conflictReq.put("endTimeUtc", "2035-05-01T03:30:00Z");
        conflictReq.put("timezone", "Asia/Ho_Chi_Minh");
        conflictReq.put("recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3));

        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(conflictReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasConflict").value(true))
                .andExpect(jsonPath("$.data.conflictingOccurrenceCount").value(1))
                .andExpect(jsonPath("$.data.conflicts[0].title").value("Lịch cố định buổi 2"))
                .andExpect(jsonPath("$.data.suggestedSlots.length()").value(2));

        // Tạo chuỗi thực sự rồi kiểm tra xung đột khi sửa toàn chuỗi với excludeRecurrenceRuleId
        byte[] seriesBytes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi không trùng", "2035-06-01T02:00:00Z", "2035-06-01T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(seriesBytes).at("/data/recurrenceRuleId").asLong();

        Map<String, Object> selfCheck = new HashMap<>();
        selfCheck.put("startTimeUtc", "2035-06-01T02:00:00Z");
        selfCheck.put("endTimeUtc", "2035-06-01T03:00:00Z");
        selfCheck.put("timezone", "Asia/Ho_Chi_Minh");
        selfCheck.put("recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3));
        selfCheck.put("excludeRecurrenceRuleId", ruleId);

        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(selfCheck)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasConflict").value(false))
                .andExpect(jsonPath("$.data.conflictingOccurrenceCount").value(0));
    }

    @Test
    void rejectsInvalidRecurrenceWithoutPersistingPartialRowsAndSharesOccurrencesSafely() throws Exception {
        String owner = register();
        long beforeRules = jdbc.queryForObject("select count(*) from recurrence_rules", Long.class);
        long beforeEvents = jdbc.queryForObject("select count(*) from events", Long.class);

        // Vượt giới hạn 52 lần -> 400 và không sinh bất kỳ dòng nào trong DB
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Vượt giới hạn", "2035-07-01T01:00:00Z", "2035-07-01T02:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 53))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        assertThat(jdbc.queryForObject("select count(*) from recurrence_rules", Long.class)).isEqualTo(beforeRules);
        assertThat(jdbc.queryForObject("select count(*) from events", Long.class)).isEqualTo(beforeEvents);

        // Tạo chuỗi 2 buổi và kiểm tra Calendar Sharing (FREE_BUSY ẩn tiêu đề, ICS xuất đủ 2 VEVENT)
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Lịch riêng tư lặp", "2035-07-10T01:00:00Z", "2035-07-10T02:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 2))))
                .andExpect(status().isCreated());

        byte[] shareRes = mvc.perform(post("/api/v1/shares").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"permission\":\"FREE_BUSY\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        String token = json.readTree(shareRes).at("/data/shareUrl").asText().replace("/shared/", "");

        mvc.perform(get("/api/v1/public/shares/{token}", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.events.length()").value(2))
                .andExpect(jsonPath("$.data.events[0].title").doesNotExist());

        String ics = mvc.perform(get("/api/v1/public/shares/{token}/ics", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(ics.split("BEGIN:VEVENT", -1).length - 1).isEqualTo(2);
        assertThat(ics).doesNotContain("Lịch riêng tư lặp");
    }

    @Test
    void upgradesSingleEventRegeneratesAndStopsSeriesAndEnforcesMaxCap52InDatabase() throws Exception {
        String owner = register();
        // 1. Tạo sự kiện đơn, rồi nâng cấp thành chuỗi lặp hằng ngày 3 buổi
        byte[] singleRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Chạy bộ",
                                "category", "HEALTH",
                                "startTimeUtc", "2035-08-01T00:00:00Z",
                                "endTimeUtc", "2035-08-01T01:00:00Z",
                                "timezone", "Asia/Ho_Chi_Minh",
                                "allDay", false))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long id = json.readTree(singleRes).at("/data/id").asLong();

        byte[] upgraded = mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(3))
                .andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(upgraded).at("/data/recurrenceRuleId").asLong();

        // Đổi quy tắc trên scope=SINGLE bị chặn để tránh hiểu nhầm
        mvc.perform(put(EVENTS + "/{id}", id).param("scope", "SINGLE").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of("frequency", "WEEKLY", "intervalValue", 1, "maxOccurrences", 4)))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Scope không hợp lệ bị chặn 400
        mvc.perform(delete(EVENTS + "/{id}", id).param("scope", "ALL").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isBadRequest());

        // Tái sinh chuỗi trên scope=SERIES sang lặp hằng tuần 4 buổi
        mvc.perform(put(EVENTS + "/{id}", id).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of(
                                        "frequency", "WEEKLY", "intervalValue", 1,
                                        "daysOfWeek", List.of("WED", "FRI"), "maxOccurrences", 4)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(4));
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?", Integer.class, ruleId))
                .isEqualTo(4);

        // Ngừng lặp toàn chuỗi (recurrenceRule=null trên scope=SERIES) -> chỉ giữ sự kiện hiện tại và dọn rule
        mvc.perform(put(EVENTS + "/{id}", id).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"recurrenceRule\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.recurrenceRuleId").doesNotExist())
                .andExpect(jsonPath("$.data.seriesCount").doesNotExist());
        assertThat(jdbc.queryForObject("select count(*) from recurrence_rules where id = ?", Integer.class, ruleId))
                .isZero();

        // 2. Xác minh biên tối đa 52 buổi được lưu thật qua CHECK constraint MySQL
        byte[] cap52 = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi tối đa 52", "2035-09-01T01:00:00Z", "2035-09-01T02:00:00Z",
                                Map.of("frequency", "WEEKLY", "intervalValue", 1, "maxOccurrences", 52))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.seriesCount").value(52))
                .andReturn().getResponse().getContentAsByteArray();
        long capRuleId = json.readTree(cap52).at("/data/recurrenceRuleId").asLong();
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?", Integer.class, capRuleId))
                .isEqualTo(52);
    }

    @Test
    void preservesPastInProgressCompletedAndCancelledOccurrencesAndSentRemindersOnSeriesEditAndDelete() throws Exception {
        String owner = register();
        // Tạo chuỗi 5 buổi hằng ngày vào năm 2035 rồi đưa buổi 1 về quá khứ (đã gửi reminder),
        // buổi 2 đang diễn ra, buổi 3 COMPLETED, buổi 4 & 5 là tương lai SCHEDULED.
        byte[] created = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi hỗn hợp", "2035-10-01T02:00:00Z", "2035-10-01T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 5))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(created).at("/data/recurrenceRuleId").asLong();

        JsonNode list = json.readTree(mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).at("/data");
        long idPast = list.get(0).get("id").asLong();
        long idInProgress = list.get(1).get("id").asLong();
        long idCompleted = list.get(2).get("id").asLong();
        long idFuture1 = list.get(3).get("id").asLong();
        long idFuture2 = list.get(4).get("id").asLong();

        // Đưa buổi 1 về quá khứ và đánh dấu reminder đã SENT; buổi 2 đang diễn ra; buổi 3 COMPLETED qua JPA để nhất quán UTC trên cả H2 và MySQL
        shiftEventTimesViaJpa(idPast, Instant.parse("2025-01-01T02:00:00Z"), Instant.parse("2025-01-01T03:00:00Z"));
        jdbc.update("update event_reminders set status = 'SENT', sent_at_utc = CURRENT_TIMESTAMP where event_id = ?", idPast);
        shiftEventTimesViaJpa(idInProgress, Instant.parse("2025-01-02T02:00:00Z"), Instant.parse("2036-01-02T03:00:00Z"));
        jdbc.update("update events set status = 'COMPLETED' where id = ?", idCompleted);

        // 1. Sửa SERIES giữ nguyên rule từ buổi tương lai #4: chỉ buổi #4 và #5 thay đổi
        mvc.perform(put(EVENTS + "/{id}", idFuture1).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Chuỗi cập nhật tương lai\",\"startTimeUtc\":\"2035-10-04T02:30:00Z\","
                                + "\"endTimeUtc\":\"2035-10-04T03:30:00Z\"}"))
                .andExpect(status().isOk());

        // Buổi quá khứ, đang diễn ra và COMPLETED phải được giữ nguyên cả tiêu đề, giờ, trạng thái và reminder SENT
        mvc.perform(get(EVENTS + "/{id}", idPast).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi hỗn hợp"))
                .andExpect(jsonPath("$.data.startTimeUtc").value("2025-01-01T02:00:00Z"));
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id = ?", String.class, idPast))
                .isEqualTo("SENT");
        mvc.perform(get(EVENTS + "/{id}", idInProgress).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi hỗn hợp"))
                .andExpect(jsonPath("$.data.startTimeUtc").value("2025-01-02T02:00:00Z"));
        mvc.perform(get(EVENTS + "/{id}", idCompleted).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi hỗn hợp"))
                .andExpect(jsonPath("$.data.status").value("COMPLETED"));
        mvc.perform(get(EVENTS + "/{id}", idFuture1).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi cập nhật tương lai"))
                .andExpect(jsonPath("$.data.startTimeUtc").value("2035-10-04T02:30:00Z"));
        mvc.perform(get(EVENTS + "/{id}", idFuture2).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi cập nhật tương lai"))
                .andExpect(jsonPath("$.data.startTimeUtc").value("2035-10-05T02:30:00Z"));

        // 2. Sửa SERIES đổi quy tắc lặp -> không xóa buổi quá khứ, đang diễn ra và COMPLETED
        mvc.perform(put(EVENTS + "/{id}", idFuture1).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of(
                                        "frequency", "WEEKLY", "intervalValue", 1,
                                        "daysOfWeek", List.of("THU", "SAT"), "maxOccurrences", 3)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(3));

        // 3 buổi lịch sử/đã đóng vẫn còn nguyên trong DB cùng reminder SENT
        assertThat(jdbc.queryForObject("select count(*) from events where id in (?, ?, ?)",
                Integer.class, idPast, idInProgress, idCompleted)).isEqualTo(3);
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id = ?", String.class, idPast))
                .isEqualTo("SENT");

        // 3. Tạo chuỗi mới 3 buổi (1 quá khứ, 1 CANCELLED, 1 tương lai SCHEDULED) -> DELETE SERIES chỉ xóa 1 buổi tương lai
        byte[] delSeriesRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi xóa an toàn", "2035-11-01T02:00:00Z", "2035-11-01T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long delRuleId = json.readTree(delSeriesRes).at("/data/recurrenceRuleId").asLong();
        List<Long> delIds = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by start_time_utc asc", Long.class, delRuleId);
        shiftEventTimesViaJpa(delIds.get(0), Instant.parse("2025-02-01T02:00:00Z"), Instant.parse("2025-02-01T03:00:00Z"));
        jdbc.update("update events set status = 'CANCELLED' where id = ?", delIds.get(1));

        mvc.perform(delete(EVENTS + "/{id}", delIds.get(2)).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deletedCount").value(1));

        assertThat(jdbc.queryForObject("select count(*) from events where id in (?, ?)",
                Integer.class, delIds.get(0), delIds.get(1))).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from events where id = ?", Integer.class, delIds.get(2))).isZero();
        assertThat(jdbc.queryForObject("select count(*) from recurrence_rules where id = ?", Integer.class, delRuleId)).isZero();

        // 4. Chuỗi không còn buổi tương lai hợp lệ -> sửa/xóa SERIES trả lỗi nghiệp vụ rõ ràng (409)
        byte[] closedSeries = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi đã qua hết", "2035-12-01T02:00:00Z", "2035-12-01T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 2))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long closedRuleId = json.readTree(closedSeries).at("/data/recurrenceRuleId").asLong();
        long closedEventId = json.readTree(closedSeries).at("/data/id").asLong();
        jdbc.update("update events set status = 'COMPLETED' where recurrence_rule_id = ?", closedRuleId);

        mvc.perform(put(EVENTS + "/{id}", closedEventId).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Không được phép\"}"))
                .andExpect(status().isConflict());
        mvc.perform(delete(EVENTS + "/{id}", closedEventId).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isConflict());
    }

    @Test
    void preservesLocalWallClockAcrossDstAndRequiresConfirmationWhenRegeneratingAfterSingleDelete() throws Exception {
        String owner = register();
        // 1. Bảo toàn giờ địa phương qua DST lùi giờ tại America/New_York (2028-11-05)
        byte[] dstCreated = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "title", "Họp DST",
                                "category", "WORK",
                                "startTimeUtc", "2028-11-04T13:00:00Z", // 09:00 EDT
                                "endTimeUtc", "2028-11-04T14:00:00Z",
                                "timezone", "America/New_York",
                                "allDay", false,
                                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3)))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long dstId1 = json.readTree(dstCreated).at("/data/id").asLong();
        long dstRuleId = json.readTree(dstCreated).at("/data/recurrenceRuleId").asLong();

        // Dời chuỗi sang ngày hôm sau vượt qua ranh giới DST (2028-11-05 09:00 EST = 14:00Z):
        // mọi buổi phải giữ nguyên 09:00 EST (14:00Z), không bị trôi sang 10:00 EST (15:00Z) do cộng Duration UTC +25h.
        mvc.perform(put(EVENTS + "/{id}", dstId1).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2028-11-05T14:00:00Z\",\"endTimeUtc\":\"2028-11-05T15:00:00Z\"}"))
                .andExpect(status().isOk());

        JsonNode dstEvents = json.readTree(mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2028-11-01T00:00:00Z").param("to", "2028-11-10T00:00:00Z"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).at("/data");
        List<String> dstStarts = new java.util.ArrayList<>();
        for (JsonNode ev : dstEvents) {
            if (ev.get("recurrenceRuleId").asLong() == dstRuleId) {
                dstStarts.add(ev.get("startTimeUtc").asText());
            }
        }
        assertThat(dstStarts).containsExactly(
                "2028-11-05T14:00:00Z",
                "2028-11-06T14:00:00Z",
                "2028-11-07T14:00:00Z");

        // 2. DEC-06: Xóa SINGLE buổi 2 -> giữ nguyên rule không tự khôi phục; đổi rule phải có confirmRegenerate=true
        byte[] seriesRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi kiểm tra ngoại lệ", "2035-04-10T02:00:00Z", "2035-04-10T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 4))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(seriesRes).at("/data/recurrenceRuleId").asLong();
        List<Long> ids = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by start_time_utc asc", Long.class, ruleId);

        mvc.perform(delete(EVENTS + "/{id}", ids.get(1)).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk());

        // Đổi tiêu đề giữ nguyên rule -> vẫn 3 buổi, không tự sinh lại buổi đã xóa
        mvc.perform(put(EVENTS + "/{id}", ids.get(0)).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Giữ ngoại lệ\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(3));

        // Đổi quy tắc mà chưa xác nhận -> bị chặn 409 CONFLICT
        byte[] ruleChangePayload = json.writeValueAsBytes(Map.of(
                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 2, "maxOccurrences", 4)));
        mvc.perform(put(EVENTS + "/{id}", ids.get(0)).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(ruleChangePayload))
                .andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?", Integer.class, ruleId))
                .isEqualTo(3);

        // Có confirmRegenerate=true -> cho phép tái sinh
        mvc.perform(put(EVENTS + "/{id}", ids.get(0)).param("scope", "SERIES").param("confirmRegenerate", "true")
                        .header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(ruleChangePayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seriesCount").value(4));
    }

    @Test
    void rejectsSelfOverlappingDecimalIntervalSingleOccurrenceUntilAndInvalidSeriesShiftWithRollback() throws Exception {
        String owner = register();
        long beforeEvents = jdbc.queryForObject("select count(*) from events", Long.class);

        // 1. Tự chồng lấn (DAILY 26 giờ)
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Tự chồng lấn", "2035-05-10T02:00:00Z", "2035-05-11T04:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // 2. intervalValue thập phân 1.5 -> 400
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Thập phân\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2035-05-10T02:00:00Z\",\"endTimeUtc\":\"2035-05-10T03:00:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"allDay\":false,"
                                + "\"recurrenceRule\":{\"frequency\":\"DAILY\",\"intervalValue\":1.5,\"maxOccurrences\":3}}"))
                .andExpect(status().isBadRequest());

        // 3. UNTIL đúng ngày bắt đầu (chỉ 1 buổi) -> 400
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Một buổi", "2035-05-10T02:00:00Z", "2035-05-10T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "untilDateUtc", "2035-05-10T16:59:59Z"))))
                .andExpect(status().isBadRequest());

        // 4. COUNT vượt 366 ngày (WEEKLY interval=30 x 52) -> 400
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("30 năm", "2035-05-10T02:00:00Z", "2035-05-10T03:00:00Z",
                                Map.of("frequency", "WEEKLY", "intervalValue", 30, "maxOccurrences", 52))))
                .andExpect(status().isBadRequest());

        assertThat(jdbc.queryForObject("select count(*) from events", Long.class)).isEqualTo(beforeEvents);

        // 5. Sửa SERIES kéo dài thời lượng thành 26 giờ trên chuỗi DAILY interval=1 -> 400 và rollback hoàn toàn
        byte[] okSeries = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi hợp lệ", "2035-05-20T02:00:00Z", "2035-05-20T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long okId = json.readTree(okSeries).at("/data/id").asLong();

        mvc.perform(put(EVENTS + "/{id}", okId).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Không được lưu\",\"startTimeUtc\":\"2035-05-20T02:00:00Z\","
                                + "\"endTimeUtc\":\"2035-05-21T04:00:00Z\"}"))
                .andExpect(status().isBadRequest());

        // Kiểm tra dữ liệu ban đầu không bị sửa nửa chừng
        mvc.perform(get(EVENTS + "/{id}", okId).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Chuỗi hợp lệ"))
                .andExpect(jsonPath("$.data.endTimeUtc").value("2035-05-20T03:00:00Z"));
    }

    @Test
    void handlesConcurrentSeriesAndSingleMutationsWithoutDeadlock() throws Exception {
        String owner = register();

        // 1. UPDATE SERIES đồng thời với UPDATE SERIES trên hai buổi khác nhau (5 vòng)
        for (int round = 0; round < 5; round++) {
            SeriesFixture fixture = createThreeOccurrenceSeries(owner, "2036-01-0" + (round + 1) + "T02:00:00Z");
            List<Integer> statuses = runConcurrently(
                    () -> putEvent(owner, fixture.ids.get(0), "SERIES", "{\"title\":\"Cập nhật A\"}"),
                    () -> putEvent(owner, fixture.ids.get(2), "SERIES", "{\"title\":\"Cập nhật B\"}")
            );
            assertThat(statuses).containsExactlyInAnyOrder(200, 200);
            List<String> titles = jdbc.queryForList(
                    "select title from events where recurrence_rule_id = ?", String.class, fixture.ruleId);
            assertThat(titles).hasSize(3);
            assertThat(Set.copyOf(titles)).hasSize(1);
            assertThat(titles.get(0)).isIn("Cập nhật A", "Cập nhật B");
        }

        // 2. UPDATE SERIES đồng thời với DELETE SERIES trên hai buổi khác nhau
        for (int round = 0; round < 5; round++) {
            SeriesFixture fixture = createThreeOccurrenceSeries(owner, "2036-02-0" + (round + 1) + "T02:00:00Z");
            List<Integer> statuses = runConcurrently(
                    () -> putEvent(owner, fixture.ids.get(0), "SERIES", "{\"title\":\"Đang sửa khi xóa\"}"),
                    () -> deleteEvent(owner, fixture.ids.get(2), "SERIES")
            );
            assertThat(statuses).allSatisfy(code -> assertThat(code).isIn(200, 404));
            assertThat(statuses.get(1)).isEqualTo(200);
            assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?",
                    Integer.class, fixture.ruleId)).isZero();
            assertThat(jdbc.queryForObject("select count(*) from recurrence_rules where id = ?",
                    Integer.class, fixture.ruleId)).isZero();
            assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id in (?, ?, ?)",
                    Integer.class, fixture.ids.get(0), fixture.ids.get(1), fixture.ids.get(2))).isZero();
        }

        // 3. DELETE SERIES đồng thời với DELETE SERIES trên hai buổi khác nhau
        for (int round = 0; round < 5; round++) {
            SeriesFixture fixture = createThreeOccurrenceSeries(owner, "2036-03-0" + (round + 1) + "T02:00:00Z");
            List<Integer> statuses = runConcurrently(
                    () -> deleteEvent(owner, fixture.ids.get(0), "SERIES"),
                    () -> deleteEvent(owner, fixture.ids.get(2), "SERIES")
            );
            assertThat(statuses).containsExactlyInAnyOrder(200, 404);
            assertThat(jdbc.queryForObject("select count(*) from recurrence_rules where id = ?",
                    Integer.class, fixture.ruleId)).isZero();
            assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id in (?, ?, ?)",
                    Integer.class, fixture.ids.get(0), fixture.ids.get(1), fixture.ids.get(2))).isZero();
        }

        // 4. UPDATE SINGLE đồng thời với UPDATE SERIES trên hai buổi khác nhau
        for (int round = 0; round < 5; round++) {
            SeriesFixture fixture = createThreeOccurrenceSeries(owner, "2036-04-0" + (round + 1) + "T02:00:00Z");
            List<Integer> statuses = runConcurrently(
                    () -> putEvent(owner, fixture.ids.get(1), "SINGLE", "{\"title\":\"Sửa riêng buổi 2\"}"),
                    () -> putEvent(owner, fixture.ids.get(0), "SERIES", "{\"title\":\"Sửa toàn chuỗi\"}")
            );
            assertThat(statuses).containsExactlyInAnyOrder(200, 200);
            assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?",
                    Integer.class, fixture.ruleId)).isEqualTo(3);
            assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id in (?, ?, ?) and status = 'PENDING'",
                    Integer.class, fixture.ids.get(0), fixture.ids.get(1), fixture.ids.get(2))).isEqualTo(3);
        }

        // 5. Hai UPDATE SINGLE đồng thời trên hai buổi khác nhau trong cùng chuỗi
        SeriesFixture sameSeries = createThreeOccurrenceSeries(owner, "2036-05-01T02:00:00Z");
        List<Integer> singleStatuses = runConcurrently(
                () -> putEvent(owner, sameSeries.ids.get(0), "SINGLE", "{\"title\":\"Buổi 1 độc lập\"}"),
                () -> putEvent(owner, sameSeries.ids.get(2), "SINGLE", "{\"title\":\"Buổi 3 độc lập\"}")
        );
        assertThat(singleStatuses).containsExactly(200, 200);
        assertThat(jdbc.queryForObject("select title from events where id = ?", String.class, sameSeries.ids.get(0)))
                .isEqualTo("Buổi 1 độc lập");
        assertThat(jdbc.queryForObject("select title from events where id = ?", String.class, sameSeries.ids.get(2)))
                .isEqualTo("Buổi 3 độc lập");

        // 6. Hai request đồng thời trên hai chuỗi khác nhau vận hành độc lập
        SeriesFixture seriesA = createThreeOccurrenceSeries(owner, "2036-06-01T02:00:00Z");
        SeriesFixture seriesB = createThreeOccurrenceSeries(owner, "2036-07-01T02:00:00Z");
        List<Integer> crossStatuses = runConcurrently(
                () -> putEvent(owner, seriesA.ids.get(0), "SERIES", "{\"title\":\"Chuỗi A độc lập\"}"),
                () -> putEvent(owner, seriesB.ids.get(0), "SERIES", "{\"title\":\"Chuỗi B độc lập\"}")
        );
        assertThat(crossStatuses).containsExactly(200, 200);
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ? and title = 'Chuỗi A độc lập'",
                Integer.class, seriesA.ruleId)).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ? and title = 'Chuỗi B độc lập'",
                Integer.class, seriesB.ruleId)).isEqualTo(3);
    }

    @Test
    void enforcesSingleEditSiblingOverlapAllowsTouchingAndTracksDeletedOccurrencesAcrossAllCases() throws Exception {
        String owner = register();

        // 1. VAL-004 (4.2): Sửa SINGLE chồng buổi trước/sau bị chặn + rollback, chạm biên & không tự xung đột được phép
        byte[] created = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi kiểm tra SINGLE", "2035-04-01T01:00:00Z", "2035-04-01T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(created).at("/data/recurrenceRuleId").asLong();
        List<Long> ids = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by start_time_utc asc", Long.class, ruleId);

        // Dời buổi 2 về chạm đúng biên cuối buổi 1 (03:00Z–05:00Z) -> hợp lệ
        mvc.perform(put(EVENTS + "/{id}", ids.get(1)).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2035-04-01T03:00:00Z\",\"endTimeUtc\":\"2035-04-01T05:00:00Z\"}"))
                .andExpect(status().isOk());

        // Sửa buổi 1 thành 01:00Z–04:00Z (chồng buổi sau) -> 400 và rollback hoàn toàn
        mvc.perform(put(EVENTS + "/{id}", ids.get(0)).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Không được lưu\",\"startTimeUtc\":\"2035-04-01T01:00:00Z\",\"endTimeUtc\":\"2035-04-01T04:00:00Z\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(get(EVENTS + "/{id}", ids.get(0)).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.title").value("Chuỗi kiểm tra SINGLE"))
                .andExpect(jsonPath("$.data.endTimeUtc").value("2035-04-01T03:00:00Z"));

        // Sửa buổi 2 thành 02:30Z–05:00Z (chồng buổi trước) -> 400
        mvc.perform(put(EVENTS + "/{id}", ids.get(1)).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2035-04-01T02:30:00Z\",\"endTimeUtc\":\"2035-04-01T05:00:00Z\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Sửa buổi 1 không chồng (chỉ đổi tiêu đề giữ nguyên 01:00Z–03:00Z) -> không tự xung đột chính nó -> 200
        mvc.perform(put(EVENTS + "/{id}", ids.get(0)).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Buổi 1 hợp lệ\",\"startTimeUtc\":\"2035-04-01T01:00:00Z\",\"endTimeUtc\":\"2035-04-01T03:00:00Z\"}"))
                .andExpect(status().isOk());

        // 2. DEC-06 (4.4): Chế độ UNTIL - sửa giờ buổi riêng KHÔNG bị nhầm là xóa; xóa buổi đầu PHẢI yêu cầu xác nhận
        byte[] untilRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi UNTIL", "2035-08-10T02:00:00Z", "2035-08-10T03:00:00Z",
                                Map.of("frequency", "DAILY", "intervalValue", 1, "untilDateUtc", "2035-08-13T16:59:59Z"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long untilRuleId = json.readTree(untilRes).at("/data/recurrenceRuleId").asLong();
        List<Long> untilIds = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by start_time_utc asc", Long.class, untilRuleId);

        // Sửa giờ riêng buổi đầu sang ngày hôm trước -> KHÔNG phải xóa -> đổi rule không cần confirmRegenerate
        mvc.perform(put(EVENTS + "/{id}", untilIds.get(0)).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2035-08-09T02:00:00Z\",\"endTimeUtc\":\"2035-08-09T03:00:00Z\"}"))
                .andExpect(status().isOk());
        mvc.perform(put(EVENTS + "/{id}", untilIds.get(0)).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 2, "maxOccurrences", 3)))))
                .andExpect(status().isOk());

        // Xóa buổi đầu của chuỗi mới -> đổi rule bắt buộc trả 409 RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED
        List<Long> regeneratedIds = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by start_time_utc asc", Long.class, untilRuleId);
        mvc.perform(delete(EVENTS + "/{id}", regeneratedIds.get(0)).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk());
        mvc.perform(put(EVENTS + "/{id}", regeneratedIds.get(1)).param("scope", "SERIES").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3)))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED"));

        // 3. VAL-012: Hai request tạo chuỗi lặp đồng thời cùng Idempotency-Key -> chỉ sinh đúng 1 rule, 4 event, 4 reminder
        String seriesKey = "idem-series-" + UUID.randomUUID();
        byte[] seriesPayload = recurringEvent("Chuỗi idempotent " + seriesKey,
                "2035-09-15T02:00:00Z", "2035-09-15T03:00:00Z",
                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 4));
        List<Integer> createStatuses = runConcurrently(
                () -> mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                                .header("Idempotency-Key", seriesKey)
                                .contentType(MediaType.APPLICATION_JSON).content(seriesPayload))
                        .andReturn().getResponse().getStatus(),
                () -> mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                                .header("Idempotency-Key", seriesKey)
                                .contentType(MediaType.APPLICATION_JSON).content(seriesPayload))
                        .andReturn().getResponse().getStatus()
        );
        assertThat(createStatuses).containsExactly(201, 201);
        assertThat(jdbc.queryForObject("select count(*) from events where title = ?", Integer.class,
                "Chuỗi idempotent " + seriesKey)).isEqualTo(4);
        assertThat(jdbc.queryForObject(
                "select count(distinct recurrence_rule_id) from events where title = ?", Integer.class,
                "Chuỗi idempotent " + seriesKey)).isOne();
    }

    private record SeriesFixture(long ruleId, List<Long> ids) {}

    private SeriesFixture createThreeOccurrenceSeries(String owner, String startUtc) throws Exception {
        String endUtc = java.time.Instant.parse(startUtc).plusSeconds(3600).toString();
        byte[] created = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(recurringEvent("Chuỗi đồng thời", startUtc, endUtc,
                                Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsByteArray();
        long ruleId = json.readTree(created).at("/data/recurrenceRuleId").asLong();
        List<Long> ids = jdbc.queryForList(
                "select id from events where recurrence_rule_id = ? order by id asc", Long.class, ruleId);
        return new SeriesFixture(ruleId, ids);
    }

    private int putEvent(String owner, long id, String scope, String body) throws Exception {
        return mvc.perform(put(EVENTS + "/{id}", id).param("scope", scope)
                        .header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andReturn().getResponse().getStatus();
    }

    private int deleteEvent(String owner, long id, String scope) throws Exception {
        return mvc.perform(delete(EVENTS + "/{id}", id).param("scope", scope)
                        .header(HttpHeaders.AUTHORIZATION, owner))
                .andReturn().getResponse().getStatus();
    }

    private static List<Integer> runConcurrently(Callable<Integer> first, Callable<Integer> second) throws Exception {
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var f1 = pool.submit(() -> {
                ready.countDown();
                go.await();
                return first.call();
            });
            var f2 = pool.submit(() -> {
                ready.countDown();
                go.await();
                return second.call();
            });
            ready.await();
            go.countDown();
            return List.of(f1.get(), f2.get());
        }
    }

    private void shiftEventTimesViaJpa(long eventId, Instant startUtc, Instant endUtc) {
        EventEntity entity = eventRepository.findById(eventId).orElseThrow();
        entity.setStartTimeUtc(startUtc);
        entity.setEndTimeUtc(endUtc);
        eventRepository.saveAndFlush(entity);
    }

    protected String register() throws Exception {
        byte[] response = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", UUID.randomUUID() + "@example.com",
                                "password", "Recur-" + UUID.randomUUID(),
                                "fullName", "Kiểm thử lịch lặp"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return "Bearer " + json.readTree(response).at("/data/accessToken").asText();
    }

    protected byte[] recurringEvent(String title, String startUtc, String endUtc, Map<String, Object> rule) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("title", title);
        body.put("category", "WORK");
        body.put("startTimeUtc", startUtc);
        body.put("endTimeUtc", endUtc);
        body.put("timezone", "Asia/Ho_Chi_Minh");
        body.put("allDay", false);
        body.put("reminderMinutes", 15);
        body.put("recurrenceRule", rule);
        return json.writeValueAsBytes(body);
    }
}
