package com.groupsync.modules.budget;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.budget.entity.BudgetItemEntity;
import com.groupsync.modules.budget.entity.BudgetItemEntity.Category;
import com.groupsync.modules.budget.entity.BudgetPlanEntity;
import com.groupsync.modules.itinerary.ItineraryService;
import com.groupsync.modules.itinerary.entity.ItineraryEntity;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class BudgetService {
    public static final long MAX_VND = 9_007_199_254_740_991L;
    private final ItineraryService itineraries;
    private final BudgetPlanRepository plans;
    private final BudgetItemRepository items;

    BudgetService(ItineraryService itineraries, BudgetPlanRepository plans, BudgetItemRepository items) {
        this.itineraries = itineraries;
        this.plans = plans;
        this.items = items;
    }

    Summary read(Long userId, Long itineraryId) {
        ItineraryEntity itinerary = itineraries.requireAccessible(userId, itineraryId);
        return summarize(plans.findByItineraryId(itineraryId).orElseGet(() -> newPlan(itinerary)));
    }

    @Transactional
    Summary configure(Long userId, Long itineraryId, Settings request) {
        if (request.budgetLimit() == null && request.participantCount() == null) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Hãy nhập hạn mức hoặc số người chia.");
        }
        BudgetPlanEntity plan = lockBudget(userId, itineraryId);
        if (request.budgetLimit() != null) plan.setBudgetLimit(request.budgetLimit());
        if (request.participantCount() != null) plan.setParticipantCount(request.participantCount().shortValue());
        return summarize(plan);
    }

    @Transactional
    Summary add(Long userId, Long itineraryId, Expense request) {
        BudgetPlanEntity plan = lockBudget(userId, itineraryId);
        var item = new BudgetItemEntity();
        item.setBudgetPlan(plan);
        apply(item, request);
        items.save(item);
        return summarize(plan);
    }

    @Transactional
    Summary update(Long userId, Long itineraryId, Long itemId, Expense request) {
        var plan = lockBudget(userId, itineraryId);
        apply(ownedItem(plan, itemId), request);
        return summarize(plan);
    }

    @Transactional
    Summary delete(Long userId, Long itineraryId, Long itemId) {
        var plan = lockBudget(userId, itineraryId);
        items.delete(ownedItem(plan, itemId));
        return summarize(plan);
    }

    private BudgetPlanEntity lockBudget(Long userId, Long itineraryId) {
        // Dùng khóa kế hoạch để mọi thao tác ngân sách có cùng thứ tự ghi và chỉ tạo một hàng cấu hình.
        var itinerary = itineraries.lockedPlan(userId, itineraryId);
        // Cho phép ghi nhận chi tiêu thực tế sau chuyến đi (COMPLETED), nhưng khóa chỉnh sửa khi kế hoạch đã CANCELLED (VAL-026).
        if (itinerary.getStatus() == ItineraryEntity.Status.CANCELLED) {
            throw new AppException(ErrorCode.CONFLICT,
                    "Kế hoạch đã hủy nên không thể chỉnh sửa ngân sách hoặc khoản chi.");
        }
        return plans.findByItineraryId(itineraryId).orElseGet(() -> plans.save(newPlan(itinerary)));
    }

    private BudgetItemEntity ownedItem(BudgetPlanEntity plan, Long itemId) {
        return items.findByIdAndBudgetPlanId(itemId, plan.getId())
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy khoản chi trong lịch trình này."));
    }

    private Summary summarize(BudgetPlanEntity plan) {
        List<Line> lines = plan.getId() == null ? List.of() : items.findByBudgetPlanIdOrderByIdAsc(plan.getId()).stream()
                .map(BudgetService::line).toList();
        return calculate(plan.getItinerary().getId(), plan.getCurrency(), plan.getBudgetLimit(), plan.getParticipantCount(), lines);
    }

    static Summary calculate(Long itineraryId, String currency, long limit, int count, List<Line> lines) {
        if (count < 1) throw new AppException(ErrorCode.VALIDATION_ERROR, "Số người chia phải lớn hơn 0.");
        long estimated = 0;
        long actual = 0;
        int missing = 0;
        for (Line line : lines) {
            if (line.estimatedAmount() == null) missing++;
            else estimated = addVnd(estimated, line.estimatedAmount());
            if (line.actualAmount() != null) actual = addVnd(actual, line.actualAmount());
        }
        BigDecimal usage = limit == 0 ? null : BigDecimal.valueOf(estimated).movePointRight(2)
                .divide(BigDecimal.valueOf(limit), 2, RoundingMode.HALF_UP);
        BigDecimal actualUsage = limit == 0 ? null : BigDecimal.valueOf(actual).movePointRight(2)
                .divide(BigDecimal.valueOf(limit), 2, RoundingMode.HALF_UP);
        // So sánh số đồng gốc vì tỷ lệ đã làm tròn có thể vẫn là 100% khi vượt một đồng (DEC-08 tách rõ dự kiến và thực tế).
        return new Summary(itineraryId, currency, limit, count, estimated, actual, estimated / count, estimated % count,
                missing, estimated > limit, Math.max(0, limit - estimated), Math.max(0, estimated - limit), usage,
                actual > limit, Math.max(0, limit - actual), Math.max(0, actual - limit), actualUsage, lines);
    }

    private static long addVnd(long total, long amount) {
        if (amount > MAX_VND - total) throw new AppException(ErrorCode.VALIDATION_ERROR, "Tổng ngân sách vượt phạm vi VND hỗ trợ.");
        return total + amount;
    }

    private static BudgetPlanEntity newPlan(ItineraryEntity itinerary) {
        var plan = new BudgetPlanEntity();
        plan.setItinerary(itinerary);
        return plan;
    }

    private static void apply(BudgetItemEntity item, Expense request) {
        item.setTitle(request.title().strip());
        item.setCategory(request.category());
        item.setActualAmount(request.actualAmount());
        // Cột dự kiến giữ nguyên NOT NULL. Cờ phân biệt chưa nhập giá với số 0 được nhập rõ ràng.
        item.setEstimatedAmount(request.estimatedAmount() == null ? 0L : request.estimatedAmount());
        item.setEstimated(request.estimatedAmount() != null);
    }

    private static Line line(BudgetItemEntity item) {
        boolean known = item.isEstimated() || item.getEstimatedAmount() != 0;
        return new Line(item.getId(), item.getTitle(), item.getCategory(), known ? item.getEstimatedAmount() : null,
                item.getActualAmount(), known);
    }

    // Jackson mặc định cắt bỏ phần thập phân khi đọc số nguyên, có thể làm sai số tiền và số người.
    public static class WholeNumber extends JsonDeserializer<Long> {
        @Override
        public Long deserialize(JsonParser parser, DeserializationContext context) throws IOException {
            if (!parser.hasToken(JsonToken.VALUE_NUMBER_INT)) {
                return context.reportInputMismatch(Long.class, "Vui lòng nhập số nguyên.");
            }
            return parser.getLongValue();
        }
    }

    record Settings(@JsonDeserialize(using = WholeNumber.class) @PositiveOrZero @Max(MAX_VND) Long budgetLimit,
                    @JsonDeserialize(using = WholeNumber.class) @Positive @Max(32767) Long participantCount) {}

    record Expense(@NotBlank @Size(max = 200) String title, @NotNull Category category,
                   @JsonDeserialize(using = WholeNumber.class) @PositiveOrZero @Max(MAX_VND) Long estimatedAmount,
                   @JsonDeserialize(using = WholeNumber.class) @PositiveOrZero @Max(MAX_VND) Long actualAmount) {}

    record Line(Long id, String title, Category category, Long estimatedAmount, Long actualAmount, boolean estimated) {}

    record Summary(Long itineraryId, String currency, long budgetLimit, int participantCount, long totalEstimated,
                   long totalActual, long perPersonEstimated, long remainderVnd, int missingEstimateCount,
                   boolean overBudget,
                   @Schema(description = "Hạn mức trừ tổng dự kiến, tối thiểu 0 đồng.") long remainingVnd,
                   @Schema(description = "Tổng dự kiến trừ hạn mức, tối thiểu 0 đồng.") long excessVnd,
                   @Schema(types = {"number", "null"}, description = "Tỷ lệ tổng dự kiến trên hạn mức (%), làm tròn HALF_UP đến hai chữ số thập phân. Bằng null nếu hạn mức bằng 0.")
                   BigDecimal usagePercent,
                   boolean actualOverBudget,
                   @Schema(description = "Hạn mức trừ tổng thực chi, tối thiểu 0 đồng.") long actualRemainingVnd,
                   @Schema(description = "Tổng thực chi trừ hạn mức, tối thiểu 0 đồng.") long actualExcessVnd,
                   @Schema(types = {"number", "null"}, description = "Tỷ lệ tổng thực chi trên hạn mức (%), làm tròn HALF_UP đến hai chữ số thập phân. Bằng null nếu hạn mức bằng 0.")
                   BigDecimal actualUsagePercent,
                   List<Line> items) {}
}
