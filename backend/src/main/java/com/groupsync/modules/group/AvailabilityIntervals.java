package com.groupsync.modules.group;

import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.NavigableMap;
import java.util.TreeMap;

final class AvailabilityIntervals {

    private AvailabilityIntervals() {}

    static List<Slot> merge(List<Slot> slots) {
        List<Slot> sorted = slots.stream().sorted(Comparator.comparing(Slot::startTimeUtc)).toList();
        List<Slot> merged = new ArrayList<>();
        for (Slot next : sorted) {
            if (merged.isEmpty() || next.startTimeUtc().isAfter(merged.getLast().endTimeUtc())) {
                merged.add(next);
            } else if (next.endTimeUtc().isAfter(merged.getLast().endTimeUtc())) {
                Slot previous = merged.removeLast();
                merged.add(new Slot(previous.startTimeUtc(), next.endTimeUtc()));
            }
        }
        return merged;
    }

    static List<CommonSlot> heatmap(Slot day, Collection<List<Slot>> members) {
        NavigableMap<Instant, Integer> changes = new TreeMap<>();
        changes.put(day.startTimeUtc(), 0);
        changes.put(day.endTimeUtc(), 0);
        for (List<Slot> slots : members) {
            // Gộp giờ rảnh của từng người trước để một người không bị tính hai lần khi hai khoảng đè nhau.
            for (Slot slot : merge(slots)) {
                Instant start = slot.startTimeUtc().isAfter(day.startTimeUtc()) ? slot.startTimeUtc() : day.startTimeUtc();
                Instant end = slot.endTimeUtc().isBefore(day.endTimeUtc()) ? slot.endTimeUtc() : day.endTimeUtc();
                if (start.isBefore(end)) {
                    changes.merge(start, 1, Integer::sum);
                    changes.merge(end, -1, Integer::sum);
                }
            }
        }

        List<CommonSlot> heatmap = new ArrayList<>();
        int available = 0;
        int total = members.size();
        Instant previous = day.startTimeUtc();
        for (var change : changes.entrySet()) {
            Instant time = change.getKey();
            // Tính đoạn [mốc trước, mốc hiện tại) trước khi áp thay đổi tại mốc hiện tại.
            if (previous.isBefore(time)) {
                int score = total == 0 ? 0 : (int) Math.round(100.0 * available / total);
                heatmap.add(new CommonSlot(previous, time, available, total, score));
            }
            available += change.getValue();
            previous = time;
        }
        return heatmap;
    }

    private static final long FUTURE_STEP_MILLIS = Duration.ofMinutes(15).toMillis();

    static List<CommonSlot> rank(List<CommonSlot> heatmap) {
        return heatmap.stream().filter(slot -> slot.availableCount() > 0)
                .sorted(Comparator.comparingInt(CommonSlot::availableCount).reversed()
                        .thenComparing(Comparator.comparing(CommonSlot::duration).reversed())
                        .thenComparing(CommonSlot::startTimeUtc))
                .toList();
    }

    static List<CommonSlot> rankFuture(List<CommonSlot> heatmap, Instant now) {
        // Không gợi ý mốc <= hiện tại; phần còn lại của khung giờ đang diễn ra được làm tròn lên bước 15 phút kế tiếp.
        Instant nextFutureStart = nextStepAfter(now);
        List<CommonSlot> futureSlots = new ArrayList<>();
        for (CommonSlot slot : heatmap) {
            if (slot.availableCount() <= 0 || !slot.endTimeUtc().isAfter(now)) continue;
            if (slot.startTimeUtc().isAfter(now)) {
                futureSlots.add(slot);
            } else if (nextFutureStart.isBefore(slot.endTimeUtc())) {
                futureSlots.add(new CommonSlot(nextFutureStart, slot.endTimeUtc(),
                        slot.availableCount(), slot.totalParticipants(), slot.score()));
            }
        }
        return rank(futureSlots);
    }

    static Instant nextStepAfter(Instant now) {
        long millis = now.toEpochMilli();
        long nextStep = Math.floorDiv(millis, FUTURE_STEP_MILLIS) + 1L;
        return Instant.ofEpochMilli(Math.multiplyExact(nextStep, FUTURE_STEP_MILLIS));
    }

    public record Slot(@NotNull Instant startTimeUtc, @NotNull Instant endTimeUtc) {}

    public record CommonSlot(Instant startTimeUtc, Instant endTimeUtc, int availableCount,
                             int totalParticipants, int score) {
        private Duration duration() {
            return Duration.between(startTimeUtc, endTimeUtc);
        }
    }
}
