package com.groupsync.modules.auth;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.auth.AuthRateLimits.Action;
import com.groupsync.modules.user.entity.UserEntity.ThemePreference;
import com.groupsync.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.Duration;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class AuthController {

    private static final String REFRESH_COOKIE = "refresh_token";
    private static final String AUTH_PATH = "/api/v1/auth";

    private final AuthService authService;
    private final AuthRateLimits rateLimits;
    private final Duration refreshLifetime;

    public AuthController(AuthService authService, AuthRateLimits rateLimits, AppProperties appProperties) {
        this.authService = authService;
        this.rateLimits = rateLimits;
        this.refreshLifetime = Duration.ofMillis(appProperties.security().jwt().refreshExpirationMs());
    }

    @PostMapping("/auth/register")
    @Operation(summary = "Đăng ký tài khoản USER và mở phiên")
    public ResponseEntity<?> register(@Valid @RequestBody RegisterRequest request, HttpServletRequest servlet) {
        long wait = rateLimits.acquire(Action.REGISTER, servlet.getRemoteAddr());
        if (wait > 0) {
            return rateLimited(wait);
        }
        AuthService.Session session = authService.register(request.email(), request.password(), request.fullName());
        return sessionResponse(HttpStatus.CREATED, session);
    }

    @PostMapping("/auth/login")
    @Operation(summary = "Đăng nhập")
    public ResponseEntity<?> login(@Valid @RequestBody LoginRequest request, HttpServletRequest servlet) {
        long wait = rateLimits.acquireLogin(servlet.getRemoteAddr(), request.email());
        if (wait > 0) {
            return rateLimited(wait, "Bạn đã thử đăng nhập quá nhiều lần.");
        }
        return sessionResponse(HttpStatus.OK, authService.login(request.email(), request.password()));
    }

    @PostMapping("/auth/forgot-password")
    @Operation(summary = "Yêu cầu gửi email đặt lại mật khẩu")
    public ResponseEntity<?> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request, HttpServletRequest servlet) {
        PasswordResetCodes.Issue issue = authService.requestPasswordReset(request.email(), servlet.getRemoteAddr());
        if (issue.code() == null) {
            return rateLimited(issue.retryAfterSeconds(), "Vui lòng chờ trước khi gửi lại mã xác minh.");
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(issue.retryAfterSeconds()))
                .body(ApiResponse.ok(new ResetRequestResponse(issue.retryAfterSeconds()),
                        "Nếu email này đã đăng ký với GROUPSYNC, bạn sẽ nhận được mã xác minh."));
    }

    @PostMapping("/auth/verify-reset-code")
    @Operation(summary = "Xác thực mã email và cấp token đặt lại mật khẩu dùng một lần")
    public ResponseEntity<?> verifyResetCode(@Valid @RequestBody VerifyResetCodeRequest request, HttpServletRequest servlet) {
        AuthService.ResetVerification result = authService.verifyPasswordResetCode(request.email(), request.code(), servlet.getRemoteAddr());
        if (result.retryAfterSeconds() > 0) {
            return rateLimited(result.retryAfterSeconds(), "Đã vượt giới hạn xác minh. Vui lòng chờ trước khi thử lại.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new ResetCodeResponse(result.token())));
    }

    @PostMapping("/auth/reset-password")
    @Operation(summary = "Đặt lại mật khẩu bằng token dùng một lần")
    public ResponseEntity<?> resetPassword(@Valid @RequestBody ResetPasswordRequest request,
                                           HttpServletRequest servlet) {
        long wait = rateLimits.acquire(Action.RESET, servlet.getRemoteAddr());
        if (wait > 0) {
            return rateLimited(wait);
        }
        String recipient = authService.resetPassword(request.token(), request.newPassword());
        authService.notifyPasswordChanged(recipient);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, refreshCookie("", Duration.ZERO).toString())
                .body(ApiResponse.ok(null, "Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới."));
    }

    private ResponseEntity<ErrorResponse> rateLimited(long seconds) {
        return rateLimited(seconds, "Quá giới hạn yêu cầu, vui lòng thử lại sau.");
    }

    private ResponseEntity<ErrorResponse> rateLimited(long seconds, String message) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(seconds))
                .body(ErrorResponse.of("RATE_LIMITED", message));
    }

    @PostMapping("/auth/refresh")
    @Operation(summary = "Làm mới phiên và xoay vòng refresh token")
    public ResponseEntity<?> refresh(
            @CookieValue(name = REFRESH_COOKIE, required = false) String token, HttpServletRequest servlet
    ) {
        long wait = rateLimits.acquire(Action.REFRESH, servlet.getRemoteAddr());
        if (wait > 0) {
            return rateLimited(wait);
        }
        return sessionResponse(HttpStatus.OK, authService.refresh(token));
    }

    @PostMapping("/auth/logout")
    @Operation(summary = "Đăng xuất phiên hiện tại")
    public ResponseEntity<ApiResponse<Void>> logout(
            @AuthenticationPrincipal UserPrincipal principal,
            @CookieValue(name = REFRESH_COOKIE, required = false) String token
    ) {
        authService.logout(principal.userId(), token);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, refreshCookie("", Duration.ZERO).toString())
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(null));
    }

    @GetMapping("/users/me")
    @Operation(summary = "Lấy hồ sơ của tài khoản đang đăng nhập")
    public ResponseEntity<ApiResponse<AuthService.UserProfile>> me(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(authService.currentUser(principal.userId())));
    }

    @PutMapping("/users/me")
    @Operation(summary = "Cập nhật hồ sơ cá nhân")
    public ResponseEntity<ApiResponse<AuthService.UserProfile>> updateProfile(
            @AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody UpdateProfileRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(authService.updateProfile(
                        principal.userId(), request.fullName(), request.timezone(), request.themePreference()
                )));
    }

    @PutMapping("/users/me/password")
    @Operation(summary = "Đổi mật khẩu của tài khoản đang đăng nhập")
    public ResponseEntity<ApiResponse<Void>> changePassword(
            @AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody ChangePasswordRequest request
    ) {
        authService.changePassword(principal.userId(), request.currentPassword(), request.newPassword());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(null, "Đã đổi mật khẩu."));
    }

    private ResponseEntity<ApiResponse<AuthResponse>> sessionResponse(HttpStatus status, AuthService.Session session) {
        return ResponseEntity.status(status)
                .header(HttpHeaders.SET_COOKIE, refreshCookie(session.refreshToken(), refreshLifetime).toString())
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new AuthResponse(session.accessToken(), session.user())));
    }

    private static ResponseCookie refreshCookie(String value, Duration maxAge) {
        return ResponseCookie.from(REFRESH_COOKIE, value)
                .httpOnly(true)
                .secure(true)
                .sameSite("Lax")
                .path(AUTH_PATH)
                .maxAge(maxAge)
                .build();
    }

    // Cắt khoảng trắng đầu/cuối trước Bean Validation và từ chối ép kiểu từ số/boolean/object/array.
    static final class TrimmedStringDeserializer extends JsonDeserializer<String> {
        @Override
        public String deserialize(JsonParser parser, DeserializationContext ctxt) throws IOException {
            if (parser.currentToken() == JsonToken.VALUE_NULL) {
                return null;
            }
            if (parser.currentToken() != JsonToken.VALUE_STRING) {
                String field = parser.currentName() != null ? parser.currentName() : "value";
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Kiểu dữ liệu không hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem(field, "Giá trị phải là chuỗi văn bản."))
                );
            }
            return parser.getText().strip();
        }
    }

    // Giữ nguyên khoảng trắng có chủ ý của mật khẩu/token nhưng vẫn từ chối ép kiểu sai định dạng JSON.
    static final class StrictStringDeserializer extends JsonDeserializer<String> {
        @Override
        public String deserialize(JsonParser parser, DeserializationContext ctxt) throws IOException {
            if (parser.currentToken() == JsonToken.VALUE_NULL) {
                return null;
            }
            if (parser.currentToken() != JsonToken.VALUE_STRING) {
                String field = parser.currentName() != null ? parser.currentName() : "value";
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Kiểu dữ liệu không hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem(field, "Giá trị phải là chuỗi văn bản."))
                );
            }
            return parser.getText();
        }
    }

    record RegisterRequest(
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập email.")
            @Email(message = "Email không đúng định dạng.")
            @Size(max = 255, message = "Email tối đa 255 ký tự.")
            String email,
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mật khẩu.")
            @Size(min = 8, max = 72, message = "Mật khẩu cần tối thiểu 8 ký tự và tối đa 72 byte UTF-8.")
            String password,
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập họ và tên.")
            @Size(min = 2, max = 120, message = "Họ và tên phải từ 2 đến 120 ký tự.")
            String fullName
    ) {}

    record LoginRequest(
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập email.")
            @Email(message = "Email không đúng định dạng.")
            @Size(max = 255, message = "Email tối đa 255 ký tự.")
            String email,
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mật khẩu.")
            @Size(max = 128, message = "Mật khẩu tối đa 128 ký tự.")
            String password
    ) {}

    record ForgotPasswordRequest(
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập email.")
            @Email(message = "Email không đúng định dạng.")
            @Size(max = 255, message = "Email tối đa 255 ký tự.")
            String email
    ) {}

    record VerifyResetCodeRequest(
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập email.")
            @Email(message = "Email không đúng định dạng.")
            @Size(max = 255, message = "Email tối đa 255 ký tự.")
            String email,
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mã xác thực.")
            @Pattern(regexp = "[0-9]{6}", message = "Mã xác thực phải có 6 chữ số.")
            String code
    ) {}

    record ResetCodeResponse(String token) {}

    record ResetRequestResponse(long retryAfterSeconds) {}

    record ResetPasswordRequest(
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Thiếu mã phiên đặt lại mật khẩu.")
            @Size(max = 64, message = "Mã phiên đặt lại mật khẩu không hợp lệ.")
            String token,
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mật khẩu mới.")
            @Size(min = 8, max = 72, message = "Mật khẩu mới cần tối thiểu 8 ký tự và tối đa 72 byte UTF-8.")
            String newPassword
    ) {}

    record UpdateProfileRequest(
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập họ và tên.")
            @Size(min = 2, max = 120, message = "Họ và tên phải từ 2 đến 120 ký tự.")
            String fullName,
            @JsonDeserialize(using = TrimmedStringDeserializer.class)
            @NotBlank(message = "Vui lòng chọn múi giờ.")
            @Size(max = 64, message = "Múi giờ tối đa 64 ký tự.")
            String timezone,
            ThemePreference themePreference
    ) {}

    record ChangePasswordRequest(
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mật khẩu hiện tại.")
            @Size(max = 128, message = "Mật khẩu hiện tại tối đa 128 ký tự.")
            String currentPassword,
            @JsonDeserialize(using = StrictStringDeserializer.class)
            @NotBlank(message = "Vui lòng nhập mật khẩu mới.")
            @Size(min = 8, max = 72, message = "Mật khẩu mới cần tối thiểu 8 ký tự và tối đa 72 byte UTF-8.")
            String newPassword
    ) {}

    record AuthResponse(String accessToken, AuthService.UserProfile user) {}
}
