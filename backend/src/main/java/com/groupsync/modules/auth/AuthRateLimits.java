package com.groupsync.modules.auth;

import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.List;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

@Component
public class AuthRateLimits {

    enum Action {
        LOGIN("login", "60"),
        REGISTER("register", "20"),
        REFRESH("refresh", "120"),
        RESET("reset", "30");

        private final String key;
        private final String addressLimit;

        Action(String key, String addressLimit) {
            this.key = key;
            this.addressLimit = addressLimit;
        }
    }

    private static final String WINDOW_SECONDS = "60";
    private static final String LOGIN_EMAIL_LIMIT = "5";

    // Kiểm tra và giữ lượt thử cùng lúc để các yêu cầu đồng thời dùng chung hạn mức.
    private static final DefaultRedisScript<Long> ACQUIRE = new DefaultRedisScript<>("""
            local wait = 0
            for index, key in ipairs(KEYS) do
              if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[index + 1]) then
                wait = math.max(wait, 1, redis.call('TTL', key))
              end
            end
            if wait > 0 then return wait end
            for _, key in ipairs(KEYS) do
              if redis.call('INCR', key) == 1 then
                redis.call('EXPIRE', key, ARGV[1])
              end
            end
            return 0
            """, Long.class);

    private final ObjectProvider<StringRedisTemplate> redis;
    private final byte[] secret;

    AuthRateLimits(ObjectProvider<StringRedisTemplate> redis, AppProperties properties) {
        this.redis = redis;
        this.secret = properties.security().jwt().secret().getBytes(StandardCharsets.UTF_8);
    }

    long acquire(Action action, String address) {
        return acquire(List.of(addressKey(action, address)), WINDOW_SECONDS, action.addressLimit);
    }

    long acquireLogin(String address, String email) {
        String emailKey = "groupsync:{auth-login}:email:" + digest("email", AuthService.normalizeEmail(email));
        return acquire(List.of(addressKey(Action.LOGIN, address), emailKey), WINDOW_SECONDS,
                Action.LOGIN.addressLimit, LOGIN_EMAIL_LIMIT);
    }

    private long acquire(List<String> keys, Object... args) {
        try {
            Long wait = redis.getObject().execute(ACQUIRE, keys, args);
            if (wait != null) {
                return wait;
            }
        } catch (DataAccessException ex) {
            throw unavailable();
        }
        throw unavailable();
    }

    private AppException unavailable() {
        return new AppException(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
                "Xác thực tạm thời gián đoạn. Vui lòng thử lại sau.");
    }

    private String addressKey(Action action, String address) {
        return "groupsync:{auth-" + action.key + "}:ip:" + digest("ip", address);
    }

    private String digest(String type, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(
                    ("auth-rate-limit\n" + type + "\n" + value).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể bảo vệ khóa giới hạn xác thực", ex);
        }
    }
}
