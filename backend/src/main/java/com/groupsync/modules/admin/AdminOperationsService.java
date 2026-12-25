package com.groupsync.modules.admin;

import com.groupsync.common.response.ErrorResponse;
import com.groupsync.common.response.PageResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.admin.repository.PilotFeedbackRepository;
import com.groupsync.modules.group.entity.GroupEntity;
import com.groupsync.modules.group.repository.GroupRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.JpaSort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class AdminOperationsService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_SEARCH_LENGTH = 255;
    private static final int MAX_ACTOR_LENGTH = 255;
    private static final int MAX_ACTION_LENGTH = 80;
    private static final int MAX_TARGET_TYPE_LENGTH = 50;
    private static final int TREND_DAYS = 7;
    // Biên kỹ thuật cột DATETIME(3) của MySQL (1000-01-01..9999-12-31) và giới hạn cửa sổ truy vấn tối đa 5 năm (1827 ngày tính cả 2 năm nhuận).
    private static final Instant MIN_MYSQL_DATETIME_UTC = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant MAX_MYSQL_DATETIME_UTC = Instant.parse("9999-12-31T23:59:59.999Z");
    private static final Duration MAX_QUERY_SPAN = Duration.ofDays(1827);
    private static final DateTimeFormatter TREND_DATE_FORMAT = DateTimeFormatter.ofPattern("dd/MM");
    private static final Set<String> GROUP_SORT_FIELDS = Set.of("createdAt", "name", "status", "memberCount");
    private static final Set<String> AUDIT_SORT_FIELDS = Set.of("createdAt", "action", "targetType");

    private final UserRepository users;
    private final GroupRepository groups;
    private final AiUsageLogRepository aiUsageLogs;
    private final PilotFeedbackRepository pilotFeedbacks;
    private final AuditLogRepository auditLogs;
    private final Clock clock;

    public AdminOperationsService(
            UserRepository users,
            GroupRepository groups,
            AiUsageLogRepository aiUsageLogs,
            PilotFeedbackRepository pilotFeedbacks,
            AuditLogRepository auditLogs,
            Clock clock
    ) {
        this.users = users;
        this.groups = groups;
        this.aiUsageLogs = aiUsageLogs;
        this.pilotFeedbacks = pilotFeedbacks;
        this.auditLogs = auditLogs;
        this.clock = clock;
    }

    public AdminDashboardSummary getDashboard() {
        long activeUsers = users.countByStatus(UserEntity.Status.ACTIVE);
        long lockedUsers = users.countByStatus(UserEntity.Status.LOCKED);
        long totalUsers = activeUsers + lockedUsers;
        long totalGroups = groups.count();
        long newFeedbackCount = pilotFeedbacks.countByStatus(PilotFeedbackEntity.Status.NEW);

        // Tính đủ 7 mốc ngày UTC liên tiếp (từ 6 ngày trước đến hết hôm nay) để khớp đồng hồ quota AI và chống lệch múi giờ.
        LocalDate todayUtc = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        LocalDate firstDayUtc = todayUtc.minusDays(TREND_DAYS - 1L);
        Instant[] boundaries = new Instant[TREND_DAYS + 1];
        for (int i = 0; i <= TREND_DAYS; i++) {
            boundaries[i] = firstDayUtc.plusDays(i).atStartOfDay().toInstant(ZoneOffset.UTC);
        }

        long[] dailyNewUsers = extractDailyCounts(users.countCreatedBySevenUtcDays(
                boundaries[0], boundaries[1], boundaries[2], boundaries[3],
                boundaries[4], boundaries[5], boundaries[6], boundaries[7]
        ));
        long[] dailyAiCalls = extractDailyCounts(aiUsageLogs.countBySevenUtcDays(
                boundaries[0], boundaries[1], boundaries[2], boundaries[3],
                boundaries[4], boundaries[5], boundaries[6], boundaries[7]
        ));

        List<DailyTrendPoint> dailyTrend = new ArrayList<>(TREND_DAYS);
        for (int i = 0; i < TREND_DAYS; i++) {
            String label = TREND_DATE_FORMAT.format(firstDayUtc.plusDays(i));
            dailyTrend.add(new DailyTrendPoint(label, dailyNewUsers[i], dailyAiCalls[i]));
        }

        long aiCallsToday = dailyAiCalls[TREND_DAYS - 1];
        return new AdminDashboardSummary(
                totalUsers,
                activeUsers,
                lockedUsers,
                totalGroups,
                aiCallsToday,
                newFeedbackCount,
                List.copyOf(dailyTrend)
        );
    }

    public PageResponse<AdminGroupMetadata> listGroups(
            int page,
            int size,
            String search,
            GroupEntity.Status status,
            String sort
    ) {
        validatePagination(page, size);
        Sort resolvedSort = parseGroupSort(sort);
        String searchPattern = toLikePattern(search, MAX_SEARCH_LENGTH, "Từ khóa tìm kiếm tối đa 255 ký tự");

        Page<GroupRepository.GroupMetadataRow> result = groups.searchAdminMetadata(
                searchPattern,
                status,
                PageRequest.of(page, size, resolvedSort)
        );
        List<AdminGroupMetadata> items = result.getContent().stream()
                .map(AdminOperationsService::toGroupMetadata)
                .toList();

        return new PageResponse<>(
                items,
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages()
        );
    }

    public AdminGroupMetadata getGroupDetail(Long groupId) {
        if (groupId == null || groupId <= 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mã nhóm không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("id", "Mã nhóm phải là số nguyên dương"))
            );
        }
        GroupRepository.GroupMetadataRow row = groups.findAdminMetadataById(groupId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy nhóm"));
        return toGroupMetadata(row);
    }

    public PageResponse<AdminAuditLogItem> listAuditLogs(
            int page,
            int size,
            String action,
            String actor,
            String targetType,
            Instant fromUtc,
            Instant toInclusiveUtc,
            Instant toExclusiveUtc,
            String sort
    ) {
        validatePagination(page, size);
        validateHistoricalDateRange(fromUtc, toInclusiveUtc, toExclusiveUtc, clock.instant());

        String normalizedAction = normalizeCodeFilter(action, MAX_ACTION_LENGTH, "Mã hành động lọc tối đa 80 ký tự");
        String normalizedTargetType = normalizeCodeFilter(targetType, MAX_TARGET_TYPE_LENGTH, "Loại đối tượng lọc tối đa 50 ký tự");
        String actorPattern = toLikePattern(actor, MAX_ACTOR_LENGTH, "Email người thực hiện tối đa 255 ký tự");
        Sort resolvedSort = parseAuditSort(sort);

        Page<AuditLogRepository.AuditLogRow> result = auditLogs.searchAuditLogs(
                normalizedAction,
                normalizedTargetType,
                actorPattern,
                fromUtc,
                toInclusiveUtc,
                toExclusiveUtc,
                PageRequest.of(page, size, resolvedSort)
        );
        List<AdminAuditLogItem> items = result.getContent().stream()
                .map(AdminOperationsService::toAuditLogItem)
                .toList();

        return new PageResponse<>(
                items,
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages()
        );
    }

    private static void validatePagination(int page, int size) {
        if (page < 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Số trang không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("page", "Số trang phải lớn hơn hoặc bằng 0"))
            );
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Kích thước trang phải từ 1 đến 100",
                    List.of(new ErrorResponse.FieldErrorItem("size", "Kích thước trang phải từ 1 đến 100"))
            );
        }
        if ((long) page * size > Integer.MAX_VALUE) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Phân trang vượt quá giới hạn cho phép",
                    List.of(new ErrorResponse.FieldErrorItem("page", "Vị trí trang vượt quá giới hạn cho phép"))
            );
        }
    }

    // Nhật ký kiểm toán chỉ phục vụ tra cứu lịch sử: giữ biên kỹ thuật DATETIME(3), chặn mốc tương lai vượt biên ngày hiện tại và khoảng > 5 năm.
    private static void validateHistoricalDateRange(
            Instant fromUtc,
            Instant toInclusiveUtc,
            Instant toExclusiveUtc,
            Instant now
    ) {
        // Cận trên cho ISO-8601 `to` là cuối ngày hiện tại tại múi giờ người dùng (tối đa +24h kể từ now); `from` date-only theo UTC+14 tối đa +14h.
        Instant maxFromFallback = now.plus(14, ChronoUnit.HOURS);
        Instant maxToIso = now.plus(24, ChronoUnit.HOURS);
        Instant maxToDateOnly = now.plus(38, ChronoUnit.HOURS);
        if (fromUtc != null) {
            if (fromUtc.isBefore(MIN_MYSQL_DATETIME_UTC) || fromUtc.isAfter(MAX_MYSQL_DATETIME_UTC)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Mốc thời gian bắt đầu nằm ngoài phạm vi hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem("from", "Mốc thời gian bắt đầu nằm ngoài phạm vi hợp lệ"))
                );
            }
            if (fromUtc.isAfter(maxFromFallback)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Thời gian bắt đầu tra cứu lịch sử không được ở tương lai",
                        List.of(new ErrorResponse.FieldErrorItem("from", "Không thể chọn thời gian bắt đầu ở tương lai"))
                );
            }
        }
        Instant effectiveEnd = toInclusiveUtc != null
                ? toInclusiveUtc
                : (toExclusiveUtc != null ? toExclusiveUtc.minusMillis(1) : null);
        if (effectiveEnd != null) {
            if (effectiveEnd.isBefore(MIN_MYSQL_DATETIME_UTC) || effectiveEnd.isAfter(MAX_MYSQL_DATETIME_UTC)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Mốc thời gian kết thúc nằm ngoài phạm vi hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem("to", "Mốc thời gian kết thúc nằm ngoài phạm vi hợp lệ"))
                );
            }
            Instant upperLimit = toInclusiveUtc != null ? maxToIso : maxToDateOnly;
            if (effectiveEnd.isAfter(upperLimit)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Thời gian kết thúc tra cứu lịch sử không được ở tương lai",
                        List.of(new ErrorResponse.FieldErrorItem("to", "Không thể chọn thời gian kết thúc ở tương lai"))
                );
            }
        }
        if (fromUtc != null && toInclusiveUtc != null && fromUtc.isAfter(toInclusiveUtc)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Thời gian bắt đầu không được sau thời gian kết thúc",
                    List.of(new ErrorResponse.FieldErrorItem("from", "Thời gian bắt đầu không được sau thời gian kết thúc"))
            );
        }
        if (fromUtc != null && toExclusiveUtc != null && !fromUtc.isBefore(toExclusiveUtc)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Thời gian bắt đầu không được sau thời gian kết thúc",
                    List.of(new ErrorResponse.FieldErrorItem("from", "Thời gian bắt đầu không được sau thời gian kết thúc"))
            );
        }
        if (fromUtc != null && effectiveEnd != null && Duration.between(fromUtc, effectiveEnd).compareTo(MAX_QUERY_SPAN) > 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Khoảng thời gian tra cứu tối đa là 5 năm",
                    List.of(new ErrorResponse.FieldErrorItem("to", "Khoảng thời gian tra cứu tối đa là 5 năm"))
            );
        }
    }

    private static Sort parseGroupSort(String sort) {
        SortSpec spec = parseSortSpec(sort, GROUP_SORT_FIELDS);
        if (spec == null) {
            return Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));
        }
        // Sắp xếp theo biểu thức đếm thành viên đã được kiểm tra chặt trong whitelist nên không thể chèn JPQL tùy ý.
        if ("memberCount".equals(spec.field())) {
            return JpaSort.unsafe(spec.direction(), "count(m.id)").and(Sort.by(Sort.Direction.DESC, "id"));
        }
        return Sort.by(spec.direction(), spec.field()).and(Sort.by(Sort.Direction.DESC, "id"));
    }

    private static Sort parseAuditSort(String sort) {
        SortSpec spec = parseSortSpec(sort, AUDIT_SORT_FIELDS);
        if (spec == null) {
            return Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));
        }
        return Sort.by(spec.direction(), spec.field()).and(Sort.by(Sort.Direction.DESC, "id"));
    }

    private static SortSpec parseSortSpec(String sort, Set<String> allowedFields) {
        if (sort == null || sort.isBlank()) {
            return null;
        }
        String[] parts = sort.strip().split(",");
        String field = parts[0].strip();
        if (!allowedFields.contains(field) || parts.length > 2) {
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
        return new SortSpec(field, direction);
    }

    private static String normalizeCodeFilter(String value, int maxLength, String tooLongMessage) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.strip().toUpperCase(Locale.ROOT);
        if (normalized.length() > maxLength) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, tooLongMessage);
        }
        return normalized;
    }

    private static String toLikePattern(String search, int maxLength, String tooLongMessage) {
        if (search == null || search.isBlank()) {
            return null;
        }
        String trimmed = search.strip();
        if (trimmed.length() > maxLength) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, tooLongMessage);
        }
        // Escape ký tự đại diện LIKE bằng '!' để truy vấn chính xác khi từ khóa chứa '%' hoặc '_'.
        String normalized = trimmed.toLowerCase(Locale.ROOT)
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
        return "%" + normalized + "%";
    }

    private static long[] extractDailyCounts(List<Object[]> rows) {
        long[] counts = new long[TREND_DAYS];
        if (rows == null || rows.isEmpty()) {
            return counts;
        }
        Object[] row = rows.getFirst();
        if (row == null) {
            return counts;
        }
        for (int i = 0; i < TREND_DAYS && i < row.length; i++) {
            counts[i] = row[i] instanceof Number value ? value.longValue() : 0L;
        }
        return counts;
    }

    private static AdminGroupMetadata toGroupMetadata(GroupRepository.GroupMetadataRow row) {
        return new AdminGroupMetadata(
                row.getId(),
                row.getName(),
                row.getOwnerEmail(),
                row.getMemberCount(),
                row.getStatus(),
                row.getCreatedAt()
        );
    }

    private static AdminAuditLogItem toAuditLogItem(AuditLogRepository.AuditLogRow row) {
        return new AdminAuditLogItem(
                row.getId(),
                row.getActorEmail(),
                row.getAction(),
                row.getTargetType(),
                row.getTargetId(),
                row.getReason(),
                row.getCreatedAt()
        );
    }

    private record SortSpec(String field, Sort.Direction direction) {}

    public record DailyTrendPoint(
            String date,
            long newUsers,
            long aiCalls
    ) {}

    public record AdminDashboardSummary(
            long totalUsers,
            long activeUsers,
            long lockedUsers,
            long totalGroups,
            long aiCallsToday,
            long newFeedbackCount,
            List<DailyTrendPoint> dailyTrend
    ) {}

    public record AdminGroupMetadata(
            Long id,
            String name,
            String ownerEmail,
            long memberCount,
            GroupEntity.Status status,
            Instant createdAt
    ) {}

    public record AdminAuditLogItem(
            Long id,
            String actorEmail,
            String action,
            String targetType,
            Long targetId,
            String reason,
            Instant createdAt
    ) {}
}
