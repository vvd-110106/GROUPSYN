package com.groupsync.exception;

import static org.assertj.core.api.Assertions.assertThat;

import com.groupsync.common.response.ErrorResponse;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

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
}
