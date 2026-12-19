package com.groupsync.modules.notification;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;

class ReminderJobTest {
    @Test
    void stalledSchedulerIsUnhealthyUntilItCompletesAnotherBatch() {
        var job = new ReminderJob(mock(EventReminderRepository.class), mock(ReminderService.class));
        var now = Instant.parse("2035-04-01T16:50:00Z");
        job.runDue(now);
        org.junit.jupiter.api.Assertions.assertFalse(job.isHealthy(now.plusSeconds(90)));
        job.runDue(now.plusSeconds(91));
        org.junit.jupiter.api.Assertions.assertTrue(job.isHealthy(now.plusSeconds(92)));
    }

    @Test
    void failureDoesNotBlockOtherRemindersInTheBatch() {
        var reminders = mock(EventReminderRepository.class);
        var service = mock(ReminderService.class);
        var first = mock(EventReminderRepository.Due.class);
        var second = mock(EventReminderRepository.Due.class);
        Instant now = Instant.parse("2035-04-01T16:50:00Z");
        when(reminders.due(now, PageRequest.of(0, 100))).thenReturn(List.of(first, second));
        doThrow(new IllegalStateException()).when(service).deliver(first, now);
        new ReminderJob(reminders, service).runDue(now);
        verify(service).deliver(second, now);
    }
}
