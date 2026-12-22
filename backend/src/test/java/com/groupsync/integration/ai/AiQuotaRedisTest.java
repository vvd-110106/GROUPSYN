package com.groupsync.integration.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.ArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class AiQuotaRedisTest {
    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4").withExposedPorts(6379);

    @Test
    void concurrentCallsCannotOverrunEitherTheUserLimitOrTheSharedBudget() throws Exception {
        var redis = new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379));
        var connection = new LettuceConnectionFactory(redis);
        connection.afterPropertiesSet();
        try {
            var beans = new StaticListableBeanFactory();
            beans.addBean("redis", new StringRedisTemplate(connection));
            var quota = new AiQuota(beans.getBeanProvider(StringRedisTemplate.class), 2, 3, 10);
            assertThat(acceptedConcurrently(quota, 1L)).isEqualTo(2);
            assertThat(acceptedConcurrently(quota, 2L)).isEqualTo(1);
            assertThatThrownBy(() -> quota.reserve(3L)).isInstanceOfSatisfying(AiFailure.class,
                    failure -> assertThat(failure.reason()).isEqualTo(AiFailure.Reason.AI_QUOTA_EXCEEDED));
        } finally {
            connection.destroy();
        }
    }

    @Test
    void emergencyStopBlocksEveryUserWithoutSpendingQuota() {
        var config = new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379));
        config.setDatabase(1);
        var connection = new LettuceConnectionFactory(config);
        connection.afterPropertiesSet();
        try {
            var template = new StringRedisTemplate(connection);
            var beans = new StaticListableBeanFactory();
            beans.addBean("redis", template);
            var quota = new AiQuota(beans.getBeanProvider(StringRedisTemplate.class), 1, 2, 2);
            String stop = "groupsync:{ai-quota}:disabled";
            template.opsForValue().set(stop, "1");
            for (long id : new long[]{1L, 2L}) {
                assertThatThrownBy(() -> quota.reserve(id)).isInstanceOfSatisfying(AiFailure.class,
                        ex -> {
                            assertThat(ex.reason()).isEqualTo(AiFailure.Reason.AI_UNAVAILABLE);
                            assertThat(ex.logCode()).isEqualTo("AI_DISABLED");
                        });
            }
            template.delete(stop);
            quota.reserve(1L);
            quota.reserve(2L);
        } finally {
            connection.destroy();
        }
    }

    @Test
    void minuteAndUtcDayRollOverIndependentlyAndRejectedRequestsAreNotCounted() {
        var config = new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379));
        config.setDatabase(2);
        var connection = new LettuceConnectionFactory(config);
        connection.afterPropertiesSet();
        try {
            var beans = new StaticListableBeanFactory();
            var redis = new StringRedisTemplate(connection);
            beans.addBean("redis", redis);
            var quota = new AiQuota(beans.getBeanProvider(StringRedisTemplate.class), 1, 2, 1);
            Instant start = Instant.parse("2026-12-19T23:57:59Z");
            quota.reserve(1L, start);
            assertThatThrownBy(() -> quota.reserve(2L, start)).isInstanceOfSatisfying(AiFailure.class,
                    ex -> assertThat(ex.reason()).isEqualTo(AiFailure.Reason.AI_QUOTA_EXCEEDED));
            assertThatThrownBy(() -> quota.reserve(1L, start.plusSeconds(1))).isInstanceOf(AiFailure.class);
            quota.reserve(2L, start.plusSeconds(1));
            assertThatThrownBy(() -> quota.reserve(3L, start.plusSeconds(120))).isInstanceOf(AiFailure.class);
            quota.reserve(1L, start.plusSeconds(121));
            String shared = "groupsync:{ai-quota}:day:" + start.getEpochSecond() / 86400;
            assertThat(redis.opsForValue().get(shared)).isEqualTo("2");
            assertThat(redis.getExpire(shared)).isPositive();
            redis.opsForValue().set(shared, "broken");
            assertThatThrownBy(() -> quota.reserve(3L, start)).isInstanceOfSatisfying(AiFailure.class,
                    ex -> assertThat(ex.logCode()).isEqualTo("AI_QUOTA_UNAVAILABLE"));
        } finally {
            connection.destroy();
        }
    }

    @Test
    void missingRedisFailsClosed() {
        var beans = new StaticListableBeanFactory();
        var quota = new AiQuota(beans.getBeanProvider(StringRedisTemplate.class), 5, 40, 5);
        assertThatThrownBy(() -> quota.reserve(7L)).isInstanceOfSatisfying(AiFailure.class,
                ex -> assertThat(ex.logCode()).isEqualTo("AI_QUOTA_UNAVAILABLE"));
    }

    private static int acceptedConcurrently(AiQuota quota, long userId) throws Exception {
        try (var pool = Executors.newFixedThreadPool(8)) {
            var tasks = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 12; i++) {
                tasks.add(pool.submit(() -> {
                    try {
                        quota.reserve(userId);
                        return true;
                    } catch (AiFailure failure) {
                        assertThat(failure.reason()).isEqualTo(AiFailure.Reason.AI_QUOTA_EXCEEDED);
                        return false;
                    }
                }));
            }
            int accepted = 0;
            for (var task : tasks) {
                if (task.get()) accepted++;
            }
            return accepted;
        }
    }
}
