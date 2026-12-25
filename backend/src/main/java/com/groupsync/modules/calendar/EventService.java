package com.groupsync.modules.calendar;

import com.fasterxml.jackson.databind.JsonNode;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.RecurrenceExpander.NormalizedRule;
import com.groupsync.modules.calendar.RecurrenceExpander.OccurrenceSlot;
import com.groupsync.modules.calendar.RecurrenceExpander.RuleInput;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.entity.EventEntity.Category;
import com.groupsync.modules.calendar.entity.EventEntity.Status;
import com.groupsync.modules.calendar.entity.EventIdempotencyKeyEntity;
import com.groupsync.modules.calendar.entity.RecurrenceRuleEntity;
import com.groupsync.modules.calendar.entity.RecurrenceRuleEntity.Frequency;
import com.groupsync.modules.calendar.repository.EventIdempotencyKeyRepository;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.calendar.repository.RecurrenceRuleRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.notification.ReminderService;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventService {

    private static final Instant EARLIEST_TIME = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant LATEST_TIME = Instant.parse("9999-12-31T23:59:59.999Z");
    private static final Duration MAX_EVENT_DURATION = Duration.ofDays(30);
    private static final Duration MAX_LIST_RANGE = Duration.ofDays(366L * 5);
    private static final int MAX_REMINDER_MINUTES = 10_080;
    private static final int MAX_IDEMPOTENCY_KEY_LENGTH = 128;
    private static final Duration IDEMPOTENCY_TTL = Duration.ofHours(24);
    private static final String IDEMPOTENCY_OP_CREATE = "CREATE_EVENT";
    private static final Duration SUGGESTION_LOOKAHEAD = Duration.ofDays(1);
    private static final int SUGGESTION_LIMIT = 2;
    private static final Comparator<EventEntity> CHRONOLOGICAL_ORDER =
            Comparator.comparing(EventEntity::getStartTimeUtc).thenComparing(EventEntity::getId);

    public enum RecurrenceScope {
        SINGLE,
        SERIES
    }

    private record LockedTarget(EventEntity target, RecurrenceRuleEntity rule, List<EventEntity> series) {}

    private final EventRepository events;
    private final RecurrenceRuleRepository recurrenceRules;
    private final EventIdempotencyKeyRepository idempotencyKeys;
    private final UserRepository users;
    private final ReminderService reminders;
    private final GroupMemberRepository members;
    private final Clock clock;

    public EventService(EventRepository events, RecurrenceRuleRepository recurrenceRules,
                        EventIdempotencyKeyRepository idempotencyKeys,
                        UserRepository users, ReminderService reminders, GroupMemberRepository members,
                        Clock clock) {
        this.events = events;
        this.recurrenceRules = recurrenceRules;
        this.idempotencyKeys = idempotencyKeys;
        this.users = users;
        this.reminders = reminders;
        this.members = members;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<EventResponse> list(Long userId, Instant from, Instant to) {
        if (from != null) toMillis(from);
        if (to != null) toMillis(to);
        if (from != null && to != null) {
            validateTimeRange(from, to);
            if (Duration.between(from, to).compareTo(MAX_LIST_RANGE) > 0) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Khoảng thời gian truy vấn tối đa là 5 năm.");
            }
        }
        Instant now = clock.instant();
        Set<Long> activeGroupIds = Set.copyOf(members.findActiveGroupIds(userId));
        // Ẩn sự kiện nhóm tương lai khi người dùng đã rời/bị xóa khỏi nhóm, nhưng giữ nguyên lịch sử đã diễn ra (DEC-07).
        List<EventEntity> found = events.findInRange(userId, from, to).stream()
                .filter(event -> canReadEvent(event, activeGroupIds, now))
                .toList();
        Map<Long, Integer> seriesCounts = loadSeriesCounts(userId, found);
        return found.stream().map(event -> toResponse(event, seriesCounts)).toList();
    }

    @Transactional(readOnly = true)
    public EventResponse get(Long userId, Long id) {
        Instant now = clock.instant();
        EventEntity event = events.findByIdAndUserId(id, userId)
                .filter(e -> !e.isMembershipRevoked()
                        && (e.getGroupId() == null
                        || !e.getStartTimeUtc().isAfter(now)
                        || members.isActiveMember(e.getGroupId(), userId)))
                .orElseThrow(() -> inaccessibleEvent(id));
        Integer seriesCount = event.getRecurrenceRule() == null
                ? null
                : Math.toIntExact(events.countByRecurrenceRuleId(event.getRecurrenceRule().getId()));
        return EventResponse.from(event, seriesCount);
    }

    @Transactional
    public EventResponse create(Long userId, EventRequest request) {
        return create(userId, request, null);
    }

    @Transactional
    public EventResponse create(Long userId, EventRequest request, String rawIdempotencyKey) {
        Instant now = clock.instant();
        String idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
        String requestHash = idempotencyKey == null ? null : hashCreateRequest(request);

        if (idempotencyKey != null) {
            // Đọc không khóa trước (tránh gap-lock deadlock trên InnoDB khi hai request cùng tạo key mới);
            // ràng buộc UNIQUE (user_id, operation, idempotency_key) sẽ xử lý nguyên tử khi ghi đồng thời.
            EventIdempotencyKeyEntity existing = idempotencyKeys
                    .findByUserIdAndOperationAndIdempotencyKey(userId, IDEMPOTENCY_OP_CREATE, idempotencyKey)
                    .orElse(null);
            if (existing != null) {
                if (existing.getExpiresAt().isBefore(now)) {
                    Optional<EventIdempotencyKeyEntity> locked = idempotencyKeys
                            .findScopedForUpdate(userId, IDEMPOTENCY_OP_CREATE, idempotencyKey);
                    if (locked.isPresent()) {
                        EventIdempotencyKeyEntity current = locked.get();
                        if (current.getExpiresAt().isBefore(now)) {
                            idempotencyKeys.delete(current);
                            idempotencyKeys.flush();
                        } else {
                            // Luồng đồng thời khác vừa commit khóa mới sau khi snapshot REPEATABLE READ hiện tại mở;
                            // ném DataIntegrityViolationException để controller đọc lại kết quả trong transaction mới.
                            throw new DataIntegrityViolationException("Khóa idempotency vừa được làm mới đồng thời.");
                        }
                    }
                } else {
                    if (!existing.getRequestHash().equals(requestHash)) {
                        throw new AppException(ErrorCode.IDEMPOTENCY_CONFLICT);
                    }
                    return loadIdempotentEventResponse(userId, existing);
                }
            }
        }

        if (request.status() != null && request.status() != Status.SCHEDULED) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Sự kiện tạo mới phải ở trạng thái đã lên lịch (SCHEDULED).");
        }

        EventEntity first = new EventEntity();
        first.setUser(users.getReferenceById(userId));
        applyCoreFields(first, request);
        if (!first.getStartTimeUtc().isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể tạo sự kiện với thời gian bắt đầu ở quá khứ hoặc hiện tại.");
        }

        // Phân biệt nhắc nhở người dùng chủ động chọn (chặn nếu đã qua hạn) với mặc định 15 phút (tự tắt nếu sát giờ để không chặn tạo lịch hợp lệ).
        boolean explicitReminder = request.reminderMinutes() != null && !request.reminderMinutes().isNull();
        validateOrAdjustCreateReminder(first, explicitReminder, now);

        EventResponse response;
        Long primaryEventId;
        if (request.recurrenceRule() == null || request.recurrenceRule().isNull()) {
            events.save(first);
            reminders.schedule(first);
            primaryEventId = first.getId();
            response = EventResponse.from(first, null);
        } else {
            ZoneId zone = ZoneId.of(first.getTimezone());
            NormalizedRule normalized = RecurrenceExpander.validateAndNormalize(
                    parseRecurrenceRule(request.recurrenceRule()), first.getStartTimeUtc(), zone);
            List<OccurrenceSlot> slots = RecurrenceExpander.expand(
                    first.getStartTimeUtc(), first.getEndTimeUtc(), zone, normalized);
            if (!slots.get(0).startTimeUtc().isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể tạo chuỗi lịch lặp bắt đầu ở quá khứ hoặc hiện tại.");
            }
            if (explicitReminder && first.getReminderMinutes() != null) {
                validateReminderNotOverdue(slots.get(0).startTimeUtc(), first.getReminderMinutes(), now);
            }

            RecurrenceRuleEntity rule = persistRule(userId, normalized);
            List<EventEntity> created = buildOccurrences(first, rule, slots);
            events.saveAll(created);
            for (EventEntity occurrence : created) {
                reminders.schedule(occurrence);
            }
            primaryEventId = created.get(0).getId();
            response = EventResponse.from(created.get(0), created.size());
        }

        if (idempotencyKey != null) {
            EventIdempotencyKeyEntity record = new EventIdempotencyKeyEntity();
            record.setUserId(userId);
            record.setOperation(IDEMPOTENCY_OP_CREATE);
            record.setIdempotencyKey(idempotencyKey);
            record.setRequestHash(requestHash);
            record.setEventId(primaryEventId);
            record.setCreatedAt(now);
            record.setExpiresAt(now.plus(IDEMPOTENCY_TTL));
            idempotencyKeys.saveAndFlush(record);
        }
        return response;
    }

    @Transactional(readOnly = true)
    public Optional<EventResponse> resolveIdempotentCreate(Long userId, EventRequest request, String rawIdempotencyKey) {
        String idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
        String requestHash = hashCreateRequest(request);
        Optional<EventIdempotencyKeyEntity> existingOpt = idempotencyKeys
                .findByUserIdAndOperationAndIdempotencyKey(userId, IDEMPOTENCY_OP_CREATE, idempotencyKey);
        if (existingOpt.isEmpty()) return Optional.empty();
        EventIdempotencyKeyEntity existing = existingOpt.get();
        if (!existing.getRequestHash().equals(requestHash)) {
            throw new AppException(ErrorCode.IDEMPOTENCY_CONFLICT);
        }
        return Optional.of(loadIdempotentEventResponse(userId, existing));
    }

    @Transactional
    public EventResponse update(Long userId, Long id, EventRequest request) {
        return update(userId, id, request, RecurrenceScope.SINGLE, false);
    }

    @Transactional
    public EventResponse update(Long userId, Long id, EventRequest request, RecurrenceScope scope) {
        return update(userId, id, request, scope, false);
    }

    @Transactional
    public EventResponse update(Long userId, Long id, EventRequest request, RecurrenceScope scope,
                                boolean confirmRegenerate) {
        Instant now = clock.instant();
        RecurrenceScope effectiveScope = scope == null ? RecurrenceScope.SINGLE : scope;
        LockedTarget locked = lockTargetForMutation(userId, id, effectiveScope);

        if (effectiveScope == RecurrenceScope.SERIES && locked.rule() != null) {
            return updateSeries(userId, locked.target(), locked.rule(), locked.series(),
                    request, confirmRegenerate, now);
        }
        return updateSingle(userId, locked.target(), locked.rule(), locked.series(), request, now);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        delete(userId, id, RecurrenceScope.SINGLE);
    }

    @Transactional
    public int delete(Long userId, Long id, RecurrenceScope scope) {
        Instant now = clock.instant();
        RecurrenceScope effectiveScope = scope == null ? RecurrenceScope.SINGLE : scope;
        LockedTarget locked = lockTargetForMutation(userId, id, effectiveScope);
        EventEntity target = locked.target();
        RecurrenceRuleEntity existingRule = locked.rule();

        if (effectiveScope == RecurrenceScope.SERIES && existingRule != null) {
            Long ruleId = existingRule.getId();
            List<EventEntity> deletableFuture = new ArrayList<>();
            List<EventEntity> protectedEvents = new ArrayList<>();
            for (EventEntity item : locked.series()) {
                if (isEditableFutureOccurrence(item, now)) {
                    deletableFuture.add(item);
                } else {
                    protectedEvents.add(item);
                }
            }
            if (deletableFuture.isEmpty()) {
                throw new AppException(ErrorCode.NO_FUTURE_OCCURRENCES,
                        "Không còn buổi tương lai hợp lệ nào trong chuỗi để xóa.");
            }
            for (EventEntity item : deletableFuture) {
                reminders.remove(item.getId());
            }
            events.deleteAll(deletableFuture);
            // Bảo toàn toàn bộ buổi quá khứ, đang diễn ra hoặc đã hoàn thành/hủy và lịch sử nhắc của chúng.
            for (EventEntity protectedItem : protectedEvents) {
                protectedItem.setRecurrenceRule(null);
            }
            events.flush();
            recurrenceRules.deleteById(ruleId);
            return deletableFuture.size();
        }

        Long ruleId = existingRule == null ? null : existingRule.getId();
        reminders.remove(id);
        events.delete(target);
        events.flush();
        if (ruleId != null) {
            if (events.countByRecurrenceRuleId(ruleId) == 0) {
                recurrenceRules.deleteById(ruleId);
            } else {
                // Ghi nhận chuỗi đã có buổi bị xóa riêng để yêu cầu xác nhận trước khi tái sinh theo quy tắc mới (DEC-06).
                existingRule.setHasDeletedOccurrences(true);
            }
        }
        return 1;
    }

    @Transactional(readOnly = true)
    public ConflictResponse checkConflicts(Long userId, ConflictRequest request) {
        Instant now = clock.instant();
        validateEventDuration(request.startTimeUtc(), request.endTimeUtc());
        Instant start = toMillis(request.startTimeUtc());
        Instant end = toMillis(request.endTimeUtc());
        validateEventDuration(start, end);

        List<OccurrenceSlot> slotsToCheck;
        if (request.recurrenceRule() != null && !request.recurrenceRule().isNull()) {
            ZoneId zone = parseZone(request.timezone());
            NormalizedRule normalized = RecurrenceExpander.validateAndNormalize(
                    parseRecurrenceRule(request.recurrenceRule()), start, zone);
            slotsToCheck = RecurrenceExpander.expand(start, end, zone, normalized);
        } else {
            slotsToCheck = List.of(new OccurrenceSlot(start, end));
        }

        Instant rangeFrom = slotsToCheck.get(0).startTimeUtc();
        Instant lastEnd = slotsToCheck.get(slotsToCheck.size() - 1).endTimeUtc();
        Instant earliestFutureSuggest = toMillis(now.plusSeconds(1));
        Instant lookaheadBase = lastEnd.isAfter(earliestFutureSuggest) ? lastEnd : earliestFutureSuggest;
        Instant searchEnd = lookaheadBase.plus(SUGGESTION_LOOKAHEAD);
        if (searchEnd.isAfter(LATEST_TIME)) searchEnd = LATEST_TIME;

        Set<Long> activeGroupIds = Set.copyOf(members.findActiveGroupIds(userId));
        List<EventEntity> busy = events.findInRange(userId, rangeFrom, searchEnd).stream()
                .filter(event -> event.getStatus() != Status.CANCELLED)
                .filter(event -> canReadEvent(event, activeGroupIds, now))
                .filter(event -> !Objects.equals(event.getId(), request.excludeEventId()))
                .filter(event -> request.excludeRecurrenceRuleId() == null
                        || event.getRecurrenceRule() == null
                        || !Objects.equals(event.getRecurrenceRule().getId(), request.excludeRecurrenceRuleId()))
                .toList();

        Map<Long, EventEntity> uniqueConflicts = new LinkedHashMap<>();
        int conflictingOccurrences = 0;
        OccurrenceSlot firstConflictSlot = null;

        for (OccurrenceSlot slot : slotsToCheck) {
            boolean slotHasConflict = false;
            for (EventEntity event : busy) {
                if (event.getStartTimeUtc().isBefore(slot.endTimeUtc())
                        && event.getEndTimeUtc().isAfter(slot.startTimeUtc())) {
                    uniqueConflicts.putIfAbsent(event.getId(), event);
                    slotHasConflict = true;
                }
            }
            if (slotHasConflict) {
                conflictingOccurrences++;
                if (firstConflictSlot == null) firstConflictSlot = slot;
            }
        }

        if (uniqueConflicts.isEmpty()) {
            return new ConflictResponse(false, List.of(), List.of(), 0);
        }

        Map<Long, Integer> seriesCounts = loadSeriesCounts(userId, new ArrayList<>(uniqueConflicts.values()));
        List<EventResponse> conflictResponses = uniqueConflicts.values().stream()
                .map(ev -> toResponse(ev, seriesCounts))
                .toList();

        // Không gợi ý khung giờ đã qua hoặc trùng đúng thời điểm hiện tại.
        Instant suggestStart = firstConflictSlot.startTimeUtc().isAfter(now)
                ? firstConflictSlot.startTimeUtc()
                : earliestFutureSuggest;
        Duration duration = Duration.between(firstConflictSlot.startTimeUtc(), firstConflictSlot.endTimeUtc());
        Instant rawWindowEnd = firstConflictSlot.endTimeUtc().isAfter(suggestStart)
                ? firstConflictSlot.endTimeUtc().plus(SUGGESTION_LOOKAHEAD)
                : suggestStart.plus(SUGGESTION_LOOKAHEAD);
        Instant suggestWindowEnd = rawWindowEnd.isAfter(LATEST_TIME) ? LATEST_TIME : rawWindowEnd;
        List<EventEntity> busyForSuggestion = busy.stream()
                .filter(ev -> ev.getEndTimeUtc().isAfter(suggestStart) && ev.getStartTimeUtc().isBefore(suggestWindowEnd))
                .toList();
        return new ConflictResponse(true, conflictResponses,
                suggestSlots(busyForSuggestion, suggestStart, suggestWindowEnd, duration), conflictingOccurrences);
    }

    private EventResponse updateSingle(Long userId, EventEntity target, RecurrenceRuleEntity existingRule,
                                       List<EventEntity> chronologicalSeries, EventRequest request, Instant now) {
        Instant oldStart = target.getStartTimeUtc();
        Instant oldEnd = target.getEndTimeUtc();
        boolean alreadyStarted = !oldStart.isAfter(now);
        Instant requestedStart = request.startTimeUtc() != null ? toMillis(request.startTimeUtc()) : oldStart;
        Instant requestedEnd = request.endTimeUtc() != null ? toMillis(request.endTimeUtc()) : oldEnd;
        boolean timeChanged = !requestedStart.equals(oldStart) || !requestedEnd.equals(oldEnd);

        validateEventDuration(requestedStart, requestedEnd);
        if (alreadyStarted && timeChanged) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể thay đổi thời gian của sự kiện đã bắt đầu hoặc đã diễn ra.");
        }
        if (!alreadyStarted && timeChanged && !requestedStart.isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể dời sự kiện tương lai về thời điểm quá khứ hoặc hiện tại.");
        }

        JsonNode ruleNode = request.recurrenceRule();
        if (existingRule != null && ruleNode != null && !ruleNode.isNull()) {
            RuleInput rawRule = parseRecurrenceRule(ruleNode);
            if (!sameRawRule(existingRule, rawRule, requestedStart,
                    parseZone(request.timezone() != null ? request.timezone() : target.getTimezone()))) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Để thay đổi quy tắc lặp, vui lòng chọn áp dụng cho toàn bộ chuỗi.");
            }
        }

        // Chặn sửa SINGLE làm buổi hiện tại chồng lấn với một buổi khác trong cùng chuỗi lặp (chỉ cho phép chạm biên).
        boolean detachingFromSeries = existingRule != null && ruleNode != null && ruleNode.isNull();
        if (existingRule != null && timeChanged && !detachingFromSeries) {
            validateNoOverlapWithSeriesSiblings(target.getId(), requestedStart, requestedEnd, chronologicalSeries);
        }

        if (existingRule == null && ruleNode != null && !ruleNode.isNull()) {
            if (alreadyStarted) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể tạo chuỗi lịch lặp từ sự kiện đã bắt đầu hoặc đã diễn ra.");
            }
            Status effectiveStatus = request.status() != null ? request.status() : target.getStatus();
            if (effectiveStatus != Status.SCHEDULED) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Chỉ có thể tạo chuỗi lịch lặp từ sự kiện ở trạng thái đã lên lịch (SCHEDULED).");
            }
        }

        Short oldReminder = target.getReminderMinutes();
        applyCoreFields(target, request);
        boolean reminderChanged = !Objects.equals(oldReminder, target.getReminderMinutes());
        // Không chặn người dùng sửa tiêu đề/ghi chú của sự kiện sát giờ nếu không đổi giờ bắt đầu và không đổi cấu hình nhắc.
        if (!alreadyStarted && target.getStatus() == Status.SCHEDULED && target.getReminderMinutes() != null
                && (reminderChanged || timeChanged)) {
            validateReminderNotOverdue(target.getStartTimeUtc(), target.getReminderMinutes(), now);
        }

        if (existingRule == null && ruleNode != null && !ruleNode.isNull()) {
            // Nâng cấp một sự kiện đơn tương lai thành chuỗi lặp mới trong cùng transaction.
            ZoneId zone = ZoneId.of(target.getTimezone());
            NormalizedRule normalized = RecurrenceExpander.validateAndNormalize(
                    parseRecurrenceRule(ruleNode), target.getStartTimeUtc(), zone);
            List<OccurrenceSlot> slots = RecurrenceExpander.expand(
                    target.getStartTimeUtc(), target.getEndTimeUtc(), zone, normalized);
            if (!slots.get(0).startTimeUtc().isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể tạo chuỗi lịch lặp bắt đầu ở quá khứ hoặc hiện tại.");
            }
            RecurrenceRuleEntity rule = persistRule(userId, normalized);
            target.setRecurrenceRule(rule);
            target.setStartTimeUtc(slots.get(0).startTimeUtc());
            target.setEndTimeUtc(slots.get(0).endTimeUtc());
            List<EventEntity> extras = buildTrailingOccurrences(target, rule, slots);
            events.saveAll(extras);
            reminders.schedule(target);
            for (EventEntity extra : extras) {
                reminders.schedule(extra);
            }
            return EventResponse.from(target, slots.size());
        }

        if (detachingFromSeries) {
            Long oldRuleId = existingRule.getId();
            target.setRecurrenceRule(null);
            events.flush();
            if (events.countByRecurrenceRuleId(oldRuleId) == 0) {
                recurrenceRules.deleteById(oldRuleId);
            } else {
                existingRule.setHasDeletedOccurrences(true);
            }
            reminders.schedule(target);
            return EventResponse.from(target, null);
        }

        reminders.schedule(target);
        Integer seriesCount = target.getRecurrenceRule() == null
                ? null
                : Math.toIntExact(events.countByRecurrenceRuleId(target.getRecurrenceRule().getId()));
        return EventResponse.from(target, seriesCount);
    }

    private EventResponse updateSeries(Long userId, EventEntity target, RecurrenceRuleEntity existingRule,
                                       List<EventEntity> chronologicalSeries, EventRequest request,
                                       boolean confirmRegenerate, Instant now) {
        Long ruleId = existingRule.getId();
        List<EventEntity> editableFuture = new ArrayList<>();
        List<EventEntity> protectedEvents = new ArrayList<>();
        for (EventEntity item : chronologicalSeries) {
            if (isEditableFutureOccurrence(item, now)) {
                editableFuture.add(item);
            } else {
                protectedEvents.add(item);
            }
        }
        if (editableFuture.isEmpty()) {
            throw new AppException(ErrorCode.NO_FUTURE_OCCURRENCES,
                    "Không còn buổi tương lai hợp lệ nào trong chuỗi để cập nhật.");
        }

        EventEntity firstFuture = editableFuture.get(0);
        boolean targetIsEditable = isEditableFutureOccurrence(target, now);
        JsonNode ruleNode = request.recurrenceRule();

        // Trường hợp tắt lặp cho toàn chuỗi: bảo toàn các buổi lịch sử/đã đóng, chỉ giữ 1 buổi tương lai và xóa các buổi tương lai thừa.
        if (ruleNode != null && ruleNode.isNull()) {
            EventEntity kept = targetIsEditable ? target : firstFuture;
            Instant oldKeptStart = kept.getStartTimeUtc();
            Instant oldKeptEnd = kept.getEndTimeUtc();
            Instant requestedStart = request.startTimeUtc() != null ? toMillis(request.startTimeUtc()) : oldKeptStart;
            Instant requestedEnd = request.endTimeUtc() != null ? toMillis(request.endTimeUtc()) : oldKeptEnd;
            validateEventDuration(requestedStart, requestedEnd);
            if ((!requestedStart.equals(oldKeptStart) || !requestedEnd.equals(oldKeptEnd))
                    && !requestedStart.isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể dời sự kiện tương lai về thời điểm quá khứ hoặc hiện tại.");
            }
            applyCoreFields(kept, request);
            kept.setRecurrenceRule(null);
            List<EventEntity> toDelete = editableFuture.stream()
                    .filter(ev -> !Objects.equals(ev.getId(), kept.getId()))
                    .toList();
            for (EventEntity other : toDelete) {
                reminders.remove(other.getId());
            }
            events.deleteAll(toDelete);
            for (EventEntity protectedItem : protectedEvents) {
                protectedItem.setRecurrenceRule(null);
            }
            events.flush();
            recurrenceRules.deleteById(ruleId);
            reminders.schedule(kept);
            return EventResponse.from(kept, null);
        }

        ZoneId oldTargetZone = ZoneId.of(target.getTimezone());
        ZoneId newZone = request.timezone() != null ? parseZone(request.timezone()) : oldTargetZone;
        Instant oldTargetStart = target.getStartTimeUtc();
        Instant oldTargetEnd = target.getEndTimeUtc();
        Instant requestedStart = request.startTimeUtc() != null ? toMillis(request.startTimeUtc()) : oldTargetStart;
        Instant requestedEnd = request.endTimeUtc() != null ? toMillis(request.endTimeUtc()) : oldTargetEnd;
        boolean timeChanged = !requestedStart.equals(oldTargetStart)
                || !requestedEnd.equals(oldTargetEnd)
                || !newZone.equals(oldTargetZone);

        validateEventDuration(requestedStart, requestedEnd);
        if (timeChanged && !targetIsEditable) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể lấy buổi đã diễn ra hoặc đã đóng làm mốc đổi giờ cho chuỗi. Vui lòng chọn một buổi tương lai.");
        }

        RuleInput rawIncomingRule = ruleNode == null ? null : parseRecurrenceRule(ruleNode);
        boolean changingRule = rawIncomingRule != null
                && !sameRawRule(existingRule, rawIncomingRule, firstFuture.getStartTimeUtc(), newZone);

        // Nếu đổi quy tắc lặp cần tái sinh: không âm thầm tạo lại buổi đã xóa SINGLE và luôn bảo toàn toàn bộ buổi lịch sử.
        if (changingRule) {
            if (hasPreviouslyDeletedOccurrences(existingRule, chronologicalSeries) && !confirmRegenerate) {
                throw new AppException(ErrorCode.RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED,
                        "Bạn đã từng xóa một số buổi trong chuỗi này. Việc thay đổi quy tắc lặp có thể tạo lại các buổi đó.");
            }

            Instant anchorStart;
            Instant anchorEnd;
            if (timeChanged) {
                // Neo tái sinh luôn tính theo buổi tương lai đầu tiên của chuỗi, không mặc định buổi đang mở là buổi đầu tiên.
                OccurrenceSlot shiftedFirst = shiftOccurrenceByLocalWallClock(
                        firstFuture, oldTargetStart, oldTargetZone, requestedStart, requestedEnd, newZone);
                anchorStart = shiftedFirst.startTimeUtc();
                anchorEnd = shiftedFirst.endTimeUtc();
            } else {
                anchorStart = firstFuture.getStartTimeUtc();
                anchorEnd = firstFuture.getEndTimeUtc();
            }
            if (!anchorStart.isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể tái sinh chuỗi lịch lặp với buổi bắt đầu ở quá khứ hoặc hiện tại.");
            }

            NormalizedRule incomingRule = RecurrenceExpander.validateAndNormalize(rawIncomingRule, anchorStart, newZone);
            List<OccurrenceSlot> slots = RecurrenceExpander.expand(anchorStart, anchorEnd, newZone, incomingRule);
            if (!slots.get(0).startTimeUtc().isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể tái sinh chuỗi lịch lặp bắt đầu ở quá khứ hoặc hiện tại.");
            }

            Short oldFirstReminder = firstFuture.getReminderMinutes();
            Instant oldFirstStart = firstFuture.getStartTimeUtc();
            applySharedEditsWithoutStatus(firstFuture, request, newZone);
            boolean reminderChanged = !Objects.equals(oldFirstReminder, firstFuture.getReminderMinutes());
            boolean firstStartChanged = !slots.get(0).startTimeUtc().equals(oldFirstStart);
            if (firstFuture.getReminderMinutes() != null && (reminderChanged || timeChanged || firstStartChanged)) {
                validateReminderNotOverdue(slots.get(0).startTimeUtc(), firstFuture.getReminderMinutes(), now);
            }
            applyRuleEntity(existingRule, incomingRule);
            existingRule.setHasDeletedOccurrences(false);
            // Tách các buổi lịch sử/đã đóng khỏi rule cũ để bảo toàn nguyên vẹn dữ liệu và lịch sử nhắc đã gửi.
            for (EventEntity protectedItem : protectedEvents) {
                protectedItem.setRecurrenceRule(null);
            }
            List<EventEntity> obsoleteFutures = editableFuture.stream()
                    .filter(ev -> !Objects.equals(ev.getId(), firstFuture.getId()))
                    .toList();
            for (EventEntity obsolete : obsoleteFutures) {
                reminders.remove(obsolete.getId());
            }
            events.deleteAll(obsoleteFutures);
            events.flush();

            firstFuture.setStartTimeUtc(slots.get(0).startTimeUtc());
            firstFuture.setEndTimeUtc(slots.get(0).endTimeUtc());
            List<EventEntity> extras = buildTrailingOccurrences(firstFuture, existingRule, slots);
            events.saveAll(extras);
            reminders.schedule(firstFuture);
            for (EventEntity extra : extras) {
                reminders.schedule(extra);
            }
            return EventResponse.from(firstFuture, slots.size());
        }

        // Giữ nguyên quy tắc lặp: cập nhật tại chỗ chỉ trên các buổi tương lai hợp lệ, bảo toàn giờ địa phương qua DST và không khôi phục buổi đã xóa.
        List<OccurrenceSlot> shiftedSlots = null;
        if (timeChanged) {
            shiftedSlots = new ArrayList<>(editableFuture.size());
            for (EventEntity futureEv : editableFuture) {
                OccurrenceSlot shifted = shiftOccurrenceByLocalWallClock(
                        futureEv, oldTargetStart, oldTargetZone, requestedStart, requestedEnd, newZone);
                if (!shifted.startTimeUtc().isAfter(now)) {
                    throw new AppException(ErrorCode.VALIDATION_ERROR,
                            "Không thể dời các buổi tương lai trong chuỗi về thời điểm quá khứ hoặc hiện tại.");
                }
                shiftedSlots.add(shifted);
            }
            List<OccurrenceSlot> ordered = new ArrayList<>(shiftedSlots);
            ordered.sort(Comparator.comparing(OccurrenceSlot::startTimeUtc));
            RecurrenceExpander.validateNoSelfOverlap(ordered);
        }

        for (int i = 0; i < editableFuture.size(); i++) {
            EventEntity futureEv = editableFuture.get(i);
            Short oldReminder = futureEv.getReminderMinutes();
            applySharedEditsWithoutStatus(futureEv, request, newZone);
            boolean reminderChanged = !Objects.equals(oldReminder, futureEv.getReminderMinutes());
            if (shiftedSlots != null) {
                OccurrenceSlot shifted = shiftedSlots.get(i);
                futureEv.setStartTimeUtc(shifted.startTimeUtc());
                futureEv.setEndTimeUtc(shifted.endTimeUtc());
            }
            if (i == 0 && futureEv.getReminderMinutes() != null && (reminderChanged || timeChanged)) {
                validateReminderNotOverdue(futureEv.getStartTimeUtc(), futureEv.getReminderMinutes(), now);
            }
            reminders.schedule(futureEv);
        }

        EventEntity returned = targetIsEditable ? target : firstFuture;
        return EventResponse.from(returned, chronologicalSeries.size());
    }

    private LockedTarget lockTargetForMutation(Long userId, Long id, RecurrenceScope scope) {
        // Đọc ruleId không khóa trước (dạng projection, không đưa entity vào L1 cache) để khóa bản ghi cha recurrence_rules trước mọi khóa trên events.
        EventRepository.EventRuleRef ref = events.findOwnedRuleRef(id, userId)
                .orElseThrow(() -> inaccessibleEvent(id));
        Long ruleId = ref.getRecurrenceRuleId();

        if (ruleId != null) {
            RecurrenceRuleEntity lockedRule = recurrenceRules.findOwnedForUpdate(ruleId, userId).orElse(null);
            if (lockedRule != null) {
                // Khóa toàn bộ các buổi của chuỗi theo thứ tự khóa chính id ASC cho cả SINGLE và SERIES để đảm bảo thứ tự khóa đồng nhất và kiểm tra chồng lấn nội bộ.
                List<EventEntity> lockedSeries = events.findOwnedSeriesForUpdate(lockedRule.getId(), userId);
                EventEntity target = lockedSeries.stream()
                        .filter(ev -> Objects.equals(ev.getId(), id))
                        .findFirst()
                        .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND));
                requireMutableGroupMembership(target, userId);
                List<EventEntity> chronological = new ArrayList<>(lockedSeries);
                chronological.sort(CHRONOLOGICAL_ORDER);
                return new LockedTarget(target, lockedRule, chronological);
            }

            // Bản ghi recurrence_rules vừa bị xóa bởi request đồng thời: khóa sự kiện đích để kiểm tra trạng thái mới nhất.
            EventEntity target = events.findOwnedForUpdate(id, userId)
                    .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND));
            requireMutableGroupMembership(target, userId);
            if (target.getRecurrenceRule() != null) {
                throw new AppException(ErrorCode.CONFLICT,
                        "Chuỗi lịch lặp vừa bị thay đổi đồng thời. Vui lòng tải lại và thử lại.");
            }
            return new LockedTarget(target, null, List.of());
        }

        EventEntity target = events.findOwnedForUpdate(id, userId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND));
        requireMutableGroupMembership(target, userId);
        if (target.getRecurrenceRule() != null) {
            // Tránh đảo thứ tự khóa khi một request đồng thời vừa nâng cấp sự kiện đơn này thành chuỗi lặp.
            throw new AppException(ErrorCode.CONFLICT,
                    "Sự kiện vừa được chuyển thành chuỗi lịch lặp. Vui lòng tải lại và thử lại.");
        }
        return new LockedTarget(target, null, List.of());
    }

    private static boolean canReadEvent(EventEntity event, Set<Long> activeGroupIds, Instant now) {
        if (event.getGroupId() == null) return true;
        // Sự kiện nhóm chưa diễn ra tại thời điểm rời/bị xóa/giải tán sẽ không bao giờ hiện lại dù thời gian đã trôi qua (DEC-07).
        if (event.isMembershipRevoked()) return false;
        return !event.getStartTimeUtc().isAfter(now)
                || activeGroupIds.contains(event.getGroupId());
    }

    private void requireMutableGroupMembership(EventEntity event, Long userId) {
        if (event.isMembershipRevoked()
                || (event.getGroupId() != null && !members.isActiveMember(event.getGroupId(), userId))) {
            throw new AppException(ErrorCode.FORBIDDEN,
                    "Bạn không còn là thành viên của nhóm này nên không thể chỉnh sửa hoặc xóa sự kiện nhóm.");
        }
    }

    private static boolean isEditableFutureOccurrence(EventEntity event, Instant now) {
        return event.getStartTimeUtc().isAfter(now) && event.getStatus() == Status.SCHEDULED;
    }

    private static OccurrenceSlot shiftOccurrenceByLocalWallClock(
            EventEntity occurrence, Instant oldTargetStart, ZoneId oldTargetZone,
            Instant newTargetStart, Instant newTargetEnd, ZoneId newZone) {
        try {
            ZonedDateTime oldTargetZdt = oldTargetStart.atZone(oldTargetZone);
            ZonedDateTime newTargetZdt = newTargetStart.atZone(newZone);
            long dayDelta = ChronoUnit.DAYS.between(oldTargetZdt.toLocalDate(), newTargetZdt.toLocalDate());
            LocalTime newLocalTime = newTargetZdt.toLocalTime();
            Duration newDuration = Duration.between(newTargetStart, newTargetEnd);

            ZoneId occurrenceZone = ZoneId.of(occurrence.getTimezone());
            LocalDate oldOccurrenceDate = occurrence.getStartTimeUtc().atZone(occurrenceZone).toLocalDate();
            LocalDate newOccurrenceDate = oldOccurrenceDate.plusDays(dayDelta);
            Instant shiftedStart = toMillis(ZonedDateTime.of(newOccurrenceDate, newLocalTime, newZone).toInstant());
            Instant shiftedEnd = toMillis(shiftedStart.plus(newDuration));
            validateEventDuration(shiftedStart, shiftedEnd);
            return new OccurrenceSlot(shiftedStart, shiftedEnd);
        } catch (ArithmeticException | DateTimeException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian sau khi cập nhật vượt quá khoảng hỗ trợ.");
        }
    }

    private static boolean hasPreviouslyDeletedOccurrences(RecurrenceRuleEntity existingRule,
                                                           List<EventEntity> chronologicalSeries) {
        if (existingRule.isHasDeletedOccurrences()) return true;
        if (chronologicalSeries.isEmpty()) return false;
        // Dự phòng cho chuỗi chế độ COUNT tạo trước V6 (has_deleted_occurrences mặc định FALSE).
        // Không suy đoán trên chế độ UNTIL từ ngày buổi đầu vì sửa giờ riêng buổi đầu sớm hơn sẽ tạo khoảng trống giả (tránh nhầm sửa riêng thành xóa).
        if (existingRule.getMaxOccurrences() != null && existingRule.getUntilDateUtc() == null) {
            return chronologicalSeries.size() < existingRule.getMaxOccurrences();
        }
        return false;
    }

    private static void validateNoOverlapWithSeriesSiblings(Long targetId, Instant start, Instant end,
                                                            List<EventEntity> chronologicalSeries) {
        for (EventEntity sibling : chronologicalSeries) {
            if (Objects.equals(sibling.getId(), targetId) || sibling.getStatus() == Status.CANCELLED) continue;
            if (start.isBefore(sibling.getEndTimeUtc()) && end.isAfter(sibling.getStartTimeUtc())) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Thời gian mới làm buổi này chồng lấn với một buổi khác trong cùng chuỗi lịch lặp.");
            }
        }
    }

    private static void validateOrAdjustCreateReminder(EventEntity event, boolean explicitReminder, Instant now) {
        if (event.getReminderMinutes() == null) return;
        Instant remindAt = event.getStartTimeUtc().minus(event.getReminderMinutes(), ChronoUnit.MINUTES);
        if (!remindAt.isAfter(now)) {
            if (explicitReminder) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Thời điểm nhắc nhở đã trôi qua. Vui lòng chọn số phút nhắc nhỏ hơn, nhắc đúng giờ (0 phút) hoặc chọn không nhắc nhở.");
            }
            // Không để nhắc nhở mặc định 15 phút chặn người dùng tạo sự kiện hợp lệ sát giờ.
            event.setReminderMinutes(null);
        }
    }

    private static void validateReminderNotOverdue(Instant startTimeUtc, short reminderMinutes, Instant now) {
        Instant remindAt = startTimeUtc.minus(reminderMinutes, ChronoUnit.MINUTES);
        if (!remindAt.isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Thời điểm nhắc nhở đã trôi qua. Vui lòng chọn số phút nhắc nhỏ hơn, nhắc đúng giờ (0 phút) hoặc chọn không nhắc nhở.");
        }
    }

    private EventResponse loadIdempotentEventResponse(Long userId, EventIdempotencyKeyEntity entry) {
        if (entry.getEventId() == null) {
            throw new AppException(ErrorCode.CONFLICT,
                    "Yêu cầu tạo sự kiện trước đó đã được xử lý nhưng sự kiện tương ứng đã bị xóa.");
        }
        EventEntity existing = events.findByIdAndUserId(entry.getEventId(), userId)
                .orElseThrow(() -> new AppException(ErrorCode.CONFLICT,
                        "Yêu cầu tạo sự kiện trước đó đã được xử lý nhưng sự kiện tương ứng đã bị xóa."));
        Integer seriesCount = existing.getRecurrenceRule() == null
                ? null
                : Math.toIntExact(events.countByRecurrenceRuleId(existing.getRecurrenceRule().getId()));
        return EventResponse.from(existing, seriesCount);
    }

    private static String normalizeIdempotencyKey(String rawKey) {
        if (rawKey == null) return null;
        String trimmed = rawKey.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_IDEMPOTENCY_KEY_LENGTH
                || trimmed.chars().anyMatch(ch -> ch <= 0x20 || ch >= 0x7F)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Khóa chống tạo trùng (Idempotency-Key) không hợp lệ.");
        }
        return trimmed;
    }

    private static String hashCreateRequest(EventRequest request) {
        String canonical = String.join("|",
                request.title() == null ? "" : request.title().strip(),
                String.valueOf(request.description()),
                String.valueOf(request.location()),
                String.valueOf(request.category()),
                request.startTimeUtc() == null ? "" : Instant.ofEpochMilli(request.startTimeUtc().toEpochMilli()).toString(),
                request.endTimeUtc() == null ? "" : Instant.ofEpochMilli(request.endTimeUtc().toEpochMilli()).toString(),
                request.timezone() == null ? "" : request.timezone().trim(),
                String.valueOf(request.allDay()),
                String.valueOf(request.status()),
                String.valueOf(request.reminderMinutes()),
                request.format() == null ? "" : request.format().trim().toUpperCase(Locale.ROOT),
                String.valueOf(request.recurrenceRule()),
                String.valueOf(request.travelPlan()),
                String.valueOf(request.departureReminderMinutes()));
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static boolean sameRawRule(RecurrenceRuleEntity existing, RuleInput incoming,
                                       Instant referenceStart, ZoneId zone) {
        if (incoming == null || incoming.frequency() == null) return false;
        int interval = incoming.intervalValue() == null ? 1 : incoming.intervalValue();
        String incomingDays = null;
        if (incoming.frequency() == Frequency.WEEKLY) {
            List<String> rawDays = incoming.daysOfWeek();
            if (rawDays == null) {
                incomingDays = RecurrenceExpander.formatDaysOfWeek(List.of(referenceStart.atZone(zone).getDayOfWeek()));
            } else {
                NormalizedRule temp = RecurrenceExpander.validateAndNormalize(
                        new RuleInput(Frequency.WEEKLY, 1, rawDays, 2, null), referenceStart, zone);
                incomingDays = RecurrenceExpander.formatDaysOfWeek(temp.daysOfWeek());
            }
        } else if (incoming.daysOfWeek() != null && !incoming.daysOfWeek().isEmpty()) {
            return false;
        }
        Instant incomingUntil = incoming.untilDateUtc() == null
                ? null
                : Instant.ofEpochMilli(incoming.untilDateUtc().toEpochMilli());
        return existing.getFrequency() == incoming.frequency()
                && Objects.equals(existing.getIntervalValue(), (short) interval)
                && Objects.equals(existing.getDaysOfWeek(), incomingDays)
                && Objects.equals(existing.getMaxOccurrences(),
                        incoming.maxOccurrences() == null ? null : incoming.maxOccurrences().shortValue())
                && Objects.equals(existing.getUntilDateUtc(), incomingUntil);
    }

    private RecurrenceRuleEntity persistRule(Long userId, NormalizedRule normalized) {
        RecurrenceRuleEntity entity = new RecurrenceRuleEntity();
        entity.setUser(users.getReferenceById(userId));
        applyRuleEntity(entity, normalized);
        return recurrenceRules.save(entity);
    }

    private static void applyRuleEntity(RecurrenceRuleEntity entity, NormalizedRule normalized) {
        entity.setFrequency(normalized.frequency());
        entity.setIntervalValue((short) normalized.intervalValue());
        entity.setDaysOfWeek(RecurrenceExpander.formatDaysOfWeek(normalized.daysOfWeek()));
        entity.setMaxOccurrences(normalized.maxOccurrences() == null ? null : normalized.maxOccurrences().shortValue());
        entity.setUntilDateUtc(normalized.untilDateUtc());
    }

    private static List<EventEntity> buildOccurrences(EventEntity template, RecurrenceRuleEntity rule,
                                                      List<OccurrenceSlot> slots) {
        List<EventEntity> list = new ArrayList<>(slots.size());
        template.setRecurrenceRule(rule);
        template.setStartTimeUtc(slots.get(0).startTimeUtc());
        template.setEndTimeUtc(slots.get(0).endTimeUtc());
        list.add(template);
        list.addAll(buildTrailingOccurrences(template, rule, slots));
        return list;
    }

    private static List<EventEntity> buildTrailingOccurrences(EventEntity template, RecurrenceRuleEntity rule,
                                                              List<OccurrenceSlot> slots) {
        List<EventEntity> extras = new ArrayList<>(Math.max(0, slots.size() - 1));
        for (int i = 1; i < slots.size(); i++) {
            OccurrenceSlot slot = slots.get(i);
            EventEntity copy = new EventEntity();
            copy.setUser(template.getUser());
            copy.setRecurrenceRule(rule);
            copySharedFields(template, copy);
            copy.setStartTimeUtc(slot.startTimeUtc());
            copy.setEndTimeUtc(slot.endTimeUtc());
            extras.add(copy);
        }
        return extras;
    }

    private static void copySharedFields(EventEntity source, EventEntity target) {
        target.setTitle(source.getTitle());
        target.setDescription(source.getDescription());
        target.setLocation(source.getLocation());
        target.setCategory(source.getCategory());
        target.setTimezone(source.getTimezone());
        target.setAllDay(source.isAllDay());
        target.setStatus(Status.SCHEDULED);
        target.setReminderMinutes(source.getReminderMinutes());
    }

    private Map<Long, Integer> loadSeriesCounts(Long userId, List<EventEntity> found) {
        Set<Long> ruleIds = found.stream()
                .map(EventEntity::getRecurrenceRule)
                .filter(Objects::nonNull)
                .map(RecurrenceRuleEntity::getId)
                .collect(Collectors.toSet());
        if (ruleIds.isEmpty()) return Map.of();
        Map<Long, Integer> counts = new HashMap<>(ruleIds.size());
        for (EventRepository.SeriesCount row : events.countSeriesByRuleIds(userId, ruleIds)) {
            counts.put(row.getRecurrenceRuleId(), Math.toIntExact(row.getTotal()));
        }
        return counts;
    }

    private static EventResponse toResponse(EventEntity event, Map<Long, Integer> seriesCounts) {
        Long ruleId = event.getRecurrenceRule() == null ? null : event.getRecurrenceRule().getId();
        Integer count = ruleId == null ? null : seriesCounts.get(ruleId);
        return EventResponse.from(event, count);
    }

    private static List<TimeSlot> suggestSlots(List<EventEntity> busy, Instant start, Instant searchEnd,
                                               Duration duration) {
        List<TimeSlot> suggestions = new ArrayList<>(SUGGESTION_LIMIT);
        Instant freeFrom = start;
        for (EventEntity event : busy) {
            addSlotsInGap(suggestions, freeFrom, event.getStartTimeUtc(), duration);
            if (suggestions.size() == SUGGESTION_LIMIT) return suggestions;

            // Giữ mốc kết thúc muộn nhất khi các sự kiện bận giao nhau hoặc lồng nhau.
            if (event.getEndTimeUtc().isAfter(freeFrom)) freeFrom = event.getEndTimeUtc();
        }
        addSlotsInGap(suggestions, freeFrom, searchEnd, duration);
        return suggestions;
    }

    private static void addSlotsInGap(List<TimeSlot> suggestions, Instant from, Instant to, Duration duration) {
        Instant nextStart = from;
        while (suggestions.size() < SUGGESTION_LIMIT && Duration.between(nextStart, to).compareTo(duration) >= 0) {
            Instant nextEnd = nextStart.plus(duration);
            suggestions.add(new TimeSlot(nextStart, nextEnd));
            nextStart = nextEnd;
        }
    }

    private AppException inaccessibleEvent(Long id) {
        return new AppException(events.existsById(id) ? ErrorCode.FORBIDDEN : ErrorCode.NOT_FOUND);
    }

    private void applyCoreFields(EventEntity event, EventRequest request) {
        validateUnsupportedAndFormat(request);
        applyMetadataFields(event, request);
        if (request.status() != null) event.setStatus(request.status());
        if (request.timezone() != null) event.setTimezone(parseZone(request.timezone()).getId());
        if (request.startTimeUtc() != null) event.setStartTimeUtc(toMillis(request.startTimeUtc()));
        if (request.endTimeUtc() != null) event.setEndTimeUtc(toMillis(request.endTimeUtc()));
        validateEventDuration(event.getStartTimeUtc(), event.getEndTimeUtc());
    }

    private void applySharedEditsWithoutStatus(EventEntity event, EventRequest request, ZoneId newZone) {
        validateUnsupportedAndFormat(request);
        applyMetadataFields(event, request);
        event.setTimezone(newZone.getId());
    }

    private static void validateUnsupportedAndFormat(EventRequest request) {
        if ((request.travelPlan() != null && !request.travelPlan().isNull())
                || request.departureReminderMinutes() != null) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Lưu sự kiện trực tuyến hoặc kèm lộ trình chưa được hỗ trợ ở chế độ dữ liệu thật.");
        }
        if (request.format() != null) {
            String normalizedFormat = request.format().trim().toUpperCase(Locale.ROOT);
            if ("ONLINE".equals(normalizedFormat)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Lưu sự kiện trực tuyến hoặc kèm lộ trình chưa được hỗ trợ ở chế độ dữ liệu thật.");
            }
            if (!"IN_PERSON".equals(normalizedFormat) && !"NO_LOCATION".equals(normalizedFormat)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Hình thức sự kiện không hợp lệ.");
            }
        }
    }

    private static void applyMetadataFields(EventEntity event, EventRequest request) {
        if (request.title() != null) event.setTitle(request.title().strip());
        if (event.getTitle() == null || event.getTitle().length() < 2) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tiêu đề sự kiện phải có ít nhất 2 ký tự.");
        }
        if (request.location() != null) event.setLocation(optionalText(request.location(), 255, "Địa điểm"));
        if (request.description() != null) {
            String description = optionalText(request.description(), 65_535, "Mô tả");
            if (description != null && description.getBytes(StandardCharsets.UTF_8).length > 65_535) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Mô tả sự kiện quá dài.");
            }
            event.setDescription(description);
        }
        if (request.category() != null) event.setCategory(request.category());
        if (request.allDay() != null) event.setAllDay(request.allDay());
        if (request.reminderMinutes() != null) event.setReminderMinutes(reminderMinutes(request.reminderMinutes()));
    }

    private static RuleInput parseRecurrenceRule(JsonNode node) {
        if (!node.isObject()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Cấu hình lịch lặp không hợp lệ.");
        }
        Frequency frequency = null;
        JsonNode freqNode = node.get("frequency");
        if (freqNode != null && freqNode.isTextual()) {
            try {
                frequency = Frequency.valueOf(freqNode.textValue().trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException ex) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Tần suất lặp chỉ hỗ trợ hằng ngày (DAILY) hoặc hằng tuần (WEEKLY).");
            }
        }
        Integer intervalValue = parseOptionalInt(node.get("intervalValue"), "Khoảng cách lặp");
        Integer maxOccurrences = parseOptionalInt(node.get("maxOccurrences"), "Số lần lặp");

        List<String> daysOfWeek = null;
        JsonNode daysNode = node.get("daysOfWeek");
        if (daysNode != null && !daysNode.isNull()) {
            if (!daysNode.isArray()) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Danh sách thứ trong tuần không hợp lệ.");
            }
            daysOfWeek = new ArrayList<>();
            for (JsonNode item : daysNode) {
                if (!item.isTextual()) {
                    throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày trong tuần không hợp lệ.");
                }
                daysOfWeek.add(item.textValue());
            }
        }

        Instant untilDateUtc = null;
        JsonNode untilNode = node.get("untilDateUtc");
        if (untilNode != null && !untilNode.isNull()) {
            if (!untilNode.isTextual()) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày kết thúc lặp không hợp lệ.");
            }
            try {
                untilDateUtc = toMillis(OffsetDateTime.parse(untilNode.textValue().trim()).toInstant());
            } catch (DateTimeParseException ex) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày kết thúc lặp không hợp lệ.");
            }
        }

        return new RuleInput(frequency, intervalValue, daysOfWeek, maxOccurrences, untilDateUtc);
    }

    private static Integer parseOptionalInt(JsonNode node, String label) {
        if (node == null || node.isNull()) return null;
        if (!node.isIntegralNumber() || !node.canConvertToInt()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, label + " không hợp lệ.");
        }
        return node.intValue();
    }

    private static ZoneId parseZone(String rawZone) {
        if (rawZone == null || rawZone.isBlank()) return ZoneId.of("Asia/Ho_Chi_Minh");
        try {
            return ZoneId.of(rawZone.trim());
        } catch (DateTimeException ex) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Múi giờ sự kiện không hợp lệ.");
        }
    }

    private static Instant toMillis(Instant time) {
        if (time.isBefore(EARLIEST_TIME) || time.isAfter(LATEST_TIME)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian nằm ngoài khoảng hỗ trợ.");
        }
        return Instant.ofEpochMilli(time.toEpochMilli());
    }

    private static void validateTimeRange(Instant start, Instant end) {
        if (start == null || end == null || !end.isAfter(start)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời gian kết thúc phải sau thời gian bắt đầu.");
        }
    }

    private static void validateEventDuration(Instant start, Instant end) {
        validateTimeRange(start, end);
        if (Duration.between(start, end).compareTo(MAX_EVENT_DURATION) > 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Thời lượng một sự kiện không được vượt quá 30 ngày (720 giờ).");
        }
    }

    private static String optionalText(JsonNode value, int maxLength, String label) {
        if (value.isNull()) return null;
        if (!value.isTextual() || value.textValue().length() > maxLength) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, label + " sự kiện không hợp lệ.");
        }
        String text = value.textValue().strip();
        return text.isEmpty() ? null : text;
    }

    private static Short reminderMinutes(JsonNode value) {
        if (value.isNull()) return null;
        if (!value.isIntegralNumber() || !value.canConvertToInt()
                || value.intValue() < 0 || value.intValue() > MAX_REMINDER_MINUTES) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Số phút nhắc sự kiện phải là số nguyên từ 0 đến " + MAX_REMINDER_MINUTES + " phút.");
        }
        return value.shortValue();
    }

    public record EventRequest(
            @Size(max = 200, message = "Tiêu đề tối đa 200 ký tự.") String title,
            JsonNode description, JsonNode location, Category category,
            Instant startTimeUtc, Instant endTimeUtc,
            @Size(max = 64, message = "Múi giờ tối đa 64 ký tự.") String timezone,
            Boolean allDay, Status status, JsonNode reminderMinutes, String format,
            JsonNode recurrenceRule, JsonNode travelPlan, Integer departureReminderMinutes
    ) {}

    public record RecurrenceRuleResponse(
            Frequency frequency,
            int intervalValue,
            List<String> daysOfWeek,
            Integer maxOccurrences,
            Instant untilDateUtc
    ) {
        static RecurrenceRuleResponse from(RecurrenceRuleEntity rule) {
            if (rule == null) return null;
            return new RecurrenceRuleResponse(
                    rule.getFrequency(),
                    rule.getIntervalValue(),
                    RecurrenceExpander.parseStoredDaysOfWeek(rule.getDaysOfWeek()),
                    rule.getMaxOccurrences() == null ? null : rule.getMaxOccurrences().intValue(),
                    rule.getUntilDateUtc()
            );
        }
    }

    public record EventResponse(
            Long id, String title, String description, String location, Category category,
            Instant startTimeUtc, Instant endTimeUtc, String timezone, boolean allDay,
            Status status, Short reminderMinutes, Long groupId,
            Long recurrenceRuleId, RecurrenceRuleResponse recurrenceRule, Integer seriesCount
    ) {
        static EventResponse from(EventEntity event, Integer seriesCount) {
            RecurrenceRuleEntity rule = event.getRecurrenceRule();
            return new EventResponse(
                    event.getId(), event.getTitle(), event.getDescription(), event.getLocation(),
                    event.getCategory(), event.getStartTimeUtc(), event.getEndTimeUtc(), event.getTimezone(),
                    event.isAllDay(), event.getStatus(), event.getReminderMinutes(), event.getGroupId(),
                    rule == null ? null : rule.getId(),
                    RecurrenceRuleResponse.from(rule),
                    seriesCount);
        }
    }

    public record ConflictRequest(
            @NotNull(message = "Thời gian bắt đầu không được để trống.") Instant startTimeUtc,
            @NotNull(message = "Thời gian kết thúc không được để trống.") Instant endTimeUtc,
            Long excludeEventId,
            @Size(max = 64, message = "Múi giờ tối đa 64 ký tự.") String timezone,
            JsonNode recurrenceRule,
            Long excludeRecurrenceRuleId
    ) {}

    public record ConflictResponse(
            boolean hasConflict,
            List<EventResponse> conflicts,
            List<TimeSlot> suggestedSlots,
            int conflictingOccurrenceCount
    ) {}

    public record TimeSlot(Instant startTimeUtc, Instant endTimeUtc) {}
}
