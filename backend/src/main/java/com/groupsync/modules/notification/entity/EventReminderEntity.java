package com.groupsync.modules.notification.entity;

import com.groupsync.modules.calendar.entity.EventEntity;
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
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "event_reminders")
public class EventReminderEntity {

    public enum Status {
        PENDING,
        SENT,
        CANCELLED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "event_id", nullable = false)
    private EventEntity event;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserEntity user;

    @Column(name = "remind_at_utc", nullable = false)
    private Instant remindAtUtc;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Status status = Status.PENDING;

    @Column(name = "sent_at_utc")
    private Instant sentAtUtc;

    public Long getId() { return id; }
    public EventEntity getEvent() { return event; }
    public void setEvent(EventEntity event) { this.event = event; }
    public UserEntity getUser() { return user; }
    public void setUser(UserEntity user) { this.user = user; }
    public Instant getRemindAtUtc() { return remindAtUtc; }
    public void setRemindAtUtc(Instant remindAtUtc) { this.remindAtUtc = remindAtUtc; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public Instant getSentAtUtc() { return sentAtUtc; }
    public void setSentAtUtc(Instant sentAtUtc) { this.sentAtUtc = sentAtUtc; }
}
