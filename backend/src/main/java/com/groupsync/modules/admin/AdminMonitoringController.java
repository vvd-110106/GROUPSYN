package com.groupsync.modules.admin;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.common.response.PageResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/admin")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin", description = "Giám sát AI Usage, tình trạng hệ thống và quản lý phản hồi pilot")
public class AdminMonitoringController {

    private static final ZoneOffset MAX_IANA_OFFSET = ZoneOffset.ofHours(14);

    private final AdminMonitoringService adminMonitoringService;
    private final Clock clock;

    public AdminMonitoringController(AdminMonitoringService adminMonitoringService, Clock clock) {
        this.adminMonitoringService = adminMonitoringService;
        this.clock = clock;
    }

    @GetMapping("/ai-usage")
    @Operation(summary = "Thống kê AI Usage, trạng thái quota và danh sách log kỹ thuật gần đây theo UTC")
    public ResponseEntity<ApiResponse<AdminMonitoringService.AdminAiUsageSummary>> getAiUsage(
            @RequestParam(defaultValue = "7") int days,
            @RequestParam(defaultValue = "20") int recentLimit,
            @RequestParam(required = false) String provider,
            @RequestParam(required = false) String featureType
    ) {
        AiUsageLogEntity.Provider parsedProvider = parseProvider(provider);
        AiUsageLogEntity.FeatureType parsedFeatureType = parseFeatureType(featureType);
        AdminMonitoringService.AdminAiUsageSummary summary = adminMonitoringService.getAiUsage(
                days,
                recentLimit,
                parsedProvider,
                parsedFeatureType
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(summary));
    }

    @GetMapping("/health")
    @Operation(summary = "Tình trạng các thành phần hệ thống cho quản trị viên (không gọi API dịch vụ ngoài)")
    public ResponseEntity<ApiResponse<List<AdminMonitoringService.AdminServiceHealth>>> getSystemHealth() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminMonitoringService.getSystemHealth()));
    }

    @GetMapping("/feedbacks")
    @Operation(summary = "Danh sách phản hồi pilot có tìm kiếm, lọc trạng thái/danh mục/đánh giá/ngày và phân trang")
    public ResponseEntity<ApiResponse<PageResponse<AdminMonitoringService.PilotFeedbackItem>>> listFeedbacks(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) Integer rating,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false) String sort
    ) {
        PilotFeedbackEntity.Status parsedStatus = parseStatus(status);
        PilotFeedbackEntity.Category parsedCategory = parseCategory(category);
        Instant now = clock.instant();
        Instant fromUtc = parseFromUtc(from, now);
        ToBoundary toBoundary = parseToBoundary(to, now);

        PageResponse<AdminMonitoringService.PilotFeedbackItem> result = adminMonitoringService.listFeedbacks(
                page,
                size,
                parsedStatus,
                parsedCategory,
                rating,
                search,
                fromUtc,
                toBoundary.inclusiveUtc(),
                toBoundary.exclusiveUtc(),
                sort
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(result));
    }

    @PatchMapping("/feedbacks/{id}")
    @Operation(summary = "Cập nhật trạng thái và ghi chú xử lý phản hồi pilot kèm ghi nhận Audit Log")
    public ResponseEntity<ApiResponse<AdminMonitoringService.PilotFeedbackItem>> updateFeedback(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long id,
            @RequestBody UpdateFeedbackRequest request,
            HttpServletRequest servlet
    ) {
        PilotFeedbackEntity.Status parsedStatus = parseRequiredStatus(request != null ? request.status() : null);
        String adminNote = request != null ? request.adminNote() : null;
        AdminMonitoringService.PilotFeedbackItem updated = adminMonitoringService.updateFeedback(
                principal.userId(),
                id,
                parsedStatus,
                adminNote,
                servlet.getRemoteAddr()
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(updated, "Đã cập nhật trạng thái phản hồi"));
    }

    private static AiUsageLogEntity.Provider parseProvider(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return AiUsageLogEntity.Provider.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Nhà cung cấp AI lọc không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("provider", "Nhà cung cấp AI lọc không hợp lệ"))
            );
        }
    }

    private static AiUsageLogEntity.FeatureType parseFeatureType(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return AiUsageLogEntity.FeatureType.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Loại chức năng AI lọc không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("featureType", "Loại chức năng AI lọc không hợp lệ"))
            );
        }
    }

    private static PilotFeedbackEntity.Status parseStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return PilotFeedbackEntity.Status.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Trạng thái phản hồi không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("status", "Trạng thái phản hồi không hợp lệ"))
            );
        }
    }

    private static PilotFeedbackEntity.Status parseRequiredStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Trạng thái phản hồi không được để trống",
                    List.of(new ErrorResponse.FieldErrorItem("status", "Trạng thái phản hồi không được để trống"))
            );
        }
        return parseStatus(raw);
    }

    private static PilotFeedbackEntity.Category parseCategory(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return PilotFeedbackEntity.Category.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Danh mục phản hồi không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("category", "Danh mục phản hồi không hợp lệ"))
            );
        }
    }

    // Chấp nhận cả mốc ISO-8601 có múi giờ và ngày YYYY-MM-DD (quy đổi về đầu ngày UTC 00:00:00Z).
    private static Instant parseFromUtc(String raw, Instant now) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.strip();
        try {
            Instant parsed = OffsetDateTime.parse(trimmed).toInstant();
            if (parsed.isAfter(now)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Thời gian bắt đầu tra cứu lịch sử không được ở tương lai",
                        List.of(new ErrorResponse.FieldErrorItem("from", "Không thể chọn thời gian bắt đầu ở tương lai"))
                );
            }
            return parsed;
        } catch (DateTimeParseException ignored) {
            try {
                LocalDate parsed = LocalDate.parse(trimmed);
                if (parsed.getYear() < 1000 || parsed.getYear() > 9998) {
                    throw new AppException(
                            ErrorCode.VALIDATION_ERROR,
                            "Mốc thời gian truy vấn nằm ngoài phạm vi hợp lệ",
                            List.of(new ErrorResponse.FieldErrorItem("from", "Mốc thời gian nằm ngoài phạm vi hợp lệ"))
                    );
                }
                if (parsed.isAfter(LocalDate.ofInstant(now, MAX_IANA_OFFSET))) {
                    throw new AppException(
                            ErrorCode.VALIDATION_ERROR,
                            "Thời gian bắt đầu tra cứu lịch sử không được ở tương lai",
                            List.of(new ErrorResponse.FieldErrorItem("from", "Không thể chọn ngày bắt đầu ở tương lai"))
                    );
                }
                return parsed.atStartOfDay().toInstant(ZoneOffset.UTC);
            } catch (DateTimeParseException ex) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Mốc thời gian truy vấn không hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem("from", "Định dạng ngày/giờ không hợp lệ"))
                );
            }
        }
    }

    // Với ngày YYYY-MM-DD dùng biên trên nửa mở (< đầu ngày kế tiếp UTC) để không sót bản ghi sát cuối ngày; ISO-8601 giữ nguyên <=.
    private static ToBoundary parseToBoundary(String raw, Instant now) {
        if (raw == null || raw.isBlank()) {
            return new ToBoundary(null, null);
        }
        String trimmed = raw.strip();
        try {
            return new ToBoundary(OffsetDateTime.parse(trimmed).toInstant(), null);
        } catch (DateTimeParseException ignored) {
            try {
                LocalDate parsed = LocalDate.parse(trimmed);
                if (parsed.getYear() < 1000 || parsed.getYear() > 9998) {
                    throw new AppException(
                            ErrorCode.VALIDATION_ERROR,
                            "Mốc thời gian truy vấn nằm ngoài phạm vi hợp lệ",
                            List.of(new ErrorResponse.FieldErrorItem("to", "Mốc thời gian nằm ngoài phạm vi hợp lệ"))
                    );
                }
                if (parsed.isAfter(LocalDate.ofInstant(now, MAX_IANA_OFFSET))) {
                    throw new AppException(
                            ErrorCode.VALIDATION_ERROR,
                            "Thời gian kết thúc tra cứu lịch sử không được ở tương lai",
                            List.of(new ErrorResponse.FieldErrorItem("to", "Không thể chọn ngày kết thúc ở tương lai"))
                    );
                }
                Instant nextDayStartUtc = parsed.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);
                return new ToBoundary(null, nextDayStartUtc);
            } catch (DateTimeParseException ex) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Mốc thời gian truy vấn không hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem("to", "Định dạng ngày/giờ không hợp lệ"))
                );
            }
        }
    }

    private record ToBoundary(Instant inclusiveUtc, Instant exclusiveUtc) {}

    record UpdateFeedbackRequest(
            @JsonDeserialize(using = FeedbackController.StrictStringDeserializer.class) String status,
            @JsonDeserialize(using = FeedbackController.StrictStringDeserializer.class) String adminNote
    ) {}
}
