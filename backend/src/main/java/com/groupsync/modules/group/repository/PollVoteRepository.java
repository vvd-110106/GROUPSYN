package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.PollVoteEntity;
import java.time.Instant;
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

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update PollVoteEntity vote set vote.revokedAt = :now
            where vote.revokedAt is null
              and vote.user.id = :userId
              and vote.poll.id in (
                  select poll.id from PollEntity poll where poll.group.id = :groupId and poll.status = 'OPEN'
              )
            """)
    int invalidateOpenPollVotes(Long groupId, Long userId, Instant now);
}
