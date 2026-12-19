package com.groupsync.modules.group;

import static org.assertj.core.api.Assertions.assertThat;

import com.groupsync.modules.group.AvailabilityIntervals.CommonSlot;
import com.groupsync.modules.group.AvailabilityIntervals.Slot;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

class AvailabilityIntervalsTest {

    private static final Instant ORIGIN = Instant.parse("2027-01-12T12:00:00Z");

    @Test
    void touchingDisjointAndMissingSlotsNeverCountAsCommonTime() {
        List<CommonSlot> heatmap = AvailabilityIntervals.heatmap(slot(0, 240),
                List.of(List.of(slot(0, 120)), List.of(slot(120, 180)), List.of()));

        assertThat(heatmap).extracting(CommonSlot::availableCount).containsExactly(1, 1, 0);
        assertThat(heatmap).allMatch(slot -> slot.startTimeUtc().isBefore(slot.endTimeUtc()));
        assertThat(AvailabilityIntervals.rank(heatmap)).hasSize(2)
                .allMatch(slot -> slot.totalParticipants() == 3 && slot.score() == 33);
        assertThat(AvailabilityIntervals.rank(AvailabilityIntervals.heatmap(slot(0, 60), List.of(List.of(), List.of()))))
                .isEmpty();
    }

    @Test
    void findsOneMinuteOfOverlapWhenOffsetsDiffer() {
        Slot local = new Slot(OffsetDateTime.parse("2027-01-12T18:59:00+07:00").toInstant(), ORIGIN.plusSeconds(60));
        Slot offset = new Slot(OffsetDateTime.parse("2027-01-12T13:00:00+01:00").toInstant(), ORIGIN.plusSeconds(120));

        List<CommonSlot> ranked = AvailabilityIntervals.rank(
                AvailabilityIntervals.heatmap(slot(-1, 2), List.of(List.of(local), List.of(offset))));

        assertThat(ranked.getFirst()).isEqualTo(new CommonSlot(ORIGIN, ORIGIN.plusSeconds(60), 2, 2, 100));
    }

    @Test
    void mergesRedundantIntervalsAndRanksByCountDurationThenStart() {
        assertThat(AvailabilityIntervals.merge(List.of(slot(10, 30), slot(0, 15), slot(30, 31), slot(35, 40))))
                .containsExactly(slot(0, 31), slot(35, 40));
        List<CommonSlot> ranked = AvailabilityIntervals.rank(AvailabilityIntervals.heatmap(slot(0, 50),
                List.of(List.of(slot(0, 20), slot(30, 35), slot(40, 50)),
                        List.of(slot(5, 6), slot(30, 35), slot(45, 50)))));

        assertThat(ranked).extracting(CommonSlot::startTimeUtc)
                .startsWith(slot(30, 35).startTimeUtc(), slot(45, 50).startTimeUtc(), slot(5, 6).startTimeUtc());
    }

    @Test
    void sweepMatchesDirectCountingAcrossGeneratedSchedules() {
        Random random = new Random(23);
        for (int sample = 0; sample < 100; sample++) {
            List<List<Slot>> members = new ArrayList<>();
            for (int member = 0; member < 4; member++) {
                List<Slot> ranges = new ArrayList<>();
                int count = random.nextInt(7);
                for (int i = 0; i < count; i++) {
                    int start = random.nextInt(60);
                    ranges.add(slot(start, start + 1 + random.nextInt(60 - start)));
                }
                members.add(ranges);
            }
            List<CommonSlot> heatmap = AvailabilityIntervals.heatmap(slot(0, 60), members);
            for (int minute = 0; minute < 60; minute++) {
                Instant time = ORIGIN.plusSeconds(60L * minute);
                int expected = (int) members.stream().filter(slots -> slots.stream().anyMatch(slot ->
                        covers(time, slot.startTimeUtc(), slot.endTimeUtc()))).count();
                assertThat(heatmap).filteredOn(slot -> covers(time, slot.startTimeUtc(), slot.endTimeUtc()))
                        .singleElement().satisfies(result -> assertThat(result.availableCount()).isEqualTo(expected));
            }
        }
    }

    private static boolean covers(Instant time, Instant start, Instant end) {
        return !time.isBefore(start) && time.isBefore(end);
    }

    private static Slot slot(int start, int end) {
        return new Slot(ORIGIN.plusSeconds(60L * start), ORIGIN.plusSeconds(60L * end));
    }
}
