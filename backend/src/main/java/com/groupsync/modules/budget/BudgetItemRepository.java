package com.groupsync.modules.budget;

import com.groupsync.modules.budget.entity.BudgetItemEntity;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

interface BudgetItemRepository extends JpaRepository<BudgetItemEntity, Long> {
    List<BudgetItemEntity> findByBudgetPlanIdOrderByIdAsc(Long planId);
    Optional<BudgetItemEntity> findByIdAndBudgetPlanId(Long id, Long planId);
}
