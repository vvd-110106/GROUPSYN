package com.groupsync.modules.user.repository;

import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.security.Role;
import jakarta.persistence.LockModeType;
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

    @Query("select user.id from UserEntity user where user.email = :email")
    Optional<Long> findIdByEmail(String email);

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
