package com.groupsync.modules.notification;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.security.UserPrincipal;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {
    private final NotificationService service;

    NotificationController(NotificationService service) {
        this.service = service;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<NotificationService.Inbox>> list(@AuthenticationPrincipal UserPrincipal user,
            @RequestParam(required = false) String unreadOnly,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        boolean parsedUnreadOnly = parseStrictBoolean(unreadOnly);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(service.list(user.userId(), parsedUnreadOnly, page, size)));
    }

    @PatchMapping("/{id}/read")
    public ResponseEntity<ApiResponse<Map<String, Long>>> read(@AuthenticationPrincipal UserPrincipal user,
            @PathVariable Long id) {
        service.read(user.userId(), id);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("id", id)));
    }

    @PatchMapping("/read-all")
    public ResponseEntity<ApiResponse<Map<String, Integer>>> readAll(@AuthenticationPrincipal UserPrincipal user) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("updated", service.readAll(user.userId()))));
    }

    private static boolean parseStrictBoolean(String raw) {
        if (raw == null || raw.isBlank()) {
            return false;
        }
        String normalized = raw.strip().toLowerCase(Locale.ROOT);
        if ("true".equals(normalized)) {
            return true;
        }
        if ("false".equals(normalized)) {
            return false;
        }
        throw new AppException(
                ErrorCode.VALIDATION_ERROR,
                "Tham số unreadOnly chỉ chấp nhận giá trị true hoặc false.",
                List.of(new ErrorResponse.FieldErrorItem("unreadOnly", "Chỉ chấp nhận true hoặc false."))
        );
    }
}
