package com.groupsync.modules.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.modules.user.repository.UserRepository;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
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
import org.springframework.security.crypto.password.PasswordEncoder;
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
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class AuthPasswordConcurrencyMySqlTest {

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4")
            .withDatabaseName("groupsync_auth_concurrency")
            .withUsername("groupsync_test")
            .withPassword("groupsync_test");

    @DynamicPropertySource
    static void datasourceProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> MYSQL.getJdbcUrl()
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&allowPublicKeyRetrieval=true&useSSL=false");
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "com.mysql.cj.jdbc.Driver");
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private UserRepository users;
    @Autowired private PasswordEncoder passwordEncoder;
    @MockitoBean private AuthRateLimits rateLimits;

    @Test
    void concurrentChangePasswordRequestsSerializeWithoutDeadlockOrConflictingSuccess() throws Exception {
        String email = "pw-race-" + UUID.randomUUID() + "@example.test";
        String current = "Init-" + UUID.randomUUID();

        MvcResult reg = mvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "email", email,
                                "password", current,
                                "fullName", "Kiểm thử đổi mật khẩu đồng thời"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        String bearer = "Bearer " + json.readTree(reg.getResponse().getContentAsByteArray()).at("/data/accessToken").asText();

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            // Chạy 3 vòng đổi mật khẩu cạnh tranh liên tiếp trên MySQL 8.4 thật để xác nhận khóa FOR UPDATE ổn định.
            for (int round = 1; round <= 3; round++) {
                String candidateA = "Round" + round + "-A-" + UUID.randomUUID();
                String candidateB = "Round" + round + "-B-" + UUID.randomUUID();
                String expectedCurrent = current;

                CountDownLatch ready = new CountDownLatch(2);
                CountDownLatch go = new CountDownLatch(1);

                Callable<Integer> taskA = () -> {
                    ready.countDown();
                    go.await();
                    return mvc.perform(put("/api/v1/users/me/password")
                                    .header(HttpHeaders.AUTHORIZATION, bearer)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of(
                                            "currentPassword", expectedCurrent,
                                            "newPassword", candidateA
                                    ))))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                };

                Callable<Integer> taskB = () -> {
                    ready.countDown();
                    go.await();
                    return mvc.perform(put("/api/v1/users/me/password")
                                    .header(HttpHeaders.AUTHORIZATION, bearer)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of(
                                            "currentPassword", expectedCurrent,
                                            "newPassword", candidateB
                                    ))))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                };

                Future<Integer> futureA = pool.submit(taskA);
                Future<Integer> futureB = pool.submit(taskB);
                ready.await();
                go.countDown();

                int statusA = futureA.get();
                int statusB = futureB.get();

                // Đúng 1 request thành công (200) và đúng 1 request bị từ chối (400), tuyệt đối không có 500 hoặc cùng thắng.
                assertThat(List.of(statusA, statusB)).containsExactlyInAnyOrder(200, 400);

                String winner = statusA == 200 ? candidateA : candidateB;
                String loser = statusA == 200 ? candidateB : candidateA;

                String persistedHash = users.findByEmail(email).orElseThrow().getPasswordHash();
                assertThat(passwordEncoder.matches(winner, persistedHash)).isTrue();
                assertThat(passwordEncoder.matches(loser, persistedHash)).isFalse();
                assertThat(passwordEncoder.matches(expectedCurrent, persistedHash)).isFalse();

                // Xác minh qua API đăng nhập thật: chỉ mật khẩu thắng mới đăng nhập được.
                mvc.perform(post("/api/v1/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(Map.of("email", email, "password", loser))))
                        .andExpect(status().isUnauthorized());
                mvc.perform(post("/api/v1/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(Map.of("email", email, "password", winner))))
                        .andExpect(status().isOk());

                current = winner;
            }
        } finally {
            pool.shutdownNow();
        }
    }
}
