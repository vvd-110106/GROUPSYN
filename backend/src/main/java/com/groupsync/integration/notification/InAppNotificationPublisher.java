package com.groupsync.integration.notification;

import com.groupsync.modules.notification.NotificationRepository;
import com.groupsync.modules.notification.entity.EventReminderEntity;
import com.groupsync.modules.notification.entity.NotificationEntity;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import org.springframework.stereotype.Component;

@Component
public class InAppNotificationPublisher implements NotificationPublisher {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm 'ngày' dd/MM/yyyy");
    private final NotificationRepository notifications;

    public InAppNotificationPublisher(NotificationRepository notifications) {
        this.notifications = notifications;
    }

    @Override
    public void publishInApp(EventReminderEntity reminder) {
        var event = reminder.getEvent();
        String key = "event:" + event.getId() + ":" + reminder.getUser().getId() + ":" + reminder.getRemindAtUtc().toEpochMilli();
        if (notifications.existsByIdempotencyKey(key)) return;
        var notification = new NotificationEntity();
        notification.setUser(reminder.getUser());
        notification.setIdempotencyKey(key);
        notification.setType(NotificationEntity.Type.EVENT_REMINDER);
        notification.setTitle("Nhắc lịch sự kiện");
        String time = TIME.format(event.getStartTimeUtc().atZone(ZoneId.of(event.getTimezone())));
        notification.setBody(event.getTitle() + " bắt đầu lúc " + time + " (" + event.getTimezone() + ").");
        notification.setReferenceType("EVENT");
        notification.setReferenceId(event.getId());
        notifications.save(notification);
    }
}
