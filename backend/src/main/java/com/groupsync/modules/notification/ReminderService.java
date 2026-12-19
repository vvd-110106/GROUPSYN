package com.groupsync.modules.notification;

import com.groupsync.integration.notification.NotificationPublisher;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.notification.entity.EventReminderEntity;
import com.groupsync.modules.notification.entity.EventReminderEntity.Status;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReminderService {
    private final EventReminderRepository reminders;
    private final EventRepository events;
    private final GroupMemberRepository members;
    private final NotificationPublisher publisher;

    ReminderService(EventReminderRepository reminders, EventRepository events,
                    GroupMemberRepository members, NotificationPublisher publisher) {
        this.reminders = reminders;
        this.events = events;
        this.members = members;
        this.publisher = publisher;
    }

    private static Instant dueAt(EventEntity event) {
        if (event.getStatus() != EventEntity.Status.SCHEDULED || event.getReminderMinutes() == null) return null;
        return event.getStartTimeUtc().minus(event.getReminderMinutes(), ChronoUnit.MINUTES);
    }

    public void schedule(EventEntity event) {
        Instant due = dueAt(event);
        boolean found = false;
        for (var previous : reminders.findByEventId(event.getId())) {
            if (previous.getRemindAtUtc().equals(due) && previous.getUser().getId().equals(event.getUser().getId())) {
                // Khi đổi lại giờ cũ, chỉ khôi phục lần nhắc chưa từng gửi.
                if (previous.getStatus() == Status.CANCELLED) previous.setStatus(Status.PENDING);
                found = true;
            } else if (previous.getStatus() == Status.PENDING) {
                previous.setStatus(Status.CANCELLED);
            }
        }
        if (due == null || found || !event.getEndTimeUtc().isAfter(Instant.now())) return;
        var reminder = new EventReminderEntity();
        reminder.setEvent(event);
        reminder.setUser(event.getUser());
        reminder.setRemindAtUtc(due);
        reminders.save(reminder);
    }

    public void remove(Long eventId) {
        reminders.deleteByEventId(eventId);
    }

    @Transactional
    public void deliver(EventReminderRepository.Due due, Instant now) {
        // Khóa theo cùng thứ tự với luồng sửa lịch, rồi kiểm tra lại vì job khác có thể đã gửi.
        var event = events.findOwnedForUpdate(due.getEventId(), due.getUserId()).orElse(null);
        var reminder = reminders.pending(due.getId()).orElse(null);
        if (reminder == null) return;
        if (event == null || !reminder.getRemindAtUtc().equals(dueAt(event))
                || !event.getEndTimeUtc().isAfter(now)
                || (event.getReminderMinutes() > 0 && !event.getStartTimeUtc().isAfter(now))
                || (event.getGroupId() != null && !members.isActiveMember(event.getGroupId(), due.getUserId()))) {
            reminder.setStatus(Status.CANCELLED);
            return;
        }
        publisher.publishInApp(reminder);
        reminder.setStatus(Status.SENT);
        reminder.setSentAtUtc(now);
    }
}
