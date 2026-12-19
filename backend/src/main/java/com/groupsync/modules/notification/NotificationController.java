package com.groupsync.modules.notification;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.security.UserPrincipal;
import java.util.Map;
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
    public ApiResponse<NotificationService.Inbox> list(@AuthenticationPrincipal UserPrincipal user,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(service.list(user.userId(), unreadOnly, page, size));
    }

    @PatchMapping("/{id}/read")
    public ApiResponse<Map<String, Long>> read(@AuthenticationPrincipal UserPrincipal user, @PathVariable Long id) {
        service.read(user.userId(), id);
        return ApiResponse.ok(Map.of("id", id));
    }

    @PatchMapping("/read-all")
    public ApiResponse<Map<String, Integer>> readAll(@AuthenticationPrincipal UserPrincipal user) {
        return ApiResponse.ok(Map.of("updated", service.readAll(user.userId())));
    }
}
