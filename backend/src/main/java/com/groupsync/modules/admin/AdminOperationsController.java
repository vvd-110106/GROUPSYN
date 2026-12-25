package com.groupsync.modules.admin;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.common.response.PageResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.group.entity.GroupEntity;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/admin")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin", description = "Thống kê tổng quan, metadata nhóm chỉ đọc và nhật ký kiểm toán")
public class AdminOperationsController {

    private static final ZoneOffset MAX_IANA_OFFSET = ZoneOffset.ofHours(14);

    private final AdminOperationsService adminOperationsService;
    private final Clock clock;

    public AdminOperationsController(AdminOperationsService adminOperationsService, Clock clock) {
        this.adminOperationsService = adminOperationsService;
        this.clock = clock;
    }

    @GetMapping("/dashboard")
    @Operation(summary = "Thống kê tổng quan hệ thống và xu hướng 7 ngày gần nhất theo UTC")
    public ResponseEntity<ApiResponse<AdminOperationsService.AdminDashboardSummary>> dashboard() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminOperationsService.getDashboard()));
    }

    @GetMapping("/groups")
    @Operation(summary = "Danh sách metadata nhóm chỉ đọc có tìm kiếm, lọc trạng thái, sắp xếp và phân trang")
    public ResponseEntity<ApiResponse<PageResponse<AdminOperationsService.AdminGroupMetadata>>> listGroups(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort
    ) {
        GroupEntity.Status parsedStatus = parseGroupStatus(status);
        PageResponse<AdminOperationsService.AdminGroupMetadata> result = adminOperationsService.listGroups(
                page,
                size,
                search,
                parsedStatus,
                sort
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(result));
    }

    @GetMapping("/groups/{id}")
    @Operation(summary = "Xem chi tiết metadata nhóm chỉ đọc (không trả sự kiện, poll, lời mời hay lịch riêng)")
    public ResponseEntity<ApiResponse<AdminOperationsService.AdminGroupMetadata>> getGroupDetail(
            @PathVariable("id") Long id
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminOperationsService.getGroupDetail(id)));
    }

    @GetMapping("/audit-logs")
    @Operation(summary = "Tra cứu nhật ký kiểm toán chỉ đọc (ứng dụng ghi theo quy ước chỉ thêm mới) có lọc theo hành động, người thực hiện, thời gian và phân trang")
    public ResponseEntity<ApiResponse<PageResponse<AdminOperationsService.AdminAuditLogItem>>> listAuditLogs(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String actor,
            @RequestParam(required = false) String targetType,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false) String sort
    ) {
        Instant now = clock.instant();
        Instant fromUtc = parseFromUtc(from, now);
        ToBoundary toBoundary = parseToBoundary(to, now);
        PageResponse<AdminOperationsService.AdminAuditLogItem> result = adminOperationsService.listAuditLogs(
                page,
                size,
                action,
                actor,
                targetType,
                fromUtc,
                toBoundary.inclusiveUtc(),
                toBoundary.exclusiveUtc(),
                sort
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(result));
    }

    private static GroupEntity.Status parseGroupStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return GroupEntity.Status.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Trạng thái nhóm lọc không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("status", "Trạng thái nhóm lọc không hợp lệ"))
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
                // UTC+14 là múi giờ IANA lớn nhất; mọi ngày lớn hơn hôm nay tại UTC+14 chắc chắn là ngày tương lai ở mọi nơi.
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

    // Với ngày YYYY-MM-DD dùng biên trên nửa mở (< đầu ngày kế tiếp UTC) để không mất bản ghi sát cuối ngày; ISO-8601 giữ nguyên ngữ nghĩa <=.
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
}
