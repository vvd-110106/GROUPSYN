package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.PollOptionEntity;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PollOptionRepository extends JpaRepository<PollOptionEntity, Long> {

    List<PollOptionEntity> findByPollIdInOrderById(Collection<Long> pollIds);
}
