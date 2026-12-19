package com.groupsync.modules.calendar.repository;

import com.groupsync.modules.calendar.entity.CalendarShareEntity;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface CalendarShareRepository extends JpaRepository<CalendarShareEntity, Long> {

    List<CalendarShareEntity> findByUserIdAndRevokedAtIsNullOrderByCreatedAtDescIdDesc(Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<CalendarShareEntity> findByIdAndUserId(Long id, Long userId);

    Optional<CalendarShareEntity> findByTokenHash(String tokenHash);
}
