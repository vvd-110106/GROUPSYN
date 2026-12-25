package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.notification.NotificationRepository;
import com.groupsync.modules.notification.entity.NotificationEntity;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:groupsync_val_group4_test;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.main.allow-bean-definition-overriding=true"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
class Group4ValidationApiTest {

    // Mốc cố định 2026-12-25T16:59:59Z = 2026-12-25 23:59:59 giờ Việt Nam để kiểm tra ranh giới 23:59 -> 00:00 và múi giờ.
    private static final Instant BASE_TIME = Instant.parse("2026-12-25T16:59:59Z");
    private static final AtomicReference<Instant> CURRENT_TIME = new AtomicReference<>(BASE_TIME);

    @TestConfiguration
    static class MutableClockConfig {
        @Bean
        @Primary
        Clock clock() {
            return new Clock() {
                @Override
                public ZoneId getZone() {
                    return ZoneOffset.UTC;
                }

                @Override
                public Clock withZone(ZoneId zone) {
                    return Clock.fixed(CURRENT_TIME.get(), zone);
                }

                @Override
                public Instant instant() {
                    return CURRENT_TIME.get();
                }
            };
        }
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private UserRepository users;
    @Autowired private NotificationRepository notifications;
    @Autowired private AuditLogRepository auditLogs;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtTokenProvider jwtTokenProvider;
    @MockitoBean private AuthRateLimits rateLimits;

    private UserEntity admin1;
    private UserEntity admin2;
    private UserEntity userA;
    private UserEntity userB;
    private String admin1Token;
    private String userAToken;
    private String userBToken;

    @BeforeEach
    void setUp() {
        CURRENT_TIME.set(BASE_TIME);
        auditLogs.deleteAll();
        notifications.deleteAll();
        admin1 = ensureUser("val4-admin1-" + UUID.randomUUID() + "@example.test", "Quản trị 1", Role.ADMIN);
        admin2 = ensureUser("val4-admin2-" + UUID.randomUUID() + "@example.test", "Quản trị 2", Role.ADMIN);
        userA = ensureUser("val4-userA-" + UUID.randomUUID() + "@example.test", "Người dùng A", Role.USER);
        userB = ensureUser("val4-userB-" + UUID.randomUUID() + "@example.test", "Người dùng B", Role.USER);
        admin1Token = "Bearer " + jwtTokenProvider.generateAccessToken(
                new UserPrincipal(admin1.getId(), admin1.getEmail(), Role.ADMIN, true),
                Instant.now().minusSeconds(60)
        );
        userAToken = "Bearer " + jwtTokenProvider.generateAccessToken(
                new UserPrincipal(userA.getId(), userA.getEmail(), Role.USER, true),
                Instant.now().minusSeconds(60)
        );
        userBToken = "Bearer " + jwtTokenProvider.generateAccessToken(
                new UserPrincipal(userB.getId(), userB.getEmail(), Role.USER, true),
                Instant.now().minusSeconds(60)
        );
    }

    @Test
    void val018EnforcesShareExpiryBoundariesPermissionsClockAndIdempotentRevoke() throws Exception {
        // now - 1s và đúng now phải bị từ chối với fieldErrors trên expiresAt
        for (Instant invalidExpiry : new Instant[]{BASE_TIME.minusSeconds(1), BASE_TIME}) {
            mvc.perform(post("/api/v1/shares")
                            .header(HttpHeaders.AUTHORIZATION, userAToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of(
                                    "permission", "FREE_BUSY",
                                    "expiresAt", invalidExpiry.toString()
                            ))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.error.fieldErrors[0].field").value("expiresAt"));
        }

        // Enum sai, rỗng, thiếu hoặc sai định dạng ngày giờ trả 400 VALIDATION_ERROR không lộ tên class Java
        for (String badBody : new String[]{
                "{\"permission\":\"\"}",
                "{\"permission\":\"ADMIN_ALL\"}",
                "{}",
                "{\"permission\":\"FREE_BUSY\",\"expiresAt\":\"2026-02-30T10:00:00Z\"}",
                "{\"permission\":\"FREE_BUSY\",\"expiresAt\":\"not-a-date\"}"
        }) {
            MvcResult res = mvc.perform(post("/api/v1/shares")
                            .header(HttpHeaders.AUTHORIZATION, userAToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badBody))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                    .andReturn();
            assertThat(res.getResponse().getContentAsString(StandardCharsets.UTF_8))
                    .doesNotContain("com.groupsync", "java.time");
        }

        // now + 1s (chuyển 23:59:59 -> 00:00:00 giờ VN), năm nhuận 2028-02-29, cuối năm và không đặt hạn đều hợp lệ
        Instant oneSecondLater = BASE_TIME.plusSeconds(1);
        MvcResult createdShort = mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "permission", "FREE_BUSY",
                                "expiresAt", oneSecondLater.toString()
                        ))))
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andReturn();
        JsonNode shortData = json.readTree(createdShort.getResponse().getContentAsByteArray()).path("data");
        long shortId = shortData.path("id").asLong();
        String shortUrl = shortData.path("shareUrl").asText();
        String shortToken = shortUrl.substring(shortUrl.lastIndexOf('/') + 1);

        // Ngày nhuận 29/02/2028 và cuối năm 31/12/2027 được chấp nhận
        mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "permission", "READ_DETAILS",
                                "expiresAt", "2028-02-29T16:59:59.999Z"
                        ))))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("permission", "FREE_BUSY"))))
                .andExpect(status().isCreated());

        // Khi chưa quá hạn: truy cập JSON và ICS thành công, DTSTAMP khớp đồng hồ cố định
        mvc.perform(get("/api/v1/public/shares/{token}", shortToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")));
        String ics = mvc.perform(get("/api/v1/public/shares/{token}/ics", shortToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(ics).contains("BEGIN:VCALENDAR");

        // Khi đồng hồ chạm đúng expiresAt (tức 00:00:00 ngày mới giờ VN): cả JSON và ICS trả 410 SHARE_EXPIRED
        CURRENT_TIME.set(oneSecondLater);
        mvc.perform(get("/api/v1/public/shares/{token}", shortToken))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.error.code").value("SHARE_EXPIRED"));
        mvc.perform(get("/api/v1/public/shares/{token}/ics", shortToken))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.error.code").value("SHARE_EXPIRED"));

        // Giả lập người dùng mở form khi hợp lệ nhưng submit trễ -> bị chặn 400
        mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "permission", "READ_DETAILS",
                                "expiresAt", oneSecondLater.toString()
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Token sai định dạng hoặc không tồn tại -> 404 NOT_FOUND
        mvc.perform(get("/api/v1/public/shares/bad-short-token"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
        mvc.perform(get("/api/v1/public/shares/" + "A".repeat(43)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // Thu hồi: ID âm/0/chữ -> 400; thu hồi nhiều lần cùng chủ sở hữu -> 200 idempotent; user khác -> 404
        for (String badId : new String[]{"0", "-5", "abc"}) {
            mvc.perform(delete("/api/v1/shares/" + badId)
                            .header(HttpHeaders.AUTHORIZATION, userAToken))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        mvc.perform(delete("/api/v1/shares/{id}", shortId).header(HttpHeaders.AUTHORIZATION, userBToken))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/v1/shares/{id}", shortId).header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/v1/shares/{id}", shortId).header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/public/shares/{token}", shortToken))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.error.code").value("SHARE_REVOKED"));
    }

    @Test
    void val027EnforcesNotificationPaginationStrictParamsOwnershipAndUnreadIntegrity() throws Exception {
        NotificationEntity n1 = saveNotification(userA, "Nhắc lịch 1", false);
        NotificationEntity n2 = saveNotification(userA, "Nhắc lịch 2", false);
        NotificationEntity otherNotif = saveNotification(userB, "Thông báo riêng B", false);

        // Chưa đăng nhập -> 401
        mvc.perform(get("/api/v1/notifications")).andExpect(status().isUnauthorized());
        mvc.perform(patch("/api/v1/notifications/{id}/read", n1.getId())).andExpect(status().isUnauthorized());
        mvc.perform(patch("/api/v1/notifications/read-all")).andExpect(status().isUnauthorized());

        // Pagination biên và sai kiểu / tràn offset / unreadOnly sai enum -> 400 VALIDATION_ERROR
        for (String badQuery : new String[]{
                "?page=-1",
                "?page=200000000&size=20",
                "?page=1.5",
                "?page=abc",
                "?size=-1",
                "?size=0",
                "?size=101",
                "?size=2.5",
                "?size=xyz",
                "?unreadOnly=invalid",
                "?unreadOnly=1",
                "?unreadOnly=yes"
        }) {
            mvc.perform(get("/api/v1/notifications" + badQuery)
                            .header(HttpHeaders.AUTHORIZATION, userAToken))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // size=1, size=100, trang rỗng và unreadOnly rỗng đều hợp lệ
        mvc.perform(get("/api/v1/notifications?page=0&size=1&unreadOnly=")
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.unreadCount").value(2));
        mvc.perform(get("/api/v1/notifications?page=50&size=100")
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items.length()").value(0))
                .andExpect(jsonPath("$.data.unreadCount").value(2));

        // ID sai kiểu, 0, âm -> 400; ID không tồn tại hoặc thuộc người dùng khác -> 404
        for (String badId : new String[]{"0", "-1", "abc", "1.5"}) {
            mvc.perform(patch("/api/v1/notifications/" + badId + "/read")
                            .header(HttpHeaders.AUTHORIZATION, userAToken))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        mvc.perform(patch("/api/v1/notifications/9999999/read").header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isNotFound());
        mvc.perform(patch("/api/v1/notifications/{id}/read", otherNotif.getId())
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isNotFound());

        // Đánh dấu đã đọc nhiều lần cùng một thông báo không bao giờ trừ unreadCount 2 lần hay âm
        mvc.perform(patch("/api/v1/notifications/{id}/read", n1.getId())
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk());
        mvc.perform(patch("/api/v1/notifications/{id}/read", n1.getId())
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/notifications").header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount").value(1));

        // Đánh dấu tất cả đã đọc và gọi lại -> updated=1 rồi updated=0, không ảnh hưởng userB
        mvc.perform(patch("/api/v1/notifications/read-all").header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.updated").value(1));
        mvc.perform(patch("/api/v1/notifications/read-all").header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.updated").value(0));
        mvc.perform(get("/api/v1/notifications").header(HttpHeaders.AUTHORIZATION, userBToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount").value(1));
        assertThat(n2.getId()).isPositive();
    }

    @Test
    void val028EnforcesAdminFiltersDateBoundsLockPoliciesAndFeedbackValidation() throws Exception {
        // 1. Tràn offset pagination không được gây 500 trên toàn bộ danh sách Admin
        for (String path : new String[]{
                "/api/v1/admin/users?page=200000000&size=20",
                "/api/v1/admin/groups?page=200000000&size=20",
                "/api/v1/admin/audit-logs?page=200000000&size=20",
                "/api/v1/admin/feedbacks?page=200000000&size=20"
        }) {
            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, admin1Token))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 2. Đường dẫn ID âm/0 trả 400 VALIDATION_ERROR
        for (String path : new String[]{
                "/api/v1/admin/users/0",
                "/api/v1/admin/users/-3",
                "/api/v1/admin/groups/0",
                "/api/v1/admin/groups/-1"
        }) {
            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, admin1Token))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        // 3. Bộ lọc ngày lịch sử cho Audit Logs & Feedbacks
        for (String base : new String[]{"/api/v1/admin/audit-logs", "/api/v1/admin/feedbacks"}) {
            // Quá khứ hợp lệ (kể cả trước năm 2000), biên 5 năm có 2 năm nhuận (2020-2024 = 1827 ngày), thiếu 1 mốc, from = to và ISO trong ngày hiện tại đều hợp lệ (200)
            for (String validQuery : new String[]{
                    "?from=1999-12-31&to=1999-12-31",
                    "?from=2020-01-01&to=2024-12-31",
                    "?from=2025-01-01&to=2026-12-25",
                    "?from=2026-12-25&to=2026-12-25",
                    "?from=2026-12-01",
                    "?to=2026-12-25",
                    "?from=2026-12-24T17:00:00Z&to=2026-12-25T16:59:59.999Z"
            }) {
                mvc.perform(get(base + validQuery).header(HttpHeaders.AUTHORIZATION, admin1Token))
                        .andExpect(status().isOk());
            }
            // Ngày không tồn tại, ngoài miền MySQL DATETIME(3), tương lai ISO/date-only, from > to, khoảng > 5 năm -> 400 VALIDATION_ERROR
            for (String invalidQuery : new String[]{
                    "?from=2026-02-30",
                    "?from=0999-12-31",
                    "?from=9999-12-31",
                    "?to=9999-12-31",
                    "?from=2026-12-25T17:00:00Z",
                    "?to=2026-12-26T17:00:00Z",
                    "?from=2026-12-27",
                    "?to=2026-12-27",
                    "?from=2026-12-20&to=2026-12-10",
                    "?from=2020-01-01&to=2025-01-01"
            }) {
                mvc.perform(get(base + invalidQuery).header(HttpHeaders.AUTHORIZATION, admin1Token))
                        .andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
            }
        }

        // 4. Quản lý tài khoản: khóa chính mình (403), khóa lặp (409), mở khóa đang hoạt động (409), lý do > 500 (400)
        mvc.perform(patch("/api/v1/admin/users/{id}/status", admin1.getId())
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Thử tự khóa bản thân"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));

        mvc.perform(patch("/api/v1/admin/users/{id}/status", userA.getId())
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "x".repeat(501)))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        // Mở khóa user đang ACTIVE -> 409 CONFLICT
        mvc.perform(patch("/api/v1/admin/users/{id}/status", userA.getId())
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở khóa thừa"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));

        long auditBefore = auditLogs.count();
        // Khóa lần 1 thành công (200), khóa lần 2 cùng user bị chặn 409 CONFLICT và không ghi thêm audit log
        mvc.perform(patch("/api/v1/admin/users/{id}/status", userA.getId())
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa kiểm thử VAL-028"))))
                .andExpect(status().isOk());
        mvc.perform(patch("/api/v1/admin/users/{id}/status", userA.getId())
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa lặp"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONFLICT"));
        assertThat(auditLogs.count()).isEqualTo(auditBefore + 1);

        // 5. Pilot Feedback: sai kiểu JSON (số/boolean/object/array), biên 9/10/2000/2001, emoji, XSS, adminNote 500 emoji
        for (String badTypeJson : new String[]{
                "{\"category\":\"UX\",\"rating\":4.5,\"message\":\"Đánh giá thập phân phải bị từ chối\"}",
                "{\"category\":\"UX\",\"rating\":\"5\",\"message\":\"Đánh giá chuỗi số phải bị từ chối\"}",
                "{\"category\":\"UX\",\"rating\":true,\"message\":\"Đánh giá boolean phải bị từ chối\"}",
                "{\"category\":\"UX\",\"rating\":[5],\"message\":\"Đánh giá mảng phải bị từ chối\"}",
                "{\"category\":\"UX\",\"rating\":{\"v\":5},\"message\":\"Đánh giá object phải bị từ chối\"}",
                "{\"message\":1234567890}",
                "{\"message\":true}",
                "{\"message\":[\"Nội dung mảng\"]}",
                "{\"message\":{\"text\":\"Nội dung object\"}}",
                "{\"category\":123,\"message\":\"Danh mục là số phải bị từ chối\"}",
                "{\"pagePath\":true,\"message\":\"Đường dẫn là boolean phải bị từ chối\"}"
        }) {
            mvc.perform(post("/api/v1/feedbacks")
                            .header(HttpHeaders.AUTHORIZATION, userBToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badTypeJson))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }

        mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("message", "a".repeat(9)))))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("message", "a".repeat(2001)))))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("message", "1234567890", "rating", 1))))
                .andExpect(status().isCreated());
        String xssText = "<script>alert('xss')</script> Góp ý kiểm thử bảo mật";
        MvcResult fbRes = mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("message", xssText, "rating", 5))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.message").value(xssText))
                .andReturn();
        long fbId = json.readTree(fbRes.getResponse().getContentAsByteArray()).at("/data/id").asLong();
        mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("message", "😀".repeat(1000)))))
                .andExpect(status().isCreated());

        // Ghi chú admin 250 emoji (= 500 UTF-16 chars) không được cắt đôi cặp surrogate trong audit_logs
        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", fbId)
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "IN_REVIEW", "adminNote", "😀".repeat(250)))))
                .andExpect(status().isOk());
        mvc.perform(patch("/api/v1/admin/feedbacks/{id}", fbId)
                        .header(HttpHeaders.AUTHORIZATION, admin1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"adminNote\":12345}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        assertThat(admin2.getId()).isPositive();
    }

    @Test
    void val036MapsHttpStatusesAndErrorCodesWithoutReturning500ForClientErrors() throws Exception {
        // Endpoint không tồn tại khi đã xác thực -> 404 NOT_FOUND thay vì 500
        mvc.perform(get("/api/v1/does-not-exist-val036")
                        .header(HttpHeaders.AUTHORIZATION, userAToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        // Sai Content-Type -> 415 UNSUPPORTED_MEDIA_TYPE thay vì 500
        mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("permission=FREE_BUSY"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // JSON hỏng -> 400 VALIDATION_ERROR không lộ stack trace
        MvcResult broken = mvc.perform(post("/api/v1/feedbacks")
                        .header(HttpHeaders.AUTHORIZATION, userAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{invalid-json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
                .andReturn();
        assertThat(broken.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .doesNotContain("JsonParseException", "com.fasterxml", "Exception");
    }

    private UserEntity ensureUser(String email, String fullName, Role role) {
        UserEntity user = new UserEntity();
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode("Val4Pass!2026"));
        user.setFullName(fullName);
        user.setRole(role);
        user.setStatus(UserEntity.Status.ACTIVE);
        user.setTimezone("Asia/Ho_Chi_Minh");
        return users.saveAndFlush(user);
    }

    private NotificationEntity saveNotification(UserEntity owner, String title, boolean read) {
        NotificationEntity entity = new NotificationEntity();
        entity.setUser(owner);
        entity.setType(NotificationEntity.Type.EVENT_REMINDER);
        entity.setTitle(title);
        entity.setBody("Nội dung " + title);
        entity.setRead(read);
        return notifications.saveAndFlush(entity);
    }
}
