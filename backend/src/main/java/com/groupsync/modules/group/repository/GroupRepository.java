package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.GroupEntity;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GroupRepository extends JpaRepository<GroupEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from GroupEntity g where g.id = :id")
    Optional<GroupEntity> findForUpdate(Long id);

    // Gộp thông tin trưởng nhóm và đếm thành viên trong một truy vấn duy nhất để tránh lỗi N+1 và không đọc dữ liệu riêng.
    @Query(
            value = """
                    select
                        g.id as id,
                        g.name as name,
                        o.email as ownerEmail,
                        count(m.id) as memberCount,
                        g.status as status,
                        g.createdAt as createdAt
                    from GroupEntity g
                    join g.owner o
                    left join GroupMemberEntity m on m.group = g
                    where (:status is null or g.status = :status)
                      and (
                          :searchPattern is null
                          or lower(g.name) like :searchPattern escape '!'
                          or lower(o.email) like :searchPattern escape '!'
                      )
                    group by g.id, g.name, o.email, g.status, g.createdAt
                    """,
            countQuery = """
                    select count(g.id)
                    from GroupEntity g
                    join g.owner o
                    where (:status is null or g.status = :status)
                      and (
                          :searchPattern is null
                          or lower(g.name) like :searchPattern escape '!'
                          or lower(o.email) like :searchPattern escape '!'
                      )
                    """
    )
    Page<GroupMetadataRow> searchAdminMetadata(
            @Param("searchPattern") String searchPattern,
            @Param("status") GroupEntity.Status status,
            Pageable pageable
    );

    @Query("""
            select
                g.id as id,
                g.name as name,
                o.email as ownerEmail,
                count(m.id) as memberCount,
                g.status as status,
                g.createdAt as createdAt
            from GroupEntity g
            join g.owner o
            left join GroupMemberEntity m on m.group = g
            where g.id = :id
            group by g.id, g.name, o.email, g.status, g.createdAt
            """)
    Optional<GroupMetadataRow> findAdminMetadataById(@Param("id") Long id);

    interface GroupMetadataRow {
        Long getId();
        String getName();
        String getOwnerEmail();
        long getMemberCount();
        GroupEntity.Status getStatus();
        Instant getCreatedAt();
    }
}
