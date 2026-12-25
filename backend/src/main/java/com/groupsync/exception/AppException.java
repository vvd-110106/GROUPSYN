package com.groupsync.exception;

import com.groupsync.common.response.ErrorResponse;
import java.util.List;

public class AppException extends RuntimeException {

    private final ErrorCode errorCode;
    private final List<ErrorResponse.FieldErrorItem> fieldErrors;

    public AppException(ErrorCode errorCode) {
        this(errorCode, errorCode.getDefaultMessage(), List.of());
    }

    public AppException(ErrorCode errorCode, String customMessage) {
        this(errorCode, customMessage, List.of());
    }

    public AppException(ErrorCode errorCode, String customMessage, List<ErrorResponse.FieldErrorItem> fieldErrors) {
        super(customMessage);
        this.errorCode = errorCode;
        this.fieldErrors = fieldErrors == null ? List.of() : List.copyOf(fieldErrors);
    }

    public ErrorCode getErrorCode() {
        return errorCode;
    }

    public List<ErrorResponse.FieldErrorItem> getFieldErrors() {
        return fieldErrors;
    }
}
