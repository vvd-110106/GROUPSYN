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
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "events")
public class EventEntity {

    public enum Category {
        WORK,
        STUDY,
        PERSONAL,
        GROUP,
        HEALTH,
        OTHER
    }

    public enum Status {
        SCHEDULED,
        COMPLETED,
        CANCELLED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserEntity user;

    @Column(name = "group_id")
    private Long groupId;

    @Column(name = "source_poll_id")
    private Long sourcePollId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "recurrence_rule_id")
    private RecurrenceRuleEntity recurrenceRule;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(length = 255)
    private String location;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Category category = Category.PERSONAL;

    @Column(name = "start_time_utc", nullable = false)
    private Instant startTimeUtc;

    @Column(name = "end_time_utc", nullable = false)
    private Instant endTimeUtc;

    @Column(nullable = false, length = 64)
    private String timezone = "Asia/Ho_Chi_Minh";

    @Column(name = "is_all_day", nullable = false)
    private boolean allDay = false;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Status status = Status.SCHEDULED;

    @Column(name = "reminder_minutes")
    private Short reminderMinutes = 15;

    @Column(name = "membership_revoked", nullable = false)
    private boolean membershipRevoked = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public UserEntity getUser() { return user; }
    public void setUser(UserEntity user) { this.user = user; }
    public Long getGroupId() { return groupId; }
    public void setGroupId(Long groupId) { this.groupId = groupId; }
    public Long getSourcePollId() { return sourcePollId; }
    public void setSourcePollId(Long sourcePollId) { this.sourcePollId = sourcePollId; }
    public RecurrenceRuleEntity getRecurrenceRule() { return recurrenceRule; }
    public void setRecurrenceRule(RecurrenceRuleEntity recurrenceRule) { this.recurrenceRule = recurrenceRule; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getLocation() { return location; }
    public void setLocation(String location) { this.location = location; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public Instant getStartTimeUtc() { return startTimeUtc; }
    public void setStartTimeUtc(Instant startTimeUtc) { this.startTimeUtc = startTimeUtc; }
    public Instant getEndTimeUtc() { return endTimeUtc; }
    public void setEndTimeUtc(Instant endTimeUtc) { this.endTimeUtc = endTimeUtc; }
    public String getTimezone() { return timezone; }
    public void setTimezone(String timezone) { this.timezone = timezone; }
    public boolean isAllDay() { return allDay; }
    public void setAllDay(boolean allDay) { this.allDay = allDay; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public Short getReminderMinutes() { return reminderMinutes; }
    public void setReminderMinutes(Short reminderMinutes) { this.reminderMinutes = reminderMinutes; }
    public boolean isMembershipRevoked() { return membershipRevoked; }
    public void setMembershipRevoked(boolean membershipRevoked) { this.membershipRevoked = membershipRevoked; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
