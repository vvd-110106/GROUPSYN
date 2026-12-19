package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;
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
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.UUID;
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

    @Autowired private EntityManager entityManager;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ReminderJob job;

    private static final Instant DUE = Instant.parse("2035-04-01T16:50:00Z");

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
