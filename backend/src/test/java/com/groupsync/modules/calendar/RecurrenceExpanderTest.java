package com.groupsync.modules.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.RecurrenceExpander.NormalizedRule;
import com.groupsync.modules.calendar.RecurrenceExpander.OccurrenceSlot;
import com.groupsync.modules.calendar.RecurrenceExpander.RuleInput;
import com.groupsync.modules.calendar.entity.RecurrenceRuleEntity.Frequency;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;

class RecurrenceExpanderTest {

    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    private static Instant vn(int y, int m, int d, int h, int min) {
        return ZonedDateTime.of(y, m, d, h, min, 0, 0, VN).toInstant();
    }

    @Test
    void expandsDailyWithDefaultIntervalAndMinimumOccurrences() {
        Instant start = vn(2026, 12, 28, 8, 0);
        Instant end = vn(2026, 12, 28, 9, 30);
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, null, null, 2, null), start, VN);

        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, VN, rule);

        assertThat(slots).hasSize(2);
        assertThat(slots.get(0)).isEqualTo(new OccurrenceSlot(vn(2026, 12, 28, 8, 0), vn(2026, 12, 28, 9, 30)));
        assertThat(slots.get(1)).isEqualTo(new OccurrenceSlot(vn(2026, 12, 29, 8, 0), vn(2026, 12, 29, 9, 30)));
    }

    @Test
    void expandsDailyAtMaxCap52Occurrences() {
        Instant start = vn(2026, 12, 28, 8, 0);
        Instant end = vn(2026, 12, 28, 9, 0);
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 52, null), start, VN);

        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, VN, rule);

        assertThat(slots).hasSize(52);
        assertThat(slots.get(0).startTimeUtc()).isEqualTo(start);
        assertThat(slots.get(51).startTimeUtc()).isEqualTo(vn(2027, 2, 17, 8, 0));
    }

    @Test
    void expandsWeeklyMultiDaysWithIntervalAndDeduplicatesOrder() {
        // 2026-12-28 là Thứ Hai
        Instant start = vn(2026, 12, 28, 19, 0);
        Instant end = vn(2026, 12, 28, 21, 0);
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 2, List.of("FRI", "MON", "WED", "MON"), 5, null), start, VN);

        assertThat(RecurrenceExpander.formatDaysOfWeek(rule.daysOfWeek())).isEqualTo("MON,WED,FRI");
        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, VN, rule);

        assertThat(slots).extracting(OccurrenceSlot::startTimeUtc).containsExactly(
                vn(2026, 12, 28, 19, 0), // T2 tuần 1
                vn(2026, 12, 30, 19, 0), // T4 tuần 1
                vn(2027, 1, 1, 19, 0),   // T6 tuần 1 (qua năm mới!)
                vn(2027, 1, 11, 19, 0),  // T2 tuần 3 (+2 tuần)
                vn(2027, 1, 13, 19, 0)   // T4 tuần 3
        );
        assertThat(slots).allSatisfy(slot ->
                assertThat(Duration.between(slot.startTimeUtc(), slot.endTimeUtc())).isEqualTo(Duration.ofHours(2)));
    }

    @Test
    void defaultsWeeklyDaysToStartDayWhenOmitted() {
        // 2026-12-29 là Thứ Ba
        Instant start = vn(2026, 12, 29, 19, 0);
        Instant end = vn(2026, 12, 29, 20, 0);
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, null, 3, null), start, VN);

        assertThat(RecurrenceExpander.formatDaysOfWeek(rule.daysOfWeek())).isEqualTo("TUE");
        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, VN, rule);

        assertThat(slots).extracting(OccurrenceSlot::startTimeUtc).containsExactly(
                vn(2026, 12, 29, 19, 0),
                vn(2027, 1, 5, 19, 0),
                vn(2027, 1, 12, 19, 0)
        );
    }

    @Test
    void preservesOvernightDurationAndVietnamCalendarDateAcrossMonthYearAndLeapYear() {
        // 23:30-01:15 ngày hôm sau ở Asia/Ho_Chi_Minh qua ngày nhuận 2028-02-29
        Instant start = vn(2028, 2, 28, 23, 30);
        Instant end = vn(2028, 2, 29, 1, 15);
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 3, null), start, VN);

        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, VN, rule);

        assertThat(slots).containsExactly(
                new OccurrenceSlot(vn(2028, 2, 28, 23, 30), vn(2028, 2, 29, 1, 15)),
                new OccurrenceSlot(vn(2028, 2, 29, 23, 30), vn(2028, 3, 1, 1, 15)),
                new OccurrenceSlot(vn(2028, 3, 1, 23, 30), vn(2028, 3, 2, 1, 15))
        );
    }

    @Test
    void rejectsUntilDateAndCombinedRulesProducingFewerThanTwoOccurrences() {
        Instant start = vn(2026, 12, 31, 23, 30);
        Instant end = vn(2027, 1, 1, 0, 30);
        Instant sameDayUntil = vn(2026, 12, 31, 23, 59);
        NormalizedRule sameDayRule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, null, sameDayUntil), start, VN);
        assertValidationError(() -> RecurrenceExpander.expand(start, end, VN, sameDayRule));

        // Gửi đồng thời maxOccurrences=5 và untilDate đúng ngày bắt đầu -> chỉ khớp 1 buổi -> bị từ chối
        NormalizedRule combinedOne = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 5, sameDayUntil), start, VN);
        assertValidationError(() -> RecurrenceExpander.expand(start, end, VN, combinedOne));

        // WEEKLY chỉ khớp đúng 1 ngày Thứ Sáu trong khoảng until -> bị từ chối
        Instant monday = vn(2027, 1, 4, 9, 0);
        Instant mondayEnd = vn(2027, 1, 4, 10, 0);
        NormalizedRule weeklyOne = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("FRI"), null, vn(2027, 1, 10, 23, 59)), monday, VN);
        assertValidationError(() -> RecurrenceExpander.expand(monday, mondayEnd, VN, weeklyOne));
    }

    @Test
    void enforces366DayCapForCountModeWithoutSilentTruncation() {
        // 2027-01-04 là Thứ Hai; tuần 52 (+364 ngày) + Thứ Tư (+2) = đúng +366 ngày -> hợp lệ (28 buổi)
        Instant monday = vn(2027, 1, 4, 9, 0);
        Instant mondayEnd = vn(2027, 1, 4, 10, 0);
        NormalizedRule exact366 = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 4, List.of("MON", "WED"), 28, null), monday, VN);
        List<OccurrenceSlot> slots366 = RecurrenceExpander.expand(monday, mondayEnd, VN, exact366);
        assertThat(slots366).hasSize(28);
        assertThat(slots366.get(27).startTimeUtc()).isEqualTo(vn(2028, 1, 5, 9, 0));

        // Tuần 52 (+364 ngày) + Thứ Năm (+3) = +367 ngày -> vượt trần 366 ngày -> từ chối
        NormalizedRule over367 = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 4, List.of("MON", "THU"), 28, null), monday, VN);
        assertValidationError(() -> RecurrenceExpander.expand(monday, mondayEnd, VN, over367));

        // WEEKLY interval=30 x 52 lần (~30 năm) -> từ chối rõ ràng, không cắt âm thầm
        NormalizedRule thirtyYears = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 30, List.of("MON"), 52, null), monday, VN);
        assertValidationError(() -> RecurrenceExpander.expand(monday, mondayEnd, VN, thirtyYears));
    }

    @Test
    void rejectsSelfOverlappingSeriesAcrossIntervalsAndDstButAllowsTouchingBoundaries() {
        // DAILY 24 giờ, interval=1 -> chạm biên (end == next.start) được phép
        Instant start = vn(2027, 1, 10, 8, 0);
        Instant end24h = start.plus(Duration.ofHours(24));
        NormalizedRule daily = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 3, null), start, VN);
        assertThat(RecurrenceExpander.expand(start, end24h, VN, daily)).hasSize(3);

        // DAILY 26 giờ, interval=1 -> tự chồng lấn -> từ chối
        Instant end26h = start.plus(Duration.ofHours(26));
        assertValidationError(() -> RecurrenceExpander.expand(start, end26h, VN, daily));

        // WEEKLY nhiều thứ (T2 & T3) với thời lượng 25 giờ -> tự chồng lấn -> từ chối
        Instant mon = vn(2027, 1, 4, 8, 0);
        NormalizedRule weeklyMonTue = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("MON", "TUE"), 3, null), mon, VN);
        assertValidationError(() -> RecurrenceExpander.expand(mon, mon.plus(Duration.ofHours(25)), VN, weeklyMonTue));

        // DST tăng giờ mùa xuân America/New_York (2027-03-14 chỉ có 23 giờ): DAILY 24h sẽ tự chồng lấn
        ZoneId ny = ZoneId.of("America/New_York");
        Instant dstStart = ZonedDateTime.of(2027, 3, 14, 0, 0, 0, 0, ny).toInstant();
        NormalizedRule dstDaily = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 2, null), dstStart, ny);
        assertValidationError(() -> RecurrenceExpander.expand(dstStart, dstStart.plus(Duration.ofHours(24)), ny, dstDaily));

        // WEEKLY truyền danh sách rỗng tường minh [] -> từ chối
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of(), 3, null), mon, VN));
    }

    @Test
    void allowsUntilDateAtExact90DayBoundaryAndStopsAtEarlierOfCountOrUntil() {
        Instant start = vn(2026, 12, 28, 9, 0);
        Instant end = vn(2026, 12, 28, 10, 0);
        Instant until90 = vn(2027, 3, 28, 23, 59); // +90 ngày đúng biên

        NormalizedRule weekly90 = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("MON"), null, until90), start, VN);
        assertThat(RecurrenceExpander.expand(start, end, VN, weekly90)).hasSize(13);

        NormalizedRule combined = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("MON"), 4, until90), start, VN);
        assertThat(RecurrenceExpander.expand(start, end, VN, combined)).hasSize(4);
    }

    @Test
    void preservesLocalWallClockAcrossDstTransition() {
        ZoneId ny = ZoneId.of("America/New_York");
        // 2026-11-01 là ngày lùi giờ DST ở New York
        Instant start = ZonedDateTime.of(2026, 10, 31, 9, 0, 0, 0, ny).toInstant();
        Instant end = ZonedDateTime.of(2026, 10, 31, 10, 0, 0, 0, ny).toInstant();
        NormalizedRule rule = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, 3, null), start, ny);

        List<OccurrenceSlot> slots = RecurrenceExpander.expand(start, end, ny, rule);

        assertThat(slots).hasSize(3);
        assertThat(slots.get(0).startTimeUtc().atZone(ny).getHour()).isEqualTo(9);
        assertThat(slots.get(1).startTimeUtc().atZone(ny).getHour()).isEqualTo(9);
        assertThat(slots.get(2).startTimeUtc().atZone(ny).getHour()).isEqualTo(9);
    }

    @Test
    void rejectsInvalidBoundsInfiniteRulesAndDailyExpansionBeyond52() {
        Instant start = vn(2026, 12, 28, 8, 0);
        Instant end = vn(2026, 12, 28, 9, 0);

        // Vô hạn (cả maxOccurrences và untilDateUtc đều null)
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, null, null), start, VN));
        // maxOccurrences = 0, âm, 1, 53
        for (int bad : List.of(-1, 0, 1, 53)) {
            assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                    new RuleInput(Frequency.DAILY, 1, null, bad, null), start, VN));
        }
        // intervalValue = 0, âm, > 30
        for (int bad : List.of(-2, 0, 31)) {
            assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                    new RuleInput(Frequency.DAILY, bad, null, 3, null), start, VN));
        }
        // untilDate trước ngày bắt đầu
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, null, vn(2026, 12, 27, 23, 59)), start, VN));
        // untilDate vượt 90 ngày (+91 ngày)
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("MON"), null, vn(2027, 3, 29, 9, 0)), start, VN));
        // DAILY kèm daysOfWeek hoặc mã thứ không hợp lệ
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, List.of("MON"), 3, null), start, VN));
        assertValidationError(() -> RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.WEEKLY, 1, List.of("FUNDAY"), 3, null), start, VN));
        // DAILY interval=1 với untilDate=+60 ngày sinh >52 buổi -> từ chối thay vì cắt âm thầm
        NormalizedRule tooMany = RecurrenceExpander.validateAndNormalize(
                new RuleInput(Frequency.DAILY, 1, null, null, vn(2027, 2, 26, 23, 59)), start, VN);
        assertValidationError(() -> RecurrenceExpander.expand(start, end, VN, tooMany));
    }

    private static void assertValidationError(Runnable action) {
        assertThatThrownBy(action::run)
                .isInstanceOf(AppException.class)
                .extracting(ex -> ((AppException) ex).getErrorCode())
                .isEqualTo(ErrorCode.VALIDATION_ERROR);
    }
}
