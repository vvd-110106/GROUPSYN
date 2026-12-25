package com.groupsync.modules.user.repository;

import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.security.Role;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<UserEntity, Long> {

    Optional<UserEntity> findByEmail(String email);

    boolean existsByRole(Role role);

    long countByStatus(UserEntity.Status status);

    @Query("""
            select
                coalesce(sum(case when user.createdAt >= :d0 and user.createdAt < :d1 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d1 and user.createdAt < :d2 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d2 and user.createdAt < :d3 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d3 and user.createdAt < :d4 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d4 and user.createdAt < :d5 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d5 and user.createdAt < :d6 then 1L else 0L end), 0L),
                coalesce(sum(case when user.createdAt >= :d6 and user.createdAt < :d7 then 1L else 0L end), 0L)
            from UserEntity user
            where user.createdAt >= :d0 and user.createdAt < :d7
            """)
    List<Object[]> countCreatedBySevenUtcDays(
            @Param("d0") Instant d0,
            @Param("d1") Instant d1,
            @Param("d2") Instant d2,
            @Param("d3") Instant d3,
            @Param("d4") Instant d4,
            @Param("d5") Instant d5,
            @Param("d6") Instant d6,
            @Param("d7") Instant d7
    );

    @Query("select user.id from UserEntity user where user.email = :email")
    Optional<Long> findIdByEmail(String email);

    @Query("select user.role from UserEntity user where user.id = :id")
    Optional<Role> findRoleById(@Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select user from UserEntity user where user.id = :id")
    Optional<UserEntity> findForUpdate(@Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select user from UserEntity user where user.role = :role and user.status = :status order by user.id")
    List<UserEntity> findAllByRoleAndStatusForUpdate(
            @Param("role") Role role,
            @Param("status") UserEntity.Status status
    );

    @Query("""
            select user
            from UserEntity user
            where (:status is null or user.status = :status)
              and (:role is null or user.role = :role)
              and (
                  :searchPattern is null
                  or lower(user.email) like :searchPattern escape '!'
                  or lower(user.fullName) like :searchPattern escape '!'
              )
            """)
    Page<UserEntity> searchAdminUsers(
            @Param("searchPattern") String searchPattern,
            @Param("status") UserEntity.Status status,
            @Param("role") Role role,
            Pageable pageable
    );
}
