package com.groupsync.modules.calendar.repository;

import com.groupsync.modules.calendar.entity.EventEntity;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface EventRepository extends JpaRepository<EventEntity, Long> {

    @Query("""
            select event from EventEntity event
            where event.user.id = :userId
              and (:from is null or event.endTimeUtc > :from)
              and (:to is null or event.startTimeUtc < :to)
            order by event.startTimeUtc, event.id
            """)
    List<EventEntity> findInRange(Long userId, Instant from, Instant to);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select event from EventEntity event where event.id = :id and event.user.id = :userId")
    Optional<EventEntity> findOwnedForUpdate(Long id, Long userId);

    Optional<EventEntity> findByIdAndUserId(Long id, Long userId);

    List<EventEntity> findByUserIdAndStatusNotOrderByStartTimeUtcAscIdAsc(Long userId, EventEntity.Status status);
}
