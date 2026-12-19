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
        assertThatThrownBy(() -> BudgetService.calculate(1L, "VND", 50000, 0, List.of()))
                .isInstanceOf(AppException.class);
    }
}
