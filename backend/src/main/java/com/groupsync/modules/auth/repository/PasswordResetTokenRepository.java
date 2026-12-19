package com.groupsync.modules.auth.repository;

import com.groupsync.modules.auth.entity.PasswordResetTokenEntity;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.time.Instant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetTokenEntity, Long> {

    @Query("select token.user.id from PasswordResetTokenEntity token where token.tokenHash = :tokenHash")
    Optional<Long> findUserIdByTokenHash(String tokenHash);

    boolean existsByUserIdAndUsedAtGreaterThanEqual(Long userId, Instant issuedAt);

    @Modifying
    @Query("update PasswordResetTokenEntity token set token.usedAt = :now where token.user.id = :userId and token.usedAt is null")
    void invalidateUnused(Long userId, Instant now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select token from PasswordResetTokenEntity token where token.tokenHash = :tokenHash")
    Optional<PasswordResetTokenEntity> findForUpdate(@Param("tokenHash") String tokenHash);
}
