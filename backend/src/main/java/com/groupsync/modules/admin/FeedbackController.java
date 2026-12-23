package com.groupsync.modules.admin;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.Locale;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Feedbacks", description = "Gửi phản hồi pilot từ người dùng đã đăng nhập")
public class FeedbackController {

    private final AdminMonitoringService adminMonitoringService;

    public FeedbackController(AdminMonitoringService adminMonitoringService) {
        this.adminMonitoringService = adminMonitoringService;
    }

    // Hỗ trợ đường dẫn chuẩn /feedbacks và giữ đường dẫn tương thích ngược /feedback theo tài liệu hợp đồng API.
    @PostMapping({"/feedbacks", "/feedback"})
    @Operation(summary = "Gửi phản hồi pilot từ người dùng đã đăng nhập")
    public ResponseEntity<ApiResponse<AdminMonitoringService.PilotFeedbackItem>> submitFeedback(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody CreateFeedbackRequest request
    ) {
        PilotFeedbackEntity.Category category = parseCategory(request != null ? request.category() : null);
        AdminMonitoringService.PilotFeedbackItem created = adminMonitoringService.createFeedback(
                principal.userId(),
                category,
                request != null ? request.rating() : null,
                request != null ? request.message() : null,
                request != null ? request.pagePath() : null
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(created, "Đã gửi phản hồi thành công"));
    }

    private static PilotFeedbackEntity.Category parseCategory(String raw) {
        if (raw == null || raw.isBlank()) {
            return PilotFeedbackEntity.Category.OTHER;
        }
        try {
            return PilotFeedbackEntity.Category.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Danh mục phản hồi không hợp lệ");
        }
    }

    record CreateFeedbackRequest(
            String category,
            Integer rating,
            String message,
            String pagePath
    ) {}
}
