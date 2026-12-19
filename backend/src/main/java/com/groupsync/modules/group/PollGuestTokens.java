package com.groupsync.modules.group;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.groupsync.config.AppProperties;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

@Component
class PollGuestTokens {

    private final SecretKeySpec key;

    PollGuestTokens(AppProperties properties) {
        key = new SecretKeySpec(properties.security().jwt().secret().getBytes(UTF_8), "HmacSHA256");
    }

    String inviteToken(long pollId, long inviteId) {
        return "poll." + sign("invite:" + pollId + ":" + inviteId);
    }

    String createCookie(long pollId, long inviteId, String name) {
        String encodedName = Base64.getUrlEncoder().withoutPadding().encodeToString(name.getBytes(UTF_8));
        String payload = UUID.randomUUID() + "." + encodedName;
        return payload + "." + sign(sessionScope(pollId, inviteId, payload));
    }

    Guest readCookie(long pollId, long inviteId, String cookie) {
        if (cookie == null || cookie.length() > 800) return null;
        String[] parts = cookie.split("\\.", -1);
        if (parts.length != 3 || parts[0].length() != 36) return null;
        String expected = sign(sessionScope(pollId, inviteId, parts[0] + "." + parts[1]));
        if (!MessageDigest.isEqual(expected.getBytes(UTF_8), parts[2].getBytes(UTF_8))) return null;
        return new Guest("g:" + parts[0], new String(Base64.getUrlDecoder().decode(parts[1]), UTF_8));
    }

    private static String sessionScope(long pollId, long inviteId, String payload) {
        return "session:" + pollId + ":" + inviteId + ":" + payload;
    }

    private String sign(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal(("groupsync.poll-guest.v1:" + value).getBytes(UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    record Guest(String voterKey, String name) {}
}
