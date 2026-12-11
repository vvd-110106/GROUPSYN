package com.groupsync.common.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import org.slf4j.MDC;

public record ErrorResponse(
        boolean success,
        ErrorDetail error,
        Instant timestamp,
        String traceId
) {
    @JsonInclude(JsonInclude.Include.NON_EMPTY)
    public record ErrorDetail(
            String code,
            String message,
            List<FieldErrorItem> fieldErrors
    ) {}

    public record FieldErrorItem(String field, String message) {}

    public static ErrorResponse of(String code, String message) {
        return new ErrorResponse(false, new ErrorDetail(code, message, List.of()), Instant.now(), MDC.get("traceId"));
    }

    public static ErrorResponse ofValidation(String message, List<FieldErrorItem> fieldErrors) {
        return new ErrorResponse(
                false,
                new ErrorDetail("VALIDATION_ERROR", message, fieldErrors),
                Instant.now(),
                MDC.get("traceId")
        );
    }
}
