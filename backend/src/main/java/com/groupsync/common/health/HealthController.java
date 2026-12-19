package com.groupsync.common.health;

import com.groupsync.common.response.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Instant;
import java.util.Map;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.boot.actuate.health.Status;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Health", description = "System health check & RBAC smoke verification")
public class HealthController {
    private final HealthEndpoint dependencies;

    public HealthController(HealthEndpoint dependencies) {
        this.dependencies = dependencies;
    }

    @GetMapping("/health")
    @Operation(summary = "Public service health check")
    public ResponseEntity<ApiResponse<Map<String, Object>>> health() {
        boolean up = Status.UP.equals(dependencies.health().getStatus());
        var response = new ApiResponse<Map<String, Object>>(up, Map.of(
                "service", "groupsync-backend",
                "status", up ? "UP" : "DOWN",
                "timezone", "UTC",
                "serverTimeUtc", Instant.now().toString()
        ), up ? "OK" : "Dịch vụ chưa sẵn sàng.", Instant.now(), org.slf4j.MDC.get("traceId"));
        return ResponseEntity.status(up ? 200 : 503).body(response);
    }

    @GetMapping("/admin/health/ping")
    @Operation(summary = "Admin-only RBAC verification ping")
    public ApiResponse<Map<String, String>> adminPing() {
        return ApiResponse.ok(Map.of("scope", "ADMIN", "status", "OK"));
    }
}
