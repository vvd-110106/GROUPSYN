package com.groupsync.modules.notification;

import java.time.Clock;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Profile;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class ReminderJob {
    private static final Logger log = LoggerFactory.getLogger(ReminderJob.class);
    private final EventReminderRepository reminders;
    private final ReminderService service;
    private final Clock clock;
    private volatile Instant lastCompleted;

    ReminderJob(EventReminderRepository reminders, ReminderService service) {
        this(reminders, service, Clock.systemUTC());
    }

    @Autowired
    ReminderJob(EventReminderRepository reminders, ReminderService service, Clock clock) {
        this.reminders = reminders;
        this.service = service;
        this.clock = clock;
    }

    @Scheduled(fixedDelay = 15000)
    public void run() {
        runDue(clock.instant());
    }

    boolean isHealthy(Instant now) {
        // Cho phép trễ tối đa bốn chu kỳ để phát hiện job bị treo cả khi không có lịch đến hạn.
        Instant completed = lastCompleted;
        return completed != null && completed.isAfter(now.minusSeconds(60));
    }

    public void runDue(Instant now) {
        boolean failed = false;
        for (var due : reminders.due(now, PageRequest.of(0, 100))) {
            try {
                service.deliver(due, now);
            } catch (RuntimeException failure) {
                failed = true;
                log.warn("Không gửi được nhắc lịch {}, sẽ thử lại ở lượt sau ({})",
                        due.getId(), failure.getClass().getSimpleName());
            }
        }
        if (!failed) lastCompleted = now;
    }

    @EnableScheduling
    @Profile("!test")
    @org.springframework.context.annotation.Configuration(proxyBeanMethods = false)
    static class Scheduling {
        @Bean
        HealthIndicator remindersHealthIndicator(ReminderJob job, Clock clock) {
            return () -> job.isHealthy(clock.instant()) ? Health.up().build() : Health.down().build();
        }
    }
}
