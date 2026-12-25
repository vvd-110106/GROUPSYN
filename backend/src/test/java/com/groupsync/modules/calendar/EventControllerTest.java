package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.notification.ReminderJob;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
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
        "spring.datasource.url=jdbc:h2:mem:groupsync_calendar_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class EventControllerTest {

    private static final String NOTIFICATIONS = "/api/v1/notifications";
    private static final String EVENTS = "/api/v1/events";
    private static final String START = "2026-11-01T01:30:00-04:00";
    private static final String END = "2026-11-01T01:30:00-05:00";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @MockitoBean
    private AuthRateLimits rateLimits;

    @MockitoBean
    private Clock clock;

    @Autowired private EntityManager entityManager;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ReminderJob job;

    private static final Instant DEFAULT_NOW = Instant.parse("2026-10-01T00:00:00Z");
    private static final Instant DUE = Instant.parse("2035-04-01T16:50:00Z");

    @BeforeEach
    void resetClock() {
        pinClock(DEFAULT_NOW);
    }

    private void pinClock(Instant instant) {
        when(clock.instant()).thenReturn(instant);
        when(clock.getZone()).thenReturn(ZoneOffset.UTC);
    }

    private long schedule(String user) throws Exception {
        return create(user, "2035-04-01T17:05:00Z", "2035-04-01T18:00:00Z", "Asia/Ho_Chi_Minh");
    }

    private void change(String user, long id, String body) throws Exception {
        mvc.perform(put(EVENTS + "/" + id).header(HttpHeaders.AUTHORIZATION, user)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
    }

    private int sent(long event) {
        return jdbc.queryForObject("select count(*) from notifications where reference_id=?", Integer.class, event);
    }

    @Test
    void runsOnlyWhenDueAcrossMidnightAndOnceEvenWithTwoWorkers() throws Exception {
        String owner = register();
        long event = schedule(owner);
        job.runDue(DUE.minusSeconds(1));
        assertThat(sent(event)).isZero();
        var start = new CountDownLatch(1);
        try (var workers = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Void> run = () -> {
                start.await();
                job.runDue(DUE);
                return null;
            };
            var one = workers.submit(run);
            var two = workers.submit(run);
            start.countDown();
            one.get();
            two.get();
        }
        job.runDue(DUE.plusSeconds(42));
        assertThat(sent(event)).isOne();
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, event)).isEqualTo("SENT");
        mvc.perform(get(NOTIFICATIONS).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.items[0].body").value(org.hamcrest.Matchers.containsString("00:05")))
                .andExpect(jsonPath("$.data.items[0].referenceId").value(event));
    }

    @Test
    void reschedulesBeforeAndAfterSendingAndDoesNotSendAgainWhenMovedBack() throws Exception {
        String owner = register();
        long event = schedule(owner);
        change(owner, event, "{\"startTimeUtc\":\"2035-04-01T17:15:00Z\"}");
        job.runDue(DUE);
        assertThat(sent(event)).isZero();
        job.runDue(DUE.plusSeconds(647));
        assertThat(sent(event)).isOne();
        change(owner, event, "{\"startTimeUtc\":\"2035-04-02T17:05:00Z\",\"endTimeUtc\":\"2035-04-02T18:05:00Z\"}");
        job.runDue(DUE.plusSeconds(86400));
        assertThat(sent(event)).isEqualTo(2);
        change(owner, event, "{\"startTimeUtc\":\"2035-04-01T17:15:00Z\"}");
        job.runDue(DUE.plusSeconds(86401));
        assertThat(sent(event)).isEqualTo(2);
    }

    @Test
    void handlesLateCreationDisabledCancelledDeletedAndExpiredEvents() throws Exception {
        String owner = register();
        long late = schedule(owner);
        long disabled = schedule(owner);
        long cancelled = schedule(owner);
        long deleted = schedule(owner);
        change(owner, disabled, "{\"reminderMinutes\":null}");
        change(owner, cancelled, "{\"status\":\"CANCELLED\"}");
        mvc.perform(delete(EVENTS + "/" + deleted).header(HttpHeaders.AUTHORIZATION, owner)).andExpect(status().isOk());
        job.runDue(DUE.plusSeconds(700));
        assertThat(sent(late)).isOne();
        long expired = schedule(owner);
        job.runDue(DUE.plusSeconds(6000));
        assertThat(sent(cancelled) + sent(deleted) + sent(expired) + sent(disabled)).isZero();
    }

    @Test
    void isolatesAccountsAndMarksOneOrAllIdempotently() throws Exception {
        String owner = register();
        String other = register();
        long first = schedule(owner);
        schedule(owner);
        schedule(other);
        job.runDue(DUE);
        Long id = jdbc.queryForObject("select id from notifications where reference_id=?", Long.class, first);
        String read = NOTIFICATIONS + "/" + id + "/read";
        mvc.perform(get(NOTIFICATIONS)).andExpect(status().isUnauthorized());
        mvc.perform(patch(read)).andExpect(status().isUnauthorized());
        mvc.perform(patch(read).header(HttpHeaders.AUTHORIZATION, other)).andExpect(status().isNotFound());
        mvc.perform(get(NOTIFICATIONS).param("size", "1").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(org.hamcrest.Matchers.greaterThan(id.intValue())))
                .andExpect(jsonPath("$.data.unreadCount").value(2));
        for (int i = 0; i < 2; i++) {
            mvc.perform(patch(read).header(HttpHeaders.AUTHORIZATION, owner)).andExpect(status().isOk());
        }
        mvc.perform(get(NOTIFICATIONS).param("unreadOnly","true").header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(jsonPath("$.data.items.length()").value(1)).andExpect(jsonPath("$.data.unreadCount").value(1));
        mvc.perform(patch(NOTIFICATIONS + "/read-all").header(HttpHeaders.AUTHORIZATION, owner)).andExpect(status().isOk());
        mvc.perform(get(NOTIFICATIONS).header(HttpHeaders.AUTHORIZATION, owner)).andExpect(jsonPath("$.data.unreadCount").value(0));
        mvc.perform(get(NOTIFICATIONS).header(HttpHeaders.AUTHORIZATION, other)).andExpect(jsonPath("$.data.unreadCount").value(1));
    }

    @Test
    void schedulesDefaultReminderAndReturnsOnlyMyInbox() throws Exception {
        String owner = register();
        long id = create(owner, "2035-04-01T17:05:00Z", "2035-04-01T18:00:00Z", "Asia/Ho_Chi_Minh");
        Instant due = entityManager.createQuery("""
                select r.remindAtUtc from EventReminderEntity r
                where r.event.id = :id and r.status = 'PENDING'
                """, Instant.class).setParameter("id", id).getSingleResult();
        assertThat(due).isEqualTo(DUE);
        mvc.perform(get(NOTIFICATIONS).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.unreadCount").value(0));
    }

    @Test
    void ownerCanCreateReadUpdateAndDeleteAnEventAcrossTheDstFallback() throws Exception {
        String owner = register();
        long id = create(owner);

        mvc.perform(get(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.startTimeUtc").value("2026-11-01T05:30:00Z"))
                .andExpect(jsonPath("$.data.endTimeUtc").value("2026-11-01T06:30:00Z"))
                .andExpect(jsonPath("$.data.timezone").value("America/New_York"));

        mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Updated event\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Updated event"))
                .andExpect(jsonPath("$.data.startTimeUtc").value("2026-11-01T05:30:00Z"));

        mvc.perform(delete(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk());
        mvc.perform(get(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isNotFound());
    }

    @Test
    void listsOverlappingEventsAcrossMidnightAndExcludesTouchingBoundaries() throws Exception {
        String owner = register();
        create(owner, "2026-12-15T16:30:00Z", "2026-12-15T18:30:00Z", "Asia/Ho_Chi_Minh");

        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2026-12-15T17:00:00Z").param("to", "2026-12-16T17:00:00Z"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(1));
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2026-12-15T18:30:00Z"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("to", "2026-12-15T16:30:00Z"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
    }

    @Test
    void anotherUserCannotReadUpdateOrDeleteTheEvent() throws Exception {
        long id = create(register());
        String other = register();
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isForbidden());
        mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, other)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Unexpected edit\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(delete(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isForbidden());
    }

    @Test
    void rejectsInvalidTimeRangeAndTimezone() throws Exception {
        String owner = register();
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(event(END, START, "America/New_York")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(event(START, END, "Unknown/Timezone")))
                .andExpect(status().isBadRequest());
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner).param("from", "invalid"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void updateCanClearOptionalFieldsAndConflictCheckCanExcludeTheEventBeingEdited() throws Exception {
        String owner = register();
        long id = create(owner);
        mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":\"Keep this note\",\"reminderMinutes\":15}"))
                .andExpect(status().isOk());
        mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"location\":\"A room\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.description").value("Keep this note"))
                .andExpect(jsonPath("$.data.reminderMinutes").value(15));
        mvc.perform(put(EVENTS + "/{id}", id).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":null,\"location\":null,\"reminderMinutes\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.description").doesNotExist())
                .andExpect(jsonPath("$.data.location").doesNotExist())
                .andExpect(jsonPath("$.data.reminderMinutes").doesNotExist());
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("startTimeUtc", START, "endTimeUtc", END))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.hasConflict").value(true));
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "startTimeUtc", START, "endTimeUtc", END, "excludeEventId", id))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.hasConflict").value(false));
    }

    @Test
    void suggestsFullLengthSlotsThatFitBetweenTheCurrentUsersEvents() throws Exception {
        String owner = register();
        create(owner, "2026-12-16T12:00:00Z", "2026-12-16T12:30:00Z", "Asia/Ho_Chi_Minh");
        create(owner, "2026-12-16T12:30:00Z", "2026-12-16T12:45:00Z", "Asia/Ho_Chi_Minh");
        create(owner, "2026-12-16T13:00:00Z", "2026-12-16T13:30:00Z", "Asia/Ho_Chi_Minh");
        long cancelled = create(owner, "2026-12-16T13:30:00Z", "2026-12-16T14:30:00Z", "Asia/Ho_Chi_Minh");
        mvc.perform(put(EVENTS + "/{id}", cancelled).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"CANCELLED\"}"))
                .andExpect(status().isOk());
        create(register(), "2026-12-16T12:00:00Z", "2026-12-18T12:00:00Z", "Asia/Ho_Chi_Minh");

        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of(
                                "startTimeUtc", "2026-12-16T19:00:00+07:00", "endTimeUtc", "2026-12-16T19:30:00+07:00"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.conflicts.length()").value(1))
                .andExpect(jsonPath("$.data.suggestedSlots.length()").value(2))
                .andExpect(jsonPath("$.data.suggestedSlots[0].startTimeUtc").value("2026-12-16T13:30:00Z"))
                .andExpect(jsonPath("$.data.suggestedSlots[0].endTimeUtc").value("2026-12-16T14:00:00Z"))
                .andExpect(jsonPath("$.data.suggestedSlots[1].startTimeUtc").value("2026-12-16T14:00:00Z"))
                .andExpect(jsonPath("$.data.suggestedSlots[1].endTimeUtc").value("2026-12-16T14:30:00Z"));
    }

    @Test
    void suggestsAcrossVietnamMidnightAndCanReturnNoSuggestion() throws Exception {
        String owner = register();
        create(owner, "2026-12-16T16:00:00Z", "2026-12-16T16:45:00Z", "Asia/Ho_Chi_Minh");
        byte[] window = json.writeValueAsBytes(Map.of(
                "startTimeUtc", "2026-12-16T23:30:00+07:00", "endTimeUtc", "2026-12-17T00:00:00+07:00"));
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(window))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.hasConflict").value(true))
                .andExpect(jsonPath("$.data.suggestedSlots[0].startTimeUtc").value("2026-12-16T16:45:00Z"))
                .andExpect(jsonPath("$.data.suggestedSlots[0].endTimeUtc").value("2026-12-16T17:15:00Z"));

        create(owner, "2026-12-16T17:00:00Z", "2026-12-18T17:00:00Z", "Asia/Ho_Chi_Minh");
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(window))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.hasConflict").value(true))
                .andExpect(jsonPath("$.data.suggestedSlots.length()").value(0));
    }

    @Test
    void enforcesPastTimeBoundariesAtExactControlledClockAndCrossTimezone() throws Exception {
        String owner = register();
        // Mốc chuẩn theo yêu cầu nghiệp vụ: 21:00 ngày 24/12/2026 Asia/Ho_Chi_Minh = 2026-12-24T14:00:00Z
        Instant fixedNow = Instant.parse("2026-12-24T14:00:00Z");
        pinClock(fixedNow);

        // Quá khứ (21/12, 22/12, 23/12, 24/12 08:00, 24/12 20:59), đúng hiện tại (21:00) và now - 1s đều bị từ chối
        String[][] rejected = {
                {"2026-12-21T09:00:00+07:00", "2026-12-21T10:00:00+07:00"},
                {"2026-12-22T09:00:00+07:00", "2026-12-22T10:00:00+07:00"},
                {"2026-12-23T09:00:00+07:00", "2026-12-23T10:00:00+07:00"},
                {"2026-12-24T08:00:00+07:00", "2026-12-24T09:00:00+07:00"},
                {"2026-12-24T20:59:00+07:00", "2026-12-24T21:30:00+07:00"},
                {"2026-12-24T21:00:00+07:00", "2026-12-24T22:00:00+07:00"},
                {fixedNow.minusSeconds(1).toString(), fixedNow.plusSeconds(3600).toString()},
                {fixedNow.toString(), fixedNow.plusSeconds(3600).toString()},
                // Múi giờ sự kiện khác (UTC / America/New_York) nhưng thời điểm UTC vẫn đã qua
                {"2026-12-24T09:00:00-05:00", "2026-12-24T10:00:00-05:00"}
        };
        for (String[] pair : rejected) {
            mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(event(pair[0], pair[1], "Asia/Ho_Chi_Minh")))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 24/12/2026 21:01 Asia/Ho_Chi_Minh, now + 1s và sự kiện qua nửa đêm đều hợp lệ
        create(owner, "2026-12-24T21:01:00+07:00", "2026-12-24T22:00:00+07:00", "Asia/Ho_Chi_Minh");
        create(owner, fixedNow.plusSeconds(1).toString(), fixedNow.plusSeconds(1800).toString(), "Asia/Ho_Chi_Minh");
        create(owner, "2026-12-24T23:30:00+07:00", "2026-12-25T01:00:00+07:00", "Asia/Ho_Chi_Minh");

        // Tình huống mở form lúc còn hợp lệ (21:01), nhưng khi submit đồng hồ Backend đã chuyển sang 21:02 -> từ chối
        pinClock(Instant.parse("2026-12-24T14:02:00Z"));
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("2026-12-24T21:01:00+07:00", "2026-12-24T22:00:00+07:00", "Asia/Ho_Chi_Minh")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void enforcesUpdatePastProtectionDurationBoundsStatusFormatAndFutureSuggestions() throws Exception {
        String owner = register();
        Instant fixedNow = Instant.parse("2026-12-24T14:00:00Z");
        pinClock(fixedNow);

        // 1. Kiểm tra biên thời lượng (0, âm, 720h hợp lệ, >720h từ chối), status và format khi tạo mới
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("2026-12-25T01:00:00Z", "2026-12-25T01:00:00Z", "Asia/Ho_Chi_Minh")))
                .andExpect(status().isBadRequest());
        create(owner, "2026-12-25T01:00:00Z", "2027-01-24T01:00:00Z", "Asia/Ho_Chi_Minh"); // Đúng 720 giờ (30 ngày)
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("2026-12-25T01:00:00Z", "2027-01-24T01:01:00Z", "Asia/Ho_Chi_Minh")))
                .andExpect(status().isBadRequest());

        for (String invalidStatus : new String[]{"COMPLETED", "CANCELLED"}) {
            Map<String, Object> body = new HashMap<>();
            body.put("title", "Trạng thái không hợp lệ");
            body.put("category", "PERSONAL");
            body.put("startTimeUtc", "2026-12-26T01:00:00Z");
            body.put("endTimeUtc", "2026-12-26T02:00:00Z");
            body.put("timezone", "Asia/Ho_Chi_Minh");
            body.put("status", invalidStatus);
            mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                            .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)))
                    .andExpect(status().isBadRequest());
        }

        Map<String, Object> badFormat = new HashMap<>();
        badFormat.put("title", "Hình thức sai");
        badFormat.put("category", "PERSONAL");
        badFormat.put("startTimeUtc", "2026-12-26T01:00:00Z");
        badFormat.put("endTimeUtc", "2026-12-26T02:00:00Z");
        badFormat.put("timezone", "Asia/Ho_Chi_Minh");
        badFormat.put("format", "HYBRID");
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(badFormat)))
                .andExpect(status().isBadRequest());

        // 2. Sự kiện tương lai không được dời về quá khứ
        long futureId = create(owner, "2026-12-26T01:00:00Z", "2026-12-26T02:00:00Z", "Asia/Ho_Chi_Minh");
        mvc.perform(put(EVENTS + "/{id}", futureId).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2026-12-24T13:00:00Z\",\"endTimeUtc\":\"2026-12-24T15:00:00Z\"}"))
                .andExpect(status().isBadRequest());

        // 3. Sự kiện đã bắt đầu (sau khi đồng hồ chạy qua) không được đổi thời gian, nhưng vẫn sửa ghi chú & đánh dấu COMPLETED
        pinClock(Instant.parse("2026-12-26T01:30:00Z"));
        mvc.perform(put(EVENTS + "/{id}", futureId).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startTimeUtc\":\"2026-12-27T01:00:00Z\",\"endTimeUtc\":\"2026-12-27T02:00:00Z\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put(EVENTS + "/{id}", futureId).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"description\":\"Ghi chú sau buổi họp\",\"status\":\"COMPLETED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.description").value("Ghi chú sau buổi họp"))
                .andExpect(jsonPath("$.data.status").value("COMPLETED"));

        // 4. Conflict suggestion không bao giờ gợi ý mốc <= now và vẫn giữ đủ thời lượng
        String suggestOwner = register();
        pinClock(fixedNow);
        create(suggestOwner, "2026-12-26T01:00:00Z", "2026-12-26T02:00:00Z", "Asia/Ho_Chi_Minh");
        Instant nowAtCheck = Instant.parse("2026-12-26T01:30:00Z");
        pinClock(nowAtCheck);
        byte[] conflictBytes = mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, suggestOwner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "startTimeUtc", "2026-12-26T01:15:00Z",
                                "endTimeUtc", "2026-12-26T02:15:00Z"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasConflict").value(true))
                .andReturn().getResponse().getContentAsByteArray();
        var suggested = json.readTree(conflictBytes).at("/data/suggestedSlots");
        assertThat(suggested.size()).isGreaterThan(0);
        for (var slot : suggested) {
            Instant slotStart = Instant.parse(slot.get("startTimeUtc").asText());
            Instant slotEnd = Instant.parse(slot.get("endTimeUtc").asText());
            assertThat(slotStart).isAfter(nowAtCheck);
            assertThat(java.time.Duration.between(slotStart, slotEnd)).isEqualTo(java.time.Duration.ofHours(1));
        }
    }

    @Test
    void enforcesIdempotencyForCreateEventIncludingConflictUserIsolationRollbackAndConcurrency() throws Exception {
        String userA = register();
        String userB = register();
        pinClock(Instant.parse("2026-12-24T14:00:00Z"));

        String key = "idem-" + UUID.randomUUID();
        byte[] payload = event("2026-12-28T02:00:00Z", "2026-12-28T03:00:00Z", "Asia/Ho_Chi_Minh");

        // 1. Cùng key + cùng payload -> không tạo bản ghi thứ hai
        byte[] firstRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long eventId = json.readTree(firstRes).at("/data/id").asLong();

        byte[] replayRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        assertThat(json.readTree(replayRes).at("/data/id").asLong()).isEqualTo(eventId);
        assertThat(jdbc.queryForObject("select count(*) from events where id = ?", Integer.class, eventId)).isOne();

        // 2. Cùng key + khác payload -> 409 IDEMPOTENCY_CONFLICT
        byte[] differentPayload = event("2026-12-28T04:00:00Z", "2026-12-28T05:00:00Z", "Asia/Ho_Chi_Minh");
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(differentPayload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("IDEMPOTENCY_CONFLICT"));

        // 3. Người dùng khác dùng cùng key -> tách biệt hoàn toàn, không lộ dữ liệu người khác
        byte[] otherRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userB)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        assertThat(json.readTree(otherRes).at("/data/id").asLong()).isNotEqualTo(eventId);

        // 4. Request lỗi rollback -> không lưu key hỏng, gửi lại bản hợp lệ với cùng key vẫn thành công
        String rollbackKey = "idem-rb-" + UUID.randomUUID();
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", rollbackKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("2026-12-20T02:00:00Z", "2026-12-20T03:00:00Z", "Asia/Ho_Chi_Minh")))
                .andExpect(status().isBadRequest());
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", rollbackKey)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated());

        // 5. Hai request đồng thời dùng cùng key -> chỉ tạo đúng 1 sự kiện và 1 reminder
        String concurrentKey = "idem-cc-" + UUID.randomUUID();
        byte[] concurrentBody = json.writeValueAsBytes(Map.of(
                "title", "Tạo đồng thời " + concurrentKey,
                "category", "WORK",
                "startTimeUtc", "2026-12-29T02:00:00Z",
                "endTimeUtc", "2026-12-29T03:00:00Z",
                "timezone", "Asia/Ho_Chi_Minh",
                "allDay", false));
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        long id1;
        long id2;
        try (var pool = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Long> task = () -> {
                ready.countDown();
                go.await();
                byte[] res = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                                .header("Idempotency-Key", concurrentKey)
                                .contentType(MediaType.APPLICATION_JSON).content(concurrentBody))
                        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
                return json.readTree(res).at("/data/id").asLong();
            };
            var f1 = pool.submit(task);
            var f2 = pool.submit(task);
            ready.await();
            go.countDown();
            id1 = f1.get();
            id2 = f2.get();
        }
        assertThat(id1).isEqualTo(id2);
        assertThat(jdbc.queryForObject("select count(*) from events where title = ?", Integer.class,
                "Tạo đồng thời " + concurrentKey)).isOne();
        assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id = ?", Integer.class, id1))
                .isOne();

        // 6. Hai thao tác độc lập không cùng key vẫn tạo được 2 sự kiện giống nhau bình thường
        long independent1 = create(userA, "2026-12-30T02:00:00Z", "2026-12-30T03:00:00Z", "Asia/Ho_Chi_Minh");
        long independent2 = create(userA, "2026-12-30T02:00:00Z", "2026-12-30T03:00:00Z", "Asia/Ho_Chi_Minh");
        assertThat(independent1).isNotEqualTo(independent2);

        // 7. Key rỗng hoặc vượt quá 128 ký tự -> 400 VALIDATION_ERROR
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", "   ")
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", "k".repeat(129))
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // 8. Hai request đồng thời dùng cùng key nhưng khác payload -> một 201, một 409 IDEMPOTENCY_CONFLICT và chỉ tạo 1 sự kiện
        String diffConcurrentKey = "idem-diff-" + UUID.randomUUID();
        byte[] bodyA = json.writeValueAsBytes(Map.of(
                "title", "Đồng thời khác payload A " + diffConcurrentKey,
                "category", "WORK",
                "startTimeUtc", "2026-12-31T02:00:00Z",
                "endTimeUtc", "2026-12-31T03:00:00Z",
                "timezone", "Asia/Ho_Chi_Minh",
                "allDay", false));
        byte[] bodyB = json.writeValueAsBytes(Map.of(
                "title", "Đồng thời khác payload B " + diffConcurrentKey,
                "category", "WORK",
                "startTimeUtc", "2026-12-31T04:00:00Z",
                "endTimeUtc", "2026-12-31T05:00:00Z",
                "timezone", "Asia/Ho_Chi_Minh",
                "allDay", false));
        CountDownLatch diffReady = new CountDownLatch(2);
        CountDownLatch diffGo = new CountDownLatch(1);
        int statusA;
        int statusB;
        try (var pool = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Integer> taskA = () -> {
                diffReady.countDown();
                diffGo.await();
                return mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                                .header("Idempotency-Key", diffConcurrentKey)
                                .contentType(MediaType.APPLICATION_JSON).content(bodyA))
                        .andReturn().getResponse().getStatus();
            };
            java.util.concurrent.Callable<Integer> taskB = () -> {
                diffReady.countDown();
                diffGo.await();
                return mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                                .header("Idempotency-Key", diffConcurrentKey)
                                .contentType(MediaType.APPLICATION_JSON).content(bodyB))
                        .andReturn().getResponse().getStatus();
            };
            var fa = pool.submit(taskA);
            var fb = pool.submit(taskB);
            diffReady.await();
            diffGo.countDown();
            statusA = fa.get();
            statusB = fb.get();
        }
        assertThat(List.of(statusA, statusB)).containsExactlyInAnyOrder(201, 409);
        assertThat(jdbc.queryForObject("select count(*) from events where title like ?", Integer.class,
                "%" + diffConcurrentKey)).isOne();

        // 9. Chuỗi lặp dùng Idempotency-Key -> replay không sinh thêm event, recurrence_rule hay reminder
        String seriesKey = "idem-series-" + UUID.randomUUID();
        byte[] seriesPayload = json.writeValueAsBytes(Map.of(
                "title", "Chuỗi idempotent " + seriesKey,
                "category", "STUDY",
                "startTimeUtc", "2027-01-05T02:00:00Z",
                "endTimeUtc", "2027-01-05T03:00:00Z",
                "timezone", "Asia/Ho_Chi_Minh",
                "allDay", false,
                "recurrenceRule", Map.of("frequency", "DAILY", "intervalValue", 1, "maxOccurrences", 3)));
        byte[] s1 = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", seriesKey)
                        .contentType(MediaType.APPLICATION_JSON).content(seriesPayload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        byte[] s2 = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", seriesKey)
                        .contentType(MediaType.APPLICATION_JSON).content(seriesPayload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long seriesRuleId = json.readTree(s1).at("/data/recurrenceRuleId").asLong();
        assertThat(json.readTree(s2).at("/data/id").asLong()).isEqualTo(json.readTree(s1).at("/data/id").asLong());
        assertThat(jdbc.queryForObject("select count(*) from events where recurrence_rule_id = ?", Integer.class, seriesRuleId))
                .isEqualTo(3);
        assertThat(jdbc.queryForObject(
                "select count(*) from event_reminders r join events e on e.id = r.event_id where e.recurrence_rule_id = ?",
                Integer.class, seriesRuleId)).isEqualTo(3);

        // 10. Sự kiện đã được sửa trước khi retry -> trả lại bản ghi hiện tại, không tạo bản ghi mới
        mvc.perform(put(EVENTS + "/{id}", eventId).header(HttpHeaders.AUTHORIZATION, userA)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Đã sửa trước retry\"}"))
                .andExpect(status().isOk());
        byte[] replayAfterEdit = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        assertThat(json.readTree(replayAfterEdit).at("/data/id").asLong()).isEqualTo(eventId);
        assertThat(json.readTree(replayAfterEdit).at("/data/title").asText()).isEqualTo("Đã sửa trước retry");

        // 11. Sự kiện đã bị xóa trước khi retry trong thời hạn 24 giờ -> trả 409 CONFLICT, không âm thầm tạo lại
        mvc.perform(delete(EVENTS + "/{id}", eventId).header(HttpHeaders.AUTHORIZATION, userA))
                .andExpect(status().isOk());
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));

        // 12. Sau khi khóa hết hạn 24 giờ -> cho phép tái sử dụng sạch và hai request đồng thời chỉ tạo đúng 1 sự kiện mới
        pinClock(Instant.parse("2026-12-25T14:00:01Z"));
        byte[] expiredReusePayload = json.writeValueAsBytes(Map.of(
                "title", "Tái sử dụng khóa hết hạn " + key,
                "category", "PERSONAL",
                "startTimeUtc", "2027-01-06T02:00:00Z",
                "endTimeUtc", "2027-01-06T03:00:00Z",
                "timezone", "Asia/Ho_Chi_Minh",
                "allDay", false));
        CountDownLatch expReady = new CountDownLatch(2);
        CountDownLatch expGo = new CountDownLatch(1);
        long expId1;
        long expId2;
        try (var pool = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Long> reuseTask = () -> {
                expReady.countDown();
                expGo.await();
                byte[] res = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, userA)
                                .header("Idempotency-Key", key)
                                .contentType(MediaType.APPLICATION_JSON).content(expiredReusePayload))
                        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
                return json.readTree(res).at("/data/id").asLong();
            };
            var f1 = pool.submit(reuseTask);
            var f2 = pool.submit(reuseTask);
            expReady.await();
            expGo.countDown();
            expId1 = f1.get();
            expId2 = f2.get();
        }
        assertThat(expId1).isEqualTo(expId2);
        assertThat(expId1).isNotEqualTo(eventId);
        assertThat(jdbc.queryForObject("select count(*) from events where title = ?", Integer.class,
                "Tái sử dụng khóa hết hạn " + key)).isOne();
    }

    @Test
    void enforcesReminderBoundsZeroMinuteOnTimeGraceWindowAndOverdueRejection() throws Exception {
        String owner = register();
        Instant fixedNow = Instant.parse("2026-12-24T14:00:00Z"); // 21:00 VN
        pinClock(fixedNow);

        // 1. Chặn reminder âm, thập phân và > 10080 phút
        for (String badReminder : new String[]{"-1", "1.5", "10081"}) {
            mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"Nhắc sai\",\"category\":\"WORK\","
                                    + "\"startTimeUtc\":\"2027-01-10T02:00:00Z\",\"endTimeUtc\":\"2027-01-10T03:00:00Z\","
                                    + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":" + badReminder + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 2. Biên tối đa 10080 phút (7 ngày) hợp lệ
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Nhắc 7 ngày\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2027-01-10T02:00:00Z\",\"endTimeUtc\":\"2027-01-10T03:00:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":10080}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.reminderMinutes").value(10080));

        // 3. Sự kiện còn 5 phút nhưng chọn nhắc trước 15 phút -> từ chối 400 (không tạo reminder quá hạn)
        mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Nhắc quá hạn\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2026-12-24T14:05:00Z\",\"endTimeUtc\":\"2026-12-24T15:00:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":15}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // 4. Không gửi reminderMinutes cho sự kiện còn 5 phút -> không bị chặn bởi mặc định 15p, tự đặt null
        byte[] nearNoExplicit = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(event("2026-12-24T14:05:00Z", "2026-12-24T15:00:00Z", "Asia/Ho_Chi_Minh")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.reminderMinutes").doesNotExist())
                .andReturn().getResponse().getContentAsByteArray();
        long nearId = json.readTree(nearNoExplicit).at("/data/id").asLong();
        assertThat(jdbc.queryForObject("select count(*) from event_reminders where event_id = ?", Integer.class, nearId))
                .isZero();

        // 5. Nhắc đúng giờ (reminderMinutes=0): trong cửa sổ trễ 2 phút -> gửi; vượt quá 2 phút -> hủy không gửi
        Instant eventStart = Instant.parse("2026-12-24T14:10:00Z");
        byte[] onTimeOkRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Nhắc đúng giờ OK\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2026-12-24T14:10:00Z\",\"endTimeUtc\":\"2026-12-24T15:10:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":0}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.reminderMinutes").value(0))
                .andReturn().getResponse().getContentAsByteArray();
        long onTimeOkId = json.readTree(onTimeOkRes).at("/data/id").asLong();
        job.runDue(eventStart.plusSeconds(119)); // Trễ 1p59s <= 2p -> vẫn gửi
        assertThat(sent(onTimeOkId)).isOne();

        byte[] onTimeLateRes = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Nhắc đúng giờ quá cửa sổ\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2026-12-24T14:10:00Z\",\"endTimeUtc\":\"2026-12-24T15:10:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":0}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long onTimeLateId = json.readTree(onTimeLateRes).at("/data/id").asLong();
        job.runDue(eventStart.plusSeconds(121)); // Trễ 2p01s > 2p -> hủy không gửi
        assertThat(sent(onTimeLateId)).isZero();
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id = ?", String.class, onTimeLateId))
                .isEqualTo("CANCELLED");

        // 6. Sửa tiêu đề/ghi chú của sự kiện sắp bắt đầu khi mốc nhắc cũ đã qua (không đổi giờ & không đổi reminderMinutes) phải được phép
        pinClock(Instant.parse("2026-12-24T14:00:00Z"));
        byte[] nearCreated = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Sắp bắt đầu\",\"category\":\"WORK\","
                                + "\"startTimeUtc\":\"2026-12-24T14:30:00Z\",\"endTimeUtc\":\"2026-12-24T15:30:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":15}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long nearEditId = json.readTree(nearCreated).at("/data/id").asLong();
        // Đồng hồ chạy tới 14:20 (còn 10 phút tới giờ bắt đầu, mốc nhắc 14:15 đã qua)
        pinClock(Instant.parse("2026-12-24T14:20:00Z"));
        mvc.perform(put(EVENTS + "/{id}", nearEditId).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Đã sửa tiêu đề sát giờ\",\"description\":\"Ghi chú mới\","
                                + "\"startTimeUtc\":\"2026-12-24T14:30:00Z\",\"endTimeUtc\":\"2026-12-24T15:30:00Z\","
                                + "\"timezone\":\"Asia/Ho_Chi_Minh\",\"reminderMinutes\":15}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Đã sửa tiêu đề sát giờ"))
                .andExpect(jsonPath("$.data.description").value("Ghi chú mới"));
        // Ngược lại, nếu chủ động đổi sang số phút nhắc đã quá hạn (20 phút trước) -> vẫn chặn 400
        mvc.perform(put(EVENTS + "/{id}", nearEditId).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reminderMinutes\":20}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void enforcesConflictRequestValidationAndQueryRangeBounds() throws Exception {
        String owner = register();
        // check-conflicts thiếu trường bắt buộc -> 400 VALIDATION_ERROR từ @Valid
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // GET /events với from >= to hoặc vượt quá 5 năm -> 400
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2026-12-25T00:00:00Z").param("to", "2026-12-24T00:00:00Z"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2020-01-01T00:00:00Z").param("to", "2030-01-01T00:00:00Z"))
                .andExpect(status().isBadRequest());

        // Truy vấn lịch sử hợp lệ (1 năm quá khứ) vẫn luôn được phép -> 200
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .param("from", "2024-01-01T00:00:00Z").param("to", "2024-12-31T23:59:59Z"))
                .andExpect(status().isOk());
    }

    private String register() throws Exception {
        byte[] response = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", UUID.randomUUID() + "@example.com",
                                "password", "Calendar-" + UUID.randomUUID(),
                                "fullName", "Kiểm thử lịch"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        String token = json.readTree(response).at("/data/accessToken").asText();
        assertThat(token).isNotBlank();
        return "Bearer " + token;
    }

    private long create(String owner) throws Exception {
        return create(owner, START, END, "America/New_York");
    }

    private long create(String owner, String start, String end, String timezone) throws Exception {
        byte[] response = mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, owner)
                        .contentType(MediaType.APPLICATION_JSON).content(event(start, end, timezone)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return json.readTree(response).at("/data/id").asLong();
    }

    private byte[] event(String start, String end, String timezone) throws Exception {
        return json.writeValueAsBytes(Map.of("title", "Calendar QA", "category", "PERSONAL",
                "startTimeUtc", start, "endTimeUtc", end, "timezone", timezone, "allDay", false));
    }
}
