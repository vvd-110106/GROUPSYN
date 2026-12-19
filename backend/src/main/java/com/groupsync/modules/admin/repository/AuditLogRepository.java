package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.AuditLogEntity;
import java.time.Instant;
import java.util.Collection;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AuditLogRepository extends JpaRepository<AuditLogEntity, Long> {

    boolean existsByTargetTypeAndTargetIdAndActionInAndCreatedAtGreaterThanEqual(
            String targetType,
            Long targetId,
            Collection<String> actions,
            Instant createdAt
    );

    @Query("""
            select max(log.createdAt)
            from AuditLogEntity log
            where log.targetType = :targetType
              and log.targetId = :targetId
              and log.action in :actions
            """)
    Optional<Instant> findLatestCreatedAt(
            @Param("targetType") String targetType,
            @Param("targetId") Long targetId,
            @Param("actions") Collection<String> actions
    );
}
