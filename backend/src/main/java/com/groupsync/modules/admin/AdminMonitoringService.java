package com.groupsync.modules.admin;

import com.groupsync.common.response.ErrorResponse;
import com.groupsync.common.response.PageResponse;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.integration.ai.GeminiAiClient;
import com.groupsync.integration.email.EmailSender;
import com.groupsync.integration.email.SmtpEmailSender;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.entity.AuditLogEntity;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.admin.repository.PilotFeedbackRepository;
import com.groupsync.modules.user.repository.UserRepository;
import java.sql.Connection;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.sql.DataSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.HealthComponent;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.boot.actuate.health.Status;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminMonitoringService {

    public static final String TARGET_PILOT_FEEDBACK = "PILOT_FEEDBACK";
    public static final String ACTION_FEEDBACK_UPDATED = "FEEDBACK_UPDATED";

    private static final int MIN_WINDOW_DAYS = 1;
    private static final int MAX_WINDOW_DAYS = 30;
    private static final int MIN_RECENT_LIMIT = 1;
    private static final int MAX_RECENT_LIMIT = 100;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_SEARCH_LENGTH = 255;
    private static final int MIN_FEEDBACK_MESSAGE_LENGTH = 10;
    private static final int MAX_FEEDBACK_MESSAGE_LENGTH = 2000;
    private static final int MAX_PAGE_PATH_LENGTH = 200;
    private static final int MAX_ADMIN_NOTE_LENGTH = 500;
    private static final int MAX_AUDIT_REASON_LENGTH = 500;
    private static final int DB_VALIDATION_TIMEOUT_SECONDS = 2;
    // Biên kỹ thuật cột DATETIME(3) của MySQL (1000-01-01..9999-12-31) và giới hạn cửa sổ truy vấn tối đa 5 năm (1827 ngày tính cả 2 năm nhuận).
    private static final Instant MIN_MYSQL_DATETIME_UTC = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant MAX_MYSQL_DATETIME_UTC = Instant.parse("9999-12-31T23:59:59.999Z");
    private static final Duration MAX_QUERY_SPAN = Duration.ofDays(1827);
    private static final DateTimeFormatter DAILY_LABEL_FORMAT = DateTimeFormatter.ofPattern("dd/MM");
    private static final Set<String> FEEDBACK_SORT_FIELDS = Set.of(
            "createdAt",
            "updatedAt",
            "status",
            "category",
            "rating"
    );

    private final AiUsageLogRepository aiUsageLogs;
    private final PilotFeedbackRepository pilotFeedbacks;
    private final AuditLogRepository auditLogs;
    private final UserRepository users;
    private final AiQuota aiQuota;
    private final GeminiAiClient geminiAiClient;
    private final EmailSender emailSender;
    private final DataSource dataSource;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final ObjectProvider<HealthEndpoint> healthEndpointProvider;
    private final Clock clock;
    private final String aiConfiguredMode;
    private final String placesConfiguredMode;
    private final boolean placesAllowExternalCalls;

    public AdminMonitoringService(
            AiUsageLogRepository aiUsageLogs,
            PilotFeedbackRepository pilotFeedbacks,
            AuditLogRepository auditLogs,
            UserRepository users,
            AiQuota aiQuota,
            GeminiAiClient geminiAiClient,
            EmailSender emailSender,
            DataSource dataSource,
            ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectProvider<HealthEndpoint> healthEndpointProvider,
            AppProperties appProperties,
            String placesConfiguredMode,
            boolean placesAllowExternalCalls
    ) {
        this(
                aiUsageLogs,
                pilotFeedbacks,
                auditLogs,
                users,
                aiQuota,
                geminiAiClient,
                emailSender,
                dataSource,
                redisProvider,
                healthEndpointProvider,
                Clock.systemUTC(),
                appProperties,
                placesConfiguredMode,
                placesAllowExternalCalls
        );
    }

    @Autowired
    public AdminMonitoringService(
            AiUsageLogRepository aiUsageLogs,
            PilotFeedbackRepository pilotFeedbacks,
            AuditLogRepository auditLogs,
            UserRepository users,
            AiQuota aiQuota,
            GeminiAiClient geminiAiClient,
            EmailSender emailSender,
            DataSource dataSource,
            ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectProvider<HealthEndpoint> healthEndpointProvider,
            Clock clock,
            AppProperties appProperties,
            @Value("${app.places.mode:catalog}") String placesConfiguredMode,
            @Value("${app.places.allow-external-calls:false}") boolean placesAllowExternalCalls
    ) {
        this.aiUsageLogs = aiUsageLogs;
        this.pilotFeedbacks = pilotFeedbacks;
        this.auditLogs = auditLogs;
        this.users = users;
        this.aiQuota = aiQuota;
        this.geminiAiClient = geminiAiClient;
        this.emailSender = emailSender;
        this.dataSource = dataSource;
        this.redisProvider = redisProvider;
        this.healthEndpointProvider = healthEndpointProvider;
        this.clock = clock;
        String rawAiMode = appProperties.ai() != null && appProperties.ai().mode() != null
                ? appProperties.ai().mode().strip().toLowerCase(Locale.ROOT)
                : "mock";
        this.aiConfiguredMode = rawAiMode.isEmpty() ? "mock" : rawAiMode;
        this.placesConfiguredMode = placesConfiguredMode == null || placesConfiguredMode.isBlank()
                ? "catalog"
                : placesConfiguredMode.strip().toLowerCase(Locale.ROOT);
        this.placesAllowExternalCalls = placesAllowExternalCalls;
    }

    @Transactional(readOnly = true)
    public AdminAiUsageSummary getAiUsage(
            int days,
            int recentLimit,
            AiUsageLogEntity.Provider providerFilter,
            AiUsageLogEntity.FeatureType featureTypeFilter
    ) {
        if (days < MIN_WINDOW_DAYS || days > MAX_WINDOW_DAYS) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Số ngày thống kê phải từ 1 đến 30",
                    List.of(new ErrorResponse.FieldErrorItem("days", "Số ngày thống kê phải từ 1 đến 30"))
            );
        }
        if (recentLimit < MIN_RECENT_LIMIT || recentLimit > MAX_RECENT_LIMIT) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Số lượng nhật ký gần đây phải từ 1 đến 100",
                    List.of(new ErrorResponse.FieldErrorItem("recentLimit", "Số lượng nhật ký gần đây phải từ 1 đến 100"))
            );
        }

        Instant now = clock.instant();
        LocalDate todayUtc = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        LocalDate firstDayUtc = todayUtc.minusDays(days - 1L);
        Instant windowStartUtc = firstDayUtc.atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant todayStartUtc = todayUtc.atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant windowEndUtc = todayUtc.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);

        List<Object[]> summaryRows = aiUsageLogs.aggregateWindowSummary(
                windowStartUtc,
                todayStartUtc,
                windowEndUtc,
                AiUsageLogEntity.Provider.GEMINI,
                AiUsageLogEntity.Provider.MOCK,
                AiUsageLogEntity.Provider.FALLBACK
        );
        Object[] row = summaryRows != null && !summaryRows.isEmpty() ? summaryRows.getFirst() : new Object[11];

        long totalCalls = longAt(row, 0);
        long successCount = longAt(row, 1);
        long errorCount = longAt(row, 2);
        long rateLimitErrorCount = longAt(row, 3);
        long fallbackCount = longAt(row, 4);
        long geminiCount = longAt(row, 5);
        long mockCount = longAt(row, 6);
        long totalLatencyMs = longAt(row, 7);
        long totalEstimatedTokens = longAt(row, 8);
        long totalCallsToday = longAt(row, 9);
        long geminiCallsToday = longAt(row, 10);

        long avgLatencyMs = totalCalls > 0 ? Math.round((double) totalLatencyMs / totalCalls) : 0L;
        double successRate = toPercent(successCount, totalCalls);
        double fallbackRate = toPercent(fallbackCount, totalCalls);

        AiQuota.QuotaSnapshot quotaSnapshot = aiQuota.snapshot(now);
        // Bộ đếm quota chỉ phản ánh hạn mức Gemini thực sự tiêu thụ trong ngày UTC, không cộng gộp các lượt MOCK cục bộ.
        long usedToday = quotaSnapshot.available()
                ? Math.max(quotaSnapshot.dayUsed(), geminiCallsToday)
                : geminiCallsToday;
        int minuteUsedCurrent = quotaSnapshot.available() ? quotaSnapshot.minuteUsed() : 0;
        String quotaStoreStatus = quotaSnapshot.available() ? "UP" : "UNAVAILABLE";

        List<ProviderUsageCount> byProvider = List.of(
                new ProviderUsageCount(AiUsageLogEntity.Provider.GEMINI, geminiCount),
                new ProviderUsageCount(AiUsageLogEntity.Provider.MOCK, mockCount),
                new ProviderUsageCount(AiUsageLogEntity.Provider.FALLBACK, fallbackCount)
        );

        List<DailyAiUsagePoint> dailySeries = buildDailySeries(
                firstDayUtc,
                days,
                aiUsageLogs.findDailyMetricRows(windowStartUtc, windowEndUtc)
        );

        List<RecentAiUsageLog> recentLogs = aiUsageLogs.findRecentMetadata(
                        windowStartUtc,
                        windowEndUtc,
                        providerFilter,
                        featureTypeFilter,
                        PageRequest.of(0, recentLimit)
                ).stream()
                .map(AdminMonitoringService::toRecentLog)
                .toList();

        return new AdminAiUsageSummary(
                aiQuota.dailyLimit(),
                aiQuota.userDailyLimit(),
                aiQuota.minuteLimit(),
                usedToday,
                minuteUsedCurrent,
                aiConfiguredMode,
                geminiAiClient.isExternalCallsAllowed(),
                quotaSnapshot.emergencyStopActive(),
                quotaStoreStatus,
                totalCalls,
                totalCallsToday,
                avgLatencyMs,
                successRate,
                errorCount,
                rateLimitErrorCount,
                fallbackCount,
                fallbackRate,
                totalEstimatedTokens,
                days,
                "UTC",
                byProvider,
                dailySeries,
                recentLogs
        );
    }

    // Không gắn @Transactional để lỗi kết nối cơ sở dữ liệu được bắt gọn trong probeDatabase và trả trạng thái DOWN thay vì lỗi 500.
    public List<AdminServiceHealth> getSystemHealth() {
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        AiQuota.QuotaSnapshot quotaSnapshot = aiQuota.snapshot(now);

        List<AdminServiceHealth> components = new ArrayList<>(8);
        components.add(new AdminServiceHealth(
                "backend",
                "Backend API",
                "UP",
                0L,
                null,
                true,
                "Ứng dụng Spring Boot đang hoạt động bình thường (múi giờ UTC)",
                now
        ));
        components.add(probeDatabase(now));
        components.add(probeRedis(now));
        components.add(checkReminders(now));
        // Các dịch vụ bên ngoài chỉ đánh giá theo cấu hình nội bộ và trạng thái Redis, tuyệt đối không gửi request ra Internet.
        components.add(checkAiGateway(quotaSnapshot, now));
        components.add(checkPlacesProvider(now));
        components.add(checkEmailSmtp(now));
        components.add(new AdminServiceHealth(
                "weather_provider",
                "Dịch vụ thời tiết",
                "DEGRADED",
                null,
                null,
                false,
                "Dịch vụ thời tiết chưa được tích hợp (giữ ngân sách 0 VNĐ)",
                now
        ));
        return List.copyOf(components);
    }

    @Transactional
    public PilotFeedbackItem createFeedback(
            Long userId,
            PilotFeedbackEntity.Category category,
            Integer rating,
            String message,
            String pagePath
    ) {
        String normalizedMessage = validateFeedbackMessage(message);
        Byte normalizedRating = validateRating(rating);
        String sanitizedPagePath = sanitizePagePath(pagePath);

        PilotFeedbackEntity entity = new PilotFeedbackEntity();
        entity.setUser(users.getReferenceById(userId));
        entity.setCategory(category != null ? category : PilotFeedbackEntity.Category.OTHER);
        entity.setRating(normalizedRating);
        entity.setMessage(normalizedMessage);
        entity.setPagePath(sanitizedPagePath);
        entity.setStatus(PilotFeedbackEntity.Status.NEW);

        PilotFeedbackEntity saved = pilotFeedbacks.saveAndFlush(entity);
        return pilotFeedbacks.findRowById(saved.getId())
                .map(AdminMonitoringService::toFeedbackItem)
                .orElseThrow(() -> new AppException(ErrorCode.INTERNAL_ERROR, "Không thể tải lại phản hồi vừa tạo"));
    }

    @Transactional(readOnly = true)
    public PageResponse<PilotFeedbackItem> listFeedbacks(
            int page,
            int size,
            PilotFeedbackEntity.Status status,
            PilotFeedbackEntity.Category category,
            Integer rating,
            String search,
            Instant fromUtc,
            Instant toInclusiveUtc,
            Instant toExclusiveUtc,
            String sort
    ) {
        validatePagination(page, size);
        Byte validatedRating = validateRating(rating);
        validateDateRange(fromUtc, toInclusiveUtc, toExclusiveUtc, clock.instant());

        String searchPattern = toLikePattern(search, MAX_SEARCH_LENGTH, "Từ khóa tìm kiếm tối đa 255 ký tự");
        Sort resolvedSort = parseFeedbackSort(sort);

        Page<PilotFeedbackRepository.PilotFeedbackRow> result = pilotFeedbacks.searchAdminFeedbacks(
                status,
                category,
                validatedRating,
                searchPattern,
                fromUtc,
                toInclusiveUtc,
                toExclusiveUtc,
                PageRequest.of(page, size, resolvedSort)
        );
        List<PilotFeedbackItem> items = result.getContent().stream()
                .map(AdminMonitoringService::toFeedbackItem)
                .toList();

        return new PageResponse<>(
                items,
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages()
        );
    }

    @Transactional
    public PilotFeedbackItem updateFeedback(
            Long actorUserId,
            Long feedbackId,
            PilotFeedbackEntity.Status nextStatus,
            String adminNote,
            String ipAddress
    ) {
        if (feedbackId == null || feedbackId <= 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mã phản hồi không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("id", "Mã phản hồi phải là số nguyên dương"))
            );
        }
        if (nextStatus == null) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Trạng thái phản hồi không được để trống",
                    List.of(new ErrorResponse.FieldErrorItem("status", "Trạng thái phản hồi không được để trống"))
            );
        }

        PilotFeedbackEntity feedback = pilotFeedbacks.findById(feedbackId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy phản hồi"));
        PilotFeedbackEntity.Status previousStatus = feedback.getStatus();

        feedback.setStatus(nextStatus);
        // Tuân thủ ngữ nghĩa PATCH: chỉ thay đổi adminNote khi trường này có trong request (null = giữ nguyên, chuỗi rỗng = xóa ghi chú).
        String effectiveNoteForAudit = null;
        if (adminNote != null) {
            String normalizedNote = normalizeAdminNote(adminNote);
            feedback.setAdminNote(normalizedNote);
            effectiveNoteForAudit = normalizedNote != null ? normalizedNote : "(đã xóa ghi chú)";
        }
        pilotFeedbacks.saveAndFlush(feedback);

        // Mọi thay đổi xử lý phản hồi phải được ghi nhận trong cùng giao dịch vào audit_logs theo quy ước append-only.
        AuditLogEntity audit = new AuditLogEntity();
        audit.setActor(users.getReferenceById(actorUserId));
        audit.setAction(ACTION_FEEDBACK_UPDATED);
        audit.setTargetType(TARGET_PILOT_FEEDBACK);
        audit.setTargetId(feedback.getId());
        audit.setReason(buildFeedbackAuditReason(previousStatus, nextStatus, effectiveNoteForAudit));
        audit.setIpAddress(ipAddress);
        auditLogs.save(audit);

        return pilotFeedbacks.findRowById(feedback.getId())
                .map(AdminMonitoringService::toFeedbackItem)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy phản hồi"));
    }

    private AdminServiceHealth probeDatabase(Instant now) {
        long startNanos = System.nanoTime();
        try (Connection connection = dataSource.getConnection()) {
            boolean valid = connection.isValid(DB_VALIDATION_TIMEOUT_SECONDS);
            long latencyMs = elapsedMillis(startNanos);
            if (valid) {
                return new AdminServiceHealth(
                        "database",
                        "Cơ sở dữ liệu (MySQL)",
                        "UP",
                        latencyMs,
                        null,
                        true,
                        "Kết nối cơ sở dữ liệu phản hồi bình thường",
                        now
                );
            }
            return new AdminServiceHealth(
                    "database",
                    "Cơ sở dữ liệu (MySQL)",
                    "DOWN",
                    latencyMs,
                    null,
                    true,
                    "Kết nối cơ sở dữ liệu không hợp lệ",
                    now
            );
        } catch (Exception ex) {
            // Không đưa thông điệp ngoại lệ SQL vào phản hồi để tránh rò rỉ JDBC URL hoặc thông tin xác thực.
            return new AdminServiceHealth(
                    "database",
                    "Cơ sở dữ liệu (MySQL)",
                    "DOWN",
                    elapsedMillis(startNanos),
                    null,
                    true,
                    "Không thể kết nối tới cơ sở dữ liệu",
                    now
            );
        }
    }

    private AdminServiceHealth probeRedis(Instant now) {
        StringRedisTemplate template = redisProvider.getIfAvailable();
        if (template == null) {
            return new AdminServiceHealth(
                    "redis",
                    "Redis Cache & Quota",
                    "DOWN",
                    null,
                    null,
                    false,
                    "Redis chưa được kích hoạt trong cấu hình môi trường hiện tại",
                    now
            );
        }
        long startNanos = System.nanoTime();
        try {
            String pong = template.execute((RedisConnection connection) -> connection.ping());
            long latencyMs = elapsedMillis(startNanos);
            if ("PONG".equalsIgnoreCase(pong)) {
                return new AdminServiceHealth(
                        "redis",
                        "Redis Cache & Quota",
                        "UP",
                        latencyMs,
                        null,
                        true,
                        "Kết nối Redis phản hồi PONG bình thường",
                        now
                );
            }
            return new AdminServiceHealth(
                    "redis",
                    "Redis Cache & Quota",
                    "DOWN",
                    latencyMs,
                    null,
                    true,
                    "Redis không phản hồi PONG hợp lệ",
                    now
            );
        } catch (Exception ex) {
            return new AdminServiceHealth(
                    "redis",
                    "Redis Cache & Quota",
                    "DOWN",
                    elapsedMillis(startNanos),
                    null,
                    true,
                    "Không thể kết nối tới Redis",
                    now
            );
        }
    }

    private AdminServiceHealth checkReminders(Instant now) {
        HealthEndpoint endpoint = healthEndpointProvider.getIfAvailable();
        if (endpoint == null) {
            return new AdminServiceHealth(
                    "reminders",
                    "Bộ lập lịch nhắc lịch",
                    "DEGRADED",
                    null,
                    null,
                    false,
                    "Actuator HealthEndpoint chưa sẵn sàng trong môi trường hiện tại",
                    now
            );
        }
        try {
            HealthComponent component = endpoint.healthForPath("reminders");
            if (component == null) {
                return new AdminServiceHealth(
                        "reminders",
                        "Bộ lập lịch nhắc lịch",
                        "DEGRADED",
                        null,
                        null,
                        false,
                        "Bộ lập lịch nhắc lịch đang tắt trong cấu hình môi trường hiện tại",
                        now
                );
            }
            if (Status.UP.equals(component.getStatus())) {
                return new AdminServiceHealth(
                        "reminders",
                        "Bộ lập lịch nhắc lịch",
                        "UP",
                        null,
                        null,
                        true,
                        "Tác vụ nhắc lịch hoàn tất đúng chu kỳ gần nhất",
                        now
                );
            }
            return new AdminServiceHealth(
                    "reminders",
                    "Bộ lập lịch nhắc lịch",
                    "DOWN",
                    null,
                    null,
                    true,
                    "Tác vụ nhắc lịch chưa hoàn tất trong cửa sổ giám sát 60 giây",
                    now
            );
        } catch (Exception ex) {
            return new AdminServiceHealth(
                    "reminders",
                    "Bộ lập lịch nhắc lịch",
                    "DOWN",
                    null,
                    null,
                    true,
                    "Không thể đọc trạng thái bộ lập lịch nhắc lịch",
                    now
            );
        }
    }

    private AdminServiceHealth checkAiGateway(AiQuota.QuotaSnapshot quotaSnapshot, Instant now) {
        if (quotaSnapshot.emergencyStopActive()) {
            return new AdminServiceHealth(
                    "ai_gateway",
                    "Cổng AI (Gemini / Mock)",
                    "DEGRADED",
                    null,
                    null,
                    false,
                    "Khóa khẩn cấp AI đang bật; toàn bộ lượt gọi ngoài bị tạm dừng",
                    now
            );
        }
        if ("mock".equals(aiConfiguredMode)) {
            return new AdminServiceHealth(
                    "ai_gateway",
                    "Cổng AI (Gemini / Mock)",
                    "UP",
                    null,
                    null,
                    false,
                    "Đang chạy chế độ mock cục bộ (0 VNĐ, chặn gọi Gemini bên ngoài)",
                    now
            );
        }
        if ("gemini".equals(aiConfiguredMode)) {
            if (!geminiAiClient.isExternalCallsAllowed()) {
                return new AdminServiceHealth(
                        "ai_gateway",
                        "Cổng AI (Gemini / Mock)",
                        "DEGRADED",
                        null,
                        null,
                        false,
                        "Chế độ Gemini đang bị chặn gọi ra ngoài theo cấu hình bảo vệ ngân sách 0 VNĐ",
                        now
                );
            }
            if (!geminiAiClient.hasValidApiKey()) {
                return new AdminServiceHealth(
                        "ai_gateway",
                        "Cổng AI (Gemini / Mock)",
                        "DOWN",
                        null,
                        null,
                        false,
                        "Chế độ Gemini chưa được cấu hình khóa API hợp lệ",
                        now
                );
            }
            if (!quotaSnapshot.available()) {
                return new AdminServiceHealth(
                        "ai_gateway",
                        "Cổng AI (Gemini / Mock)",
                        "DEGRADED",
                        null,
                        null,
                        false,
                        "Gemini đã cấu hình nhưng Redis quota chưa sẵn sàng nên lệnh gọi ngoài đang bị chặn",
                        now
                );
            }
            return new AdminServiceHealth(
                    "ai_gateway",
                    "Cổng AI (Gemini / Mock)",
                    "UP",
                    null,
                    null,
                    false,
                    "Gemini đã cấu hình kèm lớp bảo vệ quota Redis (không gửi request ngoài khi kiểm tra sức khỏe)",
                    now
            );
        }
        return new AdminServiceHealth(
                "ai_gateway",
                "Cổng AI (Gemini / Mock)",
                "DEGRADED",
                null,
                null,
                false,
                "Chế độ AI chưa được cấu hình hợp lệ; không thực hiện cuộc gọi ngoài",
                now
        );
    }

    private AdminServiceHealth checkPlacesProvider(Instant now) {
        if ("catalog".equals(placesConfiguredMode)) {
            return new AdminServiceHealth(
                    "places_provider",
                    "Nguồn địa điểm (Catalog / OSM)",
                    "UP",
                    null,
                    null,
                    false,
                    "Đang dùng danh mục địa điểm cục bộ (0 VNĐ, không gọi Overpass ngoài)",
                    now
            );
        }
        if ("osm-live".equals(placesConfiguredMode)) {
            if (!placesAllowExternalCalls) {
                return new AdminServiceHealth(
                        "places_provider",
                        "Nguồn địa điểm (Catalog / OSM)",
                        "DEGRADED",
                        null,
                        null,
                        false,
                        "Chế độ OSM trực tiếp (osm-live) đang bị chặn gọi ngoài theo chính sách 0 VNĐ và không dùng danh mục dự phòng",
                        now
                );
            }
            return new AdminServiceHealth(
                    "places_provider",
                    "Nguồn địa điểm (Catalog / OSM)",
                    "UP",
                    null,
                    null,
                    false,
                    "Chế độ OSM trực tiếp (osm-live) được phép gọi theo yêu cầu (không gọi mạng ngoài khi kiểm tra sức khỏe)",
                    now
            );
        }
        if ("osm".equals(placesConfiguredMode)) {
            if (!placesAllowExternalCalls) {
                return new AdminServiceHealth(
                        "places_provider",
                        "Nguồn địa điểm (Catalog / OSM)",
                        "DEGRADED",
                        null,
                        null,
                        false,
                        "Nguồn địa điểm OSM đang bị chặn gọi ngoài theo cấu hình bảo vệ 0 VNĐ; hệ thống dùng danh mục mẫu dự phòng",
                        now
                );
            }
            return new AdminServiceHealth(
                    "places_provider",
                    "Nguồn địa điểm (Catalog / OSM)",
                    "UP",
                    null,
                    null,
                    false,
                    "Nguồn địa điểm OSM được phép gọi theo yêu cầu kèm danh mục mẫu dự phòng (không gọi mạng ngoài khi kiểm tra sức khỏe)",
                    now
            );
        }
        return new AdminServiceHealth(
                "places_provider",
                "Nguồn địa điểm (Catalog / OSM)",
                "DEGRADED",
                null,
                null,
                false,
                "Chế độ nguồn địa điểm chưa được cấu hình hợp lệ; không thực hiện cuộc gọi ngoài",
                now
        );
    }

    private AdminServiceHealth checkEmailSmtp(Instant now) {
        // Phụ thuộc vào giao diện EmailSender để tránh phá vỡ bean thay thế trong kiểm thử, chỉ đọc trạng thái SMTP khi bean thật được nạp.
        if (!(emailSender instanceof SmtpEmailSender smtp)) {
            return new AdminServiceHealth(
                    "email_smtp",
                    "Dịch vụ Email / SMTP",
                    "UP",
                    null,
                    null,
                    false,
                    "Đang dùng EmailSender giả lập cục bộ trong môi trường kiểm thử (0 VNĐ)",
                    now
            );
        }
        if (smtp.isLocalHost()) {
            return new AdminServiceHealth(
                    "email_smtp",
                    "Dịch vụ Email / SMTP",
                    "UP",
                    null,
                    null,
                    false,
                    "Đang dùng SMTP cục bộ (Mailpit) phục vụ kiểm thử 0 VNĐ",
                    now
            );
        }
        if (smtp.isExternalBlocked()) {
            return new AdminServiceHealth(
                    "email_smtp",
                    "Dịch vụ Email / SMTP",
                    "DEGRADED",
                    null,
                    null,
                    false,
                    "SMTP bên ngoài đang tạm khóa theo cấu hình bảo vệ ngân sách 0 VNĐ",
                    now
            );
        }
        return new AdminServiceHealth(
                "email_smtp",
                "Dịch vụ Email / SMTP",
                "UP",
                null,
                null,
                false,
                "SMTP ngoài đã nằm trong danh sách được phê duyệt (không gửi thư thử khi kiểm tra sức khỏe)",
                now
        );
    }

    private static List<DailyAiUsagePoint> buildDailySeries(
            LocalDate firstDayUtc,
            int days,
            List<AiUsageLogRepository.DailyMetricRow> metricRows
    ) {
        Map<LocalDate, DailyAccumulator> byDate = new HashMap<>(days * 2);
        if (metricRows != null) {
            for (AiUsageLogRepository.DailyMetricRow item : metricRows) {
                if (item.getCreatedAt() == null) {
                    continue;
                }
                LocalDate dayUtc = LocalDate.ofInstant(item.getCreatedAt(), ZoneOffset.UTC);
                DailyAccumulator bucket = byDate.computeIfAbsent(dayUtc, ignored -> new DailyAccumulator());
                bucket.add(item);
            }
        }

        List<DailyAiUsagePoint> series = new ArrayList<>(days);
        for (int i = 0; i < days; i++) {
            LocalDate day = firstDayUtc.plusDays(i);
            DailyAccumulator bucket = byDate.get(day);
            String label = DAILY_LABEL_FORMAT.format(day);
            if (bucket == null) {
                series.add(new DailyAiUsagePoint(label, 0, 0, 0, 0, 0));
            } else {
                long avgLatency = bucket.total > 0 ? Math.round((double) bucket.latencySum / bucket.total) : 0L;
                series.add(new DailyAiUsagePoint(
                        label,
                        bucket.gemini,
                        bucket.mock,
                        bucket.fallback,
                        bucket.errorCount,
                        avgLatency
                ));
            }
        }
        return List.copyOf(series);
    }

    private static String validateFeedbackMessage(String message) {
        if (message == null || message.isBlank()) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Nội dung phản hồi không được để trống",
                    List.of(new ErrorResponse.FieldErrorItem("message", "Nội dung phản hồi không được để trống"))
            );
        }
        String trimmed = message.strip();
        if (trimmed.length() < MIN_FEEDBACK_MESSAGE_LENGTH || trimmed.length() > MAX_FEEDBACK_MESSAGE_LENGTH) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Nội dung phản hồi phải từ 10 đến 2000 ký tự",
                    List.of(new ErrorResponse.FieldErrorItem("message", "Nội dung phản hồi phải từ 10 đến 2000 ký tự"))
            );
        }
        return trimmed;
    }

    private static Byte validateRating(Integer rating) {
        if (rating == null) {
            return null;
        }
        if (rating < 1 || rating > 5) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Đánh giá sao phải nằm trong khoảng từ 1 đến 5",
                    List.of(new ErrorResponse.FieldErrorItem("rating", "Đánh giá sao phải nằm trong khoảng từ 1 đến 5"))
            );
        }
        return rating.byteValue();
    }

    // Chỉ lưu đường dẫn tương đối bắt đầu bằng '/' và loại bỏ query/fragment để tránh lọt token hoặc dữ liệu riêng trong URL.
    private static String sanitizePagePath(String rawPath) {
        if (rawPath == null || rawPath.isBlank()) {
            return null;
        }
        String trimmed = rawPath.strip();
        if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Đường dẫn trang phản hồi phải là đường dẫn tương đối bắt đầu bằng '/'",
                    List.of(new ErrorResponse.FieldErrorItem("pagePath", "Đường dẫn trang phải bắt đầu bằng '/'"))
            );
        }
        int cutIndex = trimmed.length();
        int queryIdx = trimmed.indexOf('?');
        if (queryIdx >= 0) {
            cutIndex = Math.min(cutIndex, queryIdx);
        }
        int hashIdx = trimmed.indexOf('#');
        if (hashIdx >= 0) {
            cutIndex = Math.min(cutIndex, hashIdx);
        }
        String cleaned = trimmed.substring(0, cutIndex);
        if (cleaned.isEmpty() || cleaned.chars().anyMatch(ch -> ch <= 32 || ch == 127)) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Đường dẫn trang phản hồi không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("pagePath", "Đường dẫn trang phản hồi không hợp lệ"))
            );
        }
        if (cleaned.length() > MAX_PAGE_PATH_LENGTH) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Đường dẫn trang phản hồi tối đa 200 ký tự",
                    List.of(new ErrorResponse.FieldErrorItem("pagePath", "Đường dẫn trang phản hồi tối đa 200 ký tự"))
            );
        }
        return cleaned;
    }

    private static String normalizeAdminNote(String rawNote) {
        if (rawNote == null || rawNote.isBlank()) {
            return null;
        }
        String trimmed = rawNote.strip();
        if (trimmed.length() > MAX_ADMIN_NOTE_LENGTH) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Ghi chú xử lý tối đa 500 ký tự",
                    List.of(new ErrorResponse.FieldErrorItem("adminNote", "Ghi chú xử lý tối đa 500 ký tự"))
            );
        }
        return trimmed;
    }

    private static String buildFeedbackAuditReason(
            PilotFeedbackEntity.Status previousStatus,
            PilotFeedbackEntity.Status nextStatus,
            String adminNote
    ) {
        String base = "Cập nhật phản hồi: " + previousStatus + " -> " + nextStatus;
        if (adminNote == null) {
            return base;
        }
        String combined = base + " | Ghi chú: " + adminNote;
        if (combined.length() <= MAX_AUDIT_REASON_LENGTH) {
            return combined;
        }
        // Không cắt đôi cặp surrogate UTF-16 (emoji) để tránh lỗi utf8mb4 khi lưu xuống MySQL.
        int end = MAX_AUDIT_REASON_LENGTH;
        if (Character.isHighSurrogate(combined.charAt(end - 1))) {
            end--;
        }
        return combined.substring(0, end);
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

    // Phản hồi pilot chỉ phục vụ tra cứu lịch sử: giữ biên kỹ thuật DATETIME(3), chặn mốc tương lai vượt biên ngày hiện tại và khoảng > 5 năm.
    private static void validateDateRange(
            Instant fromUtc,
            Instant toInclusiveUtc,
            Instant toExclusiveUtc,
            Instant now
    ) {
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

    private static Sort parseFeedbackSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));
        }
        String[] parts = sort.strip().split(",");
        String field = parts[0].strip();
        if (!FEEDBACK_SORT_FIELDS.contains(field) || parts.length > 2) {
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

    private static String toLikePattern(String search, int maxLength, String tooLongMessage) {
        if (search == null || search.isBlank()) {
            return null;
        }
        String trimmed = search.strip();
        if (trimmed.length() > maxLength) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, tooLongMessage);
        }
        // Escape ký tự đại diện LIKE bằng '!' để tìm chính xác từ khóa có chứa '%' hoặc '_'.
        String normalized = trimmed.toLowerCase(Locale.ROOT)
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
        return "%" + normalized + "%";
    }

    private static long longAt(Object[] row, int index) {
        if (row == null || index >= row.length) {
            return 0L;
        }
        return row[index] instanceof Number value ? value.longValue() : 0L;
    }

    private static double toPercent(long part, long total) {
        if (total <= 0) {
            return 0.0;
        }
        return Math.round((part * 10_000.0) / total) / 100.0;
    }

    private static long elapsedMillis(long startNanos) {
        return Math.max(0L, (System.nanoTime() - startNanos) / 1_000_000L);
    }

    private static RecentAiUsageLog toRecentLog(AiUsageLogRepository.RecentAiLogRow row) {
        return new RecentAiUsageLog(
                row.getId(),
                row.getFeatureType(),
                row.getProvider(),
                row.getModelName(),
                row.getPromptVersion(),
                row.getHttpStatus() != null ? row.getHttpStatus().intValue() : 0,
                row.getLatencyMs() != null ? row.getLatencyMs() : 0,
                row.getEstimatedTokens() != null ? row.getEstimatedTokens() : 0,
                row.getErrorCode(),
                row.getCreatedAt()
        );
    }

    private static PilotFeedbackItem toFeedbackItem(PilotFeedbackRepository.PilotFeedbackRow row) {
        return new PilotFeedbackItem(
                row.getId(),
                row.getUserEmail(),
                row.getCategory(),
                row.getRating() != null ? row.getRating().intValue() : null,
                row.getMessage(),
                row.getPagePath(),
                row.getStatus(),
                row.getAdminNote(),
                row.getCreatedAt(),
                row.getUpdatedAt()
        );
    }

    private static final class DailyAccumulator {
        private long gemini;
        private long mock;
        private long fallback;
        private long errorCount;
        private long latencySum;
        private long total;

        private void add(AiUsageLogRepository.DailyMetricRow item) {
            total++;
            if (item.getLatencyMs() != null) {
                latencySum += item.getLatencyMs();
            }
            if (item.getProvider() == AiUsageLogEntity.Provider.GEMINI) {
                gemini++;
            } else if (item.getProvider() == AiUsageLogEntity.Provider.MOCK) {
                mock++;
            } else if (item.getProvider() == AiUsageLogEntity.Provider.FALLBACK) {
                fallback++;
            }
            boolean isError = (item.getHttpStatus() != null && item.getHttpStatus() >= 400)
                    || item.getErrorCode() != null;
            if (isError) {
                errorCount++;
            }
        }
    }

    public record ProviderUsageCount(
            AiUsageLogEntity.Provider provider,
            long count
    ) {}

    public record DailyAiUsagePoint(
            String date,
            long gemini,
            long mock,
            long fallback,
            long errorCount,
            long latencyMs
    ) {}

    public record RecentAiUsageLog(
            Long id,
            AiUsageLogEntity.FeatureType featureType,
            AiUsageLogEntity.Provider provider,
            String modelName,
            String promptVersion,
            int httpStatus,
            int latencyMs,
            int estimatedTokens,
            String errorCode,
            Instant createdAt
    ) {}

    public record AdminAiUsageSummary(
            int quotaLimitDaily,
            int userDailyLimit,
            int minuteLimit,
            long usedToday,
            int minuteUsedCurrent,
            String configuredMode,
            boolean externalCallsAllowed,
            boolean emergencyStopActive,
            String quotaStoreStatus,
            long totalCalls,
            long totalCallsToday,
            long avgLatencyMs,
            double successRate,
            long errorCount,
            long rateLimitErrorCount,
            long fallbackCount,
            double fallbackRate,
            long totalEstimatedTokens,
            int windowDays,
            String timezone,
            List<ProviderUsageCount> byProvider,
            List<DailyAiUsagePoint> dailySeries,
            List<RecentAiUsageLog> recentLogs
    ) {}

    public record AdminServiceHealth(
            String code,
            String name,
            String status,
            Long latencyMs,
            Double uptimePercent,
            boolean liveProbe,
            String detail,
            Instant checkedAt
    ) {}

    public record PilotFeedbackItem(
            Long id,
            String userEmail,
            PilotFeedbackEntity.Category category,
            Integer rating,
            String message,
            String pagePath,
            PilotFeedbackEntity.Status status,
            String adminNote,
            Instant createdAt,
            Instant updatedAt
    ) {}
}
