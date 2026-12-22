package com.groupsync.modules.itinerary;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.itinerary.ItineraryData.Activity;
import com.groupsync.modules.itinerary.ItineraryData.Create;
import com.groupsync.modules.itinerary.ItineraryData.Generate;
import com.groupsync.modules.itinerary.ItineraryData.Lock;
import com.groupsync.modules.itinerary.ItineraryData.Plan;
import com.groupsync.modules.itinerary.ItineraryData.Reorder;
import com.groupsync.modules.itinerary.ItineraryData.Update;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/itineraries")
public class ItineraryController {
    private static final Logger log = LoggerFactory.getLogger(ItineraryController.class);
    private final ItineraryService itineraries;
    private final ItineraryGenerator generator;

    ItineraryController(ItineraryService itineraries, ItineraryGenerator generator) {
        this.itineraries = itineraries;
        this.generator = generator;
    }

    @GetMapping
    public ApiResponse<List<Plan>> list(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(itineraries.list(principal.userId()));
    }

    @GetMapping("/{id}")
    public ApiResponse<Plan> detail(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id) {
        return ApiResponse.ok(itineraries.detail(principal.userId(), id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<Plan> create(@AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody Create request) {
        return ApiResponse.ok(itineraries.create(principal.userId(), request));
    }

    @PostMapping("/generate")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<Plan> generate(@AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody Generate request) {
        itineraries.checkGroup(principal.userId(), request.groupId());
        var generated = generator.generate(principal.userId(), request);
        Plan saved = itineraries.saveGenerated(principal.userId(), request, generated.items());
        return generatedResponse(saved, generated);
    }

    @PutMapping("/{id}")
    public ApiResponse<Plan> update(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                    @Valid @RequestBody Update request) {
        return ApiResponse.ok(itineraries.update(principal.userId(), id, request));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Map<String, Long>> delete(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id) {
        itineraries.delete(principal.userId(), id);
        return ApiResponse.ok(Map.of("deletedId", id));
    }

    @PostMapping("/{id}/items")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<Plan> addItem(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                     @Valid @RequestBody Activity activity) {
        return ApiResponse.ok(itineraries.addItem(principal.userId(), id, activity));
    }

    @PutMapping("/{id}/items/{itemId}")
    public ApiResponse<Plan> updateItem(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                        @PathVariable Long itemId, @Valid @RequestBody Activity activity) {
        return ApiResponse.ok(itineraries.updateItem(principal.userId(), id, itemId, activity));
    }

    @PatchMapping("/{id}/items/{itemId}/lock")
    public ApiResponse<Plan> lockItem(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                     @PathVariable Long itemId, @Valid @RequestBody Lock request) {
        return ApiResponse.ok(itineraries.setItemLock(principal.userId(), id, itemId, request.locked()));
    }

    @PostMapping("/{id}/regenerate")
    public ApiResponse<Plan> regenerate(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id) {
        Long userId = principal.userId();
        Plan before = itineraries.detail(userId, id);
        var generated = generator.regenerate(userId, before);
        Plan saved = itineraries.saveRegenerated(userId, before, generated.items());
        return generatedResponse(saved, generated);
    }

    private ApiResponse<Plan> generatedResponse(Plan saved, ItineraryGenerator.Generated generated) {
        // Chỉ liên kết hai mã sau khi giao dịch lưu lịch thành công, không ghi nội dung lịch.
        log.info("aiUsageId={} itineraryId={}", generated.usageId(), saved.id());
        return ApiResponse.ok(saved, generated.notice());
    }

    @DeleteMapping("/{id}/items/{itemId}")
    public ApiResponse<Plan> removeItem(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                        @PathVariable Long itemId) {
        return ApiResponse.ok(itineraries.removeItem(principal.userId(), id, itemId));
    }

    @PutMapping("/{id}/items/reorder")
    public ApiResponse<Plan> reorder(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
                                     @Valid @RequestBody Reorder request) {
        return ApiResponse.ok(itineraries.reorder(principal.userId(), id, request.itemIds()));
    }
}
