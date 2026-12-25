package com.groupsync.modules.itinerary;

import static com.groupsync.integration.ai.AiFailure.Reason.AI_INVALID_RESPONSE;
import static com.groupsync.integration.ai.AiFailure.Reason.AI_QUOTA_EXCEEDED;

import com.fasterxml.jackson.databind.JsonNode;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.ai.AiClient.ItineraryPlace;
import com.groupsync.integration.ai.AiClient.ItineraryPrompt;
import com.groupsync.integration.ai.AiClient.ItinerarySlot;
import com.groupsync.integration.ai.AiClient.Output;
import com.groupsync.integration.ai.AiFailure;
import com.groupsync.integration.ai.AiQuota;
import com.groupsync.integration.ai.GeminiAiClient;
import com.groupsync.integration.ai.MockAiClient;
import com.groupsync.integration.places.Place;
import com.groupsync.modules.admin.entity.AiUsageLogEntity;
import com.groupsync.modules.admin.entity.AiUsageLogEntity.FeatureType;
import com.groupsync.modules.admin.entity.AiUsageLogEntity.Provider;
import com.groupsync.modules.admin.repository.AiUsageLogRepository;
import com.groupsync.modules.budget.BudgetService;
import com.groupsync.modules.itinerary.ItineraryData.Activity;
import com.groupsync.modules.itinerary.ItineraryData.Generate;
import com.groupsync.modules.itinerary.ItineraryData.Item;
import com.groupsync.modules.itinerary.ItineraryData.Plan;
import com.groupsync.modules.itinerary.entity.ItineraryEntity.Status;
import com.groupsync.modules.recommendation.PlaceDiscovery;
import com.groupsync.modules.user.repository.UserRepository;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
class ItineraryGenerator {
    static final String PROMPT_VERSION = "itinerary-v2";
    private static final String REGENERATION_PROMPT_VERSION = "itinerary-regenerate-v1";
    private static final Set<String> INTERESTS = Set.of("Cà phê", "Ẩm thực", "Nghệ thuật", "Workshop", "Ngoài trời",
            "Chụp ảnh", "Giải trí", "Học tập");
    private final boolean useGemini;
    private final String model;
    private final GeminiAiClient gemini;
    private final Optional<MockAiClient> mock;
    private final PlaceDiscovery discovery;
    private final AiQuota quota;
    private final AiUsageLogRepository usage;
    private final UserRepository users;
    private final Clock clock;

    ItineraryGenerator(AppProperties properties, @Value("${app.ai.gemini-model}") String model, GeminiAiClient gemini,
                       Optional<MockAiClient> mock, AiQuota quota, AiUsageLogRepository usage, UserRepository users,
                       PlaceDiscovery discovery, Clock clock) {
        this.discovery = discovery;
        this.useGemini = "gemini".equalsIgnoreCase(properties.ai().mode());
        this.model = model;
        this.gemini = gemini;
        this.mock = mock;
        this.quota = quota;
        this.usage = usage;
        this.users = users;
        this.clock = clock;
    }

    Generated generate(Long userId, Generate request) {
        TimelineRules.validateNotPastDate(request.planDate(), clock);
        Instant now = clock.instant();
        LocalTime windowStart = request.windowStart() == null ? LocalTime.MIDNIGHT : request.windowStart();
        LocalTime windowEnd = request.windowEnd() == null ? LocalTime.of(23, 59) : request.windowEnd();
        if (!windowStart.isBefore(windowEnd) || windowStart.getSecond() != 0 || windowStart.getNano() != 0
                || windowEnd.getSecond() != 0 || windowEnd.getNano() != 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Khung giờ cần có giờ kết thúc sau giờ bắt đầu và dùng đơn vị phút.");
        }
        Instant windowStartUtc = request.planDate().atTime(windowStart).atZone(TimelineRules.VIETNAM).toInstant();
        Instant windowEndUtc = request.planDate().atTime(windowEnd).atZone(TimelineRules.VIETNAM).toInstant();
        // Không âm thầm dịch khung giờ người dùng đã nhập rõ ràng khi mốc bắt đầu đã qua (VAL-025).
        if (request.windowStart() != null && !windowStartUtc.isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Khung giờ bắt đầu đã trôi qua hoặc trùng thời điểm hiện tại. Vui lòng chọn khung giờ muộn hơn hoặc chọn ngày khác.");
        }
        // Nếu người dùng chỉ chọn ngày hôm nay mà không gửi windowStart, lấy phút tương lai kế tiếp còn lại trong ngày.
        if (request.windowStart() == null && !windowStartUtc.isAfter(now)) {
            ZonedDateTime nextMinute = ZonedDateTime.ofInstant(now, TimelineRules.VIETNAM)
                    .truncatedTo(ChronoUnit.MINUTES).plusMinutes(1);
            if (!nextMinute.toLocalDate().equals(request.planDate()) || !nextMinute.toLocalTime().isBefore(windowEnd)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Ngày đã chọn không còn đủ thời gian hợp lệ để tạo lịch trình mới.");
            }
            windowStart = nextMinute.toLocalTime();
        }
        if (!windowEndUtc.isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Ngày đã chọn không còn đủ thời gian hợp lệ trong khung giờ yêu cầu.");
        }
        List<String> interests = request.interests() == null ? List.of() : request.interests().stream().distinct().toList();
        if (!INTERESTS.containsAll(interests)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Vui lòng chọn sở thích trong danh sách.");
        }
        Long budget = request.budgetLimit();
        var places = candidatePlaces(request.destination(), interests, budget);
        var prompt = new ItineraryPrompt(PROMPT_VERSION, request.planDate().toString(), windowStart.toString(),
                windowEnd.toString(), budget, interests, placeOptions(places));
        return generate(userId, request.planDate(), places, prompt, List.of(), FeatureType.ITINERARY_GENERATE);
    }

    Generated regenerate(Long userId, Plan plan) {
        if (plan.status() == Status.COMPLETED || plan.status() == Status.CANCELLED) {
            throw new AppException(ErrorCode.CONFLICT,
                    "Kế hoạch đã hoàn thành hoặc đã hủy nên không thể tạo lại hoạt động.");
        }
        Instant now = clock.instant();
        var slots = new ArrayList<ItinerarySlot>();
        var locked = new ArrayList<Activity>();
        for (Item item : plan.items()) {
            // Hoạt động đã khóa hoặc đã bắt đầu đều được giữ nguyên, chỉ tái tạo phần chưa khóa ở tương lai.
            if (item.locked() || !item.startTimeUtc().isAfter(now)) locked.add(item.activity());
            else slots.add(new ItinerarySlot(item.startTimeUtc().toString(), item.endTimeUtc().toString()));
        }
        if (slots.isEmpty()) {
            throw new AppException(ErrorCode.CONFLICT, "Lịch trình cần ít nhất một hoạt động chưa khóa ở tương lai để tạo lại.");
        }
        var places = candidatePlaces(plan.destination(), List.of(), null);
        var prompt = new ItineraryPrompt(REGENERATION_PROMPT_VERSION, plan.planDate().toString(), null, null,
                null, List.of(), placeOptions(places), slots);
        return generate(userId, plan.planDate(), places, prompt, locked, FeatureType.ITINERARY_REGENERATE);
    }

    private List<Place> candidatePlaces(String destination, List<String> interests, Long budget) {
        if (destination == null || !"Hà Nội".equalsIgnoreCase(destination.strip())) return List.of();
        return discovery.itineraryPlaces().stream()
                .filter(place -> interests.isEmpty() || interests.contains(place.category()))
                .filter(place -> place.estimatedCostVnd() != null && (budget == null || place.estimatedCostVnd() <= budget))
                .limit(12)
                .toList();
    }

    private static List<ItineraryPlace> placeOptions(List<Place> places) {
        return places.stream().map(place -> new ItineraryPlace(place.id(), place.name(), place.category(), place.estimatedCostVnd())).toList();
    }

    private Generated generate(Long userId, LocalDate date, List<Place> places, ItineraryPrompt prompt,
                               List<Activity> locked, FeatureType feature) {
        Map<String, Place> byId = places.stream().collect(Collectors.toMap(Place::id, Function.identity()));
        long start = System.nanoTime();
        Provider provider = useGemini ? Provider.GEMINI : Provider.MOCK;
        Output output = null;
        List<Activity> items;
        try {
            if (useGemini) {
                gemini.checkConfiguration();
                quota.reserve(userId);
            }
            output = (useGemini ? gemini : mock.orElseThrow()).generateItinerary(prompt);
            items = validate(output, date, byId, prompt, locked, provider);
        } catch (AiFailure failure) {
            int tokens = output == null ? failure.tokens() : output.tokens();
            return fallback(userId, date, byId, prompt, locked, feature, start, failure, tokens);
        }
        Long usageId = log(userId, feature, prompt.version(), provider, start, 200, output.tokens(), null);
        String action = feature == FeatureType.ITINERARY_REGENERATE ? "Đã tạo lại phần chưa khóa" : "Đã tạo bản nháp";
        return new Generated(items, action + (provider == Provider.MOCK ? " bằng AI mô phỏng." : " bằng Gemini."), usageId);
    }

    private Generated fallback(Long userId, LocalDate date, Map<String, Place> places, ItineraryPrompt prompt, List<Activity> locked,
                               FeatureType feature, long start, AiFailure failure, int tokens) {
        List<Activity> items;
        try {
            items = validate(mock.orElseThrow(() -> failure).generateItinerary(prompt), date, places, prompt, locked, Provider.FALLBACK);
        } catch (AiFailure ex) {
            log(userId, feature, prompt.version(), useGemini ? Provider.GEMINI : Provider.MOCK, start,
                    failure.status(), tokens, failure.logCode());
            String message = failure.reason().message();
            if (feature == FeatureType.ITINERARY_REGENERATE) message += " Lịch trình đã lưu được giữ nguyên.";
            throw new AppException(failure.reason() == AI_QUOTA_EXCEEDED ? ErrorCode.AI_QUOTA_EXCEEDED
                    : ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE, message);
        }
        Long usageId = log(userId, feature, prompt.version(), Provider.FALLBACK, start, failure.status(), tokens, failure.logCode());
        return new Generated(items, failure.reason().message() + (feature == FeatureType.ITINERARY_REGENERATE
                ? " Đã dùng phương án dự phòng cho phần chưa khóa." : " Đã lưu bản dự phòng hợp lệ."), usageId);
    }

    private List<Activity> validate(Output output, LocalDate date, Map<String, Place> places,
                                           ItineraryPrompt prompt, List<Activity> locked, Provider provider) {
        JsonNode items = output.data().path("items");
        boolean regenerating = !prompt.slots().isEmpty();
        if (!items.isArray() || items.isEmpty()
                || (regenerating ? items.size() != prompt.slots().size() : items.size() > 12)) {
            throw new AiFailure(AI_INVALID_RESPONSE);
        }
        Instant now = clock.instant();
        var timeline = new ArrayList<Activity>();
        var used = new HashSet<String>();
        long total = 0;
        Instant previousEnd = null;
        Instant windowStart = regenerating ? null : time(date, prompt.windowStart());
        Instant windowEnd = regenerating ? null : time(date, prompt.windowEnd());
        try {
            for (JsonNode item : items) {
                String title = item.path("title").textValue();
                if (title == null || title.isBlank() || title.strip().length() > 200) {
                    throw new AiFailure(AI_INVALID_RESPONSE);
                }
                String startValue = item.path("start").textValue();
                String endValue = item.path("end").textValue();
                Instant start = regenerating ? utc(startValue) : time(date, startValue);
                Instant end = regenerating ? utc(endValue) : time(date, endValue);
                if (!start.isAfter(now)) {
                    throw new AiFailure(AI_INVALID_RESPONSE);
                }
                if (!regenerating && (start.isBefore(windowStart) || end.isAfter(windowEnd)
                        || previousEnd != null && start.isBefore(previousEnd))) throw new AiFailure(AI_INVALID_RESPONSE);
                String id = item.path("placeId").textValue();
                Place place = id == null ? null : places.get(id);
                if (item.has("placeId") && (place == null || !used.add(id))) {
                    throw new AiFailure(AI_INVALID_RESPONSE);
                }
                long cost = place == null ? 0 : place.estimatedCostVnd();
                if (cost < 0 || cost > BudgetService.MAX_VND || cost > BudgetService.MAX_VND - total) {
                    throw new AiFailure(AI_INVALID_RESPONSE);
                }
                total += cost;
                String source = place == null ? switch (provider) {
                    case GEMINI -> "Gemini";
                    case MOCK -> "AI mô phỏng";
                    case FALLBACK -> "Mẫu lịch trình dự phòng";
                } : discovery.itinerarySource();
                timeline.add(new Activity(title.strip(), place == null ? null : place.name(), place == null ? null : place.address(),
                        start, end, cost, place != null, source, null));
                previousEnd = end;
            }
            if (prompt.budgetLimit() != null && total > prompt.budgetLimit()) throw new AiFailure(AI_INVALID_RESPONSE);
            var combined = new ArrayList<>(locked);
            combined.addAll(timeline);
            TimelineRules.validate(date, combined);
            if (regenerating) {
                for (int index = 0; index < timeline.size(); index++) {
                    Activity activity = timeline.get(index);
                    ItinerarySlot slot = prompt.slots().get(index);
                    if (activity.startTimeUtc().isBefore(Instant.parse(slot.start()))
                            || activity.endTimeUtc().isAfter(Instant.parse(slot.end()))) throw new AiFailure(AI_INVALID_RESPONSE);
                }
            }
            return timeline;
        } catch (AppException | DateTimeException ex) {
            throw new AiFailure(AI_INVALID_RESPONSE);
        }
    }

    private static Instant time(LocalDate date, String value) {
        if (value == null || !value.matches("[0-2][0-9]:[0-5][0-9]")) throw new AiFailure(AI_INVALID_RESPONSE);
        return date.atTime(LocalTime.parse(value)).atZone(TimelineRules.VIETNAM).toInstant();
    }

    private static Instant utc(String value) {
        if (value == null || !value.endsWith("Z")) throw new AiFailure(AI_INVALID_RESPONSE);
        return Instant.parse(value);
    }

    private Long log(Long userId, FeatureType feature, String promptVersion, Provider provider, long start, int status, int tokens, String error) {
        var entry = new AiUsageLogEntity();
        entry.setUser(users.getReferenceById(userId));
        entry.setFeatureType(feature);
        entry.setProvider(provider);
        entry.setModelName(useGemini ? model : "mock");
        entry.setPromptVersion(promptVersion);
        entry.setHttpStatus((short) status);
        entry.setLatencyMs((int) TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
        entry.setEstimatedTokens(tokens);
        entry.setErrorCode(error);
        return usage.save(entry).getId();
    }

    record Generated(List<Activity> items, String notice, Long usageId) {}
}
