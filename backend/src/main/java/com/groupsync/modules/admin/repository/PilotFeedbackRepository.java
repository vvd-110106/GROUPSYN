package com.groupsync.modules.admin.repository;

import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PilotFeedbackRepository extends JpaRepository<PilotFeedbackEntity, Long> {

    long countByStatus(PilotFeedbackEntity.Status status);
}
