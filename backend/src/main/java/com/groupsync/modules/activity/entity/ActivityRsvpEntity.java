package com.groupsync.modules.activity.entity;

import com.groupsync.modules.itinerary.entity.ItineraryEntity;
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
@Table(name = "activity_rsvps")
public class ActivityRsvpEntity {

    public enum Response {
        GOING,
        MAYBE,
        DECLINED,
        PENDING
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "itinerary_id", nullable = false)
    private ItineraryEntity itinerary;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserEntity user;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Response response = Response.PENDING;

    @Column(length = 255)
    private String note;

    @Column(name = "responded_at", nullable = false)
    private Instant respondedAt;

    @PrePersist
    @PreUpdate
    void touch() {
        this.respondedAt = Instant.now();
    }

    public Long getId() { return id; }
    public ItineraryEntity getItinerary() { return itinerary; }
    public void setItinerary(ItineraryEntity itinerary) { this.itinerary = itinerary; }
    public UserEntity getUser() { return user; }
    public void setUser(UserEntity user) { this.user = user; }
    public Response getResponse() { return response; }
    public void setResponse(Response response) { this.response = response; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Instant getRespondedAt() { return respondedAt; }
}
