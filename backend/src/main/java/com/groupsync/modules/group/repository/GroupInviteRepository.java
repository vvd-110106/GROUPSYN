package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.GroupInviteEntity;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface GroupInviteRepository extends JpaRepository<GroupInviteEntity, Long> {

    Optional<GroupInviteEntity> findByIdAndGroupId(Long id, Long groupId);

    Optional<GroupInviteEntity> findByTokenHash(String tokenHash);

    @Query("select i.group.id from GroupInviteEntity i where i.tokenHash = :tokenHash")
    Optional<Long> findGroupId(String tokenHash);

    @Query("""
            select i from GroupInviteEntity i where i.group.id = :groupId
            and i.revokedAt is null and i.expiresAt > :now
            and (i.maxUses is null or i.usedCount < i.maxUses)
            order by i.id desc
            """)
    List<GroupInviteEntity> findActiveInvites(Long groupId, Instant now);

    @Modifying
    @Query("update GroupInviteEntity i set i.revokedAt = :now where i.group.id = :groupId and i.revokedAt is null")
    void revokeAll(Long groupId, Instant now);
}
