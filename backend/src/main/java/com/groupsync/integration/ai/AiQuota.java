package com.groupsync.integration.ai;

import static com.groupsync.integration.ai.AiFailure.Reason.AI_QUOTA_EXCEEDED;
import static com.groupsync.integration.ai.AiFailure.Reason.AI_UNAVAILABLE;

import java.time.Instant;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

@Component
public class AiQuota {
    private static final String KEY = "groupsync:{ai-quota}:";
    // Kiểm tra cả ba giới hạn trước khi giữ lượt gọi để yêu cầu đồng thời dùng chung hạn mức.
    private static final DefaultRedisScript<Long> RESERVE = new DefaultRedisScript<>("""
            for i, key in ipairs(KEYS) do
              if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[i]) then return 0 end
            end
            for i, key in ipairs(KEYS) do
              if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[i + #KEYS]) end
            end
            return 1
            """, Long.class);

    private final ObjectProvider<StringRedisTemplate> redis;
    private final String userDaily;
    private final String appDaily;
    private final String appPerMinute;

    public AiQuota(ObjectProvider<StringRedisTemplate> redis,
                   @Value("${app.ai.user-daily-limit}") int userDaily,
                   @Value("${app.ai.daily-limit}") int appDaily,
                   @Value("${app.ai.minute-limit}") int appPerMinute) {
        this.redis = redis;
        this.userDaily = Integer.toString(userDaily);
        this.appDaily = Integer.toString(appDaily);
        this.appPerMinute = Integer.toString(appPerMinute);
    }

    public void reserve(Long userId) {
        long epoch = Instant.now().getEpochSecond();
        long day = epoch / 86_400;
        long minute = epoch / 60;
        StringRedisTemplate template = redis.getIfAvailable();
        if (template == null) throw new AiFailure(AI_UNAVAILABLE);
        Long result;
        try {
            result = template.execute(RESERVE, List.of(KEY + "user:" + day + ":" + userId,
                    KEY + "day:" + day, KEY + "minute:" + minute),
                    userDaily, appDaily, appPerMinute, "172800", "172800", "120");
        } catch (DataAccessException ex) {
            throw new AiFailure(AI_UNAVAILABLE);
        }
        if (result == null) throw new AiFailure(AI_UNAVAILABLE);
        if (result == 0) throw new AiFailure(AI_QUOTA_EXCEEDED);
    }
}
