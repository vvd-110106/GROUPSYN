package com.groupsync.modules.calendar;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.EventService.ConflictRequest;
import com.groupsync.modules.calendar.EventService.ConflictResponse;
import com.groupsync.modules.calendar.EventService.EventRequest;
import com.groupsync.modules.calendar.EventService.EventResponse;
import com.groupsync.modules.calendar.EventService.RecurrenceScope;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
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
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody EventRequest request
    ) {
        EventResponse created;
        try {
            created = events.create(principal.userId(), request, idempotencyKey);
        } catch (DataIntegrityViolationException conflict) {
            if (idempotencyKey == null || idempotencyKey.isBlank()) throw conflict;
            // Chỉ xử lý trùng khóa khi thực sự đã tồn tại bản ghi Idempotency-Key của luồng thắng;
            // mọi lỗi ràng buộc DB khác phải giữ nguyên ngoại lệ gốc để không che lỗi thật.
            created = events.resolveIdempotentCreate(principal.userId(), request, idempotencyKey)
                    .orElseThrow(() -> conflict);
        }
        String message = created.seriesCount() != null && created.seriesCount() > 1
                ? "Đã tạo chuỗi " + created.seriesCount() + " sự kiện lặp."
                : "Đã tạo sự kiện.";
        return ApiResponse.ok(created, message);
    }

    @PutMapping("/{id}")
    public ApiResponse<EventResponse> update(
            @AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
            @RequestParam(defaultValue = "SINGLE") String scope,
            @RequestParam(defaultValue = "false") boolean confirmRegenerate,
            @Valid @RequestBody EventRequest request
    ) {
        return ApiResponse.ok(
                events.update(principal.userId(), id, request, parseScope(scope), confirmRegenerate),
                "Đã cập nhật sự kiện.");
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Map<String, Object>> delete(
            @AuthenticationPrincipal UserPrincipal principal, @PathVariable Long id,
            @RequestParam(defaultValue = "SINGLE") String scope
    ) {
        int deletedCount = events.delete(principal.userId(), id, parseScope(scope));
        return ApiResponse.ok(Map.of("deletedId", id, "deletedCount", deletedCount), "Đã xóa sự kiện.");
    }

    @PostMapping("/check-conflicts")
    public ApiResponse<ConflictResponse> checkConflicts(
            @AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody ConflictRequest request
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

    private static RecurrenceScope parseScope(String raw) {
        try {
            return RecurrenceScope.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Phạm vi áp dụng chỉ hỗ trợ SINGLE hoặc SERIES.");
        }
    }
}
