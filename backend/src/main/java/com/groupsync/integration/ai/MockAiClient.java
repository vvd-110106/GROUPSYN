package com.groupsync.integration.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("!staging & !prod")
public class MockAiClient implements AiClient {

    private final ObjectMapper json;

    public MockAiClient(ObjectMapper json) {
        this.json = json;
    }

    @Override
    public Output generateRecommendations(Prompt prompt) {
        var data = json.createObjectNode();
        var recommendations = data.putArray("recommendations");
        for (Candidate candidate : prompt.candidates()) {
            Locale locale = Locale.forLanguageTag("vi-VN");
            String distance = candidate.distanceKm() == null ? "chưa rõ khoảng cách"
                    : String.format(locale, "cách %.1f km", candidate.distanceKm());
            String cost = candidate.estimatedCostVnd() == null ? "chưa rõ chi phí"
                    : String.format(locale, "chi phí ước tính %,d ₫ mỗi người", candidate.estimatedCostVnd());
            recommendations.addObject().put("id", candidate.id()).put("reason", candidate.category() + ", " + distance + ", " + cost + ".");
        }
        return new Output(data, 0);
    }

    @Override
    public Output generateItinerary(ItineraryPrompt prompt) {
        var data = json.createObjectNode();
        var items = data.putArray("items");
        if (!prompt.slots().isEmpty()) {
            for (int index = 0; index < prompt.slots().size(); index++) {
                var slot = prompt.slots().get(index);
                var item = items.addObject().put("start", slot.start()).put("end", slot.end());
                if (index < prompt.places().size()) {
                    var place = prompt.places().get(index);
                    item.put("title", "Khám phá " + place.name()).put("placeId", place.id());
                } else {
                    item.put("title", "Dạo quanh khu vực và khám phá điểm mới");
                }
            }
            return new Output(data, 0);
        }
        LocalTime start = LocalTime.parse(prompt.windowStart());
        LocalTime end = LocalTime.parse(prompt.windowEnd());
        LocalTime preferred = LocalTime.of(9, 0);
        if (start.isBefore(preferred) && !end.isBefore(preferred.plusHours(2))) start = preferred;
        long available = ChronoUnit.MINUTES.between(start, end);
        LocalTime firstEnd = start.plusMinutes(Math.min(60, Math.max(1, available / 2)));
        var first = items.addObject().put("start", start.toString()).put("end", firstEnd.toString());
        if (prompt.places().isEmpty()) {
            first.put("title", "Đi dạo và khám phá khu vực");
        } else {
            var place = prompt.places().getFirst();
            first.put("title", "Ghé " + place.name()).put("placeId", place.id());
        }
        if (firstEnd.isBefore(end)) {
            LocalTime secondEnd = firstEnd.plusMinutes(Math.min(60, ChronoUnit.MINUTES.between(firstEnd, end)));
            items.addObject().put("title", "Nghỉ và chuẩn bị chặng tiếp theo").put("start", firstEnd.toString()).put("end", secondEnd.toString());
        }
        return new Output(data, 0);
    }
}
