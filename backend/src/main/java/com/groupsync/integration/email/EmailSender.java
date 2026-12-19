package com.groupsync.integration.email;

public interface EmailSender {
    void sendPasswordResetEmail(String recipientEmail, String code);

    void sendPasswordChangedEmail(String recipientEmail);
}
