package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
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

    // Gom toàn bộ chỉ số KPI và số lượt hôm nay bằng một truy vấn tổng hợp trên mốc UTC tường minh để tránh N+1.
    @Query("""
            select
                count(log.id),
                coalesce(sum(case when log.httpStatus >= 200 and log.httpStatus < 300 and log.errorCode is null then 1L else 0L end), 0L),
                coalesce(sum(case when log.httpStatus >= 400 or log.errorCode is not null then 1L else 0L end), 0L),
                coalesce(sum(case when log.httpStatus = 429 or log.errorCode in ('AI_QUOTA_EXCEEDED', 'GEMINI_RATE_LIMITED') then 1L else 0L end), 0L),
                coalesce(sum(case when log.provider = :fallback then 1L else 0L end), 0L),
                coalesce(sum(case when log.provider = :gemini then 1L else 0L end), 0L),
                coalesce(sum(case when log.provider = :mock then 1L else 0L end), 0L),
                coalesce(sum(log.latencyMs), 0L),
                coalesce(sum(log.estimatedTokens), 0L),
                coalesce(sum(case when log.createdAt >= :todayStartUtc then 1L else 0L end), 0L),
                coalesce(sum(case when log.createdAt >= :todayStartUtc and log.provider = :gemini then 1L else 0L end), 0L)
            from AiUsageLogEntity log
            where log.createdAt >= :fromUtc and log.createdAt < :toUtc
            """)
    List<Object[]> aggregateWindowSummary(
            @Param("fromUtc") Instant fromUtc,
            @Param("todayStartUtc") Instant todayStartUtc,
            @Param("toUtc") Instant toUtc,
            @Param("gemini") AiUsageLogEntity.Provider gemini,
            @Param("mock") AiUsageLogEntity.Provider mock,
            @Param("fallback") AiUsageLogEntity.Provider fallback
    );

    // Chỉ chiếu 5 cột nhẹ để gom chuỗi theo ngày UTC trong Java, tránh lệch múi giờ hàm DATE của H2 và MySQL.
    @Query("""
            select
                log.provider as provider,
                log.httpStatus as httpStatus,
                log.latencyMs as latencyMs,
                log.errorCode as errorCode,
                log.createdAt as createdAt
            from AiUsageLogEntity log
            where log.createdAt >= :fromUtc and log.createdAt < :toUtc
            """)
    List<DailyMetricRow> findDailyMetricRows(
            @Param("fromUtc") Instant fromUtc,
            @Param("toUtc") Instant toUtc
    );

    // Chỉ chiếu metadata kỹ thuật của log AI, tuyệt đối không join user hay trả thông tin định danh cá nhân.
    @Query("""
            select
                log.id as id,
                log.featureType as featureType,
                log.provider as provider,
                log.modelName as modelName,
                log.promptVersion as promptVersion,
                log.httpStatus as httpStatus,
                log.latencyMs as latencyMs,
                log.estimatedTokens as estimatedTokens,
                log.errorCode as errorCode,
                log.createdAt as createdAt
            from AiUsageLogEntity log
            where log.createdAt >= :fromUtc
              and log.createdAt < :toUtc
              and (:provider is null or log.provider = :provider)
              and (:featureType is null or log.featureType = :featureType)
            order by log.createdAt desc, log.id desc
            """)
    List<RecentAiLogRow> findRecentMetadata(
            @Param("fromUtc") Instant fromUtc,
            @Param("toUtc") Instant toUtc,
            @Param("provider") AiUsageLogEntity.Provider provider,
            @Param("featureType") AiUsageLogEntity.FeatureType featureType,
            Pageable pageable
    );

    interface DailyMetricRow {
        AiUsageLogEntity.Provider getProvider();
        Short getHttpStatus();
        Integer getLatencyMs();
        String getErrorCode();
        Instant getCreatedAt();
    }

    interface RecentAiLogRow {
        Long getId();
        AiUsageLogEntity.FeatureType getFeatureType();
        AiUsageLogEntity.Provider getProvider();
        String getModelName();
        String getPromptVersion();
        Short getHttpStatus();
        Integer getLatencyMs();
        Integer getEstimatedTokens();
        String getErrorCode();
        Instant getCreatedAt();
    }
}
