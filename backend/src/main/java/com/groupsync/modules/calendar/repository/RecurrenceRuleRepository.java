package com.groupsync.modules.calendar.repository;

import com.groupsync.modules.calendar.entity.RecurrenceRuleEntity;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface RecurrenceRuleRepository extends JpaRepository<RecurrenceRuleEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select rule from RecurrenceRuleEntity rule where rule.id = :id and rule.user.id = :userId")
    Optional<RecurrenceRuleEntity> findOwnedForUpdate(Long id, Long userId);
}
