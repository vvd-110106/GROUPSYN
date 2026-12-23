package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PilotFeedbackRepository extends JpaRepository<PilotFeedbackEntity, Long> {

    long countByStatus(PilotFeedbackEntity.Status status);

    // Dùng LEFT JOIN để giữ nguyên phản hồi có user_id = NULL và chỉ chiếu email người gửi, tránh N+1 và tránh nạp mật khẩu băm.
    @Query(
            value = """
                    select
                        f.id as id,
                        u.email as userEmail,
                        f.category as category,
                        f.rating as rating,
                        f.message as message,
                        f.pagePath as pagePath,
                        f.status as status,
                        f.adminNote as adminNote,
                        f.createdAt as createdAt,
                        f.updatedAt as updatedAt
                    from PilotFeedbackEntity f
                    left join f.user u
                    where (:status is null or f.status = :status)
                      and (:category is null or f.category = :category)
                      and (:rating is null or f.rating = :rating)
                      and (
                            :searchPattern is null
                            or lower(f.message) like :searchPattern escape '!'
                            or lower(coalesce(f.pagePath, '')) like :searchPattern escape '!'
                            or lower(coalesce(f.adminNote, '')) like :searchPattern escape '!'
                            or lower(coalesce(u.email, '')) like :searchPattern escape '!'
                          )
                      and (:fromUtc is null or f.createdAt >= :fromUtc)
                      and (:toInclusiveUtc is null or f.createdAt <= :toInclusiveUtc)
                      and (:toExclusiveUtc is null or f.createdAt < :toExclusiveUtc)
                    """,
            countQuery = """
                    select count(f.id)
                    from PilotFeedbackEntity f
                    left join f.user u
                    where (:status is null or f.status = :status)
                      and (:category is null or f.category = :category)
                      and (:rating is null or f.rating = :rating)
                      and (
                            :searchPattern is null
                            or lower(f.message) like :searchPattern escape '!'
                            or lower(coalesce(f.pagePath, '')) like :searchPattern escape '!'
                            or lower(coalesce(f.adminNote, '')) like :searchPattern escape '!'
                            or lower(coalesce(u.email, '')) like :searchPattern escape '!'
                          )
                      and (:fromUtc is null or f.createdAt >= :fromUtc)
                      and (:toInclusiveUtc is null or f.createdAt <= :toInclusiveUtc)
                      and (:toExclusiveUtc is null or f.createdAt < :toExclusiveUtc)
                    """
    )
    Page<PilotFeedbackRow> searchAdminFeedbacks(
            @Param("status") PilotFeedbackEntity.Status status,
            @Param("category") PilotFeedbackEntity.Category category,
            @Param("rating") Byte rating,
            @Param("searchPattern") String searchPattern,
            @Param("fromUtc") Instant fromUtc,
            @Param("toInclusiveUtc") Instant toInclusiveUtc,
            @Param("toExclusiveUtc") Instant toExclusiveUtc,
            Pageable pageable
    );

    @Query("""
            select
                f.id as id,
                u.email as userEmail,
                f.category as category,
                f.rating as rating,
                f.message as message,
                f.pagePath as pagePath,
                f.status as status,
                f.adminNote as adminNote,
                f.createdAt as createdAt,
                f.updatedAt as updatedAt
            from PilotFeedbackEntity f
            left join f.user u
            where f.id = :id
            """)
    Optional<PilotFeedbackRow> findRowById(@Param("id") Long id);

    interface PilotFeedbackRow {
        Long getId();
        String getUserEmail();
        PilotFeedbackEntity.Category getCategory();
        Byte getRating();
        String getMessage();
        String getPagePath();
        PilotFeedbackEntity.Status getStatus();
        String getAdminNote();
        Instant getCreatedAt();
        Instant getUpdatedAt();
    }
}
