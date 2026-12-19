package com.groupsync.modules.calendar;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.EventService.ConflictRequest;
import com.groupsync.modules.calendar.EventService.ConflictResponse;
import com.groupsync.modules.calendar.EventService.EventRequest;
import com.groupsync.modules.calendar.EventService.EventResponse;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/events")
public class EventController {

    private final EventService events;

    public EventController(EventService events) {
        this.events = events;
    }

    @GetMapping
    public ApiResponse<List<EventResponse>> list(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(required = false) String from, @RequestParam(required = false) String to
    ) {
        return ApiResponse.ok(events.list(principal.userId(), parseTime(from), parseTime(to)));
    }

    @GetMapping("/{id}")
    public ApiResponse<EventResponse> get(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id) {
        return ApiResponse.ok(events.get(principal.userId(), id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<EventResponse> create(
            @AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody EventRequest request
    ) {
        return ApiResponse.ok(events.create(principal.userId(), request), "Đã tạo sự kiện.");
    }

    @PutMapping("/{id}")
    public ApiResponse<EventResponse> update(
            @AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
            @Valid @RequestBody EventRequest request
    ) {
        return ApiResponse.ok(events.update(principal.userId(), id, request), "Đã cập nhật sự kiện.");
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Map<String, Long>> delete(
            @AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id
    ) {
        events.delete(principal.userId(), id);
        return ApiResponse.ok(Map.of("deletedId", id), "Đã xóa sự kiện.");
    }

    @PostMapping("/check-conflicts")
    public ApiResponse<ConflictResponse> checkConflicts(
            @AuthenticationPrincipal UserPrincipal principal, @RequestBody ConflictRequest request
    ) {
        return ApiResponse.ok(events.checkConflicts(principal.userId(), request));
    }

    private static Instant parseTime(String value) {
        if (value == null) return null;
        try {
            return OffsetDateTime.parse(value).toInstant();
        } catch (DateTimeParseException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Mốc thời gian truy vấn không hợp lệ.");
        }
    }
}
