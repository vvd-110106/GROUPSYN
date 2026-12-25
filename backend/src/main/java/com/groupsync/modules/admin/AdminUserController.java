package com.groupsync.modules.admin;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.common.response.PageResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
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
@RequestMapping("/api/v1/admin/users")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin", description = "Quản trị tài khoản và bảo vệ quyền hệ thống")
public class AdminUserController {

    private final AdminUserService adminUserService;

    public AdminUserController(AdminUserService adminUserService) {
        this.adminUserService = adminUserService;
    }

    @GetMapping
    @Operation(summary = "Danh sách người dùng có tìm kiếm, lọc trạng thái/vai trò, sắp xếp và phân trang")
    public ResponseEntity<ApiResponse<PageResponse<AdminUserService.AdminUserSummary>>> listUsers(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String sort
    ) {
        UserEntity.Status parsedStatus = parseStatus(status);
        Role parsedRole = parseRole(role);
        PageResponse<AdminUserService.AdminUserSummary> result = adminUserService.listUsers(
                page,
                size,
                search,
                parsedStatus,
                parsedRole,
                sort
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(result));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết tài khoản người dùng (không trả mật khẩu, token hay lịch riêng)")
    public ResponseEntity<ApiResponse<AdminUserService.AdminUserSummary>> getUserDetail(@PathVariable("id") Long id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminUserService.getUserDetail(id)));
    }

    @PatchMapping("/{id}/status")
    @Operation(summary = "Khóa hoặc mở khóa tài khoản người dùng kèm thu hồi phiên và audit log")
    public ResponseEntity<ApiResponse<AdminUserService.AdminUserSummary>> updateStatus(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateUserStatusRequest request,
            HttpServletRequest servlet
    ) {
        AdminUserService.AdminUserSummary summary = adminUserService.updateStatus(
                principal.userId(),
                id,
                request.status(),
                request.reason(),
                servlet.getRemoteAddr()
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(summary, "Cập nhật trạng thái thành công"));
    }

    private static UserEntity.Status parseStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return UserEntity.Status.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Trạng thái lọc không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("status", "Trạng thái lọc không hợp lệ"))
            );
        }
    }

    private static Role parseRole(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Role.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Vai trò lọc không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("role", "Vai trò lọc không hợp lệ"))
            );
        }
    }

    record UpdateUserStatusRequest(
            @NotNull(message = "Vui lòng chọn trạng thái tài khoản") UserEntity.Status status,
            @JsonDeserialize(using = FeedbackController.StrictStringDeserializer.class)
            @Size(max = 500, message = "Lý do thay đổi trạng thái tối đa 500 ký tự") String reason
    ) {}
}
