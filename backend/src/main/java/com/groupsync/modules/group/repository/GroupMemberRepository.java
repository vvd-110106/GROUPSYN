package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.GroupMemberEntity;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface GroupMemberRepository extends JpaRepository<GroupMemberEntity, Long> {

    Optional<GroupMemberEntity> findByGroupIdAndUserId(Long groupId, Long userId);

    @Query("""
            select count(m) > 0 from GroupMemberEntity m where m.group.id = :groupId and m.user.id = :userId
            and m.group.deletedAt is null and m.group.status = 'ACTIVE'
            """)
    boolean isActiveMember(Long groupId, Long userId);

    @Query("""
            select m.group.id from GroupMemberEntity m where m.user.id = :userId
            and m.group.deletedAt is null and m.group.status = 'ACTIVE'
            """)
    List<Long> findActiveGroupIds(Long userId);

    @Query("""
            select m from GroupMemberEntity m join fetch m.group g
            where m.user.id = :userId and g.deletedAt is null and g.status = 'ACTIVE'
            order by g.createdAt desc, g.id desc
            """)
    List<GroupMemberEntity> findActiveMemberships(Long userId);

    @Query("""
            select m from GroupMemberEntity m join fetch m.user
            where m.group.id in :groupIds order by m.id
            """)
    List<GroupMemberEntity> findMembers(Collection<Long> groupIds);
}
