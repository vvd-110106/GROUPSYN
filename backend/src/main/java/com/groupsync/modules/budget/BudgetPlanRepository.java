package com.groupsync.modules.budget;

import com.groupsync.modules.budget.entity.BudgetPlanEntity;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BudgetPlanRepository extends JpaRepository<BudgetPlanEntity, Long> {
    Optional<BudgetPlanEntity> findByItineraryId(Long itineraryId);
}
