package com.groupsync.exception;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.exc.InvalidFormatException;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.modules.calendar.entity.CalendarShareEntity;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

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
        assertThat(response.getBody().error().fieldErrors()).hasSize(1);
        assertThat(response.getBody().error().fieldErrors().getFirst().field()).isEqualTo("id");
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

    @Test
    void mapsMissingParamMediaTypeNotFoundAndInvalidFormatCleanly() {
        var missing = handler.handleMissingParam(new MissingServletRequestParameterException("from", "String"));
        assertThat(missing.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(missing.getBody().error().code()).isEqualTo("VALIDATION_ERROR");
        assertThat(missing.getBody().error().fieldErrors().getFirst().field()).isEqualTo("from");

        var missingHeader = handler.handleBindingException(
                new MissingRequestHeaderException("X-Guest-Token", null)
        );
        assertThat(missingHeader.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(missingHeader.getBody().error().code()).isEqualTo("VALIDATION_ERROR");

        var unsupported = handler.handleMediaTypeNotSupported(new HttpMediaTypeNotSupportedException("text/plain"));
        assertThat(unsupported.getStatusCode()).isEqualTo(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        assertThat(unsupported.getBody().error().code()).isEqualTo("UNSUPPORTED_MEDIA_TYPE");

        var notFound = handler.handleNotFound(new NoResourceFoundException(HttpMethod.GET, "/api/v1/unknown"));
        assertThat(notFound.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(notFound.getBody().error().code()).isEqualTo("NOT_FOUND");

        InvalidFormatException badEnum = InvalidFormatException.from(
                null,
                "Cannot deserialize value of type com.groupsync.Permission",
                "INVALID",
                CalendarShareEntity.Permission.class
        );
        badEnum.prependPath(new JsonMappingException.Reference(null, "permission"));
        var unreadable = handler.handleUnreadable(
                new HttpMessageNotReadableException("bad", badEnum, new MockHttpInputMessage(new byte[0]))
        );
        assertThat(unreadable.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(unreadable.getBody().error().code()).isEqualTo("VALIDATION_ERROR");
        assertThat(unreadable.getBody().error().message()).doesNotContain("com.groupsync");
        assertThat(unreadable.getBody().error().fieldErrors()).containsExactly(
                new ErrorResponse.FieldErrorItem("permission", "Giá trị không đúng định dạng hoặc không được hỗ trợ")
        );

        var appWithFields = handler.handleAppException(new AppException(
                ErrorCode.VALIDATION_ERROR,
                "Lỗi trường",
                List.of(new ErrorResponse.FieldErrorItem("reason", "Thiếu lý do"))
        ));
        assertThat(appWithFields.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(appWithFields.getBody().error().fieldErrors()).hasSize(1);
    }
}
