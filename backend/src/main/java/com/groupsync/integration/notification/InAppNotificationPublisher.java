package com.groupsync.integration.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class InAppNotificationPublisher implements NotificationPublisher {

    private static final Logger log = LoggerFactory.getLogger(InAppNotificationPublisher.class);

    @Override
    public void publishInApp(Long userId, String type, String title, String body, String idempotencyKey) {
        log.debug("In-app notification foundation queued: userId={}, type={}, key={}", userId, type, idempotencyKey);
    }
}
