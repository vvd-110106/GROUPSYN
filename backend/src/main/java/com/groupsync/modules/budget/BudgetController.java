package com.groupsync.modules.budget;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.budget.BudgetService.Expense;
import com.groupsync.modules.budget.BudgetService.Settings;
import com.groupsync.modules.budget.BudgetService.Summary;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/itineraries/{id}/budget")
public class BudgetController {
    private final BudgetService budget;

    BudgetController(BudgetService budget) {
        this.budget = budget;
    }

    @GetMapping
    public ApiResponse<Summary> read(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id) {
        return ApiResponse.ok(budget.read(principal.userId(), id));
    }

    @RequestMapping(method = {RequestMethod.PUT, RequestMethod.PATCH})
    public ApiResponse<Summary> configure(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                         @Valid @RequestBody Settings request) {
        return ApiResponse.ok(budget.configure(principal.userId(), id, request));
    }

    @PostMapping("/items")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<Summary> add(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                    @Valid @RequestBody Expense request) {
        return ApiResponse.ok(budget.add(principal.userId(), id, request));
    }

    @PutMapping("/items/{itemId}")
    public ApiResponse<Summary> update(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                       @PathVariable Long itemId, @Valid @RequestBody Expense request) {
        return ApiResponse.ok(budget.update(principal.userId(), id, itemId, request));
    }

    @DeleteMapping("/items/{itemId}")
    public ApiResponse<Summary> delete(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id, @PathVariable Long itemId) {
        return ApiResponse.ok(budget.delete(principal.userId(), id, itemId));
    }
}
