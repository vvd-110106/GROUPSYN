package com.groupsync.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.groupsync.config.AppProperties;
import java.util.List;
import org.junit.jupiter.api.Test;

class JwtTokenProviderTest {

    private JwtTokenProvider createProvider(String secret, long accessExpirationMs) {
        AppProperties props = new AppProperties(
                new AppProperties.Cors(List.of("http://localhost:5173")),
                new AppProperties.Security(new AppProperties.Security.Jwt(
                        secret,
                        accessExpirationMs,
                        604800000L
                )),
                new AppProperties.Ai("mock")
        );
        return new JwtTokenProvider(props);
    }

    @Test
    void generatesAndExtractsPrincipalCorrectly() {
        JwtTokenProvider provider = createProvider("unit-test-secret-key-at-least-32-characters-long", 900000L);
        UserPrincipal original = new UserPrincipal(42L, "dev@groupsync.vn", Role.USER, true);

        String token = provider.generateAccessToken(original);
        assertThat(provider.validateToken(token)).isTrue();

        UserPrincipal parsed = provider.extractPrincipal(token);
        assertThat(parsed.userId()).isEqualTo(42L);
        assertThat(parsed.email()).isEqualTo("dev@groupsync.vn");
        assertThat(parsed.role()).isEqualTo(Role.USER);
    }

    @Test
    void rejectsMalformedToken() {
        JwtTokenProvider provider = createProvider("unit-test-secret-key-at-least-32-characters-long", 900000L);
        assertThat(provider.validateToken("invalid.jwt.token")).isFalse();
    }

    @Test
    void rejectsExpiredToken() {
        JwtTokenProvider provider = createProvider("unit-test-secret-key-at-least-32-characters-long", -1000L);
        String expiredToken = provider.generateAccessToken(new UserPrincipal(7L, "exp@groupsync.vn", Role.USER, true));
        assertThat(provider.validateToken(expiredToken)).isFalse();
    }

    @Test
    void rejectsTokenWithInvalidSignature() {
        JwtTokenProvider signer = createProvider("first-secret-key-at-least-32-characters-long-111", 900000L);
        JwtTokenProvider verifier = createProvider("second-secret-key-at-least-32-characters-long-222", 900000L);
        String token = signer.generateAccessToken(new UserPrincipal(9L, "sig@groupsync.vn", Role.ADMIN, true));
        assertThat(verifier.validateToken(token)).isFalse();
    }
}
