package com.groupsync.modules.calendar;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.entity.RecurrenceRuleEntity.Frequency;
import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

final class RecurrenceExpander {

    static final int MIN_OCCURRENCES = 2;
    static final int MAX_OCCURRENCES = 52;
    static final int MAX_SPAN_DAYS = 90;
    static final int MAX_COUNT_SPAN_DAYS = 366;
    static final int MAX_INTERVAL = 30;
    static final Duration MAX_EVENT_DURATION = Duration.ofDays(30);
    private static final Instant LATEST_TIME = Instant.parse("9999-12-31T23:59:59.999Z");

    private static final Map<String, DayOfWeek> CODE_TO_DAY = Map.of(
            "MON", DayOfWeek.MONDAY,
            "TUE", DayOfWeek.TUESDAY,
            "WED", DayOfWeek.WEDNESDAY,
            "THU", DayOfWeek.THURSDAY,
            "FRI", DayOfWeek.FRIDAY,
            "SAT", DayOfWeek.SATURDAY,
            "SUN", DayOfWeek.SUNDAY
    );

    private static final Map<DayOfWeek, String> DAY_TO_CODE = Map.of(
            DayOfWeek.MONDAY, "MON",
            DayOfWeek.TUESDAY, "TUE",
            DayOfWeek.WEDNESDAY, "WED",
            DayOfWeek.THURSDAY, "THU",
            DayOfWeek.FRIDAY, "FRI",
            DayOfWeek.SATURDAY, "SAT",
            DayOfWeek.SUNDAY, "SUN"
    );

    private RecurrenceExpander() {}

    record RuleInput(
            Frequency frequency,
            Integer intervalValue,
            List<String> daysOfWeek,
            Integer maxOccurrences,
            Instant untilDateUtc
    ) {}

    record NormalizedRule(
            Frequency frequency,
            int intervalValue,
            List<DayOfWeek> daysOfWeek,
            Integer maxOccurrences,
            Instant untilDateUtc
    ) {}

    record OccurrenceSlot(Instant startTimeUtc, Instant endTimeUtc) {}

    static NormalizedRule validateAndNormalize(RuleInput input, Instant startUtc, ZoneId zone) {
        if (input == null || input.frequency() == null) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tần suất lặp chỉ hỗ trợ hằng ngày hoặc hằng tuần.");
        }
        int interval = input.intervalValue() == null ? 1 : input.intervalValue();
        if (interval < 1 || interval > MAX_INTERVAL) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Khoảng cách lặp phải từ 1 đến " + MAX_INTERVAL + ".");
        }

        LocalDate startDate = startUtc.atZone(zone).toLocalDate();
        List<DayOfWeek> normalizedDays = normalizeDays(input.frequency(), input.daysOfWeek(), startDate);

        Integer maxOccurrences = input.maxOccurrences();
        Instant untilUtc = input.untilDateUtc() == null
                ? null
                : Instant.ofEpochMilli(input.untilDateUtc().toEpochMilli());

        // Cấm lặp vô hạn: bắt buộc có ít nhất một điều kiện dừng (số lần hoặc ngày kết thúc).
        if (maxOccurrences == null && untilUtc == null) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Vui lòng chọn giới hạn theo số lần lặp (2–52) hoặc ngày kết thúc (tối đa 90 ngày).");
        }
        if (maxOccurrences != null && (maxOccurrences < MIN_OCCURRENCES || maxOccurrences > MAX_OCCURRENCES)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Số lần lặp phải từ " + MIN_OCCURRENCES + " đến " + MAX_OCCURRENCES + " lần.");
        }
        if (untilUtc != null) {
            LocalDate untilDate = untilUtc.atZone(zone).toLocalDate();
            if (untilDate.isBefore(startDate)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Ngày kết thúc lặp không được trước ngày bắt đầu sự kiện.");
            }
            if (untilDate.isAfter(startDate.plusDays(MAX_SPAN_DAYS))) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Khoảng thời gian lặp tối đa là " + MAX_SPAN_DAYS + " ngày kể từ ngày bắt đầu.");
            }
        }
        return new NormalizedRule(input.frequency(), interval, normalizedDays, maxOccurrences, untilUtc);
    }

    static List<OccurrenceSlot> expand(Instant startUtc, Instant endUtc, ZoneId zone, NormalizedRule rule) {
        return expand(startUtc, endUtc, zone, rule, true);
    }

    static List<OccurrenceSlot> expand(Instant startUtc, Instant endUtc, ZoneId zone,
                                       NormalizedRule rule, boolean requireMinOccurrences) {
        Duration duration = Duration.between(startUtc, endUtc);
        if (duration.isZero() || duration.isNegative()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian kết thúc phải sau thời gian bắt đầu.");
        }
        if (duration.compareTo(MAX_EVENT_DURATION) > 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Thời lượng một sự kiện không được vượt quá 30 ngày (720 giờ).");
        }

        ZonedDateTime startZdt = startUtc.atZone(zone);
        LocalDate startDate = startZdt.toLocalDate();
        LocalTime localTime = startZdt.toLocalTime();
        LocalDate untilDate = rule.untilDateUtc() == null ? null : rule.untilDateUtc().atZone(zone).toLocalDate();
        LocalDate maxCountDate = startDate.plusDays(MAX_COUNT_SPAN_DAYS);
        int countCap = rule.maxOccurrences() != null ? rule.maxOccurrences() : MAX_OCCURRENCES;

        List<OccurrenceSlot> result = new ArrayList<>();
        try {
            if (rule.frequency() == Frequency.DAILY) {
                for (int step = 0; ; step++) {
                    LocalDate candidate = startDate.plusDays(Math.multiplyExact((long) step, rule.intervalValue()));
                    if (untilDate != null && candidate.isAfter(untilDate)) break;
                    if (result.size() == countCap) {
                        if (rule.maxOccurrences() == null) {
                            throw new AppException(ErrorCode.VALIDATION_ERROR,
                                    "Chuỗi lịch lặp vượt quá giới hạn tối đa " + MAX_OCCURRENCES
                                            + " sự kiện. Vui lòng rút ngắn ngày kết thúc hoặc tăng khoảng cách lặp.");
                        }
                        break;
                    }
                    // Với chế độ theo số lần (COUNT), không âm thầm cắt bớt nếu buổi cuối vượt trần 366 ngày địa phương.
                    if (untilDate == null && candidate.isAfter(maxCountDate)) {
                        throw new AppException(ErrorCode.VALIDATION_ERROR,
                                "Chuỗi lịch lặp theo số lần không được kéo dài quá " + MAX_COUNT_SPAN_DAYS
                                        + " ngày kể từ ngày bắt đầu.");
                    }
                    result.add(buildSlot(candidate, localTime, duration, zone));
                }
            } else {
                // Neo theo ngày Thứ Hai của tuần chứa ngày bắt đầu để duyệt nhất quán các thứ MON..SUN.
                LocalDate firstMonday = startDate.with(DayOfWeek.MONDAY);
                outer:
                for (int weekIndex = 0; ; weekIndex++) {
                    LocalDate weekMonday = firstMonday.plusWeeks(Math.multiplyExact((long) weekIndex, rule.intervalValue()));
                    if (untilDate != null && weekMonday.isAfter(untilDate)) break;
                    for (DayOfWeek dow : rule.daysOfWeek()) {
                        LocalDate candidate = weekMonday.plusDays(dow.getValue() - 1L);
                        if (candidate.isBefore(startDate)) continue;
                        if (untilDate != null && candidate.isAfter(untilDate)) break outer;
                        if (result.size() == countCap) {
                            if (rule.maxOccurrences() == null) {
                                throw new AppException(ErrorCode.VALIDATION_ERROR,
                                        "Chuỗi lịch lặp vượt quá giới hạn tối đa " + MAX_OCCURRENCES
                                                + " sự kiện. Vui lòng rút ngắn ngày kết thúc hoặc giảm số ngày lặp mỗi tuần.");
                            }
                            break outer;
                        }
                        if (untilDate == null && candidate.isAfter(maxCountDate)) {
                            throw new AppException(ErrorCode.VALIDATION_ERROR,
                                    "Chuỗi lịch lặp theo số lần không được kéo dài quá " + MAX_COUNT_SPAN_DAYS
                                            + " ngày kể từ ngày bắt đầu.");
                        }
                        result.add(buildSlot(candidate, localTime, duration, zone));
                    }
                }
            }
        } catch (ArithmeticException | DateTimeException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian lặp vượt quá khoảng hỗ trợ.");
        }

        if (result.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không có ngày nào khớp quy tắc lặp trong khoảng thời gian đã chọn.");
        }
        if (requireMinOccurrences && result.size() < MIN_OCCURRENCES) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Chuỗi lịch lặp mới phải sinh tối thiểu " + MIN_OCCURRENCES
                            + " buổi. Nếu chỉ cần 1 buổi, vui lòng tạo sự kiện đơn.");
        }
        validateNoSelfOverlap(result);
        return result;
    }

    static void validateNoSelfOverlap(List<OccurrenceSlot> slots) {
        for (int i = 1; i < slots.size(); i++) {
            OccurrenceSlot previous = slots.get(i - 1);
            OccurrenceSlot current = slots.get(i);
            if (!current.startTimeUtc().isAfter(previous.startTimeUtc())) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Các buổi trong chuỗi lịch lặp không đúng thứ tự thời gian hợp lệ.");
            }
            if (current.startTimeUtc().isBefore(previous.endTimeUtc())) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Thời lượng mỗi buổi không được dài hơn khoảng cách giữa hai lần lặp liên tiếp.");
            }
        }
    }

    static String formatDaysOfWeek(List<DayOfWeek> days) {
        if (days == null || days.isEmpty()) return null;
        return days.stream().map(DAY_TO_CODE::get).collect(Collectors.joining(","));
    }

    static List<String> parseStoredDaysOfWeek(String stored) {
        if (stored == null || stored.isBlank()) return null;
        List<String> codes = new ArrayList<>();
        for (String token : stored.split(",")) {
            String trimmed = token.trim().toUpperCase(Locale.ROOT);
            if (!trimmed.isEmpty()) codes.add(trimmed);
        }
        return codes.isEmpty() ? null : List.copyOf(codes);
    }

    private static List<DayOfWeek> normalizeDays(Frequency frequency, List<String> rawDays, LocalDate startDate) {
        if (frequency == Frequency.DAILY) {
            if (rawDays != null && !rawDays.isEmpty()) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Lịch lặp hằng ngày không hỗ trợ chọn thứ trong tuần.");
            }
            return List.of();
        }
        if (rawDays == null) {
            return List.of(startDate.getDayOfWeek());
        }
        if (rawDays.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Vui lòng chọn ít nhất một thứ trong tuần cho lịch lặp hằng tuần.");
        }
        EnumSet<DayOfWeek> set = EnumSet.noneOf(DayOfWeek.class);
        for (String raw : rawDays) {
            if (raw == null) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày trong tuần không hợp lệ.");
            }
            DayOfWeek dow = CODE_TO_DAY.get(raw.trim().toUpperCase(Locale.ROOT));
            if (dow == null) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày trong tuần không hợp lệ: " + raw);
            }
            set.add(dow);
        }
        return List.copyOf(set);
    }

    private static OccurrenceSlot buildSlot(LocalDate date, LocalTime localTime, Duration duration, ZoneId zone) {
        // Tính theo giờ địa phương trong múi giờ gốc của sự kiện rồi mới đổi sang UTC để bảo toàn giờ qua DST và nửa đêm.
        Instant start = ZonedDateTime.of(date, localTime, zone).toInstant();
        Instant end = start.plus(duration);
        if (end.isAfter(LATEST_TIME)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian lặp vượt quá khoảng hỗ trợ.");
        }
        return new OccurrenceSlot(Instant.ofEpochMilli(start.toEpochMilli()), Instant.ofEpochMilli(end.toEpochMilli()));
    }
}
