package com.groupsync.modules.budget.entity;

import com.groupsync.modules.itinerary.entity.ItineraryItemEntity;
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
@Table(name = "budget_items")
public class BudgetItemEntity {

    public enum Category {
        FOOD,
        TRANSPORT,
        TICKET,
        ACCOMMODATION,
        OTHER
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "budget_plan_id", nullable = false)
    private BudgetPlanEntity budgetPlan;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "itinerary_item_id")
    private ItineraryItemEntity itineraryItem;

    @Column(nullable = false, length = 200)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Category category = Category.OTHER;

    @Column(name = "estimated_amount", nullable = false)
    private Long estimatedAmount = 0L;

    @Column(name = "actual_amount")
    private Long actualAmount;

    @Column(name = "is_estimated", nullable = false)
    private boolean estimated = true;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public BudgetPlanEntity getBudgetPlan() { return budgetPlan; }
    public void setBudgetPlan(BudgetPlanEntity budgetPlan) { this.budgetPlan = budgetPlan; }
    public ItineraryItemEntity getItineraryItem() { return itineraryItem; }
    public void setItineraryItem(ItineraryItemEntity itineraryItem) { this.itineraryItem = itineraryItem; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public Long getEstimatedAmount() { return estimatedAmount; }
    public void setEstimatedAmount(Long estimatedAmount) { this.estimatedAmount = estimatedAmount; }
    public Long getActualAmount() { return actualAmount; }
    public void setActualAmount(Long actualAmount) { this.actualAmount = actualAmount; }
    public boolean isEstimated() { return estimated; }
    public void setEstimated(boolean estimated) { this.estimated = estimated; }
    public Instant getCreatedAt() { return createdAt; }
}
