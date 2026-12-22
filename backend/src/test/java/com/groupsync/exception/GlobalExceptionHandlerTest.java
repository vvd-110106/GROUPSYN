package com.groupsync.exception;

import static org.assertj.core.api.Assertions.assertThat;

import com.groupsync.common.response.ErrorResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void unexpectedErrorsKeepRequestAndProviderDataOutOfLogs(CapturedOutput output) {
        var cause = new IllegalArgumentException("api_key=provider-marker otp=otp-marker");
        var failure = new IllegalStateException("password=password-marker Bearer jwt-marker", cause);
        var response = handler.handleUnexpected(failure);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(response.getBody().error().message()).isEqualTo(ErrorCode.INTERNAL_ERROR.getDefaultMessage());
        assertThat(output.getAll()).contains("IllegalStateException")
                .doesNotContain("provider-marker", "otp-marker", "password-marker", "jwt-marker");
    }

    @Test
    void mapsAppExceptionToStandardErrorResponse() {
        ResponseEntity<ErrorResponse> response = handler.handleAppException(
                new AppException(ErrorCode.CONFLICT, "Khung giờ đã có người chốt")
        );
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().success()).isFalse();
        assertThat(response.getBody().error().code()).isEqualTo("CONFLICT");
        assertThat(response.getBody().error().message()).isEqualTo("Khung giờ đã có người chốt");
    }

    @Test
    void mapsAccessDeniedTo403() {
        ResponseEntity<ErrorResponse> response = handler.handleAccessDenied(new AccessDeniedException("Denied"));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().error().code()).isEqualTo("FORBIDDEN");
    }

    @Test
    void mapsTypeMismatchTo400ValidationError() {
        ResponseEntity<ErrorResponse> response = handler.handleTypeMismatch(
                new MethodArgumentTypeMismatchException("abc", Long.class, "id", null, new NumberFormatException())
        );
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().error().code()).isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void mapsMethodNotSupportedTo405() {
        ResponseEntity<ErrorResponse> response = handler.handleMethodNotSupported(
                new HttpRequestMethodNotSupportedException("DELETE")
        );
        assertThat(ErrorCode.valueOf("METHOD_NOT_ALLOWED").getStatus()).isEqualTo(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().error().code()).isEqualTo("METHOD_NOT_ALLOWED");
        assertThat(response.getBody().error().message()).isEqualTo(ErrorCode.valueOf("METHOD_NOT_ALLOWED").getDefaultMessage());
    }
}
