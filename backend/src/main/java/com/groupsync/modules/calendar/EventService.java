package com.groupsync.modules.calendar;

import com.fasterxml.jackson.databind.JsonNode;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.entity.EventEntity.Category;
import com.groupsync.modules.calendar.entity.EventEntity.Status;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.notification.ReminderService;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventService {

    private static final Instant EARLIEST_TIME = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant LATEST_TIME = Instant.parse("9999-12-31T23:59:59.999Z");
    private static final Duration SUGGESTION_LOOKAHEAD = Duration.ofDays(1);
    private static final int SUGGESTION_LIMIT = 2;

    private final EventRepository events;
    private final UserRepository users;
    private final ReminderService reminders;
    private final GroupMemberRepository members;

    public EventService(EventRepository events, UserRepository users, ReminderService reminders, GroupMemberRepository members) {
        this.members = members;
        this.reminders = reminders;
        this.events = events;
        this.users = users;
    }

    @Transactional(readOnly = true)
    public List<EventResponse> list(Long userId, Instant from, Instant to) {
        if (from != null && to != null) validateTimeRange(from, to);
        return events.findInRange(userId, from, to).stream().map(EventResponse::from).toList();
    }

    @Transactional(readOnly = true)
    public EventResponse get(Long userId, Long id) {
        return events.findByIdAndUserId(id, userId)
                .filter(event -> event.getGroupId() == null || members.isActiveMember(event.getGroupId(), userId))
                .map(EventResponse::from)
                .orElseThrow(() -> inaccessibleEvent(id));
    }

    @Transactional
    public EventResponse create(Long userId, EventRequest request) {
        EventEntity event = new EventEntity();
        event.setUser(users.getReferenceById(userId));
        apply(event, request);
        events.save(event);
        reminders.schedule(event);
        return EventResponse.from(event);
    }

    @Transactional
    public EventResponse update(Long userId, Long id, EventRequest request) {
        EventEntity event = findOwnedForUpdate(userId, id);
        apply(event, request);
        reminders.schedule(event);
        return EventResponse.from(event);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        var event = findOwnedForUpdate(userId, id);
        reminders.remove(id);
        events.delete(event);
    }

    @Transactional(readOnly = true)
    public ConflictResponse checkConflicts(Long userId, ConflictRequest request) {
        validateTimeRange(request.startTimeUtc(), request.endTimeUtc());
        Instant start = toMillis(request.startTimeUtc());
        Instant end = toMillis(request.endTimeUtc());
        validateTimeRange(start, end);
        Instant searchEnd = end.plus(SUGGESTION_LOOKAHEAD);
        if (searchEnd.isAfter(LATEST_TIME)) searchEnd = LATEST_TIME;

        List<EventEntity> busy = events.findInRange(userId, start, searchEnd).stream()
                .filter(event -> event.getStatus() != Status.CANCELLED)
                .filter(event -> !Objects.equals(event.getId(), request.excludeEventId()))
                .toList();
        List<EventResponse> conflicts = busy.stream()
                .filter(event -> event.getStartTimeUtc().isBefore(end))
                .map(EventResponse::from)
                .toList();
        if (conflicts.isEmpty()) return new ConflictResponse(false, conflicts, List.of());

        Duration duration = Duration.between(start, end);
        return new ConflictResponse(true, conflicts, suggestSlots(busy, start, searchEnd, duration));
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

    private EventEntity findOwnedForUpdate(Long userId, Long id) {
        return events.findOwnedForUpdate(id, userId).orElseThrow(() -> inaccessibleEvent(id));
    }

    private AppException inaccessibleEvent(Long id) {
        return new AppException(events.existsById(id) ? ErrorCode.FORBIDDEN : ErrorCode.NOT_FOUND);
    }

    private void apply(EventEntity event, EventRequest request) {
        if (request.recurrenceRule() != null && !request.recurrenceRule().isNull()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Lưu lịch lặp chưa được hỗ trợ ở chế độ dữ liệu thật.");
        }
        if ((request.travelPlan() != null && !request.travelPlan().isNull())
                || request.departureReminderMinutes() != null || "ONLINE".equals(request.format())) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Lưu sự kiện trực tuyến hoặc kèm lộ trình chưa được hỗ trợ ở chế độ dữ liệu thật.");
        }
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
        if (request.status() != null) event.setStatus(request.status());
        if (request.allDay() != null) event.setAllDay(request.allDay());
        if (request.reminderMinutes() != null) event.setReminderMinutes(reminderMinutes(request.reminderMinutes()));
        if (request.timezone() != null) {
            try {
                event.setTimezone(ZoneId.of(request.timezone()).getId());
            } catch (DateTimeException ex) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Múi giờ sự kiện không hợp lệ.");
            }
        }
        if (request.startTimeUtc() != null) event.setStartTimeUtc(toMillis(request.startTimeUtc()));
        if (request.endTimeUtc() != null) event.setEndTimeUtc(toMillis(request.endTimeUtc()));
        validateTimeRange(event.getStartTimeUtc(), event.getEndTimeUtc());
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
                || value.intValue() < 0 || value.intValue() > Short.MAX_VALUE) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Số phút nhắc sự kiện không hợp lệ.");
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

    public record EventResponse(
            Long id, String title, String description, String location, Category category,
            Instant startTimeUtc, Instant endTimeUtc, String timezone, boolean allDay,
            Status status, Short reminderMinutes, Long groupId
    ) {
        static EventResponse from(EventEntity event) {
            return new EventResponse(event.getId(), event.getTitle(), event.getDescription(), event.getLocation(),
                    event.getCategory(), event.getStartTimeUtc(), event.getEndTimeUtc(), event.getTimezone(),
                    event.isAllDay(), event.getStatus(), event.getReminderMinutes(), event.getGroupId());
        }
    }

    public record ConflictRequest(Instant startTimeUtc, Instant endTimeUtc, Long excludeEventId) {}

    public record ConflictResponse(boolean hasConflict, List<EventResponse> conflicts, List<TimeSlot> suggestedSlots) {}

    public record TimeSlot(Instant startTimeUtc, Instant endTimeUtc) {}
}
