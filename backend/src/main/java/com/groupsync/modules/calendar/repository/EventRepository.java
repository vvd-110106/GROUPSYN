package com.groupsync.modules.calendar.repository;

import com.groupsync.modules.calendar.entity.EventEntity;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface EventRepository extends JpaRepository<EventEntity, Long> {

    @Query("""
            select event from EventEntity event
            left join fetch event.recurrenceRule
            where event.user.id = :userId
              and (:from is null or event.endTimeUtc > :from)
              and (:to is null or event.startTimeUtc < :to)
            order by event.startTimeUtc, event.id
            """)
    List<EventEntity> findInRange(Long userId, Instant from, Instant to);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select event from EventEntity event where event.id = :id and event.user.id = :userId")
    Optional<EventEntity> findOwnedForUpdate(Long id, Long userId);

    @Query("""
            select event.id as eventId, rule.id as recurrenceRuleId
            from EventEntity event
            left join event.recurrenceRule rule
            where event.id = :id and event.user.id = :userId
            """)
    Optional<EventRuleRef> findOwnedRuleRef(Long id, Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select event from EventEntity event
            where event.recurrenceRule.id = :recurrenceRuleId
              and event.user.id = :userId
            order by event.id asc
            """)
    List<EventEntity> findOwnedSeriesForUpdate(Long recurrenceRuleId, Long userId);

    @Query("""
            select event from EventEntity event
            left join fetch event.recurrenceRule
            where event.id = :id and event.user.id = :userId
            """)
    Optional<EventEntity> findByIdAndUserId(Long id, Long userId);

    List<EventEntity> findByUserIdAndStatusNotOrderByStartTimeUtcAscIdAsc(Long userId, EventEntity.Status status);

    List<EventEntity> findByUserIdAndGroupIdAndStartTimeUtcAfter(Long userId, Long groupId, Instant now);

    List<EventEntity> findByUserIdAndGroupIdAndMembershipRevokedTrueAndStartTimeUtcAfter(
            Long userId, Long groupId, Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update EventEntity e set e.membershipRevoked = true
            where e.user.id = :userId and e.groupId = :groupId and e.startTimeUtc > :now
            """)
    int revokeFutureGroupEventsForMember(Long userId, Long groupId, Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update EventEntity e set e.membershipRevoked = true
            where e.groupId = :groupId and e.startTimeUtc > :now
            """)
    int revokeFutureGroupEventsForGroup(Long groupId, Instant now);

    long countByRecurrenceRuleId(Long recurrenceRuleId);

    @Query("""
            select event.recurrenceRule.id as recurrenceRuleId, count(event) as total
            from EventEntity event
            where event.user.id = :userId
              and event.recurrenceRule.id in :ruleIds
            group by event.recurrenceRule.id
            """)
    List<SeriesCount> countSeriesByRuleIds(Long userId, Collection<Long> ruleIds);

    interface SeriesCount {
        Long getRecurrenceRuleId();
        long getTotal();
    }

    interface EventRuleRef {
        Long getEventId();
        Long getRecurrenceRuleId();
    }
}
