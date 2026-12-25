package com.groupsync.modules.calendar;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.config.AppProperties;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.entity.CalendarShareEntity;
import com.groupsync.modules.calendar.entity.CalendarShareEntity.Permission;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.repository.CalendarShareRepository;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.constraints.NotNull;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CalendarShareService {

    private static final Instant MAX_EXPIRY = Instant.parse("9999-12-31T23:59:59.999Z");

    private final CalendarShareRepository shares;
    private final EventRepository events;
    private final GroupMemberRepository members;
    private final UserRepository users;
    private final Clock clock;
    private final SecretKeySpec signingKey;

    public CalendarShareService(CalendarShareRepository shares, EventRepository events,
                                GroupMemberRepository members, UserRepository users,
                                Clock clock, AppProperties properties) {
        this.shares = shares;
        this.events = events;
        this.members = members;
        this.users = users;
        this.clock = clock;
        this.signingKey = new SecretKeySpec(properties.security().jwt().secret().getBytes(UTF_8), "HmacSHA256");
    }

    @Transactional(readOnly = true)
    public List<ShareResponse> list(Long ownerId) {
        List<ShareResponse> result = new ArrayList<>();
        for (CalendarShareEntity share : shares.findByUserIdAndRevokedAtIsNullOrderByCreatedAtDescIdDesc(ownerId)) {
            String token = tokenFor(share.getId());
            if (sha256(token).equals(share.getTokenHash())) {
                result.add(toResponse(share, token));
            }
        }
        return result;
    }

    @Transactional
    public ShareResponse create(Long ownerId, CreateShareRequest request) {
        Instant now = clock.instant();
        Instant expiresAt = request.expiresAt();
        if (expiresAt != null) {
            expiresAt = expiresAt.truncatedTo(ChronoUnit.MILLIS);
            if (!expiresAt.isAfter(now)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Thời hạn liên kết phải sau thời điểm hiện tại.",
                        List.of(new ErrorResponse.FieldErrorItem("expiresAt", "Thời hạn liên kết phải sau thời điểm hiện tại."))
                );
            }
            if (expiresAt.isAfter(MAX_EXPIRY)) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Thời hạn liên kết vượt quá giới hạn lưu trữ cho phép.",
                        List.of(new ErrorResponse.FieldErrorItem("expiresAt", "Thời hạn liên kết vượt quá giới hạn lưu trữ cho phép."))
                );
            }
        }

        CalendarShareEntity share = new CalendarShareEntity();
        share.setUser(users.getReferenceById(ownerId));
        share.setPermission(request.permission());
        share.setExpiresAt(expiresAt);
        share.setCreatedAt(now.truncatedTo(ChronoUnit.MILLIS));
        // Cần ID do MySQL cấp để tái tạo link khi chủ lịch tải lại danh sách mà vẫn chỉ lưu hash.
        share.setTokenHash(sha256(UUID.randomUUID().toString()));
        shares.save(share);
        String token = tokenFor(share.getId());
        share.setTokenHash(sha256(token));
        return toResponse(share, token);
    }

    @Transactional
    public void revoke(Long ownerId, Long shareId) {
        if (shareId == null || shareId <= 0) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Mã liên kết chia sẻ không hợp lệ.",
                    List.of(new ErrorResponse.FieldErrorItem("id", "Mã liên kết chia sẻ phải là số nguyên dương."))
            );
        }
        CalendarShareEntity share = shares.findByIdAndUserId(shareId, ownerId)
                .orElseThrow(CalendarShareService::notFound);
        if (share.getRevokedAt() == null) {
            share.setRevokedAt(clock.instant().truncatedTo(ChronoUnit.MILLIS));
        }
    }

    @Transactional(readOnly = true)
    public SharedCalendar read(String token) {
        CalendarShareEntity share = requireUsableShare(token);
        boolean showDetails = share.getPermission() == Permission.READ_DETAILS;
        Instant now = clock.instant();
        Long ownerId = share.getUser().getId();
        Set<Long> activeGroupIds = Set.copyOf(members.findActiveGroupIds(ownerId));
        List<SharedEvent> visibleEvents = new ArrayList<>();
        for (EventEntity event : events.findByUserIdAndStatusNotOrderByStartTimeUtcAscIdAsc(
                ownerId, EventEntity.Status.CANCELLED)) {
            if (event.isMembershipRevoked()
                    || (event.getGroupId() != null && event.getStartTimeUtc().isAfter(now)
                    && !activeGroupIds.contains(event.getGroupId()))) {
                continue;
            }
            String uid = sign("event:" + share.getId() + ":" + event.getId());
            visibleEvents.add(new SharedEvent(uid, event.getStartTimeUtc(), event.getEndTimeUtc(), event.isAllDay(),
                    showDetails ? event.getTitle() : null, showDetails ? event.getDescription() : null,
                    showDetails ? event.getLocation() : null));
        }
        return new SharedCalendar(share.getPermission(), share.getUser().getTimezone(), visibleEvents);
    }

    private CalendarShareEntity requireUsableShare(String token) {
        if (!token.matches("[A-Za-z0-9_-]{43}")) throw notFound();
        CalendarShareEntity share = shares.findByTokenHash(sha256(token)).orElseThrow(CalendarShareService::notFound);
        if (!MessageDigest.isEqual(token.getBytes(UTF_8), tokenFor(share.getId()).getBytes(UTF_8))) throw notFound();
        if (share.getRevokedAt() != null) throw new AppException(ErrorCode.SHARE_REVOKED);
        if (share.getExpiresAt() != null && !share.getExpiresAt().isAfter(clock.instant())) {
            throw new AppException(ErrorCode.SHARE_EXPIRED);
        }
        return share;
    }

    private String tokenFor(Long shareId) {
        return sign("link:" + shareId);
    }

    private String sign(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(signingKey);
            byte[] signature = mac.doFinal(("groupsync.calendar-share.v1:" + value).getBytes(UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(signature);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static AppException notFound() {
        return new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy liên kết chia sẻ lịch.");
    }

    private static ShareResponse toResponse(CalendarShareEntity share, String token) {
        return new ShareResponse(share.getId(), "/shared/" + token, share.getPermission(),
                share.getExpiresAt(), share.getCreatedAt());
    }

    public record CreateShareRequest(@NotNull(message = "Vui lòng chọn quyền hiển thị.") Permission permission,
                                     Instant expiresAt) {}

    public record ShareResponse(Long id, String shareUrl, Permission permission, Instant expiresAt, Instant createdAt) {}

    public record SharedCalendar(Permission permission, String timezone, List<SharedEvent> events) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record SharedEvent(String uid, Instant startTimeUtc, Instant endTimeUtc, boolean allDay,
                              String title, String description, String location) {}
}
