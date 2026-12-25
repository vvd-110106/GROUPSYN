package com.groupsync.modules.notification;

import com.groupsync.integration.notification.NotificationPublisher;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.notification.entity.EventReminderEntity;
import com.groupsync.modules.notification.entity.EventReminderEntity.Status;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReminderService {
    static final Duration ON_TIME_GRACE_WINDOW = Duration.ofMinutes(2);

    private final EventReminderRepository reminders;
    private final EventRepository events;
    private final GroupMemberRepository members;
    private final NotificationPublisher publisher;
    private final Clock clock;

    ReminderService(EventReminderRepository reminders, EventRepository events,
                    GroupMemberRepository members, NotificationPublisher publisher, Clock clock) {
        this.reminders = reminders;
        this.events = events;
        this.members = members;
        this.publisher = publisher;
        this.clock = clock;
    }

    private static Instant dueAt(EventEntity event) {
        if (event.getStatus() != EventEntity.Status.SCHEDULED || event.getReminderMinutes() == null) return null;
        return event.getStartTimeUtc().minus(event.getReminderMinutes(), ChronoUnit.MINUTES);
    }

    public void schedule(EventEntity event) {
        Instant now = clock.instant();
        Instant due = dueAt(event);
        boolean found = false;
        for (var previous : reminders.findByEventId(event.getId())) {
            if (previous.getRemindAtUtc().equals(due) && previous.getUser().getId().equals(event.getUser().getId())) {
                // Khi đổi lại giờ cũ, chỉ khôi phục lần nhắc chưa từng gửi nếu mốc nhắc vẫn còn ở tương lai.
                if (previous.getStatus() == Status.CANCELLED && due != null && due.isAfter(now)) {
                    previous.setStatus(Status.PENDING);
                }
                found = true;
            } else if (previous.getStatus() == Status.PENDING) {
                previous.setStatus(Status.CANCELLED);
            }
        }
        // Không âm thầm tạo reminder PENDING quá hạn khi mốc nhắc đã trôi qua.
        if (due == null || found || !event.getEndTimeUtc().isAfter(now) || !due.isAfter(now)) return;
        var reminder = new EventReminderEntity();
        reminder.setEvent(event);
        reminder.setUser(event.getUser());
        reminder.setRemindAtUtc(due);
        reminders.save(reminder);
    }

    public void remove(Long eventId) {
        reminders.deleteByEventId(eventId);
    }

    public void cancelPendingForGroupMember(Long userId, Long groupId) {
        reminders.cancelPendingForGroupMember(userId, groupId);
    }

    public void cancelPendingForGroup(Long groupId) {
        reminders.cancelPendingForGroup(groupId);
    }

    public void restoreFutureForGroupMember(Long userId, Long groupId, Instant now) {
        // Chỉ khôi phục đúng các sự kiện từng bị thu hồi khi rời nhóm và hiện vẫn ở tương lai;
        // không đụng vào sự kiện đã qua trong thời gian rời nhóm hoặc sự kiện đã bị hủy/đóng.
        for (EventEntity revokedFuture : events
                .findByUserIdAndGroupIdAndMembershipRevokedTrueAndStartTimeUtcAfter(userId, groupId, now)) {
            revokedFuture.setMembershipRevoked(false);
            schedule(revokedFuture);
        }
    }

    @Transactional
    public void deliver(EventReminderRepository.Due due, Instant now) {
        // Khóa theo cùng thứ tự với luồng sửa lịch, rồi kiểm tra lại vì job khác có thể đã gửi.
        var event = events.findOwnedForUpdate(due.getEventId(), due.getUserId()).orElse(null);
        var reminder = reminders.pending(due.getId()).orElse(null);
        if (reminder == null) return;
        boolean expiredBeforeStart = event != null && event.getReminderMinutes() != null
                && event.getReminderMinutes() > 0 && !event.getStartTimeUtc().isAfter(now);
        // Với nhắc đúng giờ (0 phút), chỉ cho phép cửa sổ trễ tối đa 2 phút cho worker.
        boolean exceededOnTimeGrace = event != null && event.getReminderMinutes() != null
                && event.getReminderMinutes() == 0
                && now.isAfter(event.getStartTimeUtc().plus(ON_TIME_GRACE_WINDOW));
        if (event == null || event.isMembershipRevoked()
                || !reminder.getRemindAtUtc().equals(dueAt(event))
                || !event.getEndTimeUtc().isAfter(now)
                || expiredBeforeStart
                || exceededOnTimeGrace
                || (event.getGroupId() != null && !members.isActiveMember(event.getGroupId(), due.getUserId()))) {
            reminder.setStatus(Status.CANCELLED);
            return;
        }
        publisher.publishInApp(reminder);
        reminder.setStatus(Status.SENT);
        reminder.setSentAtUtc(now);
    }
}
