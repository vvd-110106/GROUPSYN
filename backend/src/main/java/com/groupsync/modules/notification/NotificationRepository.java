package com.groupsync.modules.notification;

import com.groupsync.modules.notification.entity.NotificationEntity;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface NotificationRepository extends JpaRepository<NotificationEntity, Long> {
    Page<NotificationEntity> findByUserId(Long userId, Pageable page);
    Page<NotificationEntity> findByUserIdAndReadFalse(Long userId, Pageable page);
    long countByUserIdAndReadFalse(Long userId);
    Optional<NotificationEntity> findByIdAndUserId(Long id, Long userId);
    boolean existsByIdempotencyKey(String key);

    @Modifying
    @Query("update NotificationEntity n set n.read = true where n.user.id = :userId and n.read = false")
    int readAll(Long userId);
}
