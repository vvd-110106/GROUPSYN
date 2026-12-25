package com.groupsync.modules.itinerary;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.budget.BudgetService;
import com.groupsync.modules.itinerary.ItineraryData.Activity;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;

final class TimelineRules {
    static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int MAX_ITEMS = 60;

    private TimelineRules() {}

    static void validateDate(LocalDate date) {
        if (date.getYear() < 1000 || date.getYear() > 9998) invalid("Ngày kế hoạch nằm ngoài phạm vi hỗ trợ.");
    }

    static void validateNotPastDate(LocalDate date, Clock clock) {
        validateDate(date);
        LocalDate today = LocalDate.now(clock.withZone(VIETNAM));
        if (date.isBefore(today)) {
            invalid("Không thể tạo hoặc xác nhận lịch trình cho ngày trong quá khứ.");
        }
    }

    static void validateAllFuture(List<Activity> activities, Instant now) {
        for (Activity entry : activities) {
            if (entry.startTimeUtc() != null && !millis(entry.startTimeUtc()).isAfter(now)) {
                invalid("Không thể lên lịch hoạt động có thời gian bắt đầu ở quá khứ hoặc hiện tại.");
            }
        }
    }

    static void validate(LocalDate date, List<Activity> activities) {
        if (activities.size() > MAX_ITEMS) invalid("Lịch trình có tối đa 60 hoạt động.");
        Instant first = date.atStartOfDay(VIETNAM).toInstant();
        Instant last = date.plusDays(1).atStartOfDay(VIETNAM).toInstant();
        for (Activity entry : activities) {
            if (entry.title() == null || entry.title().isBlank() || entry.title().strip().length() > 200
                    || entry.startTimeUtc() == null || entry.endTimeUtc() == null || entry.estimatedCost() == null
                    || entry.estimatedCost() < 0 || entry.estimatedCost() > BudgetService.MAX_VND) {
                invalid("Hoạt động cần tên, giờ bắt đầu, giờ kết thúc và chi phí dự kiến hợp lệ.");
            }
            if (!millis(entry.startTimeUtc()).isBefore(millis(entry.endTimeUtc()))) {
                invalid("Giờ bắt đầu phải trước giờ kết thúc.");
            }
            if (entry.startTimeUtc().isBefore(first) || entry.endTimeUtc().isAfter(last)) {
                invalid("Giờ hoạt động phải nằm trong ngày thực hiện theo giờ Việt Nam.");
            }
        }

        Activity previous = null;
        for (Activity current : activities.stream().sorted(Comparator.comparing(Activity::startTimeUtc)).toList()) {
            // Hai khoảng liền kề có thể dùng chung mốc kết thúc và bắt đầu.
            if (previous != null && millis(current.startTimeUtc()).isBefore(millis(previous.endTimeUtc()))) {
                throw new AppException(ErrorCode.CONFLICT, "Hoạt động “" + current.title() + "” trùng giờ với “"
                        + previous.title() + "”. Hãy chọn khung giờ khác.");
            }
            previous = current;
        }
    }

    static Instant millis(Instant instant) { return instant.truncatedTo(ChronoUnit.MILLIS); }

    private static void invalid(String message) { throw new AppException(ErrorCode.VALIDATION_ERROR, message); }
}
