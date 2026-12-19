package com.groupsync.integration.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
