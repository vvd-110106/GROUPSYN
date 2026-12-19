package com.groupsync.integration.ai;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

public interface AiClient {
    Output generateRecommendations(Prompt prompt);
    Output generateItinerary(ItineraryPrompt prompt);

    record Prompt(String version, String interest, List<Candidate> candidates) {}

    record Candidate(String id, String category, Double distanceKm, Long estimatedCostVnd, Boolean indoor) {}

    record ItineraryPrompt(String version, String planDate, String windowStart, String windowEnd, Long budgetLimit, List<String> interests,
                           List<ItineraryPlace> places, @JsonInclude(JsonInclude.Include.NON_EMPTY) List<ItinerarySlot> slots) {
        public ItineraryPrompt(String version, String planDate, String windowStart, String windowEnd, Long budgetLimit,
                               List<String> interests, List<ItineraryPlace> places) {
            this(version, planDate, windowStart, windowEnd, budgetLimit, interests, places, List.of());
        }
    }
    record ItinerarySlot(String start, String end) {}

    record ItineraryPlace(String id, String name, String category, long estimatedCostVnd) {}

    record Output(JsonNode data, int tokens) {}
}
