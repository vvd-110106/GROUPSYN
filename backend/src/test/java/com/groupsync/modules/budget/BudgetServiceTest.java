package com.groupsync.modules.budget;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.groupsync.exception.AppException;
import com.groupsync.modules.budget.BudgetService.Line;
import com.groupsync.modules.budget.entity.BudgetItemEntity.Category;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

class BudgetServiceTest {
    @Test
    void distinguishesMissingEstimatesFromFreeItemsAndActuals() {
        var lines = List.of(new Line(1L, "Vé", Category.TICKET, null, 25000L, false),
                new Line(2L, "Giữ xe", Category.TRANSPORT, 0L, null, true));
        var summary = BudgetService.calculate(1L, "VND", 0, 1, lines);
        assertThat(summary.totalEstimated()).isZero();
        assertThat(summary.totalActual()).isEqualTo(25000);
        assertThat(summary.missingEstimateCount()).isOne();
        assertThat(summary.overBudget()).isFalse();
        assertThat(summary.usagePercent()).isNull();
    }

    @Test
    void sharesEveryDongAndAlertsOnlyAboveTheLimit() {
        var lines = List.of(new Line(1L, "Ăn trưa", Category.FOOD, 100000L, null, true));
        var equal = BudgetService.calculate(1L, "VND", 100000, 3, lines);
        assertThat(equal.perPersonEstimated()).isEqualTo(33333);
        assertThat(equal.remainderVnd()).isOne();
        assertThat(equal.overBudget()).isFalse();
        assertThat(equal.usagePercent()).isEqualByComparingTo(BigDecimal.valueOf(100));
        var over = BudgetService.calculate(1L, "VND", 99999, 1, lines);
        assertThat(over.overBudget()).isTrue();
        assertThat(over.excessVnd()).isOne();
        assertThat(over.perPersonEstimated()).isEqualTo(100000);
        assertThat(over.remainderVnd()).isZero();
    }

    @Test
    void handlesEmptyBudgetAndRejectsInvalidCountBeforeDividing() {
        var empty = BudgetService.calculate(1L, "VND", 50000, 1, List.of());
        assertThat(empty.remainingVnd()).isEqualTo(50000);
        assertThat(empty.usagePercent()).isZero();
        assertThat(empty.actualOverBudget()).isFalse();
        assertThat(empty.actualRemainingVnd()).isEqualTo(50000);
        assertThat(empty.actualExcessVnd()).isZero();
        assertThat(empty.actualUsagePercent()).isZero();
        assertThatThrownBy(() -> BudgetService.calculate(1L, "VND", 50000, 0, List.of()))
                .isInstanceOf(AppException.class);
    }

    @Test
    void separatesEstimatedAndActualOverBudgetWarningsAcrossAllDec08Cases() {
        long limit = 1_000_000L;

        // 1. Dự kiến 800k, thực tế 900k -> không vượt
        var c1 = BudgetService.calculate(1L, "VND", limit, 2,
                List.of(new Line(1L, "Ăn", Category.FOOD, 800_000L, 900_000L, true)));
        assertThat(c1.overBudget()).isFalse();
        assertThat(c1.actualOverBudget()).isFalse();
        assertThat(c1.remainingVnd()).isEqualTo(200_000L);
        assertThat(c1.actualRemainingVnd()).isEqualTo(100_000L);
        assertThat(c1.actualExcessVnd()).isZero();

        // 2. Dự kiến 1.2M, thực tế 900k -> chỉ vượt dự kiến
        var c2 = BudgetService.calculate(1L, "VND", limit, 2,
                List.of(new Line(1L, "Ăn", Category.FOOD, 1_200_000L, 900_000L, true)));
        assertThat(c2.overBudget()).isTrue();
        assertThat(c2.excessVnd()).isEqualTo(200_000L);
        assertThat(c2.actualOverBudget()).isFalse();
        assertThat(c2.actualRemainingVnd()).isEqualTo(100_000L);

        // 3. Dự kiến 800k, thực tế 1.1M -> chỉ vượt thực tế
        var c3 = BudgetService.calculate(1L, "VND", limit, 2,
                List.of(new Line(1L, "Ăn", Category.FOOD, 800_000L, 1_100_000L, true)));
        assertThat(c3.overBudget()).isFalse();
        assertThat(c3.remainingVnd()).isEqualTo(200_000L);
        assertThat(c3.actualOverBudget()).isTrue();
        assertThat(c3.actualExcessVnd()).isEqualTo(100_000L);
        assertThat(c3.actualUsagePercent()).isEqualByComparingTo(BigDecimal.valueOf(110));

        // 4. Dự kiến 1.2M, thực tế 1.3M -> vượt cả hai
        var c4 = BudgetService.calculate(1L, "VND", limit, 2,
                List.of(new Line(1L, "Ăn", Category.FOOD, 1_200_000L, 1_300_000L, true)));
        assertThat(c4.overBudget()).isTrue();
        assertThat(c4.excessVnd()).isEqualTo(200_000L);
        assertThat(c4.actualOverBudget()).isTrue();
        assertThat(c4.actualExcessVnd()).isEqualTo(300_000L);

        // 5. Dự kiến 1M, thực tế 1M -> bằng hạn mức, không vượt
        var c5 = BudgetService.calculate(1L, "VND", limit, 2,
                List.of(new Line(1L, "Ăn", Category.FOOD, 1_000_000L, 1_000_000L, true)));
        assertThat(c5.overBudget()).isFalse();
        assertThat(c5.actualOverBudget()).isFalse();
        assertThat(c5.remainingVnd()).isZero();
        assertThat(c5.actualRemainingVnd()).isZero();
        assertThat(c5.actualUsagePercent()).isEqualByComparingTo(BigDecimal.valueOf(100));
    }
}
