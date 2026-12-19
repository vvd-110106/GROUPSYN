package com.groupsync.integration.ai;

public final class AiFailure extends RuntimeException {
    public enum Reason {
        AI_QUOTA_EXCEEDED(429, "Bạn đã hết hạn mức AI của GROUPSYNC."),
        GEMINI_RATE_LIMITED(429, "Gemini đang giới hạn lượt gọi."),
        AI_INVALID_RESPONSE(502, "Dữ liệu từ AI không hợp lệ."),
        AI_TIMEOUT(504, "Gemini phản hồi quá thời hạn."),
        AI_UNAVAILABLE(503, "Dịch vụ AI tạm thời không khả dụng.");

        private final int status;
        private final String message;

        Reason(int status, String message) {
            this.status = status;
            this.message = message;
        }

        public int status() { return status; }
        public String message() { return message; }
    }

    private final Reason reason;
    private final int status;

    public AiFailure(Reason reason) {
        this(reason, reason.status());
    }

    AiFailure(Reason reason, int status) {
        super(reason.message());
        this.reason = reason;
        this.status = status;
    }

    public Reason reason() { return reason; }
    public int status() { return status; }
}
