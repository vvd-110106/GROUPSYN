package com.groupsync.modules.calendar.entity;

import com.groupsync.modules.user.entity.UserEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "recurrence_rules")
public class RecurrenceRuleEntity {

    public enum Frequency {
        DAILY,
        WEEKLY
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserEntity user;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Frequency frequency;

    @Column(name = "interval_value", nullable = false)
    private Short intervalValue = 1;

    @Column(name = "days_of_week", length = 32)
    private String daysOfWeek;

    @Column(name = "max_occurrences")
    private Short maxOccurrences;

    @Column(name = "until_date_utc")
    private Instant untilDateUtc;

    @Column(name = "has_deleted_occurrences", nullable = false)
    private boolean hasDeletedOccurrences = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public UserEntity getUser() { return user; }
    public void setUser(UserEntity user) { this.user = user; }
    public Frequency getFrequency() { return frequency; }
    public void setFrequency(Frequency frequency) { this.frequency = frequency; }
    public Short getIntervalValue() { return intervalValue; }
    public void setIntervalValue(Short intervalValue) { this.intervalValue = intervalValue; }
    public String getDaysOfWeek() { return daysOfWeek; }
    public void setDaysOfWeek(String daysOfWeek) { this.daysOfWeek = daysOfWeek; }
    public Short getMaxOccurrences() { return maxOccurrences; }
    public void setMaxOccurrences(Short maxOccurrences) { this.maxOccurrences = maxOccurrences; }
    public Instant getUntilDateUtc() { return untilDateUtc; }
    public void setUntilDateUtc(Instant untilDateUtc) { this.untilDateUtc = untilDateUtc; }
    public boolean isHasDeletedOccurrences() { return hasDeletedOccurrences; }
    public void setHasDeletedOccurrences(boolean hasDeletedOccurrences) { this.hasDeletedOccurrences = hasDeletedOccurrences; }
    public Instant getCreatedAt() { return createdAt; }
}
