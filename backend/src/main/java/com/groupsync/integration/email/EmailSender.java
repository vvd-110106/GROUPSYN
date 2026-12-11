package com.groupsync.integration.email;

public interface EmailSender {
    void sendPasswordResetEmail(String recipientEmail, String resetUrl);
}
