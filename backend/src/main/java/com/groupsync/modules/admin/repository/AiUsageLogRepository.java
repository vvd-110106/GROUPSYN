package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AiUsageLogRepository extends JpaRepository<AiUsageLogEntity, Long> {

    // Dùng mốc Instant UTC tường minh cho từng ngày để tránh lệch múi giờ giữa JVM cục bộ và cơ sở dữ liệu.
    @Query("""
            select
                coalesce(sum(case when log.createdAt >= :d0 and log.createdAt < :d1 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d1 and log.createdAt < :d2 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d2 and log.createdAt < :d3 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d3 and log.createdAt < :d4 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d4 and log.createdAt < :d5 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d5 and log.createdAt < :d6 then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :d6 and log.createdAt < :d7 then 1L else 0L end), 0L)
            from AiUsageLogEntity log
            where log.createdAt >= :d0 and log.createdAt < :d7
            """)
    List<Object[]> countBySevenUtcDays(
            @Param("d0") Instant d0,
            @Param("d1") Instant d1,
            @Param("d2") Instant d2,
            @Param("d3") Instant d3,
            @Param("d4") Instant d4,
            @Param("d5") Instant d5,
            @Param("d6") Instant d6,
            @Param("d7") Instant d7
    );
}
