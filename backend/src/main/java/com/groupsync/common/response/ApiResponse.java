package com.groupsync.common.response;

import java.time.Instant;
import org.slf4j.MDC;

public record ApiResponse<T>(
        boolean success,
        T data,
        String message,
        Instant timestamp,
        String traceId
) {
    public static <T> ApiResponse<T> ok(T data) {
        return ok(data, "OK");
    }

    public static <T> ApiResponse<T> ok(T data, String message) {
        return new ApiResponse<>(true, data, message, Instant.now(), MDC.get("traceId"));
    }
}
