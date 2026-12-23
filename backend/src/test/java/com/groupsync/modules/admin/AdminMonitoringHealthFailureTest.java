package com.groupsync.modules.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import org.mockito.ArgumentMatchers;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.config.AppProperties;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.integration.ai.GeminiAiClient;
import com.groupsync.integration.email.SmtpEmailSender;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.admin.repository.PilotFeedbackRepository;
import com.groupsync.modules.user.repository.UserRepository;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mail.javamail.JavaMailSender;

class AdminMonitoringHealthFailureTest {

    @Test
    void databaseRedisAndReminderFailuresReportDownWithoutLeakingSecrets() throws Exception {
        DataSource brokenDb = mock(DataSource.class);
        when(brokenDb.getConnection()).thenThrow(new SQLException(
                "Access denied for user 'root' on jdbc:mysql://10.99.0.5:3306/groupsync?password=super-secret-db-pass"));

        StringRedisTemplate brokenRedis = mock(StringRedisTemplate.class);
        when(brokenRedis.execute(ArgumentMatchers.<RedisCallback<String>>any())).thenThrow(new RedisConnectionFailureException(
                "Unable to connect to redis://:super-secret-redis-pass@10.99.0.6:6379"));
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> brokenOps = mock(ValueOperations.class);
        when(brokenRedis.opsForValue()).thenReturn(brokenOps);
        when(brokenOps.multiGet(any())).thenThrow(new RedisConnectionFailureException(
                "redis://:super-secret-redis-pass@10.99.0.6:6379"));

        HealthEndpoint healthEndpoint = mock(HealthEndpoint.class);
        when(healthEndpoint.healthForPath("reminders")).thenReturn(Health.down().build());

        var redisBeans = new StaticListableBeanFactory();
        redisBeans.addBean("redis", brokenRedis);
        ObjectProvider<StringRedisTemplate> redisProvider = redisBeans.getBeanProvider(StringRedisTemplate.class);

        var healthBeans = new StaticListableBeanFactory();
        healthBeans.addBean("health", healthEndpoint);
        ObjectProvider<HealthEndpoint> healthProvider = healthBeans.getBeanProvider(HealthEndpoint.class);

        AppProperties props = new AppProperties(
                new AppProperties.Cors(List.of("http://localhost:5173")),
                new AppProperties.Security(new AppProperties.Security.Jwt("secret", 900_000, 604_800_000)),
                new AppProperties.Ai("gemini")
        );
        GeminiAiClient geminiBlocked = new GeminiAiClient(
                props,
                new ObjectMapper(),
                "fake-test-key-never-called",
                URI.create("http://127.0.0.1:9"),
                "gemini-3.1-flash-lite",
                1000,
                false
        );

        MailProperties blockedMailProps = new MailProperties();
        blockedMailProps.setHost("smtp.unapproved.example");
        blockedMailProps.setPort(587);
        blockedMailProps.setUsername("secret-mail-user@example.com");
        blockedMailProps.setPassword("super-secret-mail-pass");
        SmtpEmailSender blockedSmtp = new SmtpEmailSender(
                mock(JavaMailSender.class),
                blockedMailProps,
                "no-reply@groupsync.test",
                false,
                ""
        );

        AiQuota quota = new AiQuota(redisProvider, 5, 40, 5);
        AdminMonitoringService service = new AdminMonitoringService(
                mock(AiUsageLogRepository.class),
                mock(PilotFeedbackRepository.class),
                mock(AuditLogRepository.class),
                mock(UserRepository.class),
                quota,
                geminiBlocked,
                blockedSmtp,
                brokenDb,
                redisProvider,
                healthProvider,
                props,
                "osm",
                false
        );

        List<AdminMonitoringService.AdminServiceHealth> items = service.getSystemHealth();
        Map<String, AdminMonitoringService.AdminServiceHealth> byCode = items.stream()
                .collect(java.util.stream.Collectors.toMap(
                        AdminMonitoringService.AdminServiceHealth::code,
                        item -> item
                ));

        assertThat(byCode.get("backend").status()).isEqualTo("UP");
        assertThat(byCode.get("database").status()).isEqualTo("DOWN");
        assertThat(byCode.get("redis").status()).isEqualTo("DOWN");
        assertThat(byCode.get("reminders").status()).isEqualTo("DOWN");
        assertThat(byCode.get("ai_gateway").status()).isEqualTo("DEGRADED");
        assertThat(byCode.get("places_provider").status()).isEqualTo("DEGRADED");
        assertThat(byCode.get("email_smtp").status()).isEqualTo("DEGRADED");
        assertThat(byCode.get("weather_provider").status()).isEqualTo("DEGRADED");

        // Tuyệt đối không rò rỉ chuỗi nhạy cảm, JDBC URL, địa chỉ IP nội bộ hay mật khẩu trong detail.
        String serialized = new ObjectMapper().findAndRegisterModules().writeValueAsString(items);
        assertThat(serialized).doesNotContain("super-secret-db-pass");
        assertThat(serialized).doesNotContain("super-secret-redis-pass");
        assertThat(serialized).doesNotContain("super-secret-mail-pass");
        assertThat(serialized).doesNotContain("secret-mail-user");
        assertThat(serialized).doesNotContain("10.99.0.5");
        assertThat(serialized).doesNotContain("10.99.0.6");
        assertThat(serialized).doesNotContain("jdbc:mysql");
        assertThat(serialized).doesNotContain("fake-test-key-never-called");
        assertThat(serialized).doesNotContain("smtp.unapproved.example");
    }

    @Test
    void healthCheckNeverSendsHttpRequestEvenWhenGeminiEnabledAndReady() throws Exception {
        AtomicInteger externalRequests = new AtomicInteger();
        HttpServer localServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        localServer.createContext("/", exchange -> {
            externalRequests.incrementAndGet();
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        localServer.start();
        try {
            int port = localServer.getAddress().getPort();
            StringRedisTemplate healthyRedis = mock(StringRedisTemplate.class);
            when(healthyRedis.execute(ArgumentMatchers.<RedisCallback<String>>any())).thenReturn("PONG");
            @SuppressWarnings("unchecked")
            ValueOperations<String, String> ops = mock(ValueOperations.class);
            when(healthyRedis.opsForValue()).thenReturn(ops);
            when(ops.multiGet(any())).thenReturn(List.of("3", "1"));
            when(healthyRedis.hasKey("groupsync:{ai-quota}:disabled")).thenReturn(false);

            var redisBeans = new StaticListableBeanFactory();
            redisBeans.addBean("redis", healthyRedis);
            ObjectProvider<StringRedisTemplate> redisProvider = redisBeans.getBeanProvider(StringRedisTemplate.class);

            HealthEndpoint healthyEndpoint = mock(HealthEndpoint.class);
            when(healthyEndpoint.healthForPath("reminders")).thenReturn(Health.up().build());
            var healthBeans = new StaticListableBeanFactory();
            healthBeans.addBean("health", healthyEndpoint);
            ObjectProvider<HealthEndpoint> healthProvider = healthBeans.getBeanProvider(HealthEndpoint.class);

            DataSource healthyDb = mock(DataSource.class);
            java.sql.Connection conn = mock(java.sql.Connection.class);
            when(healthyDb.getConnection()).thenReturn(conn);
            when(conn.isValid(2)).thenReturn(true);

            AppProperties props = new AppProperties(
                    new AppProperties.Cors(List.of("http://localhost:5173")),
                    new AppProperties.Security(new AppProperties.Security.Jwt("secret", 900_000, 604_800_000)),
                    new AppProperties.Ai("gemini")
            );
            GeminiAiClient geminiReady = new GeminiAiClient(
                    props,
                    new ObjectMapper(),
                    "valid-dummy-key-for-zero-call-test",
                    URI.create("http://127.0.0.1:" + port),
                    "gemini-3.1-flash-lite",
                    1000,
                    true
            );
            MailProperties localMail = new MailProperties();
            localMail.setHost("localhost");
            localMail.setPort(1025);
            SmtpEmailSender localSmtp = new SmtpEmailSender(
                    mock(JavaMailSender.class),
                    localMail,
                    "no-reply@groupsync.test",
                    false,
                    ""
            );

            AdminMonitoringService service = new AdminMonitoringService(
                    mock(AiUsageLogRepository.class),
                    mock(PilotFeedbackRepository.class),
                    mock(AuditLogRepository.class),
                    mock(UserRepository.class),
                    new AiQuota(redisProvider, 5, 40, 5),
                    geminiReady,
                    localSmtp,
                    healthyDb,
                    redisProvider,
                    healthProvider,
                    props,
                    "catalog",
                    false
            );

            List<AdminMonitoringService.AdminServiceHealth> items = service.getSystemHealth();
            Map<String, AdminMonitoringService.AdminServiceHealth> byCode = items.stream()
                    .collect(java.util.stream.Collectors.toMap(
                            AdminMonitoringService.AdminServiceHealth::code,
                            item -> item
                    ));

            assertThat(byCode.get("ai_gateway").status()).isEqualTo("UP");
            assertThat(byCode.get("ai_gateway").liveProbe()).isFalse();
            assertThat(byCode.get("reminders").status()).isEqualTo("UP");
            assertThat(byCode.get("reminders").liveProbe()).isTrue();
            assertThat(externalRequests.get()).as("Health check tuyệt đối không được gửi HTTP tới Gemini").isZero();
        } finally {
            localServer.stop(0);
        }
    }
}
