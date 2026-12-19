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
        job.runDue(Instant.parse("2027-01-15T12:45:42Z"));
        mvc.perform(get("/api/v1/events/" + eventId).header(HttpHeaders.AUTHORIZATION, member.authorization()))
                .andExpect(status().isForbidden());
        assertThat(jdbc.queryForObject("select count(*) from notifications where reference_id=?", Integer.class, eventId)).isZero();
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, eventId)).isEqualTo("CANCELLED");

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
