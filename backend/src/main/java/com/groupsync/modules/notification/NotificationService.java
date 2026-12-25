package com.groupsync.modules.notification;

import com.groupsync.common.response.ErrorResponse;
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
        if (page < 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Số trang thông báo không hợp lệ.",
                    List.of(new ErrorResponse.FieldErrorItem("page", "Số trang phải lớn hơn hoặc bằng 0."))
            );
        }
        if (size < 1 || size > 100) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Kích thước trang thông báo phải từ 1 đến 100.",
                    List.of(new ErrorResponse.FieldErrorItem("size", "Kích thước trang phải từ 1 đến 100."))
            );
        }
        if ((long) page * size > Integer.MAX_VALUE) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Phân trang thông báo vượt quá giới hạn cho phép.",
                    List.of(new ErrorResponse.FieldErrorItem("page", "Vị trí trang vượt quá giới hạn cho phép."))
            );
        }
        var request = PageRequest.of(page, size, Sort.by("createdAt", "id").descending());
        var result = unreadOnly ? notifications.findByUserIdAndReadFalse(userId, request)
                : notifications.findByUserId(userId, request);
        long unread = Math.max(0L, unreadOnly ? result.getTotalElements() : notifications.countByUserIdAndReadFalse(userId));
        return new Inbox(result.map(Item::from).getContent(), unread, result.getTotalElements(), result.hasNext());
    }

    @Transactional
    void read(Long userId, Long id) {
        if (id == null || id <= 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mã thông báo không hợp lệ.",
                    List.of(new ErrorResponse.FieldErrorItem("id", "Mã thông báo phải là số nguyên dương."))
            );
        }
        var item = notifications.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy thông báo."));
        if (!item.isRead()) {
            item.setRead(true);
        }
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
