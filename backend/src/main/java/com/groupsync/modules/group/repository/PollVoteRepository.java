package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.PollVoteEntity;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface PollVoteRepository extends JpaRepository<PollVoteEntity, Long> {

    List<PollVoteEntity> findByPollIdIn(Collection<Long> pollIds);

    @Modifying
    @Query("delete from PollVoteEntity vote where vote.poll.id = :pollId and vote.voterKey = :voterKey")
    void deleteSelection(Long pollId, String voterKey);
}
