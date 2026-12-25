package com.groupsync.modules.group;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.notification.ReminderJob;
import jakarta.servlet.http.Cookie;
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
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_group_validation_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class GroupValidationApiTest {

    private static final String GROUPS = "/api/v1/groups";
    private static final String EVENTS = "/api/v1/events";
    private static final String POLLS = "/api/v1/polls";
    private static final String AUTH = "/api/v1/auth";
    private static final String PASSWORD = "GroupValTest2026!";

    // Mốc chuẩn 21:00 ngày 25/12/2026 theo Asia/Ho_Chi_Minh = 2026-12-25T14:00:00Z
    private static final Instant FIXED_21_VN = Instant.parse("2026-12-25T14:00:00Z");

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ReminderJob job;

    @MockitoBean private AuthRateLimits rateLimits;
    @MockitoBean private Clock clock;
    @MockitoSpyBean private EventRepository eventRepository;

    @BeforeEach
    void resetClock() {
        reset(eventRepository);
        pinClock(FIXED_21_VN);
    }

    private void pinClock(Instant instant) {
        Clock fixed = Clock.fixed(instant, ZoneOffset.UTC);
        doReturn(instant).when(clock).instant();
        doReturn(ZoneOffset.UTC).when(clock).getZone();
        doAnswer(inv -> fixed.withZone(inv.getArgument(0))).when(clock).withZone(any());
    }

    @Test
    void enforcesAvailabilityPastGuardsPreservesTodayHistoryAndClipsCommonSlots() throws Exception {
        Account owner = register("Chủ nhóm A");
        Account member = register("Thành viên B");
        long groupId = createGroup(owner);
        joinMember(owner, member, groupId);
        String availUrl = GROUPS + "/" + groupId + "/availability";

        // 1. Mốc 21:00 ngày 25/12/2026 VN: chặn ngày quá khứ (23/12, 24/12) và giờ đã qua/đúng hiện tại hôm nay
        for (String pastDate : List.of("2026-12-23", "2026-12-24")) {
            mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("date", pastDate, "slots", List.of(
                                    Map.of("startTimeUtc", pastDate + "T19:00:00+07:00", "endTimeUtc", pastDate + "T21:00:00+07:00"))))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        for (String badStart : List.of(
                "2026-12-25T08:00:00+07:00",
                "2026-12-25T20:59:00+07:00",
                "2026-12-25T20:59:59+07:00",
                "2026-12-25T21:00:00+07:00")) {
            mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("date", "2026-12-25", "slots", List.of(
                                    Map.of("startTimeUtc", badStart, "endTimeUtc", "2026-12-25T22:00:00+07:00"))))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        // 21:01 (> now) và now + 1s đều hợp lệ
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-25", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-25T21:01:00+07:00", "endTimeUtc", "2026-12-25T22:00:00+07:00"))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(1));

        // 2. Kịch bản bảo toàn lịch sử trong ngày: 07:00 lưu 08:00-10:00 & 16:00-18:00 -> 14:00 thêm 19:00-21:00
        pinClock(Instant.parse("2026-12-26T00:00:00Z")); // 07:00 ngày 26/12/2026 VN
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T08:00:00+07:00", "endTimeUtc", "2026-12-26T10:00:00+07:00"),
                                Map.of("startTimeUtc", "2026-12-26T16:00:00+07:00", "endTimeUtc", "2026-12-26T18:00:00+07:00"))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(2));

        // Chuyển đồng hồ sang 14:00 VN (07:00Z)
        pinClock(Instant.parse("2026-12-26T07:00:00Z"));
        // Thêm mới 19:00-21:00 trong khi vẫn giữ nguyên 08:00-10:00 -> 200 OK, đủ cả 3 khoảng
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T08:00:00+07:00", "endTimeUtc", "2026-12-26T10:00:00+07:00"),
                                Map.of("startTimeUtc", "2026-12-26T16:00:00+07:00", "endTimeUtc", "2026-12-26T18:00:00+07:00"),
                                Map.of("startTimeUtc", "2026-12-26T19:00:00+07:00", "endTimeUtc", "2026-12-26T21:00:00+07:00"))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(3));

        // Thử thêm mới 09:00-11:00 (đã qua) hoặc sửa 08:00-10:00 thành 08:00-11:00 -> 400
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T09:00:00+07:00", "endTimeUtc", "2026-12-26T11:00:00+07:00"))))))
                .andExpect(status().isBadRequest());
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T08:00:00+07:00", "endTimeUtc", "2026-12-26T11:00:00+07:00"))))))
                .andExpect(status().isBadRequest());

        // Bỏ qua 08:00-10:00 trong body PUT -> 08:00-10:00 vẫn được bảo toàn, chỉ cập nhật phần tương lai
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T19:00:00+07:00", "endTimeUtc", "2026-12-26T21:00:00+07:00"))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(2))
                .andExpect(jsonPath("$.data.mySlots[0].startTimeUtc").value("2026-12-26T01:00:00Z"))
                .andExpect(jsonPath("$.data.mySlots[1].startTimeUtc").value("2026-12-26T12:00:00Z"));

        // 3. Common slots ở 10:30: cả 2 thành viên rảnh 09:00-12:00 -> rankedSlots chỉ gợi ý 10:45-12:00
        pinClock(Instant.parse("2026-12-27T01:00:00Z")); // 08:00 ngày 27/12/2026 VN
        for (Account acc : List.of(owner, member)) {
            mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, acc.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("date", "2026-12-27", "slots", List.of(
                                    Map.of("startTimeUtc", "2026-12-27T09:00:00+07:00", "endTimeUtc", "2026-12-27T12:00:00+07:00"))))))
                    .andExpect(status().isOk());
        }
        pinClock(Instant.parse("2026-12-27T03:30:00Z")); // 10:30 ngày 27/12/2026 VN
        mvc.perform(get(GROUPS + "/" + groupId + "/common-slots").param("date", "2026-12-27")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.rankedSlots.length()").value(1))
                .andExpect(jsonPath("$.data.rankedSlots[0].startTimeUtc").value("2026-12-27T03:45:00Z"))
                .andExpect(jsonPath("$.data.rankedSlots[0].endTimeUtc").value("2026-12-27T05:00:00Z"));

        // 4. Năm nhuận 29/02/2028 và cuối năm 31/12/2026 đến 24:00 (00:00 hôm sau) hợp lệ
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-31", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-31T23:00:00+07:00", "endTimeUtc", "2027-01-01T00:00:00+07:00"))))))
                .andExpect(status().isOk());
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2028-02-29", "slots", List.of(
                                Map.of("startTimeUtc", "2028-02-29T09:00:00+07:00", "endTimeUtc", "2028-02-29T11:00:00+07:00"))))))
                .andExpect(status().isOk());
    }

    @Test
    void enforcesPollCreationDeadlineDuplicatesVoteGuestAndFinalizeExpiryRules() throws Exception {
        Account owner = register("Chủ nhóm Poll");
        Account member = register("Thành viên Poll");
        long groupId = createGroup(owner);
        joinMember(owner, member, groupId);
        String createUrl = GROUPS + "/" + groupId + "/polls";

        // Mốc 14:00 VN ngày 25/12/2026 (07:00Z), phương án A 18:00-19:00 VN (11:00Z-12:00Z), B 20:00-21:00 VN (13:00Z-14:00Z)
        pinClock(Instant.parse("2026-12-25T07:00:00Z"));
        List<Map<String, Object>> validOptions = List.of(
                Map.of("startTimeUtc", "2026-12-25T11:00:00Z", "endTimeUtc", "2026-12-25T12:00:00Z"),
                Map.of("startTimeUtc", "2026-12-25T13:00:00Z", "endTimeUtc", "2026-12-25T14:00:00Z"));

        // 1. Tiêu đề chỉ khoảng trắng hoặc 1 ký tự -> 400
        for (String badTitle : List.of("   ", "A")) {
            mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of(
                                    "title", badTitle, "closesAt", "2026-12-25T10:59:00Z", "options", validOptions))))
                    .andExpect(status().isBadRequest());
        }

        // 2. Quy tắc deadline: now < closesAt < earliestOptionStart (13:00, 14:00, 18:00, 19:00 -> 400; 17:59 -> 201)
        for (String badDeadline : List.of(
                "2026-12-25T06:00:00Z", // 13:00 VN
                "2026-12-25T07:00:00Z", // 14:00 VN (đúng now)
                "2026-12-25T11:00:00Z", // 18:00 VN (đúng earliestOptionStart)
                "2026-12-25T12:00:00Z"  // 19:00 VN (sau earliestOptionStart)
        )) {
            mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of(
                                    "title", "Deadline sai", "closesAt", badDeadline, "options", validOptions))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 3. Phương án quá khứ hoặc đúng hiện tại -> 400
        mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Option quá khứ", "closesAt", "2026-12-25T07:05:00Z",
                                "options", List.of(
                                        Map.of("startTimeUtc", "2026-12-25T07:00:00Z", "endTimeUtc", "2026-12-25T08:00:00Z"),
                                        Map.of("startTimeUtc", "2026-12-25T13:00:00Z", "endTimeUtc", "2026-12-25T14:00:00Z"))))))
                .andExpect(status().isBadRequest());

        // 4. Phương án trùng khớp hoàn toàn -> 400; phương án chồng một phần (thay thế nhau) -> 201
        mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Trùng phương án", "closesAt", "2026-12-25T10:59:00Z",
                                "options", List.of(
                                        Map.of("startTimeUtc", "2026-12-25T11:00:00Z", "endTimeUtc", "2026-12-25T12:00:00Z"),
                                        Map.of("startTimeUtc", "2026-12-25T11:00:00Z", "endTimeUtc", "2026-12-25T12:00:00Z"))))))
                .andExpect(status().isBadRequest());

        mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Chồng một phần hợp lệ", "closesAt", "2026-12-25T10:59:00Z",
                                "options", List.of(
                                        Map.of("startTimeUtc", "2026-12-25T11:00:00Z", "endTimeUtc", "2026-12-25T13:00:00Z"),
                                        Map.of("startTimeUtc", "2026-12-25T12:00:00Z", "endTimeUtc", "2026-12-25T14:00:00Z"))))))
                .andExpect(status().isCreated());

        // 5. Tạo poll hợp lệ với deadline 17:59 VN (10:59Z) -> 201; guest tên ngắn/khoảng trắng bị chặn 400
        JsonNode createdPoll = data(mvc.perform(post(createUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Họp cuối năm", "closesAt", "2026-12-25T10:59:00Z", "options", validOptions))))
                .andExpect(status().isCreated()).andReturn());
        long pollId = createdPoll.path("id").asLong();
        long optA = createdPoll.at("/options/0/id").asLong();
        long optB = createdPoll.at("/options/1/id").asLong();

        JsonNode invite = data(mvc.perform(post(POLLS + "/" + pollId + "/invites")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("expiresAt", "2026-12-25T12:00:00Z"))))
                .andExpect(status().isCreated()).andReturn());
        String guestToken = invite.path("inviteUrl").asText().substring(invite.path("inviteUrl").asText().lastIndexOf('/') + 1);

        for (String badName : List.of("   ", "A")) {
            mvc.perform(post("/api/v1/public/polls/" + pollId + "/session")
                            .header("X-Guest-Token", guestToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("displayName", badName))))
                    .andExpect(status().isBadRequest());
        }
        Cookie guestCookie = mvc.perform(post("/api/v1/public/polls/" + pollId + "/session")
                        .header("X-Guest-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("displayName", "Nguyễn Hoàng An"))))
                .andExpect(status().isOk()).andReturn().getResponse().getCookies()[0];

        // Guest & member bỏ phiếu cho phương án A (18:00-19:00)
        mvc.perform(put(POLLS + "/" + pollId + "/votes").header("X-Guest-Token", guestToken).cookie(guestCookie)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optA)))))
                .andExpect(status().isOk());
        mvc.perform(put(POLLS + "/" + pollId + "/votes").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optA)))))
                .andExpect(status().isOk());

        // 6. Chuyển đồng hồ đến đúng hạn 17:59 -> không nhận phiếu nữa (409 POLL_CLOSED)
        pinClock(Instant.parse("2026-12-25T10:59:00Z"));
        mvc.perform(put(POLLS + "/" + pollId + "/votes").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optB)))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("POLL_CLOSED"));

        // 7. Chuyển đồng hồ qua giờ bắt đầu của phương án thắng A (18:00 VN = 11:00Z) -> VAL-022 chặn chốt phương án đã qua
        pinClock(Instant.parse("2026-12-25T11:00:00Z"));
        mvc.perform(post(POLLS + "/" + pollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", optA))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));
        assertThat(jdbc.queryForObject("select status from polls where id = ?", String.class, pollId)).isEqualTo("OPEN");
        assertThat(jdbc.queryForObject("select count(*) from events where source_poll_id = ?", Integer.class, pollId)).isZero();

        // 8. Chốt phương án tương lai thành công (khi còn < 15p -> không tạo reminder quá hạn), và retry sau khi đã diễn ra vẫn idempotent 200
        pinClock(Instant.parse("2026-12-25T10:50:00Z")); // 10 phút trước optA (11:00Z)
        mvc.perform(post(POLLS + "/" + pollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", optA))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("FINALIZED"));
        assertThat(jdbc.queryForObject("select count(*) from events where source_poll_id = ?", Integer.class, pollId)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from event_reminders r join events e on e.id = r.event_id where e.source_poll_id = ?",
                Integer.class, pollId)).isZero();

        // Sau khi sự kiện đã qua (19:30 VN), gọi retry finalize với đúng winningOptionId vẫn trả 200 idempotent, không tạo thêm event
        pinClock(Instant.parse("2026-12-25T12:30:00Z"));
        mvc.perform(post(POLLS + "/" + pollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", optA))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("FINALIZED"));
        assertThat(jdbc.queryForObject("select count(*) from events where source_poll_id = ?", Integer.class, pollId)).isEqualTo(2);
    }

    @Test
    void enforcesConsistentGroupEventPermissionsAfterLeaveRemoveAndRejoinDec07() throws Exception {
        Account owner = register("Chủ nhóm DEC07");
        Account member = register("Thành viên DEC07");
        long groupId = createGroup(owner);
        String inviteToken = joinMember(owner, member, groupId);

        // 1. Tạo và chốt 2 poll: poll 1 ở 2026-12-26 09:00 VN (sẽ thành quá khứ), poll 2 ở 2026-12-30 09:00 VN (tương lai)
        pinClock(Instant.parse("2026-12-25T14:00:00Z"));
        long pastPollId = createVoteAndFinalize(owner, member, groupId, "Họp lịch sử",
                "2026-12-25T20:00:00Z", "2026-12-26T02:00:00Z", "2026-12-26T03:00:00Z");
        long futurePollId = createVoteAndFinalize(owner, member, groupId, "Họp tương lai",
                "2026-12-29T20:00:00Z", "2026-12-30T02:00:00Z", "2026-12-30T03:00:00Z");

        long memberPastEventId = jdbc.queryForObject(
                "select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), pastPollId);
        long memberFutureEventId = jdbc.queryForObject(
                "select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), futurePollId);
        long ownerFutureEventId = jdbc.queryForObject(
                "select id from events where user_id=? and source_poll_id=?", Long.class, owner.id(), futurePollId);

        // Chuyển đồng hồ qua mốc sự kiện 1 (2026-12-27 12:00Z): sự kiện 1 đã gửi reminder và trở thành lịch sử; sự kiện 2 vẫn tương lai
        job.runDue(Instant.parse("2026-12-26T01:46:00Z"));
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, memberPastEventId))
                .isEqualTo("SENT");
        pinClock(Instant.parse("2026-12-27T12:00:00Z"));

        // Tạo link chia sẻ lịch cá nhân của member để kiểm tra Calendar Sharing sau khi rời nhóm
        JsonNode share = data(mvc.perform(post("/api/v1/shares").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"permission\":\"READ_DETAILS\"}"))
                .andExpect(status().isCreated()).andReturn());
        String shareToken = share.path("shareUrl").asText().replace("/shared/", "");

        // 2. Thành viên rời nhóm
        mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());

        // 3. Thống nhất quyền DEC-07 cho thành viên đã rời:
        // - GET /events chỉ còn sự kiện lịch sử (ẩn sự kiện nhóm tương lai)
        mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value(memberPastEventId));
        // - GET /events/{futureId} -> 403; GET /events/{pastId} -> 200 (bảo toàn lịch sử)
        mvc.perform(get(EVENTS + "/" + memberFutureEventId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isForbidden());
        mvc.perform(get(EVENTS + "/" + memberPastEventId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        // - PUT và DELETE trên cả sự kiện nhóm tương lai lẫn quá khứ đều 403 (không được sửa/xóa lịch nhóm sau khi rời)
        for (long targetId : List.of(memberFutureEventId, memberPastEventId)) {
            mvc.perform(put(EVENTS + "/" + targetId).header(HttpHeaders.AUTHORIZATION, member.auth())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Sửa trái phép\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(delete(EVENTS + "/" + targetId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                    .andExpect(status().isForbidden());
        }
        // - check-conflicts bỏ qua sự kiện nhóm tương lai của nhóm đã rời
        mvc.perform(post(EVENTS + "/check-conflicts").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "startTimeUtc", "2026-12-30T02:00:00Z", "endTimeUtc", "2026-12-30T03:00:00Z"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasConflict").value(false));
        // - Calendar Share & ICS ẩn sự kiện nhóm tương lai, giữ sự kiện lịch sử
        mvc.perform(get("/api/v1/public/shares/" + shareToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.events.length()").value(1))
                .andExpect(jsonPath("$.data.events[0].title").value("Họp lịch sử"));
        // - Reminder tương lai của người rời bị CANCELLED ngay lập tức; reminder SENT quá khứ vẫn giữ nguyên; lịch & reminder chủ nhóm không đổi
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, memberFutureEventId))
                .isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, memberPastEventId))
                .isEqualTo("SENT");
        mvc.perform(get(EVENTS + "/" + ownerFutureEventId).header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("SCHEDULED"));
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, ownerFutureEventId))
                .isEqualTo("PENDING");

        // 4. Tham gia lại nhóm -> quyền sự kiện tương lai và reminder được khôi phục sạch
        mvc.perform(post("/api/v1/public/invites/" + inviteToken + "/accept").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        mvc.perform(get(EVENTS + "/" + memberFutureEventId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, memberFutureEventId))
                .isEqualTo("PENDING");
    }

    @Test
    void rollsBackPollFinalizationAtomicallyWhenEventCreationFails() throws Exception {
        Account owner = register("Chủ nhóm Rollback");
        Account member = register("Thành viên Rollback");
        long groupId = createGroup(owner);
        joinMember(owner, member, groupId);

        JsonNode poll = data(mvc.perform(post(GROUPS + "/" + groupId + "/polls")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Kiểm tra rollback chốt lịch",
                                "closesAt", "2026-12-26T01:00:00Z",
                                "options", List.of(
                                        Map.of("startTimeUtc", "2026-12-26T02:00:00Z", "endTimeUtc", "2026-12-26T03:00:00Z"),
                                        Map.of("startTimeUtc", "2026-12-26T04:00:00Z", "endTimeUtc", "2026-12-26T05:00:00Z"))))))
                .andExpect(status().isCreated()).andReturn());
        long pollId = poll.path("id").asLong();
        long optId = poll.at("/options/0/id").asLong();
        mvc.perform(put(POLLS + "/" + pollId + "/votes").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optId)))))
                .andExpect(status().isOk());

        doThrow(new RuntimeException("Lỗi ghi bảng events giả lập")).when(eventRepository).save(any());
        try {
            mvc.perform(post(POLLS + "/" + pollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("winningOptionId", optId))))
                    .andExpect(status().isInternalServerError());
        } finally {
            reset(eventRepository);
        }

        assertThat(jdbc.queryForObject("select status from polls where id=?", String.class, pollId)).isEqualTo("OPEN");
        assertThat(jdbc.queryForObject("select winning_option_id from polls where id=?", Long.class, pollId)).isNull();
        assertThat(jdbc.queryForObject("select count(*) from events where source_poll_id=?", Integer.class, pollId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from event_reminders r join events e on e.id=r.event_id where e.source_poll_id=?",
                Integer.class, pollId)).isZero();
    }

    @Test
    void neverReexposesRevokedFutureGroupEventAfterTimePassesDec07TemporalAndReminders() throws Exception {
        Account owner = register("Chủ nhóm Temporal");
        Account member = register("Thành viên Temporal");
        long groupId = createGroup(owner);
        String inviteToken = joinMember(owner, member, groupId);

        // Ngày 25/12/2026 21:00 VN (14:00Z): tạo sự kiện cá nhân + 3 sự kiện nhóm:
        // 1) Đã diễn ra sáng 26/12 (09:00-10:00 VN = 02:00-03:00Z)
        // 2) Đang diễn ra lúc rời nhóm (11:30-13:00 VN = 04:30-06:00Z)
        // 3) Tương lai ngày 30/12 (09:00-10:00 VN = 02:00-03:00Z)
        // 4) Tương lai ngày 30/12 đã bị hủy trước khi rời (để kiểm tra không khôi phục nhầm reminder)
        pinClock(Instant.parse("2026-12-25T14:00:00Z"));
        long personalId = data(mvc.perform(post(EVENTS).header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Lịch cá nhân độc lập",
                                "startTimeUtc", "2026-12-30T08:00:00Z", "endTimeUtc", "2026-12-30T09:00:00Z",
                                "category", "PERSONAL", "timezone", "Asia/Ho_Chi_Minh"))))
                .andExpect(status().isCreated()).andReturn()).path("id").asLong();

        long pastPollId = createVoteAndFinalize(owner, member, groupId, "Họp sáng 26/12",
                "2026-12-25T20:00:00Z", "2026-12-26T02:00:00Z", "2026-12-26T03:00:00Z");
        long ongoingPollId = createVoteAndFinalize(owner, member, groupId, "Họp đang diễn ra 26/12",
                "2026-12-26T01:00:00Z", "2026-12-26T04:30:00Z", "2026-12-26T06:00:00Z");
        long futureDec30PollId = createVoteAndFinalize(owner, member, groupId, "Họp ngày 30/12",
                "2026-12-29T20:00:00Z", "2026-12-30T02:00:00Z", "2026-12-30T03:00:00Z");
        long cancelledGroupPollId = createVoteAndFinalize(owner, member, groupId, "Họp đã hủy trước rời",
                "2026-12-29T20:00:00Z", "2026-12-30T05:00:00Z", "2026-12-30T06:00:00Z");

        long pastEvId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), pastPollId);
        long ongoingEvId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), ongoingPollId);
        long dec30EvId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), futureDec30PollId);
        long cancelledEvId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?", Long.class, member.id(), cancelledGroupPollId);
        long ownerDec30EvId = jdbc.queryForObject("select id from events where user_id=? and source_poll_id=?", Long.class, owner.id(), futureDec30PollId);

        // Hủy sự kiện #4 trước khi rời (reminder chuyển CANCELLED vì lý do hủy lịch, không phải do rời nhóm)
        mvc.perform(put(EVENTS + "/" + cancelledEvId).header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"CANCELLED\"}"))
                .andExpect(status().isOk());

        // Tạo 2 link chia sẻ lịch (FREE_BUSY và READ_DETAILS) cho thành viên
        String fbToken = data(mvc.perform(post("/api/v1/shares").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"permission\":\"FREE_BUSY\"}"))
                .andExpect(status().isCreated()).andReturn()).path("shareUrl").asText().replace("/shared/", "");
        String rdToken = data(mvc.perform(post("/api/v1/shares").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"permission\":\"READ_DETAILS\"}"))
                .andExpect(status().isCreated()).andReturn()).path("shareUrl").asText().replace("/shared/", "");

        // Ngày 26/12 12:00 VN (05:00Z): pastEvId đã kết thúc, ongoingEvId đang diễn ra, dec30EvId ở tương lai -> thành viên rời nhóm
        pinClock(Instant.parse("2026-12-26T05:00:00Z"));
        mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());

        // Kiểm tra tại CẢ 3 mốc thời gian: 27/12 (tương lai), 30/12 (đang diễn ra) và 31/12 (đã qua) -> dec30EvId KHÔNG BAO GIỜ tự hiện lại!
        for (Instant checkpoint : List.of(
                Instant.parse("2026-12-27T05:00:00Z"),
                Instant.parse("2026-12-30T02:30:00Z"),
                Instant.parse("2026-12-31T05:00:00Z"))) {
            pinClock(checkpoint);
            JsonNode list = data(mvc.perform(get(EVENTS).header(HttpHeaders.AUTHORIZATION, member.auth()))
                    .andExpect(status().isOk()).andReturn());
            List<Long> visibleIds = new java.util.ArrayList<>();
            list.forEach(node -> visibleIds.add(node.path("id").asLong()));
            assertThat(visibleIds).contains(personalId, pastEvId, ongoingEvId).doesNotContain(dec30EvId);

            mvc.perform(get(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                    .andExpect(status().isForbidden());
            mvc.perform(put(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Không được sửa\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(delete(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                    .andExpect(status().isForbidden());
            // Sự kiện đã/đang diễn ra khi rời nhóm vẫn đọc được (chỉ đọc)
            mvc.perform(get(EVENTS + "/" + ongoingEvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                    .andExpect(status().isOk());
            mvc.perform(put(EVENTS + "/" + ongoingEvId).header(HttpHeaders.AUTHORIZATION, member.auth())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Sửa lịch sử\"}"))
                    .andExpect(status().isForbidden());

            // Calendar Share FREE_BUSY, READ_DETAILS và ICS không lộ dec30EvId ở mọi mốc kể cả 31/12
            String rdJson = mvc.perform(get("/api/v1/public/shares/" + rdToken)).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            String fbJson = mvc.perform(get("/api/v1/public/shares/" + fbToken)).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            String ics = mvc.perform(get("/api/v1/public/shares/" + rdToken + "/ics")).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            assertThat(rdJson).doesNotContain("Họp ngày 30/12").contains("Họp đang diễn ra 26/12");
            assertThat(fbJson).doesNotContain("2026-12-30T02:00:00Z");
            assertThat(ics).doesNotContain("Họp ngày 30/12").contains("Họp đang diễn ra 26/12");
        }

        // Sự kiện của chủ nhóm không bị ảnh hưởng ở mọi mốc
        mvc.perform(get(EVENTS + "/" + ownerDec30EvId).header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.status").value("SCHEDULED"));

        // Tham gia lại vào 28/12 (trước 30/12) -> dec30EvId & reminder khôi phục, nhưng cancelledEvId KHÔNG khôi phục reminder; rời lần 2 ngày 29/12 -> 31/12 vẫn bị ẩn!
        pinClock(Instant.parse("2026-12-28T05:00:00Z"));
        mvc.perform(post("/api/v1/public/invites/" + inviteToken + "/accept").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        mvc.perform(get(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, dec30EvId))
                .isEqualTo("PENDING");
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, cancelledEvId))
                .isEqualTo("CANCELLED");

        pinClock(Instant.parse("2026-12-29T05:00:00Z"));
        mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        pinClock(Instant.parse("2026-12-31T10:00:00Z"));
        mvc.perform(get(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isForbidden());
        // Tham gia lại ngày 31/12 (sau khi 30/12 đã qua) -> KHÔNG được khôi phục sự kiện đã diễn ra lúc vắng mặt
        mvc.perform(post("/api/v1/public/invites/" + inviteToken + "/accept").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        mvc.perform(get(EVENTS + "/" + dec30EvId).header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isForbidden());

        // Giải tán nhóm ngày 26/12 -> sự kiện tương lai của mọi thành viên (kể cả chủ nhóm) đều ẩn vĩnh viễn kể cả sau 31/12
        pinClock(Instant.parse("2026-12-26T05:00:00Z"));
        mvc.perform(delete(GROUPS + "/" + groupId).header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select status from event_reminders where event_id=?", String.class, ownerDec30EvId))
                .isEqualTo("CANCELLED");
        pinClock(Instant.parse("2026-12-31T10:00:00Z"));
        mvc.perform(get(EVENTS + "/" + ownerDec30EvId).header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isForbidden());
    }

    @Test
    void invalidatesDepartedMemberVotesOnOpenPollsPreservesFinalizedAndDoesNotCorruptInProgressAvailability() throws Exception {
        Account owner = register("Chủ nhóm VoteLeave");
        Account member = register("Thành viên VoteLeave");
        long groupId = createGroup(owner);
        String inviteToken = joinMember(owner, member, groupId);

        // 1. Bảo toàn bản ghi availability đang diễn ra (13:00-15:00 tại 14:00) khi thêm 14:30-16:00 (không merge đè lên bản ghi lịch sử!)
        pinClock(Instant.parse("2026-12-26T05:00:00Z")); // 12:00 VN
        String availUrl = GROUPS + "/" + groupId + "/availability";
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T13:00:00+07:00", "endTimeUtc", "2026-12-26T15:00:00+07:00"))))))
                .andExpect(status().isOk());
        Long originalSlotId = jdbc.queryForObject(
                "select id from availability_slots where group_id=? and user_id=?", Long.class, groupId, owner.id());

        pinClock(Instant.parse("2026-12-26T07:00:00Z")); // 14:00 VN
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of(
                                Map.of("startTimeUtc", "2026-12-26T13:00:00+07:00", "endTimeUtc", "2026-12-26T15:00:00+07:00"),
                                Map.of("startTimeUtc", "2026-12-26T14:30:00+07:00", "endTimeUtc", "2026-12-26T16:00:00+07:00"))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(2))
                .andExpect(jsonPath("$.data.mySlots[0].startTimeUtc").value("2026-12-26T06:00:00Z"))
                .andExpect(jsonPath("$.data.mySlots[0].endTimeUtc").value("2026-12-26T08:00:00Z"))
                .andExpect(jsonPath("$.data.mySlots[1].startTimeUtc").value("2026-12-26T07:30:00Z"))
                .andExpect(jsonPath("$.data.mySlots[1].endTimeUtc").value("2026-12-26T09:00:00Z"));
        // Dòng gốc 13:00-15:00 vẫn giữ nguyên ID & giờ kết thúc 08:00Z trong DB; xóa sạch tương lai (PUT []) vẫn giữ nguyên 13:00-15:00!
        assertThat(jdbc.queryForObject("select count(*) from availability_slots where id=?", Integer.class, originalSlotId)).isEqualTo(1);
        mvc.perform(put(availUrl).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("date", "2026-12-26", "slots", List.of()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mySlots.length()").value(1))
                .andExpect(jsonPath("$.data.mySlots[0].endTimeUtc").value("2026-12-26T08:00:00Z"));

        // 2. Phiếu của thành viên đã rời trên poll OPEN bị loại khỏi kết quả hiện tại (không xóa row DB); poll FINALIZED giữ nguyên; guest hợp lệ giữ nguyên
        pinClock(Instant.parse("2026-12-26T07:00:00Z"));
        long finalizedPollId = createVoteAndFinalize(owner, member, groupId, "Poll đã chốt",
                "2026-12-27T01:00:00Z", "2026-12-27T02:00:00Z", "2026-12-27T03:00:00Z");

        JsonNode openPoll = data(mvc.perform(post(GROUPS + "/" + groupId + "/polls").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", "Poll đang mở", "closesAt", "2026-12-28T01:00:00Z",
                                "options", List.of(
                                        Map.of("startTimeUtc", "2026-12-28T02:00:00Z", "endTimeUtc", "2026-12-28T03:00:00Z"),
                                        Map.of("startTimeUtc", "2026-12-28T04:00:00Z", "endTimeUtc", "2026-12-28T05:00:00Z"))))))
                .andExpect(status().isCreated()).andReturn());
        long openPollId = openPoll.path("id").asLong();
        long opt1 = openPoll.at("/options/0/id").asLong();
        long opt2 = openPoll.at("/options/1/id").asLong();

        // Guest bỏ phiếu cho opt2, member bỏ phiếu cho opt1
        JsonNode guestInvite = data(mvc.perform(post(POLLS + "/" + openPollId + "/invites")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("expiresAt", "2026-12-28T01:00:00Z"))))
                .andExpect(status().isCreated()).andReturn());
        String guestToken = guestInvite.path("inviteUrl").asText().substring(guestInvite.path("inviteUrl").asText().lastIndexOf('/') + 1);
        Cookie guestCookie = mvc.perform(post("/api/v1/public/polls/" + openPollId + "/session")
                        .header("X-Guest-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"displayName\":\"Khách hợp lệ\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getCookies()[0];
        mvc.perform(put(POLLS + "/" + openPollId + "/votes").header("X-Guest-Token", guestToken).cookie(guestCookie)
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(opt2)))))
                .andExpect(status().isOk());
        mvc.perform(put(POLLS + "/" + openPollId + "/votes").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(opt1)))))
                .andExpect(status().isOk());

        // Member rời nhóm -> phiếu của member trên poll OPEN bị vô hiệu (opt1 = 0, guest opt2 = 1), không xóa row DB, poll FINALIZED vẫn giữ 1 phiếu
        mvc.perform(post(GROUPS + "/" + groupId + "/leave").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select count(*) from poll_votes where poll_id=? and user_id=?", Integer.class, openPollId, member.id()))
                .isEqualTo(1);
        assertThat(jdbc.queryForObject("select revoked_at from poll_votes where poll_id=? and user_id=?", Instant.class, openPollId, member.id()))
                .isNotNull();

        mvc.perform(get(GROUPS + "/" + groupId + "/polls").header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id==" + openPollId + ")].options[0].voteCount").value(org.hamcrest.Matchers.contains(0)))
                .andExpect(jsonPath("$.data[?(@.id==" + openPollId + ")].options[1].voteCount").value(org.hamcrest.Matchers.contains(1)))
                .andExpect(jsonPath("$.data[?(@.id==" + finalizedPollId + ")].options[0].voteCount").value(org.hamcrest.Matchers.contains(1)));

        // Chủ nhóm không thể chốt opt1 (0 phiếu hợp lệ), nhưng chốt được opt2 (1 phiếu khách)
        mvc.perform(post(POLLS + "/" + openPollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", opt1))))
                .andExpect(status().isConflict());

        // Member tham gia lại -> KHÔNG tự khôi phục phiếu cũ trên poll OPEN (opt1 vẫn 0) cho tới khi tự bình chọn lại
        mvc.perform(post("/api/v1/public/invites/" + inviteToken + "/accept").header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        mvc.perform(get(GROUPS + "/" + groupId + "/polls").header(HttpHeaders.AUTHORIZATION, owner.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id==" + openPollId + ")].options[0].voteCount").value(org.hamcrest.Matchers.contains(0)));
        mvc.perform(put(POLLS + "/" + openPollId + "/votes").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(opt1)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.options[0].voteCount").value(1));
    }

    private long createVoteAndFinalize(Account owner, Account member, long groupId, String title,
                                       String closesAt, String startUtc, String endUtc) throws Exception {
        JsonNode poll = data(mvc.perform(post(GROUPS + "/" + groupId + "/polls")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "title", title, "closesAt", closesAt,
                                "options", List.of(
                                        Map.of("startTimeUtc", startUtc, "endTimeUtc", endUtc),
                                        Map.of("startTimeUtc", Instant.parse(startUtc).plusSeconds(7200).toString(),
                                                "endTimeUtc", Instant.parse(endUtc).plusSeconds(7200).toString()))))))
                .andExpect(status().isCreated()).andReturn());
        long pollId = poll.path("id").asLong();
        long optId = poll.at("/options/0/id").asLong();
        mvc.perform(put(POLLS + "/" + pollId + "/votes").header(HttpHeaders.AUTHORIZATION, member.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("optionIds", List.of(optId)))))
                .andExpect(status().isOk());
        mvc.perform(post(POLLS + "/" + pollId + "/finalize").header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("winningOptionId", optId))))
                .andExpect(status().isOk());
        return pollId;
    }

    private long createGroup(Account owner) throws Exception {
        JsonNode created = data(mvc.perform(post(GROUPS).header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Nhóm Validation\"}"))
                .andExpect(status().isCreated()).andReturn());
        return created.path("id").asLong();
    }

    private String joinMember(Account owner, Account member, long groupId) throws Exception {
        JsonNode invite = data(mvc.perform(post(GROUPS + "/" + groupId + "/invites")
                        .header(HttpHeaders.AUTHORIZATION, owner.auth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "inviteType", "MEMBER_JOIN",
                                "expiresAt", clock.instant().plusSeconds(86_400 * 10),
                                "maxUses", 10))))
                .andExpect(status().isCreated()).andReturn());
        String url = invite.path("inviteUrl").asText();
        String token = url.substring(url.lastIndexOf('/') + 1);
        mvc.perform(post("/api/v1/public/invites/" + token + "/accept")
                        .header(HttpHeaders.AUTHORIZATION, member.auth()))
                .andExpect(status().isOk());
        return token;
    }

    private Account register(String name) throws Exception {
        String email = "group-val-" + UUID.randomUUID() + "@example.test";
        MvcResult result = mvc.perform(post(AUTH + "/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", email, "password", PASSWORD, "fullName", name))))
                .andExpect(status().isCreated()).andReturn();
        JsonNode d = data(result);
        return new Account(d.path("user").path("id").asLong(), "Bearer " + d.path("accessToken").asText());
    }

    private JsonNode data(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).path("data");
    }

    private record Account(long id, String auth) {}
}
