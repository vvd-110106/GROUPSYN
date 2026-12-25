package com.groupsync.modules.calendar.repository;

import com.groupsync.modules.calendar.entity.EventIdempotencyKeyEntity;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface EventIdempotencyKeyRepository extends JpaRepository<EventIdempotencyKeyEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select entry from EventIdempotencyKeyEntity entry
            where entry.userId = :userId
              and entry.operation = :operation
              and entry.idempotencyKey = :idempotencyKey
            """)
    Optional<EventIdempotencyKeyEntity> findScopedForUpdate(Long userId, String operation, String idempotencyKey);

    Optional<EventIdempotencyKeyEntity> findByUserIdAndOperationAndIdempotencyKey(
            Long userId, String operation, String idempotencyKey);
}
