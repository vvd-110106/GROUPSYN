package com.groupsync.common.health;

import com.groupsync.common.response.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Instant;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Health", description = "System health check & RBAC smoke verification")
public class HealthController {

    @GetMapping("/health")
    @Operation(summary = "Public service health check")
    public ApiResponse<Map<String, Object>> health() {
        return ApiResponse.ok(Map.of(
                "service", "groupsync-backend",
                "status", "UP",
                "timezone", "UTC",
                "serverTimeUtc", Instant.now().toString()
        ));
    }

    @GetMapping("/admin/health/ping")
    @Operation(summary = "Admin-only RBAC verification ping")
    public ApiResponse<Map<String, String>> adminPing() {
        return ApiResponse.ok(Map.of("scope", "ADMIN", "status", "OK"));
    }
}
