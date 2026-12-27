package com.groupsync.modules.auth;

import com.groupsync.common.response.ErrorResponse;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.email.EmailSender;
import com.groupsync.modules.admin.AdminUserService;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.entity.PasswordResetTokenEntity;
import com.groupsync.modules.auth.entity.RefreshTokenEntity;
import com.groupsync.modules.auth.repository.PasswordResetTokenRepository;
import com.groupsync.modules.auth.repository.RefreshTokenRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final int BCRYPT_MAX_BYTES = 72;
    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int MIN_FULL_NAME_LENGTH = 2;
    private static final int MAX_FULL_NAME_LENGTH = 120;
    private static final int TOKEN_BYTES = 32;
    private static final int TOKEN_LENGTH = 43;
    private static final String RESET_TOKEN_PREFIX = "reset_";

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordResetTokenRepository passwordResetTokens;
    private final AuditLogRepository auditLogs;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final Duration refreshLifetime;
    private final EmailSender emailSender;
    private final TaskExecutor taskExecutor;
    private final PasswordResetCodes resetCodes;
    private final Duration resetLifetime;
    private final SecureRandom random = new SecureRandom();

    public AuthService(
            UserRepository users,
            RefreshTokenRepository refreshTokens,
            PasswordResetTokenRepository passwordResetTokens,
            AuditLogRepository auditLogs,
            PasswordEncoder passwordEncoder,
            JwtTokenProvider jwtTokenProvider,
            AppProperties appProperties,
            EmailSender emailSender,
            @Qualifier("applicationTaskExecutor") TaskExecutor taskExecutor,
            PasswordResetCodes resetCodes,
            @Value("${app.password-reset.token-lifetime}") Duration resetLifetime
    ) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.passwordResetTokens = passwordResetTokens;
        this.auditLogs = auditLogs;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenProvider = jwtTokenProvider;
        this.refreshLifetime = Duration.ofMillis(appProperties.security().jwt().refreshExpirationMs());
        this.emailSender = emailSender;
        this.taskExecutor = taskExecutor;
        this.resetCodes = resetCodes;
        this.resetLifetime = resetLifetime;
    }

    @Transactional
    public Session register(String email, String password, String fullName) {
        if (exceedsBcryptLimit(password)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu vượt quá 72 byte UTF-8",
                    List.of(new ErrorResponse.FieldErrorItem("password", "Mật khẩu vượt quá 72 byte UTF-8"))
            );
        }
        String normalizedName = normalizeFullName(fullName);

        UserEntity user = new UserEntity();
        user.setEmail(normalizeEmail(email));
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setFullName(normalizedName);
        user.setRole(Role.USER);
        try {
            users.saveAndFlush(user);
        } catch (DataIntegrityViolationException ex) {
            // Bắt xung đột từ khóa duy nhất để hai yêu cầu đăng ký đồng thời không tạo trùng tài khoản.
            if (ex.getMostSpecificCause() instanceof SQLException sql
                    && (sql.getErrorCode() == 1062 || "23505".equals(sql.getSQLState()))) {
                throw new AppException(ErrorCode.CONFLICT, "Email đã được sử dụng");
            }
            throw ex;
        }

        return openSession(user, Instant.now());
    }

    @Transactional
    public Session login(String email, String password) {
        UserEntity user = users.findIdByEmail(normalizeEmail(email)).flatMap(users::findForUpdate)
                .orElseThrow(() -> new AppException(ErrorCode.UNAUTHORIZED));
        if (exceedsBcryptLimit(password) || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        requireActive(user);
        return openSession(user, Instant.now());
    }

    @Transactional
    public Session refresh(String rawToken) {
        if (rawToken == null || rawToken.length() != TOKEN_LENGTH) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        // Khóa tài khoản trước refresh token để một phiên cũ không thể xoay token sau khi đặt lại mật khẩu.
        UserEntity user = refreshTokens.findUserIdByTokenHash(hashToken(rawToken)).flatMap(users::findForUpdate)
                .orElseThrow(() -> new AppException(ErrorCode.UNAUTHORIZED));
        RefreshTokenEntity token = findRefreshTokenForUpdate(rawToken)
                .orElseThrow(() -> new AppException(ErrorCode.UNAUTHORIZED));
        Instant now = Instant.now();
        if (token.getRevokedAt() != null) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        if (!token.getExpiresAt().isAfter(now)) {
            throw new AppException(ErrorCode.TOKEN_EXPIRED);
        }

        requireActive(user);
        // Khóa bản ghi cũ đến khi cả thu hồi và lưu token kế tiếp cùng commit.
        token.setRevokedAt(now);
        return openSession(user, now);
    }

    @Transactional
    public void logout(Long userId, String rawToken) {
        findRefreshTokenForUpdate(rawToken).ifPresent(token -> {
            if (!token.getUser().getId().equals(userId)) {
                throw new AppException(ErrorCode.FORBIDDEN);
            }
            if (token.getRevokedAt() == null) {
                token.setRevokedAt(Instant.now());
            }
        });
    }

    @Transactional(readOnly = true)
    public UserProfile currentUser(Long userId) {
        return profile(findActiveUser(userId));
    }

    @Transactional
    public UserProfile updateProfile(Long userId, String fullName, String timezone, UserEntity.ThemePreference theme) {
        UserEntity user = findActiveUser(userId);
        String normalizedName = normalizeFullName(fullName);
        try {
            user.setTimezone(ZoneId.of(timezone.strip()).getId());
        } catch (DateTimeException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Múi giờ không hợp lệ.",
                    List.of(new ErrorResponse.FieldErrorItem("timezone", "Múi giờ không hợp lệ."))
            );
        }
        user.setFullName(normalizedName);
        if (theme != null) user.setThemePreference(theme);
        return profile(user);
    }

    @Transactional
    public void changePassword(Long userId, String currentPassword, String newPassword) {
        // Khóa tài khoản trong lúc kiểm tra mật khẩu cũ để hai yêu cầu đồng thời không cùng đổi được mật khẩu.
        UserEntity user = users.findForUpdate(userId).orElseThrow(() -> new AppException(ErrorCode.UNAUTHORIZED));
        requireActive(user);
        if (currentPassword == null || exceedsBcryptLimit(currentPassword)
                || !passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu hiện tại không chính xác.",
                    List.of(new ErrorResponse.FieldErrorItem("currentPassword", "Mật khẩu hiện tại không chính xác."))
            );
        }
        if (newPassword == null || newPassword.isBlank() || newPassword.length() < MIN_PASSWORD_LENGTH) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu mới phải từ 8 đến 72 ký tự.",
                    List.of(new ErrorResponse.FieldErrorItem("newPassword", "Mật khẩu mới phải từ 8 đến 72 ký tự."))
            );
        }
        if (exceedsBcryptLimit(newPassword)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu vượt quá 72 byte UTF-8",
                    List.of(new ErrorResponse.FieldErrorItem("newPassword", "Mật khẩu vượt quá 72 byte UTF-8"))
            );
        }
        // So khớp trực tiếp với hash BCrypt đang lưu để chặn đặt mật khẩu mới trùng mật khẩu hiện tại.
        if (passwordEncoder.matches(newPassword, user.getPasswordHash())) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu mới phải khác mật khẩu hiện tại.",
                    List.of(new ErrorResponse.FieldErrorItem("newPassword", "Mật khẩu mới phải khác mật khẩu hiện tại."))
            );
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
    }

    private UserEntity findActiveUser(Long userId) {
        UserEntity user = users.findById(userId)
                .orElseThrow(() -> new AppException(ErrorCode.UNAUTHORIZED));
        requireActive(user);
        return user;
    }

    public PasswordResetCodes.Issue requestPasswordReset(String email, String address) {
        String normalizedEmail = normalizeEmail(email);
        PasswordResetCodes.Issue issue = resetCodes.issue(normalizedEmail, address);
        if (issue.code() != null) {
            // Tra cứu và gửi SMTP ngoài luồng HTTP để phản hồi giống nhau cho mọi email.
            sendRecoveryEmail(() -> users.findByEmail(normalizedEmail)
                    .filter(user -> user.getStatus() == UserEntity.Status.ACTIVE)
                    .ifPresent(user -> emailSender.sendPasswordResetEmail(user.getEmail(), issue.code())));
        }
        return issue;
    }

    public void notifyPasswordChanged(String email) {
        sendRecoveryEmail(() -> emailSender.sendPasswordChangedEmail(email));
    }

    private void sendRecoveryEmail(Runnable send) {
        try {
            taskExecutor.execute(() -> {
                try {
                    send.run();
                } catch (MailAuthenticationException ex) {
                    log.warn("SMTP từ chối xác thực. Hãy kiểm tra tài khoản gửi và Mật khẩu ứng dụng.");
                } catch (MailSendException ex) {
                    log.warn("Gửi email khôi phục thất bại. Hãy kiểm tra kết nối SMTP hoặc hạn mức gửi.");
                } catch (RuntimeException ex) {
                    log.warn("Không thể gửi email khôi phục mật khẩu ({})", ex.getClass().getSimpleName());
                }
            });
        } catch (TaskRejectedException ex) {
            log.warn("Không thể tiếp nhận yêu cầu gửi email khôi phục mật khẩu");
        }
    }

    @Transactional
    public ResetVerification verifyPasswordResetCode(String email, String code, String address) {
        long retryAfter = resetCodes.checkVerificationAddress(address);
        if (retryAfter > 0) {
            return new ResetVerification(null, retryAfter);
        }
        String normalizedEmail = normalizeEmail(email);
        UserEntity user = users.findIdByEmail(normalizedEmail).flatMap(users::findForUpdate).orElse(null);
        switch (resetCodes.consume(normalizedEmail, code)) {
            case INCORRECT -> throw new AppException(ErrorCode.UNAUTHORIZED, "Mã xác minh không đúng. Vui lòng nhập lại.");
            case EXPIRED -> throw new AppException(ErrorCode.TOKEN_EXPIRED, "Mã không còn hiệu lực. Vui lòng yêu cầu mã mới.");
            case EXHAUSTED -> throw new AppException(ErrorCode.UNAUTHORIZED, "Bạn đã nhập sai 5 lần. Vui lòng yêu cầu mã mới.");
            case VALID -> { }
        }
        if (user == null || user.getStatus() != UserEntity.Status.ACTIVE || !user.getEmail().equals(normalizedEmail)) {
            throw new AppException(ErrorCode.TOKEN_EXPIRED, "Mã không còn hiệu lực. Vui lòng yêu cầu mã mới.");
        }

        String rawToken = RESET_TOKEN_PREFIX + newToken();
        PasswordResetTokenEntity token = new PasswordResetTokenEntity();
        token.setUser(user);
        token.setTokenHash(hashToken(rawToken));
        token.setExpiresAt(Instant.now().plus(resetLifetime));
        passwordResetTokens.save(token);

        return new ResetVerification(rawToken, 0);
    }

    @Transactional
    public String resetPassword(String rawToken, String newPassword) {
        if (!rawToken.startsWith(RESET_TOKEN_PREFIX) || rawToken.length() != RESET_TOKEN_PREFIX.length() + TOKEN_LENGTH) {
            throw invalidResetToken();
        }
        String tokenHash = hashToken(rawToken);
        UserEntity user = passwordResetTokens.findUserIdByTokenHash(tokenHash).flatMap(users::findForUpdate)
                .orElseThrow(AuthService::invalidResetToken);
        PasswordResetTokenEntity token = passwordResetTokens.findForUpdate(tokenHash)
                .orElseThrow(AuthService::invalidResetToken);
        Instant now = Instant.now();
        if (token.getUsedAt() != null) {
            throw invalidResetToken();
        }
        if (!token.getExpiresAt().isAfter(now)) {
            throw new AppException(ErrorCode.TOKEN_EXPIRED, "Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới.");
        }
        if (exceedsBcryptLimit(newPassword)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mật khẩu vượt quá 72 byte UTF-8",
                    List.of(new ErrorResponse.FieldErrorItem("newPassword", "Mật khẩu vượt quá 72 byte UTF-8"))
            );
        }

        requireActive(user);
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        // Dùng cùng mốc để thu hồi quyền đặt lại, refresh token và các JWT đã phát trước khi đổi mật khẩu.
        Instant revokedAt = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        resetCodes.invalidate(user.getEmail());
        passwordResetTokens.invalidateUnused(user.getId(), revokedAt);
        refreshTokens.revokeAll(user.getId(), revokedAt);
        return user.getEmail();
    }

    private static AppException invalidResetToken() {
        return new AppException(ErrorCode.UNAUTHORIZED, "Phiên đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.");
    }

    public record ResetVerification(String token, long retryAfterSeconds) {}

    private Session openSession(UserEntity user, Instant now) {
        String rawToken = newToken();

        RefreshTokenEntity token = new RefreshTokenEntity();
        token.setUser(user);
        token.setTokenHash(hashToken(rawToken));
        token.setExpiresAt(now.plus(refreshLifetime));
        refreshTokens.save(token);

        UserPrincipal principal = new UserPrincipal(user.getId(), user.getEmail(), user.getRole(), true);
        Instant tokenIssuedAt = Instant.now();
        // Đảm bảo phiên đăng nhập mới sau khi mở khóa luôn có mốc phát hành lớn hơn mốc thu hồi phiên gần nhất.
        Instant latestRevocation = auditLogs.findLatestCreatedAt(
                AdminUserService.TARGET_USER,
                user.getId(),
                AdminUserService.SESSION_REVOCATION_ACTIONS
        ).orElse(null);
        if (latestRevocation != null && !tokenIssuedAt.isAfter(latestRevocation)) {
            tokenIssuedAt = latestRevocation.plusMillis(1);
        }
        return new Session(jwtTokenProvider.generateAccessToken(principal, tokenIssuedAt), rawToken, profile(user));
    }

    private Optional<RefreshTokenEntity> findRefreshTokenForUpdate(String rawToken) {
        if (rawToken == null || rawToken.length() != TOKEN_LENGTH) {
            return Optional.empty();
        }
        return refreshTokens.findForUpdate(hashToken(rawToken));
    }

    private String newToken() {
        byte[] tokenBytes = new byte[TOKEN_BYTES];
        random.nextBytes(tokenBytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(tokenBytes);
    }

    private static String hashToken(String token) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("JDK không hỗ trợ SHA-256", ex);
        }
    }

    private static boolean exceedsBcryptLimit(String password) {
        return password.getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES;
    }

    static String normalizeEmail(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    static String normalizeFullName(String fullName) {
        String normalized = fullName == null ? "" : fullName.strip();
        if (normalized.length() < MIN_FULL_NAME_LENGTH || normalized.length() > MAX_FULL_NAME_LENGTH) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Họ và tên phải từ 2 đến 120 ký tự.",
                    List.of(new ErrorResponse.FieldErrorItem("fullName", "Họ và tên phải từ 2 đến 120 ký tự."))
            );
        }
        return normalized;
    }

    private static void requireActive(UserEntity user) {
        if (user.getStatus() != UserEntity.Status.ACTIVE) {
            throw new AppException(ErrorCode.ACCOUNT_LOCKED);
        }
    }

    private static UserProfile profile(UserEntity user) {
        return new UserProfile(
                user.getId(), user.getEmail(), user.getFullName(), user.getRole(),
                user.getTimezone(), user.getThemePreference()
        );
    }

    record Session(String accessToken, String refreshToken, UserProfile user) {}


    public record UserProfile(
            Long id, String email, String fullName, Role role, String timezone,
            UserEntity.ThemePreference themePreference
    ) {}
}
