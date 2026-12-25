package com.groupsync.modules.notification;

import com.groupsync.modules.notification.entity.EventReminderEntity;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface EventReminderRepository extends JpaRepository<EventReminderEntity, Long> {
    interface Due {
        Long getId();
        Long getEventId();
        Long getUserId();
    }

    @Query("""
            select r.id as id, r.event.id as eventId, r.user.id as userId from EventReminderEntity r
            where r.status = 'PENDING' and r.remindAtUtc <= :now
            order by r.remindAtUtc, r.id
            """)
    List<Due> due(Instant now, Pageable batch);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from EventReminderEntity r where r.id = :id and r.status = 'PENDING'")
    Optional<EventReminderEntity> pending(Long id);

    List<EventReminderEntity> findByEventId(Long eventId);

    void deleteByEventId(Long eventId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update EventReminderEntity r set r.status = 'CANCELLED'
            where r.status = 'PENDING'
              and r.user.id = :userId
              and r.event.id in (
                  select e.id from EventEntity e
                  where e.user.id = :userId and e.groupId = :groupId
              )
            """)
    int cancelPendingForGroupMember(Long userId, Long groupId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update EventReminderEntity r set r.status = 'CANCELLED'
            where r.status = 'PENDING'
              and r.event.id in (
                  select e.id from EventEntity e
                  where e.groupId = :groupId
              )
            """)
    int cancelPendingForGroup(Long groupId);
}
