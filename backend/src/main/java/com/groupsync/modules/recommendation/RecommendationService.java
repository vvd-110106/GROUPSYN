package com.groupsync.modules.recommendation;

import static com.groupsync.integration.ai.AiFailure.Reason.AI_INVALID_RESPONSE;
import static com.groupsync.integration.ai.AiFailure.Reason.AI_QUOTA_EXCEEDED;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.ai.AiClient.Candidate;
import com.groupsync.integration.ai.AiClient.Output;
import com.groupsync.integration.ai.AiClient.Prompt;
import com.groupsync.integration.ai.AiFailure;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.integration.ai.GeminiAiClient;
import com.groupsync.integration.ai.MockAiClient;
import com.groupsync.integration.places.OsmPlacesClient;
import com.groupsync.integration.places.Place;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.entity.AiUsageLogEntity.FeatureType;
import com.groupsync.modules.admin.entity.AiUsageLogEntity.Provider;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.budget.BudgetService;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class RecommendationService {
    private static final String PROMPT_VERSION = "recommendations-v1";
    private static final String ALL = "Tất cả";
    private static final Set<String> INTERESTS = Set.of(ALL, "Cà phê", "Ẩm thực", "Nghệ thuật", "Ngoài trời", "Giải trí", "Học tập");
    private static final int RESULTS_LIMIT = 8;

    private final boolean useGemini;
    private final String model;
    private final GeminiAiClient gemini;
    private final Optional<MockAiClient> mock;
    private final AiQuota quota;
    private final AiUsageLogRepository usage;
    private final UserRepository users;
    private final PlaceDiscovery discovery;

    public RecommendationService(AppProperties properties, @Value("${app.ai.gemini-model}") String model,
                                 GeminiAiClient gemini, Optional<MockAiClient> mock, AiQuota quota,
                                 AiUsageLogRepository usage, UserRepository users, PlaceDiscovery discovery) {
        String mode = properties.ai().mode();
        if (!"mock".equalsIgnoreCase(mode) && !"gemini".equalsIgnoreCase(mode)) {
            throw new IllegalArgumentException("AI_PROVIDER_MODE phải là mock hoặc gemini.");
        }
        this.useGemini = "gemini".equalsIgnoreCase(mode);
        if (!useGemini && mock.isEmpty()) {
            throw new IllegalStateException("Không được dùng AI mô phỏng trên staging hoặc production.");
        }
        this.model = model;
        this.gemini = gemini;
        this.mock = mock;
        this.quota = quota;
        this.usage = usage;
        this.users = users;
        this.discovery = discovery;
    }

    public Result search(Long userId, Search request) {
        validateCoordinates(request.latitude(), request.longitude());
        String interest = normalizeInterest(request.interest());
        var found = discovery.search(interest);
        double radius = request.maxDistanceKm() == null ? OsmPlacesClient.RADIUS_KM : request.maxDistanceKm().doubleValue();
        long budget = request.maxBudgetVnd() == null ? 200_000 : request.maxBudgetVnd();
        List<RankedPlace> matches = found.places().stream()
                .filter(place -> matches(place, interest, request, radius, budget))
                .map(place -> new RankedPlace(place, score(place, radius, budget)))
                .sorted(Comparator.comparingDouble(RankedPlace::score).reversed().thenComparing(candidate -> candidate.place().id()))
                .limit(RESULTS_LIMIT).toList();
        if (matches.isEmpty()) return new Result(List.of(), found.notice());

        Prompt prompt = new Prompt(PROMPT_VERSION, interest, matches.stream().map(RankedPlace::candidate).toList());
        long start = System.nanoTime();
        Output response = null;
        Map<String, String> reasons;
        try {
            if (useGemini) {
                gemini.checkConfiguration();
                quota.reserve(userId);
            }
            response = (useGemini ? gemini : mock.orElseThrow()).generateRecommendations(prompt);
            reasons = validate(response, prompt);
        } catch (AiFailure failure) {
            int tokens = response == null ? failure.tokens() : response.tokens();
            return fallback(userId, matches, found, prompt, start, failure, tokens);
        }
        Provider provider = useGemini ? Provider.GEMINI : Provider.MOCK;
        log(userId, provider, start, 200, response.tokens(), null);
        return result(matches, found, reasons, provider, null);
    }

    private Result fallback(Long userId, List<RankedPlace> matches, PlaceDiscovery.Found found, Prompt prompt, long start, AiFailure failure, int tokens) {
        Map<String, String> reasons;
        try {
            reasons = validate(mock.orElseThrow(() -> failure).generateRecommendations(prompt), prompt);
        } catch (AiFailure invalidFallback) {
            log(userId, useGemini ? Provider.GEMINI : Provider.MOCK, start, failure.status(), tokens, failure.logCode());
            ErrorCode code = failure.reason() == AI_QUOTA_EXCEEDED
                    ? ErrorCode.AI_QUOTA_EXCEEDED : ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE;
            throw new AppException(code, failure.reason().message());
        }
        log(userId, Provider.FALLBACK, start, failure.status(), tokens, failure.logCode());
        return result(matches, found, reasons, Provider.FALLBACK, failure);
    }

    private static Map<String, String> validate(Output output, Prompt prompt) {
        JsonNode entries = output.data().path("recommendations");
        if (!entries.isArray() || entries.size() != prompt.candidates().size()) throw new AiFailure(AI_INVALID_RESPONSE);
        Map<String, String> reasons = new HashMap<>();
        for (JsonNode entry : entries) {
            String id = entry.path("id").textValue();
            String reason = entry.path("reason").textValue();
            if (id == null || reason == null || reason.isBlank() || reason.length() > 220
                    || reasons.putIfAbsent(id, reason.strip()) != null) {
                throw new AiFailure(AI_INVALID_RESPONSE);
            }
        }
        for (Candidate candidate : prompt.candidates()) {
            if (!reasons.containsKey(candidate.id())) throw new AiFailure(AI_INVALID_RESPONSE);
        }
        return reasons;
    }

    private static Result result(List<RankedPlace> places, PlaceDiscovery.Found found, Map<String, String> reasons,
                                 Provider provider, AiFailure failure) {
        String cause = failure == null ? null : failure.reason().name();
        String message = found.notice();
        if (failure != null) {
            String aiNotice = failure.reason().message() + " Đang dùng lý do đề xuất dự phòng.";
            message = message == null ? aiNotice : message + " " + aiNotice;
        }
        var suggestions = places.stream().map(ranked -> ranked.withReason(reasons.get(ranked.place().id()),
                found.source(), provider, cause)).toList();
        return new Result(suggestions, message);
    }

    private void log(Long userId, Provider provider, long start, int status, int tokens, String errorCode) {
        var entry = new AiUsageLogEntity();
        entry.setUser(users.getReferenceById(userId));
        entry.setFeatureType(FeatureType.RECOMMENDATION);
        entry.setProvider(provider);
        entry.setModelName(useGemini ? model : "mock");
        entry.setPromptVersion(PROMPT_VERSION);
        entry.setHttpStatus((short) status);
        entry.setLatencyMs((int) TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
        entry.setEstimatedTokens(tokens);
        entry.setErrorCode(errorCode);
        usage.save(entry);
    }

    private static String normalizeInterest(String value) {
        if (value == null || value.isBlank()) return ALL;
        return INTERESTS.stream().filter(interest -> interest.equalsIgnoreCase(value.strip())).findFirst()
                .orElseThrow(() -> new AppException(ErrorCode.VALIDATION_ERROR, "Vui lòng chọn một sở thích có trong danh sách."));
    }

    private static boolean matches(Place place, String interest, Search request, double radius, long budget) {
        return (ALL.equals(interest) || place.category().equals(interest))
                && (request.maxDistanceKm() == null || place.distanceKm() != null && place.distanceKm() <= radius)
                && (request.maxBudgetVnd() == null || place.estimatedCostVnd() == null || place.estimatedCostVnd() <= budget);
    }

    private static double score(Place place, double radius, long budget) {
        // Sở thích đã được lọc ở bước trước. Giá chưa biết không được cộng điểm ngân sách.
        double distance = place.distanceKm() == null ? 0 : headroom(place.distanceKm(), radius);
        double cost = place.estimatedCostVnd() == null ? 0 : headroom(place.estimatedCostVnd(), budget);
        return 50 + 30 * distance + 20 * cost;
    }

    private static double headroom(double value, double limit) {
        if (limit == 0) return value == 0 ? 1 : 0;
        return Math.max(0, 1 - value / limit);
    }

    private record RankedPlace(Place place, double score) {
        Candidate candidate() {
            return new Candidate(place.id(), place.category(), roundedDistance(), place.estimatedCostVnd(), place.indoor());
        }

        private Double roundedDistance() {
            return place.distanceKm() == null ? null : Math.round(place.distanceKm() * 100) / 100.0;
        }

        Suggestion withReason(String reason, String source, Provider provider, String cause) {
            return new Suggestion(place.id(), place.name(), place.category(), place.address(), roundedDistance(),
                    place.estimatedCostVnd(), place.estimatedCostVnd() != null, (int) Math.round(score), source,
                    place.indoor(), place.openHours(), "CATEGORY_ILLUSTRATION", reason, provider, cause);
        }
    }

    private static final double DEFAULT_LATITUDE = 21.0287;
    private static final double DEFAULT_LONGITUDE = 105.8523;
    private static final double DEFAULT_COORD_TOLERANCE = 0.001;

    private static void validateCoordinates(Double latitude, Double longitude) {
        if (latitude == null && longitude == null) return;
        if (latitude == null || longitude == null) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Cần cung cấp đầy đủ cả vĩ độ và kinh độ.");
        }
        if (!Double.isFinite(latitude) || !Double.isFinite(longitude)
                || latitude < -90.0 || latitude > 90.0
                || longitude < -180.0 || longitude > 180.0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tọa độ không hợp lệ (vĩ độ trong [-90, 90], kinh độ trong [-180, 180]).");
        }
        // Bản MVP chỉ tìm địa điểm quanh Hồ Hoàn Kiếm, Hà Nội; từ chối tường minh tọa độ tùy chỉnh thay vì âm thầm bỏ qua.
        if (Math.abs(latitude - DEFAULT_LATITUDE) > DEFAULT_COORD_TOLERANCE
                || Math.abs(longitude - DEFAULT_LONGITUDE) > DEFAULT_COORD_TOLERANCE) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Khám phá bản MVP hiện chỉ hỗ trợ tìm kiếm quanh Hồ Hoàn Kiếm, Hà Nội (21.0287, 105.8523); chưa hỗ trợ tọa độ tùy chỉnh.");
        }
    }

    public record Search(@Size(max = 32) String interest,
                         @DecimalMin(value = "0", inclusive = false) @DecimalMax("10") BigDecimal maxDistanceKm,
                         @JsonDeserialize(using = BudgetService.WholeNumber.class)
                         @PositiveOrZero @Max(BudgetService.MAX_VND) Long maxBudgetVnd,
                         Double latitude,
                         Double longitude) {
        public Search(String interest, BigDecimal maxDistanceKm, Long maxBudgetVnd) {
            this(interest, maxDistanceKm, maxBudgetVnd, null, null);
        }
    }

    public record Suggestion(String id, String name, String category, String address, Double distanceKm,
                             Long estimatedCostVnd, boolean costIsEstimated, int score, String dataSource,
                             Boolean indoor, String openHours, String imageSource, String aiReason, Provider aiSource, String aiStatus) {}

    public record Result(List<Suggestion> places, String notice) {}
}
