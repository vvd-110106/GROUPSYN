package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.AuditLogEntity;
import java.time.Instant;
import java.util.Collection;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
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

    // Join trực tiếp sang actor và chỉ chiếu các cột cần hiển thị để tránh N+1 và không nạp passwordHash hay metadata thừa.
    @Query(
            value = """
                    select
                        log.id as id,
                        actor.email as actorEmail,
                        log.action as action,
                        log.targetType as targetType,
                        log.targetId as targetId,
                        log.reason as reason,
                        log.createdAt as createdAt
                    from AuditLogEntity log
                    join log.actor actor
                    where (:action is null or log.action = :action)
                      and (:targetType is null or log.targetType = :targetType)
                      and (:actorPattern is null or lower(actor.email) like :actorPattern escape '!')
                      and (:fromUtc is null or log.createdAt >= :fromUtc)
                      and (:toInclusiveUtc is null or log.createdAt <= :toInclusiveUtc)
                      and (:toExclusiveUtc is null or log.createdAt < :toExclusiveUtc)
                    """,
            countQuery = """
                    select count(log.id)
                    from AuditLogEntity log
                    join log.actor actor
                    where (:action is null or log.action = :action)
                      and (:targetType is null or log.targetType = :targetType)
                      and (:actorPattern is null or lower(actor.email) like :actorPattern escape '!')
                      and (:fromUtc is null or log.createdAt >= :fromUtc)
                      and (:toInclusiveUtc is null or log.createdAt <= :toInclusiveUtc)
                      and (:toExclusiveUtc is null or log.createdAt < :toExclusiveUtc)
                    """
    )
    Page<AuditLogRow> searchAuditLogs(
            @Param("action") String action,
            @Param("targetType") String targetType,
            @Param("actorPattern") String actorPattern,
            @Param("fromUtc") Instant fromUtc,
            @Param("toInclusiveUtc") Instant toInclusiveUtc,
            @Param("toExclusiveUtc") Instant toExclusiveUtc,
            Pageable pageable
    );

    interface AuditLogRow {
        Long getId();
        String getActorEmail();
        String getAction();
        String getTargetType();
        Long getTargetId();
        String getReason();
        Instant getCreatedAt();
    }
}
