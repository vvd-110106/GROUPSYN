package com.groupsync.modules.budget.entity;

import com.groupsync.modules.itinerary.entity.ItineraryEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "budget_plans")
public class BudgetPlanEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "itinerary_id", nullable = false, unique = true)
    private ItineraryEntity itinerary;

    @Column(nullable = false, columnDefinition = "CHAR(3)")
    private String currency = "VND";

    @Column(name = "budget_limit", nullable = false)
    private Long budgetLimit = 0L;

    @Column(name = "participant_count", nullable = false)
    private Short participantCount = 1;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    @PreUpdate
    void touch() {
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public ItineraryEntity getItinerary() { return itinerary; }
    public void setItinerary(ItineraryEntity itinerary) { this.itinerary = itinerary; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public Long getBudgetLimit() { return budgetLimit; }
    public void setBudgetLimit(Long budgetLimit) { this.budgetLimit = budgetLimit; }
    public Short getParticipantCount() { return participantCount; }
    public void setParticipantCount(Short participantCount) { this.participantCount = participantCount; }
    public Instant getUpdatedAt() { return updatedAt; }
}
