package com.groupsync.integration.ai;

import static com.groupsync.integration.ai.AiFailure.Reason.AI_QUOTA_EXCEEDED;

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
    // Khóa khẩn cấp và ba bộ đếm phải được kiểm tra trong cùng một thao tác Redis.
    private static final DefaultRedisScript<Long> RESERVE = new DefaultRedisScript<>("""
            if redis.call('EXISTS', KEYS[4]) == 1 then return -1 end
            for i = 1, 3 do
              local count = redis.call('GET', KEYS[i]) or '0'
              if not string.match(count, '^%d+$') then return -2 end
              if tonumber(count) >= tonumber(ARGV[i]) then return 0 end
            end
            for i = 1, 3 do
              if redis.call('INCR', KEYS[i]) == 1 then redis.call('EXPIRE', KEYS[i], ARGV[i + 3]) end
            end
            return 1
            """, Long.class);

    private final ObjectProvider<StringRedisTemplate> redis;
    private final int userDailyLimit;
    private final int dailyLimit;
    private final int minuteLimit;
    private final String userDaily;
    private final String appDaily;
    private final String appPerMinute;

    public AiQuota(ObjectProvider<StringRedisTemplate> redis,
                   @Value("${app.ai.user-daily-limit}") int userDaily,
                   @Value("${app.ai.daily-limit}") int appDaily,
                   @Value("${app.ai.minute-limit}") int appPerMinute) {
        this.redis = redis;
        this.userDailyLimit = userDaily;
        this.dailyLimit = appDaily;
        this.minuteLimit = appPerMinute;
        this.userDaily = Integer.toString(userDaily);
        this.appDaily = Integer.toString(appDaily);
        this.appPerMinute = Integer.toString(appPerMinute);
    }

    public int userDailyLimit() {
        return userDailyLimit;
    }

    public int dailyLimit() {
        return dailyLimit;
    }

    public int minuteLimit() {
        return minuteLimit;
    }

    // Đọc trạng thái quota hiện tại và khóa khẩn cấp chỉ đọc để phục vụ màn hình giám sát Admin, không làm tăng bộ đếm.
    public QuotaSnapshot snapshot(Instant now) {
        long epoch = now.getEpochSecond();
        long day = epoch / 86_400;
        long minute = epoch / 60;
        try {
            StringRedisTemplate template = redis.getIfAvailable();
            if (template == null) {
                return new QuotaSnapshot(false, 0, 0, false);
            }
            List<String> values = template.opsForValue().multiGet(List.of(
                    KEY + "day:" + day,
                    KEY + "minute:" + minute
            ));
            int dayUsed = values != null && !values.isEmpty() ? parseNonNegativeInt(values.get(0)) : 0;
            int minuteUsed = values != null && values.size() > 1 ? parseNonNegativeInt(values.get(1)) : 0;
            boolean emergencyStop = Boolean.TRUE.equals(template.hasKey(KEY + "disabled"));
            return new QuotaSnapshot(true, dayUsed, minuteUsed, emergencyStop);
        } catch (DataAccessException ex) {
            return new QuotaSnapshot(false, 0, 0, false);
        }
    }

    private static int parseNonNegativeInt(String raw) {
        if (raw == null || !raw.matches("\\d+")) {
            return 0;
        }
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException ex) {
            return Integer.MAX_VALUE;
        }
    }

    public record QuotaSnapshot(
            boolean available,
            int dayUsed,
            int minuteUsed,
            boolean emergencyStopActive
    ) {}

    public void reserve(Long userId) {
        reserve(userId, Instant.now());
    }

    void reserve(Long userId, Instant now) {
        long epoch = now.getEpochSecond();
        long day = epoch / 86_400;
        long minute = epoch / 60;
        Long result;
        try {
            StringRedisTemplate template = redis.getIfAvailable();
            if (template == null) throw AiFailure.unavailable("AI_QUOTA_UNAVAILABLE");
            result = template.execute(RESERVE, List.of(KEY + "user:" + day + ":" + userId,
                    KEY + "day:" + day, KEY + "minute:" + minute, KEY + "disabled"),
                    userDaily, appDaily, appPerMinute, "172800", "172800", "120");
        } catch (DataAccessException ex) {
            throw AiFailure.unavailable("AI_QUOTA_UNAVAILABLE");
        }
        if (Long.valueOf(0).equals(result)) throw new AiFailure(AI_QUOTA_EXCEEDED);
        if (Long.valueOf(-1).equals(result)) throw AiFailure.unavailable("AI_DISABLED");
        if (!Long.valueOf(1).equals(result)) throw AiFailure.unavailable("AI_QUOTA_UNAVAILABLE");
    }
}
