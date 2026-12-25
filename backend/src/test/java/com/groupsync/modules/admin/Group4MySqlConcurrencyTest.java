package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.auth.AuthRateLimits;
import com.groupsync.modules.notification.NotificationRepository;
import com.groupsync.modules.notification.entity.NotificationEntity;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {
        "app.admin.email=admin.g4.mysql@groupsync.test",
        "app.admin.password=SeedAdmin!G4MySQL2026",
        "app.admin.full-name=Quản trị viên Nhóm 4 MySQL"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class Group4MySqlConcurrencyTest {

    private static final String ADMIN_EMAIL = "admin.g4.mysql@groupsync.test";
    private static final String ADMIN_PASSWORD = "SeedAdmin!G4MySQL2026";
    private static final String USER_PASSWORD = "UserPass!G4MySQL2026";

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4")
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci", "--default-time-zone=+00:00");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> MYSQL.getJdbcUrl() + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC");
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.datasource.driver-class-name", MYSQL::getDriverClassName);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.flyway.enabled", () -> true);
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private UserRepository users;
    @Autowired private NotificationRepository notifications;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private AuthRateLimits rateLimits;

    @Test
    void handlesConcurrentShareRevokeNotificationReadAndAdminStatusTransitionsCleanlyOnMysql() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        MvcResult ownerReg = register("g4-owner-" + tag + "@example.test", "Chủ sở hữu G4");
        String ownerToken = "Bearer " + accessToken(ownerReg);
        Long ownerId = userId(ownerReg);
        UserEntity ownerEntity = users.findById(ownerId).orElseThrow();
        String adminToken = "Bearer " + accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));

        // 1. VAL-018: Thu hồi và truy cập đồng thời trên Calendar Share
        MvcResult createdShare = mvc.perform(post("/api/v1/shares")
                        .header(HttpHeaders.AUTHORIZATION, ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "permission", "FREE_BUSY",
                                "expiresAt", Instant.now().plus(1, ChronoUnit.DAYS).toString()
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode shareNode = json.readTree(createdShare.getResponse().getContentAsByteArray()).path("data");
        long shareId = shareNode.path("id").asLong();
        String shareUrl = shareNode.path("shareUrl").asText();
        String shareToken = shareUrl.substring(shareUrl.lastIndexOf('/') + 1);

        ExecutorService pool = Executors.newFixedThreadPool(4);
        try {
            CountDownLatch shareReady = new CountDownLatch(2);
            CountDownLatch shareStart = new CountDownLatch(1);
            Future<Integer> revokeFuture = pool.submit(() -> {
                shareReady.countDown();
                shareStart.await();
                return mvc.perform(delete("/api/v1/shares/{id}", shareId)
                                .header(HttpHeaders.AUTHORIZATION, ownerToken))
                        .andReturn().getResponse().getStatus();
            });
            Future<Integer> readFuture = pool.submit(() -> {
                shareReady.countDown();
                shareStart.await();
                return mvc.perform(get("/api/v1/public/shares/{token}", shareToken))
                        .andReturn().getResponse().getStatus();
            });
            shareReady.await();
            shareStart.countDown();
            assertThat(revokeFuture.get()).isEqualTo(200);
            assertThat(readFuture.get()).isIn(200, 410);
            // Sau khi thu hồi xong, cả JSON và ICS đều phải trả 410 SHARE_REVOKED
            mvc.perform(get("/api/v1/public/shares/{token}", shareToken))
                    .andExpect(status().isGone())
                    .andExpect(jsonPath("$.error.code").value("SHARE_REVOKED"));
            mvc.perform(get("/api/v1/public/shares/{token}/ics", shareToken))
                    .andExpect(status().isGone())
                    .andExpect(jsonPath("$.error.code").value("SHARE_REVOKED"));

            // 2. VAL-027: Hai request đánh dấu đã đọc đồng thời cùng một thông báo
            NotificationEntity notif1 = saveNotification(ownerEntity, "Nhắc lịch đồng thời 1");
            NotificationEntity notif2 = saveNotification(ownerEntity, "Nhắc lịch đồng thời 2");
            CountDownLatch notifReady = new CountDownLatch(2);
            CountDownLatch notifStart = new CountDownLatch(1);
            Future<Integer> readA = pool.submit(() -> {
                notifReady.countDown();
                notifStart.await();
                return mvc.perform(patch("/api/v1/notifications/{id}/read", notif1.getId())
                                .header(HttpHeaders.AUTHORIZATION, ownerToken))
                        .andReturn().getResponse().getStatus();
            });
            Future<Integer> readB = pool.submit(() -> {
                notifReady.countDown();
                notifStart.await();
                return mvc.perform(patch("/api/v1/notifications/{id}/read", notif1.getId())
                                .header(HttpHeaders.AUTHORIZATION, ownerToken))
                        .andReturn().getResponse().getStatus();
            });
            notifReady.await();
            notifStart.countDown();
            assertThat(List.of(readA.get(), readB.get())).containsExactly(200, 200);
            // unreadCount chỉ giảm đúng 1 (từ 2 -> 1), không bao giờ âm
            mvc.perform(get("/api/v1/notifications").header(HttpHeaders.AUTHORIZATION, ownerToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.unreadCount").value(1));

            // 3. VAL-027: Thông báo mới đến sau read-all không bị mất trạng thái chưa đọc
            mvc.perform(patch("/api/v1/notifications/read-all").header(HttpHeaders.AUTHORIZATION, ownerToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.updated").value(1));
            saveNotification(ownerEntity, "Thông báo mới sau read-all");
            mvc.perform(get("/api/v1/notifications").header(HttpHeaders.AUTHORIZATION, ownerToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.unreadCount").value(1));
            assertThat(notif2.getId()).isPositive();

            // 4. VAL-028: Lặp 5 vòng kiểm tra deadlock InnoDB cho khóa trùng, mở khóa trùng và khóa/mở đối nghịch trên USER
            for (int round = 1; round <= 5; round++) {
                MvcResult victimReg = register("g4-victim-" + tag + "-" + round + "@example.test", "Tài khoản thử khóa " + round);
                Long victimId = userId(victimReg);

                // 4a. Hai admin cùng khóa 1 USER -> {200, 409}, chỉ 1 Audit Log USER_LOCKED
                CountDownLatch lockReady = new CountDownLatch(2);
                CountDownLatch lockStart = new CountDownLatch(1);
                Future<Integer> lock1 = pool.submit(() -> {
                    lockReady.countDown();
                    lockStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa luồng 1"))))
                            .andReturn().getResponse().getStatus();
                });
                Future<Integer> lock2 = pool.submit(() -> {
                    lockReady.countDown();
                    lockStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa luồng 2"))))
                            .andReturn().getResponse().getStatus();
                });
                lockReady.await();
                lockStart.countDown();
                assertThat(List.of(lock1.get(), lock2.get())).containsExactlyInAnyOrder(200, 409);
                Long lockAuditCount = jdbc.queryForObject(
                        "select count(*) from audit_logs where target_type = 'USER' and target_id = ? and action = 'USER_LOCKED'",
                        Long.class,
                        victimId
                );
                assertThat(lockAuditCount).isEqualTo(1L);

                // 4b. Hai admin cùng mở khóa 1 USER đang LOCKED -> {200, 409}, chỉ 1 Audit Log USER_UNLOCKED
                CountDownLatch unlockReady = new CountDownLatch(2);
                CountDownLatch unlockStart = new CountDownLatch(1);
                Future<Integer> unlock1 = pool.submit(() -> {
                    unlockReady.countDown();
                    unlockStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở khóa luồng 1"))))
                            .andReturn().getResponse().getStatus();
                });
                Future<Integer> unlock2 = pool.submit(() -> {
                    unlockReady.countDown();
                    unlockStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở khóa luồng 2"))))
                            .andReturn().getResponse().getStatus();
                });
                unlockReady.await();
                unlockStart.countDown();
                assertThat(List.of(unlock1.get(), unlock2.get())).containsExactlyInAnyOrder(200, 409);
                Long unlockAuditCount = jdbc.queryForObject(
                        "select count(*) from audit_logs where target_type = 'USER' and target_id = ? and action = 'USER_UNLOCKED'",
                        Long.class,
                        victimId
                );
                assertThat(unlockAuditCount).isEqualTo(1L);

                // 4c. Khóa lại rồi thử hai thao tác đối nghịch đồng thời (ACTIVE vs LOCKED)
                mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                .header(HttpHeaders.AUTHORIZATION, adminToken)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Chuẩn bị đối nghịch"))))
                        .andExpect(status().isOk());
                CountDownLatch oppReady = new CountDownLatch(2);
                CountDownLatch oppStart = new CountDownLatch(1);
                Future<Integer> oppUnlock = pool.submit(() -> {
                    oppReady.countDown();
                    oppStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Mở khóa đối nghịch"))))
                            .andReturn().getResponse().getStatus();
                });
                Future<Integer> oppLock = pool.submit(() -> {
                    oppReady.countDown();
                    oppStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", victimId)
                                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Khóa lại đối nghịch"))))
                            .andReturn().getResponse().getStatus();
                });
                oppReady.await();
                oppStart.countDown();
                assertThat(oppUnlock.get()).isEqualTo(200);
                assertThat(oppLock.get()).isIn(200, 409);
                UserEntity finalVictim = users.findById(victimId).orElseThrow();
                if (finalVictim.getStatus() == UserEntity.Status.ACTIVE) {
                    assertThat(finalVictim.getLockReason()).isNull();
                    assertThat(finalVictim.getLockedAt()).isNull();
                } else {
                    assertThat(finalVictim.getLockReason()).isNotBlank();
                    assertThat(finalVictim.getLockedAt()).isNotNull();
                }
            }

            // 5. VAL-028: Hai ADMIN đồng thời khóa nhau (chỉ có 2 ADMIN ACTIVE) -> luôn bảo toàn tối thiểu 1 ADMIN ACTIVE, 0 deadlock
            UserEntity seedAdmin = users.findByEmail(ADMIN_EMAIL).orElseThrow();
            String currentAdminToken = adminToken;
            for (int round = 1; round <= 3; round++) {
                MvcResult peerAdminReg = register("g4-admin-peer-" + tag + "-" + round + "@example.test", "Quản trị viên " + round);
                Long peerAdminId = userId(peerAdminReg);
                jdbc.update("update users set role = 'ADMIN' where id = ?", peerAdminId);
                String peerAdminToken = "Bearer " + accessToken(login("g4-admin-peer-" + tag + "-" + round + "@example.test", USER_PASSWORD));
                String seedTokenForRound = currentAdminToken;

                CountDownLatch mutualReady = new CountDownLatch(2);
                CountDownLatch mutualStart = new CountDownLatch(1);
                Future<Integer> seedLocksPeer = pool.submit(() -> {
                    mutualReady.countDown();
                    mutualStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", peerAdminId)
                                    .header(HttpHeaders.AUTHORIZATION, seedTokenForRound)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Seed khóa peer"))))
                            .andReturn().getResponse().getStatus();
                });
                Future<Integer> peerLocksSeed = pool.submit(() -> {
                    mutualReady.countDown();
                    mutualStart.await();
                    return mvc.perform(patch("/api/v1/admin/users/{id}/status", seedAdmin.getId())
                                    .header(HttpHeaders.AUTHORIZATION, peerAdminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Peer khóa seed"))))
                            .andReturn().getResponse().getStatus();
                });
                mutualReady.await();
                mutualStart.countDown();
                List<Integer> mutualStatuses = List.of(seedLocksPeer.get(), peerLocksSeed.get());
                assertThat(mutualStatuses).containsExactlyInAnyOrder(200, 403);
                long remainingActiveAdmins = users.findAll().stream()
                        .filter(u -> u.getRole() == Role.ADMIN && u.getStatus() == UserEntity.Status.ACTIVE)
                        .count();
                assertThat(remainingActiveAdmins).isEqualTo(1L);

                // Khôi phục lại đúng 1 ADMIN ACTIVE là seedAdmin cho vòng kế tiếp
                if (users.findById(seedAdmin.getId()).orElseThrow().getStatus() == UserEntity.Status.LOCKED) {
                    mvc.perform(patch("/api/v1/admin/users/{id}/status", seedAdmin.getId())
                                    .header(HttpHeaders.AUTHORIZATION, peerAdminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "ACTIVE", "reason", "Khôi phục seed admin"))))
                            .andExpect(status().isOk());
                    currentAdminToken = "Bearer " + accessToken(login(ADMIN_EMAIL, ADMIN_PASSWORD));
                    mvc.perform(patch("/api/v1/admin/users/{id}/status", peerAdminId)
                                    .header(HttpHeaders.AUTHORIZATION, currentAdminToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("status", "LOCKED", "reason", "Đóng peer admin"))))
                            .andExpect(status().isOk());
                }
            }

            // 6. VAL-028: Kiểm chứng utf8mb4 trên MySQL 8.4 khi lưu adminNote 250 emoji (= 500 UTF-16 chars) cắt audit log không vỡ surrogate
            MvcResult fbCreated = mvc.perform(post("/api/v1/feedbacks")
                            .header(HttpHeaders.AUTHORIZATION, ownerToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("message", "Góp ý kiểm thử emoji utf8mb4 trên MySQL 8.4 😀"))))
                    .andExpect(status().isCreated())
                    .andReturn();
            long fbId = json.readTree(fbCreated.getResponse().getContentAsByteArray()).at("/data/id").asLong();
            mvc.perform(patch("/api/v1/admin/feedbacks/{id}", fbId)
                            .header(HttpHeaders.AUTHORIZATION, currentAdminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("status", "RESOLVED", "adminNote", "😀".repeat(250)))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.adminNote").value("😀".repeat(250)));
            String storedReason = jdbc.queryForObject(
                    "select reason from audit_logs where target_type = 'PILOT_FEEDBACK' and target_id = ? order by id desc limit 1",
                    String.class,
                    fbId
            );
            assertThat(storedReason).isNotBlank();
            assertThat(storedReason.length()).isLessThanOrEqualTo(500);
        } finally {
            pool.shutdownNow();
        }
    }

    private NotificationEntity saveNotification(UserEntity owner, String title) {
        NotificationEntity entity = new NotificationEntity();
        entity.setUser(owner);
        entity.setType(NotificationEntity.Type.EVENT_REMINDER);
        entity.setTitle(title);
        entity.setBody("Nội dung " + title);
        entity.setRead(false);
        return notifications.saveAndFlush(entity);
    }

    private MvcResult register(String email, String fullName) throws Exception {
        return mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", USER_PASSWORD,
                                "fullName", fullName
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
    }

    private MvcResult login(String email, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
    }

    private String accessToken(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/accessToken").asText();
    }

    private Long userId(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray()).at("/data/user/id").asLong();
    }
}
