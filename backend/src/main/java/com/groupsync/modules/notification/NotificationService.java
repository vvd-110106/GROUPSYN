package com.groupsync.modules.notification;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.notification.entity.NotificationEntity;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationService {
    private final NotificationRepository notifications;

    NotificationService(NotificationRepository notifications) {
        this.notifications = notifications;
    }

    @Transactional(readOnly = true)
    Inbox list(Long userId, boolean unreadOnly, int page, int size) {
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Phân trang thông báo không hợp lệ.");
        }
        var request = PageRequest.of(page, size, Sort.by("createdAt", "id").descending());
        var result = unreadOnly ? notifications.findByUserIdAndReadFalse(userId, request)
                : notifications.findByUserId(userId, request);
        long unread = unreadOnly ? result.getTotalElements() : notifications.countByUserIdAndReadFalse(userId);
        return new Inbox(result.map(Item::from).getContent(), unread, result.getTotalElements(), result.hasNext());
    }

    @Transactional
    void read(Long userId, Long id) {
        var item = notifications.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy thông báo."));
        item.setRead(true);
    }

    @Transactional
    int readAll(Long userId) {
        return notifications.readAll(userId);
    }

    record Inbox(List<Item> items, long unreadCount, long totalItems, boolean hasNext) {}

    record Item(Long id, NotificationEntity.Type type, String title, String body, boolean read,
                String referenceType, Long referenceId, Instant createdAt) {
        static Item from(NotificationEntity n) {
            return new Item(n.getId(), n.getType(), n.getTitle(), n.getBody(), n.isRead(),
                    n.getReferenceType(), n.getReferenceId(), n.getCreatedAt());
        }
    }
}
