package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.PollEntity;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface PollRepository extends JpaRepository<PollEntity, Long> {

    List<PollEntity> findByGroupIdOrderByIdDesc(Long groupId);

    @Query("select poll.group.id from PollEntity poll where poll.id = :pollId")
    Optional<Long> findGroupId(Long pollId);
}
