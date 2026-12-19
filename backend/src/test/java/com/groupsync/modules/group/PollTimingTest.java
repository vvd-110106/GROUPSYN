package com.groupsync.modules.group;

import static org.assertj.core.api.Assertions.assertThat;

import com.groupsync.modules.group.entity.PollEntity;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class PollTimingTest {

    @Test
    void stopsAcceptingVotesAtTheDeadlineWithoutClosingThePoll() {
        Instant deadline = Instant.parse("2027-01-05T12:00:00Z");
        PollEntity poll = new PollEntity();
        poll.setClosesAt(deadline);

        assertThat(PollService.receivingAt(poll, deadline.minusMillis(1))).isTrue();
        assertThat(PollService.receivingAt(poll, deadline)).isFalse();
        assertThat(PollService.receivingAt(poll, deadline.plusMillis(1))).isFalse();
        assertThat(poll.getStatus()).isEqualTo(PollEntity.Status.OPEN);
        poll.setStatus(PollEntity.Status.CANCELLED);
        assertThat(PollService.receivingAt(poll, deadline.minusMillis(1))).isFalse();
    }
}
