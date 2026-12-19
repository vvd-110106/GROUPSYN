package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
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
        "spring.datasource.url=jdbc:h2:mem:groupsync_sharing_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class CalendarShareTest {

    private static final String SHARES = "/api/v1/shares";
    private static final String PUBLIC = "/api/v1/public/shares/{token}";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private AuthRateLimits rateLimits;

    @Test
    void bothFormatsApplyTheLinkPermissionAndReadOnlyTheOwnersCalendar() throws Exception {
        String owner = register();
        String guest = register();
        String description = "Ghi chú riêng; dòng một\nLOCATION: giả, phòng B\\C " + "ậ".repeat(60);
        createEvent(owner, "Họp riêng tư", description, "Kho riêng, tầng 2");
        createEvent(guest, "Lịch của phiên mở trang", "Ghi chú khách", "Địa điểm khách");

        Share busy = createShare(owner, "FREE_BUSY");
        mvc.perform(get(PUBLIC, busy.token()).header(HttpHeaders.AUTHORIZATION, guest))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
                .andExpect(jsonPath("$.data.permission").value("FREE_BUSY"))
                .andExpect(jsonPath("$.data.events.length()").value(1))
                .andExpect(jsonPath("$.data.events[0].startTimeUtc").value("2027-01-05T01:00:00Z"))
                .andExpect(jsonPath("$.data.events[0].title").doesNotExist())
                .andExpect(jsonPath("$.data.events[0].description").doesNotExist())
                .andExpect(jsonPath("$.data.events[0].location").doesNotExist());

        String busyIcs = download(busy);
        assertThat(busyIcs).contains("SUMMARY:Bận", "DTSTART:20270105T010000Z", "DTEND:20270105T023000Z")
                .doesNotContain("Họp riêng tư", "Ghi chú riêng", "Kho riêng", "DESCRIPTION:", "LOCATION:", "phiên mở trang");

        Share details = createShare(owner, "READ_DETAILS");
        mvc.perform(get(PUBLIC, details.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.events.length()").value(1))
                .andExpect(jsonPath("$.data.events[0].title").value("Họp riêng tư"))
                .andExpect(jsonPath("$.data.events[0].description").value(description))
                .andExpect(jsonPath("$.data.events[0].location").value("Kho riêng, tầng 2"));

        String detailIcs = download(details);
        assertThat(detailIcs.replace("\r\n ", ""))
                .contains("SUMMARY:Họp riêng tư", "LOCATION:Kho riêng\\, tầng 2",
                        "DESCRIPTION:Ghi chú riêng\\; dòng một\\nLOCATION: giả\\, phòng B\\\\C")
                .doesNotContain("\r\nLOCATION: giả", "phiên mở trang");
        assertThat(detailIcs.split("\r\n")).allMatch(line -> line.getBytes(StandardCharsets.UTF_8).length <= 75);
    }

    @Test
    void onlyTheOwnerCanListAndRevokeTheSameLink() throws Exception {
        String owner = register();
        String other = register();
        Share share = createShare(owner, "FREE_BUSY");

        mvc.perform(get(SHARES)).andExpect(status().isUnauthorized());
        mvc.perform(get(SHARES).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].shareUrl").value(share.path()));
        mvc.perform(get(SHARES).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(delete(SHARES + "/{id}", share.id()).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isNotFound());
        mvc.perform(delete(SHARES + "/{id}", share.id()).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk());
        mvc.perform(get(SHARES).header(HttpHeaders.AUTHORIZATION, owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        assertGone(share, "SHARE_REVOKED");
    }

    @Test
    void anExpiredLinkIsDeniedInBothFormats() throws Exception {
        String owner = register();
        Share share = createShare(owner, "READ_DETAILS");
        jdbc.update("UPDATE calendar_shares SET expires_at = ? WHERE id = ?",
                Timestamp.from(Instant.now().minusSeconds(60)), share.id());
        assertGone(share, "SHARE_EXPIRED");
    }

    private void assertGone(Share share, String code) throws Exception {
        for (String path : new String[] {PUBLIC, PUBLIC + "/ics"}) {
            mvc.perform(get(path, share.token())).andExpect(status().isGone())
                    .andExpect(jsonPath("$.error.code").value(code));
        }
    }

    private String register() throws Exception {
        byte[] body = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", UUID.randomUUID() + "@example.test",
                                "password", "Share-" + UUID.randomUUID(), "fullName", "Kiểm thử chia sẻ"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        return "Bearer " + json.readTree(body).at("/data/accessToken").asText();
    }

    private void createEvent(String authorization, String title, String description, String location) throws Exception {
        mvc.perform(post("/api/v1/events").header(HttpHeaders.AUTHORIZATION, authorization)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("title", title, "description", description,
                                "location", location, "startTimeUtc", "2027-01-05T01:00:00Z",
                                "endTimeUtc", "2027-01-05T02:30:00Z", "timezone", "Asia/Ho_Chi_Minh"))))
                .andExpect(status().isCreated());
    }

    private Share createShare(String authorization, String permission) throws Exception {
        byte[] body = mvc.perform(post(SHARES).header(HttpHeaders.AUTHORIZATION, authorization)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("permission", permission,
                                "expiresAt", Instant.now().plusSeconds(3600).toString()))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        JsonNode share = json.readTree(body).path("data");
        String path = share.path("shareUrl").asText();
        return new Share(share.path("id").asLong(), path, path.substring(path.lastIndexOf('/') + 1));
    }

    private String download(Share share) throws Exception {
        return mvc.perform(get(PUBLIC + "/ics", share.token()))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_TYPE, "text/calendar;charset=UTF-8"))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"groupsync-shared-calendar.ics\""))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private record Share(long id, String path, String token) {}
}
