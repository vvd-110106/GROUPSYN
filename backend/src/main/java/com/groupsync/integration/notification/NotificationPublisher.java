package com.groupsync.integration.notification;

public interface NotificationPublisher {
    void publishInApp(Long userId, String type, String title, String body, String idempotencyKey);
}
