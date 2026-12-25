package com.groupsync.modules.itinerary;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.modules.budget.BudgetService;
import com.groupsync.modules.itinerary.entity.ItineraryEntity.Status;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

final class ItineraryData {
    private ItineraryData() {}

    record Generate(@NotBlank @Size(max = 200) String title, @NotBlank @Size(max = 200) String destination,
                    @NotNull LocalDate planDate, @Positive Long groupId,
                    @JsonDeserialize(using = BudgetService.WholeNumber.class) @PositiveOrZero @Max(BudgetService.MAX_VND) Long budgetLimit,
                    @Size(max = 12) List<@NotBlank @Size(max = 40) String> interests, LocalTime windowStart,
                    LocalTime windowEnd, @JsonDeserialize(using = BudgetService.WholeNumber.class) @Positive @Max(32767) Long participantCount) {}

    record Create(@NotBlank @Size(max = 200) String title, @Size(max = 200) String destination,
                  @NotNull LocalDate planDate, @Positive Long groupId, @Size(max = 60) List<@NotNull @Valid Activity> items) {}

    record Update(@Size(max = 200) String title, @Size(max = 200) String destination, Status status) {}

    record Activity(@Size(max = 200) String title, @Size(max = 200) String placeName, @Size(max = 300) String address,
                    Instant startTimeUtc, Instant endTimeUtc,
                    @JsonDeserialize(using = BudgetService.WholeNumber.class)
                    @PositiveOrZero @Max(BudgetService.MAX_VND) Long estimatedCost, Boolean costIsEstimated,
                    @Size(max = 100) String dataSource, @Size(max = 4000) String notes) {}

    record Reorder(@NotNull @Size(max = 60) List<@NotNull @Positive Long> itemIds) {}

    record Lock(@JsonAlias("isLocked") @NotNull Boolean locked) {}

    record Item(Long id, short sortOrder, String title, String placeName, String address,
                Instant startTimeUtc, Instant endTimeUtc, Long estimatedCost, boolean costIsEstimated,
                String dataSource, boolean locked, String notes) {
        Activity activity() {
            return new Activity(title, placeName, address, startTimeUtc, endTimeUtc, estimatedCost, costIsEstimated, dataSource, notes);
        }
    }

    record Plan(Long id, Long groupId, String title, String destination, LocalDate planDate, Status status,
                boolean aiGenerated, String promptVersion, boolean canConfirm, List<Item> items) {}
}
