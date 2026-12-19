package com.groupsync.integration.notification;

import com.groupsync.modules.notification.entity.EventReminderEntity;

public interface NotificationPublisher {
    void publishInApp(EventReminderEntity reminder);
}
