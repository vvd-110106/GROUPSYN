package com.groupsync.exception;

import org.springframework.http.HttpStatus;

public enum ErrorCode {
    VALIDATION_ERROR(HttpStatus.BAD_REQUEST, "Dữ liệu đầu vào không hợp lệ"),
    UNAUTHORIZED(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập để tiếp tục"),
    TOKEN_EXPIRED(HttpStatus.UNAUTHORIZED, "Phiên đăng nhập đã hết hạn"),
    ACCOUNT_LOCKED(HttpStatus.FORBIDDEN, "Tài khoản đã bị khóa"),
    FORBIDDEN(HttpStatus.FORBIDDEN, "Bạn không có quyền thực hiện thao tác này"),
    NOT_FOUND(HttpStatus.NOT_FOUND, "Không tìm thấy tài nguyên yêu cầu"),
    METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "Phương thức HTTP không được hỗ trợ cho đường dẫn này"),
    UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Định dạng dữ liệu gửi lên không được hỗ trợ"),
    INVITE_EXPIRED(HttpStatus.GONE, "Liên kết mời đã hết hạn."),
    INVITE_REVOKED(HttpStatus.GONE, "Liên kết mời đã bị thu hồi."),
    INVITE_EXHAUSTED(HttpStatus.GONE, "Liên kết mời đã hết lượt sử dụng."),
    SHARE_EXPIRED(HttpStatus.GONE, "Liên kết chia sẻ lịch đã hết hạn."),
    SHARE_REVOKED(HttpStatus.GONE, "Liên kết chia sẻ lịch đã bị thu hồi."),
    CONFLICT(HttpStatus.CONFLICT, "Dữ liệu bị xung đột"),
    RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED(HttpStatus.CONFLICT,
            "Bạn đã từng xóa một số buổi trong chuỗi này. Việc thay đổi quy tắc lặp có thể tạo lại các buổi đó."),
    NO_FUTURE_OCCURRENCES(HttpStatus.CONFLICT,
            "Không còn buổi tương lai hợp lệ nào trong chuỗi để thao tác."),
    IDEMPOTENCY_CONFLICT(HttpStatus.CONFLICT,
            "Khóa chống tạo trùng đã được dùng cho một yêu cầu có nội dung khác."),
    POLL_CLOSED(HttpStatus.CONFLICT, "Phiên bình chọn đã ngừng nhận phiếu."),
    RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS, "Quá giới hạn yêu cầu, vui lòng thử lại sau"),
    AI_QUOTA_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS, "Đã hết hạn mức AI, chuyển sang phương án dự phòng"),
    EXTERNAL_SERVICE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "Dịch vụ bên ngoài tạm thời không khả dụng"),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "Đã xảy ra lỗi hệ thống");

    private final HttpStatus status;
    private final String defaultMessage;

    ErrorCode(HttpStatus status, String defaultMessage) {
        this.status = status;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getDefaultMessage() {
        return defaultMessage;
    }
}
