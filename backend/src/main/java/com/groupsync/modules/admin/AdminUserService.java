package com.groupsync.modules.admin;

import com.groupsync.common.response.PageResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.admin.entity.AuditLogEntity;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.repository.PasswordResetTokenRepository;
import com.groupsync.modules.auth.repository.RefreshTokenRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminUserService {

    public static final String TARGET_USER = "USER";
    public static final String ACTION_USER_LOCKED = "USER_LOCKED";
    public static final String ACTION_USER_UNLOCKED = "USER_UNLOCKED";
    public static final String ACTION_SESSION_REVOKED = "SESSION_REVOKED";
    public static final List<String> SESSION_REVOCATION_ACTIONS = List.of(ACTION_USER_LOCKED, ACTION_SESSION_REVOKED);

    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_SEARCH_LENGTH = 255;
    private static final Set<String> ALLOWED_SORT_FIELDS = Set.of("createdAt", "fullName", "email", "status", "role");

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordResetTokenRepository passwordResetTokens;
    private final AuditLogRepository auditLogs;

    public AdminUserService(
            UserRepository users,
            RefreshTokenRepository refreshTokens,
            PasswordResetTokenRepository passwordResetTokens,
            AuditLogRepository auditLogs
    ) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.passwordResetTokens = passwordResetTokens;
        this.auditLogs = auditLogs;
    }

    @Transactional(readOnly = true)
    public PageResponse<AdminUserSummary> listUsers(
            int page,
            int size,
            String search,
            UserEntity.Status status,
            Role role,
            String sort
    ) {
        if (page < 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Số trang không hợp lệ");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Kích thước trang phải từ 1 đến 100");
        }

        Sort resolvedSort = parseSort(sort);
        String searchPattern = toLikePattern(search);
        Page<UserEntity> result = users.searchAdminUsers(
                searchPattern,
                status,
                role,
                PageRequest.of(page, size, resolvedSort)
        );
        List<AdminUserSummary> items = result.getContent().stream()
                .map(AdminUserService::toSummary)
                .toList();

        return new PageResponse<>(
                items,
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages()
        );
    }

    @Transactional(readOnly = true)
    public AdminUserSummary getUserDetail(Long targetUserId) {
        UserEntity target = users.findById(targetUserId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy người dùng"));
        return toSummary(target);
    }

    @Transactional
    public AdminUserSummary updateStatus(
            Long actorUserId,
            Long targetUserId,
            UserEntity.Status nextStatus,
            String reason,
            String ipAddress
    ) {
        String trimmedReason = reason == null ? "" : reason.strip();
        if (trimmedReason.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Bắt buộc nhập lý do thay đổi trạng thái");
        }

        // Khóa danh sách ADMIN đang hoạt động theo thứ tự id trước để tránh hai yêu cầu đồng thời khóa hết Admin cuối.
        List<UserEntity> activeAdmins = nextStatus == UserEntity.Status.LOCKED
                ? users.findAllByRoleAndStatusForUpdate(Role.ADMIN, UserEntity.Status.ACTIVE)
                : List.of();

        UserEntity target = users.findForUpdate(targetUserId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy người dùng"));

        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        String auditAction;
        if (nextStatus == UserEntity.Status.LOCKED) {
            if (target.getRole() == Role.ADMIN
                    && target.getStatus() == UserEntity.Status.ACTIVE
                    && activeAdmins.size() <= 1) {
                throw new AppException(ErrorCode.FORBIDDEN, "Không thể khóa tài khoản quản trị viên cuối cùng");
            }
            target.setStatus(UserEntity.Status.LOCKED);
            target.setLockReason(trimmedReason);
            target.setLockedAt(now);
            // Thu hồi toàn bộ refresh token, quyền đặt lại mật khẩu và ghi mốc audit để vô hiệu Access JWT ngay lập tức.
            refreshTokens.revokeAll(target.getId(), now);
            passwordResetTokens.invalidateUnused(target.getId(), now);
            auditAction = ACTION_USER_LOCKED;
        } else {
            target.setStatus(UserEntity.Status.ACTIVE);
            target.setLockReason(null);
            target.setLockedAt(null);
            auditAction = ACTION_USER_UNLOCKED;
        }

        AuditLogEntity audit = new AuditLogEntity();
        audit.setActor(users.getReferenceById(actorUserId));
        audit.setAction(auditAction);
        audit.setTargetType(TARGET_USER);
        audit.setTargetId(target.getId());
        audit.setReason(trimmedReason);
        audit.setIpAddress(ipAddress);
        audit.setCreatedAt(now);
        auditLogs.save(audit);

        return toSummary(target);
    }

    private static Sort parseSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));
        }
        String[] parts = sort.strip().split(",");
        String field = parts[0].strip();
        if (!ALLOWED_SORT_FIELDS.contains(field) || parts.length > 2) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tham số sắp xếp không hợp lệ");
        }
        Sort.Direction direction = Sort.Direction.DESC;
        if (parts.length == 2 && !parts[1].isBlank()) {
            String rawDirection = parts[1].strip().toLowerCase(Locale.ROOT);
            if ("asc".equals(rawDirection)) {
                direction = Sort.Direction.ASC;
            } else if ("desc".equals(rawDirection)) {
                direction = Sort.Direction.DESC;
            } else {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Chiều sắp xếp không hợp lệ");
            }
        }
        return Sort.by(direction, field).and(Sort.by(Sort.Direction.DESC, "id"));
    }

    private static String toLikePattern(String search) {
        if (search == null || search.isBlank()) {
            return null;
        }
        String trimmed = search.strip();
        if (trimmed.length() > MAX_SEARCH_LENGTH) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Từ khóa tìm kiếm tối đa 255 ký tự");
        }
        // Escape ký tự đại diện LIKE bằng '!' để tìm kiếm chính xác cả chuỗi chứa '%' hoặc '_'.
        String normalized = trimmed.toLowerCase(Locale.ROOT)
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
        return "%" + normalized + "%";
    }

    private static AdminUserSummary toSummary(UserEntity target) {
        return new AdminUserSummary(
                target.getId(),
                target.getEmail(),
                target.getFullName(),
                target.getRole(),
                target.getStatus(),
                target.getLockReason(),
                target.getCreatedAt()
        );
    }

    public record AdminUserSummary(
            Long id,
            String email,
            String fullName,
            Role role,
            UserEntity.Status status,
            String lockReason,
            Instant createdAt
    ) {}
}
