package com.groupsync.modules.itinerary.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "itinerary_items")
public class ItineraryItemEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "itinerary_id", nullable = false)
    private ItineraryEntity itinerary;

    @Column(name = "sort_order", nullable = false)
    private Short sortOrder;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(name = "place_name", length = 200)
    private String placeName;

    @Column(length = 300)
    private String address;

    @Column(precision = 10, scale = 7)
    private BigDecimal latitude;

    @Column(precision = 10, scale = 7)
    private BigDecimal longitude;

    @Column(name = "start_time_utc", nullable = false)
    private Instant startTimeUtc;

    @Column(name = "end_time_utc", nullable = false)
    private Instant endTimeUtc;

    @Column(name = "estimated_cost", nullable = false)
    private Long estimatedCost = 0L;

    @Column(name = "cost_is_estimated", nullable = false)
    private boolean costIsEstimated = true;

    @Column(name = "data_source", length = 100)
    private String dataSource;

    @Column(name = "is_locked", nullable = false)
    private boolean locked = false;

    @Column(columnDefinition = "TEXT")
    private String notes;

    public Long getId() { return id; }
    public ItineraryEntity getItinerary() { return itinerary; }
    public void setItinerary(ItineraryEntity itinerary) { this.itinerary = itinerary; }
    public Short getSortOrder() { return sortOrder; }
    public void setSortOrder(Short sortOrder) { this.sortOrder = sortOrder; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getPlaceName() { return placeName; }
    public void setPlaceName(String placeName) { this.placeName = placeName; }
    public String getAddress() { return address; }
    public void setAddress(String address) { this.address = address; }
    public BigDecimal getLatitude() { return latitude; }
    public void setLatitude(BigDecimal latitude) { this.latitude = latitude; }
    public BigDecimal getLongitude() { return longitude; }
    public void setLongitude(BigDecimal longitude) { this.longitude = longitude; }
    public Instant getStartTimeUtc() { return startTimeUtc; }
    public void setStartTimeUtc(Instant startTimeUtc) { this.startTimeUtc = startTimeUtc; }
    public Instant getEndTimeUtc() { return endTimeUtc; }
    public void setEndTimeUtc(Instant endTimeUtc) { this.endTimeUtc = endTimeUtc; }
    public Long getEstimatedCost() { return estimatedCost; }
    public void setEstimatedCost(Long estimatedCost) { this.estimatedCost = estimatedCost; }
    public boolean isCostIsEstimated() { return costIsEstimated; }
    public void setCostIsEstimated(boolean costIsEstimated) { this.costIsEstimated = costIsEstimated; }
    public String getDataSource() { return dataSource; }
    public void setDataSource(String dataSource) { this.dataSource = dataSource; }
    public boolean isLocked() { return locked; }
    public void setLocked(boolean locked) { this.locked = locked; }
    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }
}
