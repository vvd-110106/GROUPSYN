package com.groupsync.modules.auth;

import com.groupsync.config.AppProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

@Component
public class PasswordResetCodes {

    private static final String CODE_LIFETIME_SECONDS = "600";
    private static final long RESEND_SECONDS = 60;
    private static final String MAX_ATTEMPTS = "5";
    private static final String SEND_WINDOW_SECONDS = "3600";
    private static final String EMAIL_SEND_LIMIT = "5";
    private static final String ADDRESS_SEND_LIMIT = "30";
    private static final String ADDRESS_VERIFY_LIMIT = "30";

    // Mã, thời gian chờ gửi lại và số lần thử phải được kiểm tra cùng lúc giữa các instance.
    private static final DefaultRedisScript<Long> ISSUE = new DefaultRedisScript<>("""
            local now = tonumber(redis.call('TIME')[1])
            local window = tonumber(ARGV[4])
            local wait = redis.call('TTL', KEYS[2])
            for index = 4, 5 do
              redis.call('ZREMRANGEBYSCORE', KEYS[index], '-inf', now - window)
              if redis.call('ZCARD', KEYS[index]) >= tonumber(ARGV[index + 1]) then
                local oldest = redis.call('ZRANGE', KEYS[index], 0, 0, 'WITHSCORES')
                wait = math.max(wait, tonumber(oldest[2]) + window - now)
              end
            end
            if wait >= 0 then return math.max(1, wait) end
            if redis.call('ZSCORE', KEYS[4], ARGV[1]) then return -1 end
            redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
            redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
            redis.call('DEL', KEYS[3])
            redis.call('ZADD', KEYS[4], now, ARGV[1])
            redis.call('ZADD', KEYS[5], now, ARGV[7])
            redis.call('EXPIRE', KEYS[4], ARGV[4])
            redis.call('EXPIRE', KEYS[5], ARGV[4])
            return 0
            """, Long.class);

    private static final DefaultRedisScript<Long> CONSUME = new DefaultRedisScript<>("""
            local expected = redis.call('GET', KEYS[1])
            if not expected then return -1 end
            if expected == ARGV[1] then
              redis.call('DEL', KEYS[1], KEYS[2])
              return 1
            end
            local attempts = redis.call('INCR', KEYS[2])
            if attempts >= tonumber(ARGV[3]) then
              redis.call('DEL', KEYS[1], KEYS[2])
              return -2
            end
            if attempts == 1 then
              redis.call('EXPIRE', KEYS[2], ARGV[2])
            end
            return 0
            """, Long.class);

    private static final DefaultRedisScript<Long> VERIFY_ADDRESS = new DefaultRedisScript<>("""
            if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then
              return math.max(1, redis.call('TTL', KEYS[1]))
            end
            if redis.call('INCR', KEYS[1]) == 1 then
              redis.call('EXPIRE', KEYS[1], ARGV[2])
            end
            return 0
            """, Long.class);

    private final ObjectProvider<StringRedisTemplate> redis;
    private final byte[] secret;
    private final SecureRandom random = new SecureRandom();

    public PasswordResetCodes(ObjectProvider<StringRedisTemplate> redis, AppProperties properties) {
        this.redis = redis;
        this.secret = properties.security().jwt().secret().getBytes(StandardCharsets.UTF_8);
    }

    Issue issue(String email, String address) {
        String key = key(email);
        List<String> keys = List.of(key, key + ":sent", key + ":attempts", key + ":hour", addressKey(address) + ":send");
        String code;
        long wait;
        do {
            code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
            wait = redis.getObject().execute(ISSUE, keys, digest(email, code), CODE_LIFETIME_SECONDS,
                    String.valueOf(RESEND_SECONDS), SEND_WINDOW_SECONDS, EMAIL_SEND_LIMIT, ADDRESS_SEND_LIMIT,
                    UUID.randomUUID().toString());
        } while (wait == -1);
        return wait == 0 ? new Issue(code, RESEND_SECONDS) : new Issue(null, wait);
    }

    long checkVerificationAddress(String address) {
        return redis.getObject().execute(VERIFY_ADDRESS, List.of(addressKey(address) + ":verify"),
                ADDRESS_VERIFY_LIMIT, CODE_LIFETIME_SECONDS);
    }

    Verification consume(String email, String code) {
        String key = key(email);
        long result = redis.getObject().execute(CONSUME, List.of(key, key + ":attempts"),
                digest(email, code), CODE_LIFETIME_SECONDS, MAX_ATTEMPTS);
        return switch ((int) result) {
            case 1 -> Verification.VALID;
            case -1 -> Verification.EXPIRED;
            case -2 -> Verification.EXHAUSTED;
            default -> Verification.INCORRECT;
        };
    }

    void invalidate(String email) {
        String key = key(email);
        redis.getObject().delete(List.of(key, key + ":attempts"));
    }

    String key(String email) {
        return "groupsync:{password-reset}:email:" + digest(email, "");
    }

    private String addressKey(String address) {
        return "groupsync:{password-reset}:ip:" + digest(address, "");
    }

    private String digest(String email, String code) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] value = ("password-reset\n" + email + "\n" + code).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(mac.doFinal(value));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể bảo vệ mã đặt lại mật khẩu", ex);
        }
    }

    record Issue(String code, long retryAfterSeconds) {}

    enum Verification { VALID, INCORRECT, EXPIRED, EXHAUSTED }
}
