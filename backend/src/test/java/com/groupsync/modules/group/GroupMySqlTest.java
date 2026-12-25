package com.groupsync.modules.group;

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
import com.groupsync.modules.notification.ReminderJob;
import jakarta.servlet.http.Cookie;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class GroupMySqlTest {

    private static final String GROUPS = "/api/v1/groups";
    private static final String INVITES = "/api/v1/public/invites";
    private static final String AUTH = "/api/v1/auth";
    private static final String PASSWORD = "OnlyForGroupTests2026";

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.datasource.driver-class-name", MYSQL::getDriverClassName);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.flyway.enabled", () -> true);
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private Flyway flyway;
    @Autowired private ReminderJob job;
    @MockitoBean private AuthRateLimits rateLimits;

    @Test
    void migratesCleanMysqlAndPersistsAuthSessions() throws Exception {
        flyway.validate();
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().pending()).isEmpty();
        Account account = register("Tài khoản MySQL");
        MvcResult login = mvc.perform(post(AUTH + "/login").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", account.email(), "password", PASSWORD))))
                .andExpect(status().isOk()).andReturn();
        Cookie session = login.getResponse().getCookie("refresh_token");
        assertThat(session).isNotNull();
        MvcResult refreshed = mvc.perform(post(AUTH + "/refresh").cookie(session))
                .andExpect(status().isOk()).andReturn();
        String authorization = "Bearer " + data(refreshed).path("accessToken").asText();
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, authorization))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.email").value(account.email()));
        mvc.perform(post(AUTH + "/logout").cookie(refreshed.getResponse().getCookie("refresh_token"))
                        .header(HttpHeaders.AUTHORIZATION, authorization)).andExpect(status().isOk());
        mvc.perform(post(AUTH + "/refresh").cookie(refreshed.getResponse().getCookie("refresh_token")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void persistsMemberAvailabilityAndUpdatesCommonSlots() throws Exception {
        Account owner = register("Người A");
        Account member = register("Người B");
        Account outsider = register("Người ngoài nhóm");
        long groupId = createGroup(owner);
        accept(member, createInvite(owner, groupId, "MEMBER_JOIN", 10)).andExpect(status().isOk());
        String path = GROUPS + "/" + groupId;
        String day = "2027-01-12";

        saveAvailability(path, owner, day, "2027-01-12T19:00:00+07:00", "2027-01-12T21:00:00+07:00")
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.missingMembers[0].fullName").value("Người B"))
                .andExpect(jsonPath("$.data.rankedSlots[0].availableCount").value(1))
                .andExpect(jsonPath("$.data.rankedSlots[0].totalParticipants").value(2));
        assertThat(jdbc.queryForObject("""
                SELECT DATE_FORMAT(start_time_utc, '%H:%i') FROM availability_slots WHERE group_id=? AND user_id=?
                """, String.class, groupId, owner.id())).isEqualTo("12:00");

        saveAvailability(path, member, day, "2027-01-12T13:00:00Z", "2027-01-12T15:00:00Z")
                .andExpect(status().isOk());
        for (Account viewer : List.of(owner, member)) {
            mvc.perform(get(path + "/common-slots").param("date", day).header(HttpHeaders.AUTHORIZATION, viewer.authorization()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.data.missingMembers.length()").value(0))
                    .andExpect(jsonPath("$.data.rankedSlots[0].availableCount").value(2))
                    .andExpect(jsonPath("$.data.rankedSlots[0].startTimeUtc").value("2027-01-12T13:00:00Z"))
                    .andExpect(jsonPath("$.data.rankedSlots[0].endTimeUtc").value("2027-01-12T14:00:00Z"));
        }

        saveAvailability(path, outsider, day, "2027-01-12T12:00:00Z", "2027-01-12T14:00:00Z")
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/common-slots").param("date", day).header(HttpHeaders.AUTHORIZATION, outsider.authorization()))
                .andExpect(status().isForbidden());
        saveAvailability(path, member, day, "2027-01-11T23:30:00+07:00", "2027-01-12T00:30:00+07:00")
                .andExpect(status().isBadRequest());
        saveAvailability(path, member, "2027-01-13", "2027-01-13T12:00:00Z", "2027-01-13T14:00:00Z")
                .andExpect(status().isOk());
        saveAvailability(path, member, day, "2027-01-12T14:00:00Z", "2027-01-12T15:00:00Z")
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.rankedSlots[?(@.availableCount == 2)]").isEmpty());
        mvc.perform(get(path + "/common-slots").param("date", day).header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.mySlots[0].endTimeUtc").value("2027-01-12T14:00:00Z"))
                .andExpect(jsonPath("$.data.rankedSlots[?(@.availableCount == 2)]").isEmpty());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM availability_slots WHERE group_id=? AND user_id=?",
                Integer.class, groupId, member.id())).isEqualTo(2);

        mvc.perform(post(path + "/leave").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM availability_slots WHERE group_id=? AND user_id=?",
                Integer.class, groupId, member.id())).isZero();
    }

    @Test
    void pollVotesReplaceTheSelectionAndFinalizeOnceForEveryMember() throws Exception {
        Account owner = register("Chủ nhóm bình chọn");
        Account member = register("Thành viên bình chọn");
        Account nonVoter = register("Thành viên chưa bỏ phiếu");
        long groupId = createGroup(owner);
        Invite membership = createInvite(owner, groupId, "MEMBER_JOIN", 2);
        accept(member, membership).andExpect(status().isOk());
        accept(nonVoter, membership).andExpect(status().isOk());
        String listPath = GROUPS + "/" + groupId + "/polls";
        mvc.perform(post(listPath).header(HttpHeaders.AUTHORIZATION, member.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(pollBody())).andExpect(status().isForbidden());
        JsonNode poll = data(mvc.perform(post(listPath).header(HttpHeaders.AUTHORIZATION, owner.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(pollBody())).andExpect(status().isCreated()).andReturn());
        long pollId = poll.path("id").asLong();
        long first = poll.at("/options/0/id").asLong();
        long second = poll.at("/options/1/id").asLong();
        String path = "/api/v1/polls/" + pollId;
        finishPoll(owner, path, second).andExpect(status().isConflict());
        vote(owner, path, second).andExpect(status().isOk());
        vote(member, path, first).andExpect(status().isOk());
        vote(member, path, second).andExpect(status().isOk());
        vote(member, path, second).andExpect(status().isOk());
        mvc.perform(get(listPath).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data[0].options[0].voteCount").value(0))
                .andExpect(jsonPath("$.data[0].options[0].votedByMe").value(false))
                .andExpect(jsonPath("$.data[0].options[1].voteCount").value(2))
                .andExpect(jsonPath("$.data[0].options[1].votedByMe").value(true));
        finishPoll(member, path, second).andExpect(status().isForbidden());
        finishPoll(owner, path, first).andExpect(status().isConflict());
        finishPoll(owner, path, second).andExpect(status().isOk());
        finishPoll(owner, path, second).andExpect(status().isOk());
        vote(member, path, first).andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM events WHERE source_poll_id=?", Integer.class, pollId))
                .isEqualTo(3);
        job.runDue(Instant.parse("2027-01-15T12:45:00Z"));
        job.runDue(Instant.parse("2027-01-15T12:46:00Z"));
        for (Account account : List.of(owner, member, nonVoter)) {
            mvc.perform(get("/api/v1/notifications").header(HttpHeaders.AUTHORIZATION, account.authorization()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.data.unreadCount").value(1));
            mvc.perform(get("/api/v1/events").header(HttpHeaders.AUTHORIZATION, account.authorization()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(1))
                    .andExpect(jsonPath("$.data[0].startTimeUtc").value("2027-01-15T13:00:00Z"));
        }
    }

    @Test
    void simultaneousVotesAndRetriesRespectTiesAndCancellation() throws Exception {
        Account owner = register("Chủ nhóm đồng thời");
        Account member = register("Thành viên đồng thời");
        long groupId = createGroup(owner);
        accept(member, createInvite(owner, groupId, "MEMBER_JOIN", 1)).andExpect(status().isOk());
        JsonNode poll = openPoll(owner, groupId);
        long pollId = poll.path("id").asLong();
        long first = poll.at("/options/0/id").asLong();
        long second = poll.at("/options/1/id").asLong();
        String path = "/api/v1/polls/" + pollId;
        CountDownLatch start = new CountDownLatch(1);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Callable<Integer>> requests = List.of(
                    () -> { start.await(); return vote(owner, path, first).andReturn().getResponse().getStatus(); },
                    () -> { start.await(); return vote(member, path, second).andReturn().getResponse().getStatus(); },
                    () -> { start.await(); return vote(member, path, second).andReturn().getResponse().getStatus(); });
            var pending = requests.stream().map(workers::submit).toList();
            start.countDown();
            for (var result : pending) assertThat(result.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM poll_votes WHERE poll_id=?", Integer.class, pollId)).isEqualTo(2);
        jdbc.update("UPDATE polls SET closes_at = UTC_TIMESTAMP(3) WHERE id=?", pollId);
        vote(member, path, first).andExpect(status().isConflict());
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> finalize = () -> finishPoll(owner, path, second).andReturn().getResponse().getStatus();
            var firstRequest = workers.submit(finalize);
            var secondRequest = workers.submit(finalize);
            assertThat(firstRequest.get(10, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(secondRequest.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM events WHERE source_poll_id=?", Integer.class, pollId)).isEqualTo(2);

        Long eventId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?",
                Long.class, member.id(), pollId);
        mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk());
        // VAL-011 / DEC-07: ngay sau khi rời nhóm, reminder tương lai bị hủy, GET /events ẩn sự kiện nhóm, GET/PUT/DELETE trả 403.
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, eventId)).isEqualTo("CANCELLED");
        job.runDue(Instant.parse("2027-01-15T12:45:42Z"));
        mvc.perform(get("/api/v1/events").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get("/api/v1/events/" + eventId).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/v1/events/" + eventId).header(HttpHeaders.AUTHORIZATION, member.authorization())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Không được sửa\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/events/" + eventId).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        assertThat(jdbc.queryForObject("select count(*) from notifications where reference_id=?", Integer.class, eventId)).isZero();

        // Concurrency MySQL 8.4: rời nhóm đồng thời với chốt lịch & chốt lịch đồng thời với hủy poll
        Account leaver = register("Thành viên rời đồng thời");
        accept(leaver, createInvite(owner, groupId, "MEMBER_JOIN", 2)).andExpect(status().isOk());
        JsonNode racePoll = openPoll(owner, groupId);
        long racePollId = racePoll.path("id").asLong();
        long raceOpt = racePoll.at("/options/0/id").asLong();
        vote(owner, "/api/v1/polls/" + racePollId, raceOpt).andExpect(status().isOk());
        CountDownLatch raceLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var leaveReq = pool.submit(() -> {
                raceLatch.await();
                return mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, leaver.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            var finalizeReq = pool.submit(() -> {
                raceLatch.await();
                return finishPoll(owner, "/api/v1/polls/" + racePollId, raceOpt).andReturn().getResponse().getStatus();
            });
            raceLatch.countDown();
            assertThat(leaveReq.get(10, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(finalizeReq.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        mvc.perform(get("/api/v1/events").header(HttpHeaders.AUTHORIZATION, leaver.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));

        JsonNode cancelRacePoll = openPoll(owner, groupId);
        long cancelRaceId = cancelRacePoll.path("id").asLong();
        long cancelRaceOpt = cancelRacePoll.at("/options/0/id").asLong();
        vote(owner, "/api/v1/polls/" + cancelRaceId, cancelRaceOpt).andExpect(status().isOk());
        CountDownLatch cancelLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var finReq = pool.submit(() -> {
                cancelLatch.await();
                return finishPoll(owner, "/api/v1/polls/" + cancelRaceId, cancelRaceOpt).andReturn().getResponse().getStatus();
            });
            var canReq = pool.submit(() -> {
                cancelLatch.await();
                return mvc.perform(post("/api/v1/polls/" + cancelRaceId + "/cancel")
                                .header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            cancelLatch.countDown();
            assertThat(List.of(finReq.get(10, TimeUnit.SECONDS), canReq.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 409);
        }
        String finalStatus = jdbc.queryForObject("select status from polls where id=?", String.class, cancelRaceId);
        int createdEvents = jdbc.queryForObject("select count(*) from events where source_poll_id=?", Integer.class, cancelRaceId);
        if ("FINALIZED".equals(finalStatus)) {
            assertThat(createdEvents).isEqualTo(1);
        } else {
            assertThat(finalStatus).isEqualTo("CANCELLED");
            assertThat(createdEvents).isZero();
        }

        long cancelledId = openPoll(owner, groupId).path("id").asLong();
        String cancel = "/api/v1/polls/" + cancelledId + "/cancel";
        mvc.perform(post(cancel).header(HttpHeaders.AUTHORIZATION, member.authorization())).andExpect(status().isForbidden());
        jdbc.update("UPDATE polls SET closes_at = UTC_TIMESTAMP(3) WHERE id=?", cancelledId);
        finishPoll(owner, "/api/v1/polls/" + cancelledId, first).andExpect(status().isConflict());
        mvc.perform(post(cancel).header(HttpHeaders.AUTHORIZATION, owner.authorization())).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CANCELLED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM events WHERE source_poll_id=?", Integer.class, cancelledId)).isZero();
    }

    @Test
    void sameNameGuestsHaveIndependentPollCookiesAndBothDeadlinesApply() throws Exception {
        Account owner = register("Chủ nhóm mời khách bỏ phiếu");
        long groupId = createGroup(owner);
        JsonNode poll = openPoll(owner, groupId);
        long pollId = poll.path("id").asLong();
        long first = poll.at("/options/0/id").asLong();
        long second = poll.at("/options/1/id").asLong();
        String path = "/api/v1/polls/" + pollId;
        String guestPath = "/api/v1/public/polls/" + pollId;
        JsonNode invite = data(mvc.perform(post(path + "/invites").header(HttpHeaders.AUTHORIZATION, owner.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(
                        Map.of("expiresAt", Instant.now().plusSeconds(7200))))).andExpect(status().isCreated()).andReturn());
        String inviteUrl = invite.path("inviteUrl").asText();
        String token = inviteUrl.substring(inviteUrl.lastIndexOf('/') + 1);
        long inviteId = invite.path("id").asLong();
        var firstGuest = guestSession(guestPath, token);
        var secondGuest = guestSession(guestPath, token);
        assertThat(firstGuest.getValue()).isNotEqualTo(secondGuest.getValue());
        assertThat(firstGuest.isHttpOnly()).isTrue();
        guestVote(path, token, firstGuest, first).andExpect(status().isOk());
        guestVote(path, token, secondGuest, second).andExpect(status().isOk());
        mvc.perform(get(guestPath).header("X-Guest-Token", token).cookie(firstGuest)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.poll.options[0].votedByMe").value(true))
                .andExpect(jsonPath("$.data.poll.options[1].votedByMe").value(false));
        guestVote(path, token, firstGuest, second).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.options[1].voteCount").value(2));
        long otherPoll = openPoll(owner, groupId).path("id").asLong();
        mvc.perform(get("/api/v1/public/polls/" + otherPoll).header("X-Guest-Token", token).cookie(firstGuest))
                .andExpect(status().isForbidden());
        Invite joinLink = createInvite(owner, groupId, "MEMBER_JOIN", 1);
        mvc.perform(get(guestPath).header("X-Guest-Token", joinLink.path().substring(joinLink.path().lastIndexOf('/') + 1)))
                .andExpect(status().isForbidden());
        jdbc.update("UPDATE group_invites SET expires_at=UTC_TIMESTAMP(3) WHERE id=?", inviteId);
        guestVote(path, token, firstGuest, first).andExpect(status().isForbidden());
        mvc.perform(get(guestPath).header("X-Guest-Token", token)).andExpect(status().isForbidden());
        jdbc.update("UPDATE group_invites SET expires_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR) WHERE id=?", inviteId);
        jdbc.update("UPDATE polls SET closes_at=UTC_TIMESTAMP(3) WHERE id=?", pollId);
        mvc.perform(get(guestPath).header("X-Guest-Token", token).cookie(firstGuest)).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.poll.votingOpen").value(false))
                .andExpect(jsonPath("$.data.poll.options[1].voteCount").value(2));
        guestVote(path, token, firstGuest, first).andExpect(status().isConflict());
        mvc.perform(delete(GROUPS + "/" + groupId + "/invites/" + inviteId)
                .header(HttpHeaders.AUTHORIZATION, owner.authorization())).andExpect(status().isOk());
        mvc.perform(get(guestPath).header("X-Guest-Token", token)).andExpect(status().isForbidden());
    }

    private Cookie guestSession(String path, String token) throws Exception {
        var response = mvc.perform(post(path + "/session").header("X-Guest-Token", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("displayName", "Khách trùng tên"))))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getCookies()).hasSize(1);
        return response.getCookies()[0];
    }

    private ResultActions guestVote(String path, String token, Cookie cookie, long optionId) throws Exception {
        return mvc.perform(put(path + "/votes").header("X-Guest-Token", token).cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optionId)))));
    }

    private JsonNode openPoll(Account owner, long groupId) throws Exception {
        return data(mvc.perform(post(GROUPS + "/" + groupId + "/polls").header(HttpHeaders.AUTHORIZATION, owner.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(pollBody())).andExpect(status().isCreated()).andReturn());
    }

    private String pollBody() throws Exception {
        return json.writeValueAsString(Map.of("title", "Hẹn họp nhóm", "closesAt", Instant.now().plusSeconds(3600),
                "options", List.of(
                        Map.of("startTimeUtc", "2027-01-15T12:00:00Z", "endTimeUtc", "2027-01-15T12:30:00Z"),
                        Map.of("startTimeUtc", "2027-01-15T13:00:00Z", "endTimeUtc", "2027-01-15T13:30:00Z"))));
    }

    private ResultActions vote(Account account, String path, long optionId) throws Exception {
        return mvc.perform(put(path + "/votes").header(HttpHeaders.AUTHORIZATION, account.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optionId)))));
    }

    private ResultActions finishPoll(Account account, String path, long optionId) throws Exception {
        return mvc.perform(post(path + "/finalize").header(HttpHeaders.AUTHORIZATION, account.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", optionId))));
    }

    private ResultActions saveAvailability(String path, Account account, String date, String start, String end) throws Exception {
        return mvc.perform(put(path + "/availability").header(HttpHeaders.AUTHORIZATION, account.authorization())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("date", date,
                        "slots", List.of(Map.of("startTimeUtc", start, "endTimeUtc", end))))));
    }

    @Test
    void enforcesOwnershipAndPreservesGroupMetadataWhenDissolved() throws Exception {
        Account owner = register("Chủ nhóm");
        Account member = register("Thành viên");
        long groupId = createGroup(owner);
        String group = GROUPS + "/" + groupId;
        Invite invite = createInvite(owner, groupId, "MEMBER_JOIN", 10);

        assertThat(countMembers(groupId)).isEqualTo(1);
        mvc.perform(get(group).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        accept(member, invite).andExpect(status().isOk());
        mvc.perform(get(group + "/members").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(2));
        mvc.perform(get(group + "/invites").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(post(group + "/invites").header(HttpHeaders.AUTHORIZATION, member.authorization())
                        .contentType(MediaType.APPLICATION_JSON).content(inviteBody("MEMBER_JOIN", 10)))
                .andExpect(status().isForbidden());
        mvc.perform(delete(group + "/invites/" + invite.id()).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(delete(group + "/members/" + owner.id()).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(delete(group + "/members/" + owner.id()).header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(delete(group).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        mvc.perform(post(group + "/leave").header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                .andExpect(status().isForbidden());
        for (Account actor : List.of(member, owner)) {
            mvc.perform(put(group).header(HttpHeaders.AUTHORIZATION, actor.authorization())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Tên mới của nhóm\"}"))
                    .andExpect(actor == owner ? status().isOk() : status().isForbidden());
        }
        mvc.perform(get(GROUPS).param("search", "Tên mới").param("role", "MEMBER")
                        .header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data[0].name").value("Tên mới của nhóm"));
        mvc.perform(post(group + "/leave").header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isOk());
        assertThat(countMembers(groupId)).isEqualTo(1);
        accept(member, invite).andExpect(status().isOk());
        mvc.perform(delete(group + "/members/" + member.id()).header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                .andExpect(status().isOk());
        assertThat(countMembers(groupId)).isEqualTo(1);
        mvc.perform(delete(group).header(HttpHeaders.AUTHORIZATION, owner.authorization())).andExpect(status().isOk());
        mvc.perform(get(group).header(HttpHeaders.AUTHORIZATION, owner.authorization())).andExpect(status().isNotFound());
        accept(member, invite).andExpect(status().isGone()).andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));
        assertThat(jdbc.queryForObject("SELECT status FROM `groups` WHERE id = ? AND deleted_at IS NOT NULL",
                String.class, groupId)).isEqualTo("ARCHIVED");
    }

    @Test
    void rejectsInvalidExpiredRevokedAndGuestMembershipRequests() throws Exception {
        Account owner = register("Chủ nhóm");
        Account visitor = register("Người nhận lời mời");
        long groupId = createGroup(owner);
        Invite guest = createInvite(owner, groupId, "GUEST_ACCESS", 10);
        mvc.perform(get(guest.path())).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.groupId").value(groupId))
                .andExpect(jsonPath("$.data.inviteType").value("GUEST_ACCESS"))
                .andExpect(jsonPath("$.data.members").doesNotExist());
        mvc.perform(post(guest.path() + "/accept")).andExpect(status().isUnauthorized());
        accept(visitor, guest).andExpect(status().isForbidden());
        accept(visitor, new Invite(0, INVITES + "/khong-ton-tai")).andExpect(status().isNotFound());

        Invite expired = createInvite(owner, groupId, "MEMBER_JOIN", 10);
        jdbc.update("UPDATE group_invites SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE WHERE id = ?", expired.id());
        mvc.perform(get(expired.path())).andExpect(status().isGone())
                .andExpect(jsonPath("$.error.code").value("INVITE_EXPIRED"));
        accept(visitor, expired).andExpect(status().isGone()).andExpect(jsonPath("$.error.code").value("INVITE_EXPIRED"));

        Invite revoked = createInvite(owner, groupId, "MEMBER_JOIN", 10);
        mvc.perform(delete(GROUPS + "/" + groupId + "/invites/" + revoked.id())
                        .header(HttpHeaders.AUTHORIZATION, owner.authorization())).andExpect(status().isOk());
        mvc.perform(get(revoked.path())).andExpect(status().isGone())
                .andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));
        accept(visitor, revoked).andExpect(status().isGone()).andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));
        assertThat(countMembers(groupId)).isEqualTo(1);
    }

    @Test
    void concurrentAndRepeatedAcceptsCreateExactlyOneMembershipAndConsumeOneUse() throws Exception {
        Account owner = register("Chủ nhóm");
        Account member = register("Thành viên");
        Account visitor = register("Người đến sau");
        long groupId = createGroup(owner);
        Invite invite = createInvite(owner, groupId, "MEMBER_JOIN", 1);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Boolean> join = () -> {
            assertThat(start.await(15, TimeUnit.SECONDS)).isTrue();
            return data(accept(member, invite).andExpect(status().isOk()).andReturn()).path("alreadyMember").asBoolean();
        };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(join);
            var second = executor.submit(join);
            start.countDown();
            assertThat(List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(false, true);
        }

        accept(member, invite).andExpect(status().isOk()).andExpect(jsonPath("$.data.alreadyMember").value(true));
        accept(visitor, invite).andExpect(status().isGone()).andExpect(jsonPath("$.error.code").value("INVITE_EXHAUSTED"));
        assertThat(countMembers(groupId)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT used_count FROM group_invites WHERE id = ?", Integer.class, invite.id()))
                .isEqualTo(1);
        String hash = jdbc.queryForObject("SELECT token_hash FROM group_invites WHERE id = ?", String.class, invite.id());
        assertThat(hash).matches("[0-9a-f]{64}");
    }

    @Test
    void concurrentGroupPollAndReminderOperationsMaintainMySqlIntegrity() throws Exception {
        Account owner = register("Chủ nhóm Concurrency");
        Account memberA = register("Thành viên A Concurrency");
        Account memberB = register("Thành viên B Concurrency");
        long groupId = createGroup(owner);
        accept(memberA, createInvite(owner, groupId, "MEMBER_JOIN", 2)).andExpect(status().isOk());
        accept(memberB, createInvite(owner, groupId, "MEMBER_JOIN", 2)).andExpect(status().isOk());

        // 1. Vote và leave đồng thời trên poll OPEN: luôn tuần tự theo khóa nhóm, cuối cùng memberA có 0 phiếu hợp lệ (revoked_at != null hoặc chưa ghi)
        JsonNode voteLeavePoll = openPoll(owner, groupId);
        long voteLeaveId = voteLeavePoll.path("id").asLong();
        long vlOpt0 = voteLeavePoll.at("/options/0/id").asLong();
        CountDownLatch vlLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var voteReq = pool.submit(() -> {
                vlLatch.await();
                return vote(memberA, "/api/v1/polls/" + voteLeaveId, vlOpt0).andReturn().getResponse().getStatus();
            });
            var leaveReq = pool.submit(() -> {
                vlLatch.await();
                return mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, memberA.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            vlLatch.countDown();
            assertThat(leaveReq.get(15, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(voteReq.get(15, TimeUnit.SECONDS)).isIn(200, 403);
        }
        assertThat(jdbc.queryForObject(
                "SELECT COUNT(*) FROM poll_votes WHERE poll_id = ? AND user_id = ? AND revoked_at IS NULL",
                Integer.class, voteLeaveId, memberA.id())).isZero();

        // 2. Hai request finalize đồng thời & retry khác winningOptionId trả 409, đúng winningOptionId trả 200 idempotent
        vote(owner, "/api/v1/polls/" + voteLeaveId, vlOpt0).andExpect(status().isOk());
        long vlOpt1 = voteLeavePoll.at("/options/1/id").asLong();
        CountDownLatch finLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var f1 = pool.submit(() -> {
                finLatch.await();
                return finishPoll(owner, "/api/v1/polls/" + voteLeaveId, vlOpt0).andReturn().getResponse().getStatus();
            });
            var f2 = pool.submit(() -> {
                finLatch.await();
                return finishPoll(owner, "/api/v1/polls/" + voteLeaveId, vlOpt0).andReturn().getResponse().getStatus();
            });
            finLatch.countDown();
            assertThat(f1.get(15, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(f2.get(15, TimeUnit.SECONDS)).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM events WHERE source_poll_id = ?", Integer.class, voteLeaveId))
                .isEqualTo(2); // owner + memberB
        finishPoll(owner, "/api/v1/polls/" + voteLeaveId, vlOpt1).andExpect(status().isConflict());

        // 3. RemoveMember và finalizePoll đồng thời trên một poll mới -> không deadlock, trạng thái nhất quán
        JsonNode remFinPoll = openPoll(owner, groupId);
        long remFinId = remFinPoll.path("id").asLong();
        long remOpt0 = remFinPoll.at("/options/0/id").asLong();
        vote(owner, "/api/v1/polls/" + remFinId, remOpt0).andExpect(status().isOk());
        CountDownLatch rfLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var remReq = pool.submit(() -> {
                rfLatch.await();
                return mvc.perform(delete(GROUPS + "/" + groupId + "/members/" + memberB.id())
                                .header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            var finReq = pool.submit(() -> {
                rfLatch.await();
                return finishPoll(owner, "/api/v1/polls/" + remFinId, remOpt0).andReturn().getResponse().getStatus();
            });
            rfLatch.countDown();
            assertThat(remReq.get(15, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(finReq.get(15, TimeUnit.SECONDS)).isEqualTo(200);
        }
        mvc.perform(get("/api/v1/events").header(HttpHeaders.AUTHORIZATION, memberB.authorization()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));

        // 4. Revoke invite và guest vote đồng thời + leave đồng thời với ReminderJob.runDue
        JsonNode guestPoll = openPoll(owner, groupId);
        long guestPollId = guestPoll.path("id").asLong();
        long gpOpt0 = guestPoll.at("/options/0/id").asLong();
        JsonNode pInvite = data(mvc.perform(post("/api/v1/polls/" + guestPollId + "/invites")
                        .header(HttpHeaders.AUTHORIZATION, owner.authorization())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("expiresAt", Instant.now().plusSeconds(3600)))))
                .andExpect(status().isCreated()).andReturn());
        long inviteId = pInvite.path("id").asLong();
        String gToken = pInvite.path("inviteUrl").asText().substring(pInvite.path("inviteUrl").asText().lastIndexOf('/') + 1);
        Cookie gCookie = mvc.perform(post("/api/v1/public/polls/" + guestPollId + "/session")
                        .header("X-Guest-Token", gToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"displayName\":\"Khách đồng thời\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getCookies()[0];
        CountDownLatch gvLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var revReq = pool.submit(() -> {
                gvLatch.await();
                return mvc.perform(delete(GROUPS + "/" + groupId + "/invites/" + inviteId)
                                .header(HttpHeaders.AUTHORIZATION, owner.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            var gVoteReq = pool.submit(() -> {
                gvLatch.await();
                return mvc.perform(put("/api/v1/polls/" + guestPollId + "/votes")
                                .header("X-Guest-Token", gToken).cookie(gCookie)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsString(Map.of("optionIds", List.of(gpOpt0)))))
                        .andReturn().getResponse().getStatus();
            });
            gvLatch.countDown();
            assertThat(revReq.get(15, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(gVoteReq.get(15, TimeUnit.SECONDS)).isIn(200, 403);
        }

        // Leave đồng thời với ReminderJob.runDue trên sự kiện nhóm sắp đến giờ nhắc -> không deadlock, tối đa 1 thông báo và không trùng
        Account memberC = register("Thành viên C Reminder");
        accept(memberC, createInvite(owner, groupId, "MEMBER_JOIN", 2)).andExpect(status().isOk());
        JsonNode remPoll = openPoll(owner, groupId);
        long remPollId = remPoll.path("id").asLong();
        long remPollOpt = remPoll.at("/options/0/id").asLong();
        vote(owner, "/api/v1/polls/" + remPollId, remPollOpt).andExpect(status().isOk());
        finishPoll(owner, "/api/v1/polls/" + remPollId, remPollOpt).andExpect(status().isOk());
        long memberCEventId = jdbc.queryForObject(
                "SELECT id FROM events WHERE user_id = ? AND source_poll_id = ?", Long.class, memberC.id(), remPollId);
        CountDownLatch jobLatch = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var leaveReq = pool.submit(() -> {
                jobLatch.await();
                return mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, memberC.authorization()))
                        .andReturn().getResponse().getStatus();
            });
            var jobReq = pool.submit(() -> {
                jobLatch.await();
                job.runDue(Instant.parse("2027-01-15T12:45:30Z"));
                return "OK";
            });
            jobLatch.countDown();
            assertThat(leaveReq.get(15, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(jobReq.get(15, TimeUnit.SECONDS)).isEqualTo("OK");
        }
        String finalReminderStatus = jdbc.queryForObject(
                "SELECT status FROM event_reminders WHERE event_id = ?", String.class, memberCEventId);
        assertThat(finalReminderStatus).isIn("CANCELLED", "SENT");
        int notifCount = jdbc.queryForObject(
                "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND reference_id = ?",
                Integer.class, memberC.id(), memberCEventId);
        assertThat(notifCount).isEqualTo("SENT".equals(finalReminderStatus) ? 1 : 0);
    }

    @Test
    void upgradesPopulatedV6SchemaToV7PreservingExistingEventsAndPollVotes() throws Exception {
        String schema = "groupsync_v6_to_v7_test";
        String rootUrl = MYSQL.getJdbcUrl().replace("/" + MYSQL.getDatabaseName(), "/");
        String upgradeUrl = MYSQL.getJdbcUrl().replace("/" + MYSQL.getDatabaseName(), "/" + schema);
        try (Connection root = DriverManager.getConnection(rootUrl, "root", MYSQL.getPassword());
             Statement st = root.createStatement()) {
            st.execute("DROP SCHEMA IF EXISTS " + schema);
            st.execute("CREATE SCHEMA " + schema + " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            st.execute("GRANT ALL PRIVILEGES ON " + schema + ".* TO '" + MYSQL.getUsername() + "'@'%'");
            st.execute("FLUSH PRIVILEGES");
        }
        try {
            Flyway v6 = Flyway.configure()
                    .dataSource(upgradeUrl, MYSQL.getUsername(), MYSQL.getPassword())
                    .locations("classpath:db/migration")
                    .target("6")
                    .load();
            assertThat(v6.migrate().migrationsExecuted).isEqualTo(6);

            try (Connection conn = DriverManager.getConnection(upgradeUrl, MYSQL.getUsername(), MYSQL.getPassword());
                 Statement st = conn.createStatement()) {
                st.execute("INSERT INTO users (email, password_hash, full_name) VALUES ('pre-v7@example.test', 'hash', 'Người dùng V6')");
                long uid;
                try (ResultSet rs = st.executeQuery("SELECT id FROM users WHERE email = 'pre-v7@example.test'")) {
                    rs.next();
                    uid = rs.getLong(1);
                }
                st.execute("INSERT INTO `groups` (name, owner_id) VALUES ('Nhóm V6', " + uid + ")");
                long gid;
                try (ResultSet rs = st.executeQuery("SELECT id FROM `groups` WHERE owner_id = " + uid)) {
                    rs.next();
                    gid = rs.getLong(1);
                }
                st.execute("INSERT INTO events (user_id, group_id, title, start_time_utc, end_time_utc) VALUES ("
                        + uid + ", " + gid + ", 'Sự kiện trước V7', '2027-02-01 02:00:00.000', '2027-02-01 03:00:00.000')");
                st.execute("INSERT INTO polls (group_id, created_by, title) VALUES (" + gid + ", " + uid + ", 'Poll trước V7')");
                long pid;
                try (ResultSet rs = st.executeQuery("SELECT id FROM polls WHERE group_id = " + gid)) {
                    rs.next();
                    pid = rs.getLong(1);
                }
                st.execute("INSERT INTO poll_options (poll_id, start_time_utc, end_time_utc) VALUES ("
                        + pid + ", '2027-02-02 02:00:00.000', '2027-02-02 03:00:00.000')");
                long oid;
                try (ResultSet rs = st.executeQuery("SELECT id FROM poll_options WHERE poll_id = " + pid)) {
                    rs.next();
                    oid = rs.getLong(1);
                }
                try (PreparedStatement ps = conn.prepareStatement(
                        "INSERT INTO poll_votes (poll_id, option_id, voter_key, user_id) VALUES (?, ?, ?, ?)")) {
                    ps.setLong(1, pid);
                    ps.setLong(2, oid);
                    ps.setString(3, "u:" + uid);
                    ps.setLong(4, uid);
                    ps.executeUpdate();
                }
            }

            Flyway v7 = Flyway.configure()
                    .dataSource(upgradeUrl, MYSQL.getUsername(), MYSQL.getPassword())
                    .locations("classpath:db/migration")
                    .target("7")
                    .load();
            assertThat(v7.migrate().migrationsExecuted).isEqualTo(1);
            v7.validate();

            try (Connection conn = DriverManager.getConnection(upgradeUrl, MYSQL.getUsername(), MYSQL.getPassword());
                 Statement st = conn.createStatement()) {
                try (ResultSet rs = st.executeQuery("SELECT membership_revoked FROM events WHERE title = 'Sự kiện trước V7'")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getBoolean(1)).isFalse();
                }
                try (ResultSet rs = st.executeQuery("SELECT revoked_at FROM poll_votes")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getTimestamp(1)).isNull();
                }
            }
        } finally {
            try (Connection root = DriverManager.getConnection(rootUrl, "root", MYSQL.getPassword());
                 Statement st = root.createStatement()) {
                st.execute("DROP SCHEMA IF EXISTS " + schema);
            }
        }
    }

    private long createGroup(Account owner) throws Exception {
        MvcResult result = mvc.perform(post(GROUPS).header(HttpHeaders.AUTHORIZATION, owner.authorization())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Nhóm thử trên MySQL\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.data.myRole").value("OWNER")).andReturn();
        return data(result).path("id").asLong();
    }

    private Invite createInvite(Account owner, long groupId, String type, int maxUses) throws Exception {
        MvcResult result = mvc.perform(post(GROUPS + "/" + groupId + "/invites")
                        .header(HttpHeaders.AUTHORIZATION, owner.authorization()).contentType(MediaType.APPLICATION_JSON)
                        .content(inviteBody(type, maxUses))).andExpect(status().isCreated()).andReturn();
        JsonNode invite = data(result);
        String path = invite.path("inviteUrl").asText();
        return new Invite(invite.path("id").asLong(), INVITES + path.substring(path.lastIndexOf('/')));
    }

    private String inviteBody(String type, int maxUses) throws Exception {
        return json.writeValueAsString(Map.of("inviteType", type, "expiresAt", Instant.now().plusSeconds(600),
                "maxUses", maxUses));
    }

    private ResultActions accept(Account account, Invite invite) throws Exception {
        return mvc.perform(post(invite.path() + "/accept").header(HttpHeaders.AUTHORIZATION, account.authorization()));
    }

    private Account register(String name) throws Exception {
        String email = "groups-" + UUID.randomUUID() + "@example.test";
        MvcResult result = mvc.perform(post(AUTH + "/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", email, "password", PASSWORD, "fullName", name))))
                .andExpect(status().isCreated()).andReturn();
        JsonNode data = data(result);
        return new Account(data.path("user").path("id").asLong(), email, "Bearer " + data.path("accessToken").asText());
    }

    private JsonNode data(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).path("data");
    }

    private int countMembers(long groupId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM group_members WHERE group_id = ?", Integer.class, groupId);
    }

    private record Account(long id, String email, String authorization) {}
    private record Invite(long id, String path) {}
}
