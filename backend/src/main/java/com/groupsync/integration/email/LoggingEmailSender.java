package com.groupsync.integration.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class LoggingEmailSender implements EmailSender {

    private static final Logger log = LoggerFactory.getLogger(LoggingEmailSender.class);

    @Override
    public void sendPasswordResetEmail(String recipientEmail, String resetUrl) {
        // Không ghi token đặt lại mật khẩu vào log để đảm bảo an toàn bảo mật.
        log.info("Queued password reset email for recipient domain={}", extractDomain(recipientEmail));
    }

    private String extractDomain(String email) {
        int idx = email != null ? email.indexOf('@') : -1;
        return idx >= 0 ? email.substring(idx + 1) : "unknown";
    }
}
