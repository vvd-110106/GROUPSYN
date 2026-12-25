package com.groupsync.modules.group;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.AvailabilityIntervals.CommonSlot;
import com.groupsync.modules.group.AvailabilityIntervals.Slot;
import com.groupsync.modules.group.entity.AvailabilitySlotEntity;
import com.groupsync.modules.group.entity.GroupEntity;
import com.groupsync.modules.group.entity.GroupInviteEntity;
import com.groupsync.modules.group.entity.GroupInviteEntity.InviteType;
import com.groupsync.modules.group.entity.GroupMemberEntity;
import com.groupsync.modules.group.entity.GroupMemberEntity.GroupRole;
import com.groupsync.modules.group.repository.AvailabilitySlotRepository;
import com.groupsync.modules.group.repository.GroupInviteRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.group.repository.GroupRepository;
import com.groupsync.modules.group.repository.PollVoteRepository;
import com.groupsync.modules.notification.ReminderService;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class GroupService {

    private static final ZoneId AVAILABILITY_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final GroupRepository groups;
    private final GroupMemberRepository members;
    private final GroupInviteRepository invites;
    private final UserRepository users;
    private final AvailabilitySlotRepository availability;
    private final EventRepository events;
    private final PollVoteRepository pollVotes;
    private final ReminderService reminders;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public GroupService(GroupRepository groups, GroupMemberRepository members,
                        GroupInviteRepository invites, UserRepository users,
                        AvailabilitySlotRepository availability, EventRepository events,
                        PollVoteRepository pollVotes, ReminderService reminders, Clock clock) {
        this.groups = groups;
        this.members = members;
        this.invites = invites;
        this.users = users;
        this.availability = availability;
        this.events = events;
        this.pollVotes = pollVotes;
        this.reminders = reminders;
        this.clock = clock;
    }

    public List<GroupResponse> list(Long userId, String search, GroupRole role) {
        String keyword = search == null ? "" : search.strip().toLowerCase(Locale.ROOT);
        List<GroupMemberEntity> memberships = members.findActiveMemberships(userId).stream()
                .filter(m -> role == null || m.getRole() == role)
                .filter(m -> m.getGroup().getName().toLowerCase(Locale.ROOT).contains(keyword))
                .toList();
        if (memberships.isEmpty()) {
            return List.of();
        }
        List<Long> groupIds = memberships.stream().map(m -> m.getGroup().getId()).toList();
        var membersByGroup = members.findMembers(groupIds).stream()
                .collect(Collectors.groupingBy(m -> m.getGroup().getId()));
        return memberships.stream().map(m -> groupResponse(m.getGroup(), m.getRole(),
                membersByGroup.getOrDefault(m.getGroup().getId(), List.of()))).toList();
    }

    @Transactional
    public GroupResponse create(Long userId, GroupRequest request) {
        GroupEntity group = new GroupEntity();
        group.setOwner(users.getReferenceById(userId));
        applyRequest(group, request);
        groups.save(group);
        GroupMemberEntity owner = addMember(group, userId, GroupRole.OWNER);
        return groupResponse(group, GroupRole.OWNER, List.of(owner));
    }

    public GroupResponse detail(Long userId, Long groupId) {
        GroupEntity group = requireActive(groups.findById(groupId).orElseThrow(GroupService::groupNotFound));
        return groupResponse(group, requireMember(userId, groupId).getRole(), members.findMembers(List.of(groupId)));
    }

    public AvailabilityResponse commonSlots(Long userId, Long groupId, LocalDate date) {
        requireActive(groups.findById(groupId).orElseThrow(GroupService::groupNotFound));
        requireMember(userId, groupId);
        Instant now = clock.instant();
        LocalDate selectedDate = date == null ? LocalDate.now(clock.withZone(AVAILABILITY_ZONE)) : date;
        return availabilityResponse(userId, groupId, selectedDate, availabilityDay(selectedDate), now);
    }

    @Transactional
    public AvailabilityResponse saveAvailability(Long userId, Long groupId, SaveAvailabilityRequest request) {
        // Dùng cùng khóa nhóm với thao tác rời/xóa thành viên để không lưu giờ sau khi mất quyền.
        GroupEntity group = lockGroup(groupId);
        GroupMemberEntity member = requireMember(userId, groupId);
        Instant now = clock.instant();
        LocalDate today = LocalDate.now(clock.withZone(AVAILABILITY_ZONE));
        if (request.date().isBefore(today)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể đăng ký hoặc thay đổi giờ rảnh cho ngày trong quá khứ.");
        }
        Slot day = availabilityDay(request.date());

        // Bảo toàn nguyên bản các dòng lịch sử/đang diễn ra trong DB (không xóa, không gộp vào khoảng tương lai mới — VAL-019).
        List<Slot> existingHistorical = availability.findMemberSlots(groupId, day.startTimeUtc(), day.endTimeUtc()).stream()
                .filter(row -> Objects.equals(row.getUser().getId(), userId))
                .map(row -> new Slot(row.getStartTimeUtc(), row.getEndTimeUtc()))
                .filter(slot -> !slot.startTimeUtc().isAfter(now))
                .toList();
        Set<Slot> historicalLookup = Set.copyOf(existingHistorical);

        List<Slot> futureInputs = new ArrayList<>();
        for (Slot input : request.slots()) {
            Instant start = input.startTimeUtc().truncatedTo(ChronoUnit.MILLIS);
            Instant end = input.endTimeUtc().truncatedTo(ChronoUnit.MILLIS);
            if (!start.isBefore(end) || start.isBefore(day.startTimeUtc()) || end.isAfter(day.endTimeUtc())) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Giờ kết thúc phải sau giờ bắt đầu và nằm trong ngày đã chọn.");
            }
            Slot normalized = new Slot(start, end);
            if (!start.isAfter(now)) {
                if (!historicalLookup.contains(normalized)) {
                    throw new AppException(ErrorCode.VALIDATION_ERROR,
                            "Không thể thêm hoặc chỉnh sửa khung giờ rảnh đã bắt đầu hoặc ở quá khứ.");
                }
            } else {
                futureInputs.add(normalized);
            }
        }

        // Chỉ thay thế các khoảng tương lai (start_time_utc > now) để bản ghi lịch sử/đang diễn ra giữ nguyên tuyệt đối.
        availability.deleteMemberFutureDay(groupId, userId, day.startTimeUtc(), day.endTimeUtc(), now);
        for (Slot slot : AvailabilityIntervals.merge(futureInputs)) {
            AvailabilitySlotEntity entity = new AvailabilitySlotEntity();
            entity.setGroup(group);
            entity.setUser(member.getUser());
            entity.setStartTimeUtc(slot.startTimeUtc());
            entity.setEndTimeUtc(slot.endTimeUtc());
            availability.save(entity);
        }
        return availabilityResponse(userId, groupId, request.date(), day, now);
    }

    private AvailabilityResponse availabilityResponse(Long userId, Long groupId, LocalDate date, Slot day, Instant now) {
        List<GroupMemberEntity> currentMembers = members.findMembers(List.of(groupId));
        Map<Long, List<Slot>> memberSlots = new LinkedHashMap<>();
        for (GroupMemberEntity member : currentMembers) {
            memberSlots.put(member.getUser().getId(), new ArrayList<>());
        }
        for (AvailabilitySlotEntity row : availability.findMemberSlots(groupId, day.startTimeUtc(), day.endTimeUtc())) {
            List<Slot> slots = memberSlots.get(row.getUser().getId());
            if (slots != null) slots.add(new Slot(row.getStartTimeUtc(), row.getEndTimeUtc()));
        }
        List<MissingMember> missing = currentMembers.stream()
                .filter(member -> memberSlots.get(member.getUser().getId()).isEmpty())
                .map(member -> new MissingMember(member.getUser().getId(), member.getUser().getFullName()))
                .toList();
        List<CommonSlot> heatmap = AvailabilityIntervals.heatmap(day, memberSlots.values());
        List<Slot> rawMySlots = memberSlots.getOrDefault(userId, List.of());
        // Giữ tách biệt các dòng lịch sử/đang diễn ra với các khoảng tương lai đã gộp để không làm biến dạng dữ liệu lịch sử.
        List<Slot> historicalMySlots = rawMySlots.stream()
                .filter(slot -> !slot.startTimeUtc().isAfter(now))
                .sorted(Comparator.comparing(Slot::startTimeUtc))
                .toList();
        List<Slot> futureMySlots = AvailabilityIntervals.merge(rawMySlots.stream()
                .filter(slot -> slot.startTimeUtc().isAfter(now))
                .toList());
        List<Slot> mySlots = new ArrayList<>(historicalMySlots.size() + futureMySlots.size());
        mySlots.addAll(historicalMySlots);
        mySlots.addAll(futureMySlots);
        return new AvailabilityResponse(date, AVAILABILITY_ZONE.getId(), currentMembers.size(), missing,
                mySlots, heatmap, AvailabilityIntervals.rankFuture(heatmap, now));
    }

    private static Slot availabilityDay(LocalDate date) {
        if (date.isBefore(LocalDate.of(1000, 1, 2)) || !date.isBefore(LocalDate.of(9999, 12, 31))) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Ngày nhập giờ rảnh không hợp lệ.");
        }
        return new Slot(date.atStartOfDay(AVAILABILITY_ZONE).toInstant(),
                date.plusDays(1).atStartOfDay(AVAILABILITY_ZONE).toInstant());
    }

    @Transactional
    public GroupResponse update(Long userId, Long groupId, GroupRequest request) {
        GroupEntity group = lockGroup(groupId);
        requireOwner(userId, groupId);
        applyRequest(group, request);
        return groupResponse(group, GroupRole.OWNER, members.findMembers(List.of(groupId)));
    }

    @Transactional
    public void delete(Long userId, Long groupId) {
        GroupEntity group = lockGroup(groupId);
        requireOwner(userId, groupId);
        Instant now = clock.instant();
        group.setStatus(GroupEntity.Status.ARCHIVED);
        group.setDeletedAt(now);
        invites.revokeAll(groupId, now);
        // Khóa/cập nhật events trước event_reminders để cùng thứ tự khóa với ReminderService.deliver.
        events.revokeFutureGroupEventsForGroup(groupId, now);
        reminders.cancelPendingForGroup(groupId);
    }

    @Transactional
    public void leave(Long userId, Long groupId) {
        lockGroup(groupId);
        GroupMemberEntity member = requireMember(userId, groupId);
        if (member.getRole() == GroupRole.OWNER) {
            throw new AppException(ErrorCode.FORBIDDEN, "Trưởng nhóm chỉ có thể giải tán nhóm.");
        }
        Instant now = clock.instant();
        availability.deleteMemberSlots(groupId, userId);
        events.revokeFutureGroupEventsForMember(userId, groupId, now);
        reminders.cancelPendingForGroupMember(userId, groupId);
        pollVotes.invalidateOpenPollVotes(groupId, userId, now);
        members.delete(member);
    }

    @Transactional
    public void removeMember(Long userId, Long groupId, Long targetUserId) {
        lockGroup(groupId);
        requireOwner(userId, groupId);
        if (Objects.equals(userId, targetUserId)) {
            throw new AppException(ErrorCode.FORBIDDEN, "Không thể xóa trưởng nhóm khỏi nhóm.");
        }
        GroupMemberEntity member = members.findByGroupIdAndUserId(groupId, targetUserId)
                .orElseThrow(() -> new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy thành viên."));
        Instant now = clock.instant();
        availability.deleteMemberSlots(groupId, targetUserId);
        events.revokeFutureGroupEventsForMember(targetUserId, groupId, now);
        reminders.cancelPendingForGroupMember(targetUserId, groupId);
        pollVotes.invalidateOpenPollVotes(groupId, targetUserId, now);
        members.delete(member);
    }

    public List<InviteResponse> listInvites(Long userId, Long groupId) {
        requireActive(groups.findById(groupId).orElseThrow(GroupService::groupNotFound));
        requireOwner(userId, groupId);
        return invites.findActiveInvites(groupId, clock.instant()).stream().map(i -> inviteResponse(i, null)).toList();
    }

    @Transactional
    public InviteResponse createInvite(Long userId, Long groupId, InviteRequest request) {
        GroupEntity group = lockGroup(groupId);
        requireOwner(userId, groupId);
        Instant now = clock.instant();
        Instant expiresAt = request.expiresAt().truncatedTo(ChronoUnit.MILLIS);
        if (!expiresAt.isAfter(now) || expiresAt.isAfter(Instant.parse("9999-12-31T23:59:59.999Z"))) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời hạn liên kết mời không hợp lệ.");
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        GroupInviteEntity invite = new GroupInviteEntity();
        invite.setGroup(group);
        invite.setCreatedBy(users.getReferenceById(userId));
        invite.setInviteType(request.inviteType());
        invite.setExpiresAt(expiresAt);
        invite.setMaxUses(request.maxUses());
        invite.setTokenHash(hashToken(token));
        invites.save(invite);
        return inviteResponse(invite, "/guest/invite/" + token);
    }

    @Transactional
    public void revokeInvite(Long userId, Long groupId, Long inviteId) {
        lockGroup(groupId);
        requireOwner(userId, groupId);
        GroupInviteEntity invite = invites.findByIdAndGroupId(inviteId, groupId)
                .orElseThrow(GroupService::inviteNotFound);
        if (invite.getRevokedAt() == null) {
            invite.setRevokedAt(clock.instant());
        }
    }

    public InvitePreview previewInvite(String token) {
        if (token.contains(".")) throw inviteNotFound();
        GroupInviteEntity invite = invites.findByTokenHash(hashToken(token)).orElseThrow(GroupService::inviteNotFound);
        validateInvite(invite, clock.instant());
        boolean hasRemainingUses = !isExhausted(invite);
        GroupEntity group = invite.getGroup();
        return new InvitePreview(group.getId(), group.getName(), invite.getInviteType(), invite.getExpiresAt(),
                hasRemainingUses);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public JoinResponse acceptInvite(Long userId, String token) {
        String hash = hashToken(token);
        Long groupId = invites.findGroupId(hash).orElseThrow(GroupService::inviteNotFound);
        // Khóa nhóm trước khi đọc lại lời mời để đồng bộ tham gia, thu hồi và giải tán.
        GroupEntity group = groups.findForUpdate(groupId).orElseThrow(GroupService::inviteNotFound);
        GroupInviteEntity invite = invites.findByTokenHash(hash).orElseThrow(GroupService::inviteNotFound);
        Instant now = clock.instant();
        validateInvite(invite, now);
        if (invite.getInviteType() != InviteType.MEMBER_JOIN) {
            throw new AppException(ErrorCode.FORBIDDEN, "Liên kết này chỉ mở không gian khách mời.");
        }
        if (members.findByGroupIdAndUserId(groupId, userId).isPresent()) {
            return new JoinResponse(groupId, true);
        }
        if (isExhausted(invite)) {
            throw new AppException(ErrorCode.INVITE_EXHAUSTED, "Liên kết mời đã hết lượt sử dụng.");
        }
        addMember(group, userId, GroupRole.MEMBER);
        invite.setUsedCount(invite.getUsedCount() + 1);
        reminders.restoreFutureForGroupMember(userId, groupId, now);
        return new JoinResponse(groupId, false);
    }

    GroupEntity lockGroup(Long groupId) {
        return requireActive(groups.findForUpdate(groupId).orElseThrow(GroupService::groupNotFound));
    }

    static GroupEntity requireActive(GroupEntity group) {
        if (group.getDeletedAt() != null || group.getStatus() != GroupEntity.Status.ACTIVE) {
            throw groupNotFound();
        }
        return group;
    }

    GroupMemberEntity requireMember(Long userId, Long groupId) {
        return members.findByGroupIdAndUserId(groupId, userId)
                .orElseThrow(() -> new AppException(ErrorCode.FORBIDDEN, "Bạn không có quyền truy cập nhóm này."));
    }

    void requireOwner(Long userId, Long groupId) {
        if (requireMember(userId, groupId).getRole() != GroupRole.OWNER) {
            throw new AppException(ErrorCode.FORBIDDEN, "Thao tác này chỉ dành cho trưởng nhóm.");
        }
    }

    private GroupMemberEntity addMember(GroupEntity group, Long userId, GroupRole role) {
        GroupMemberEntity member = new GroupMemberEntity();
        member.setGroup(group);
        member.setUser(users.getReferenceById(userId));
        member.setRole(role);
        return members.save(member);
    }

    private static void applyRequest(GroupEntity group, GroupRequest request) {
        String name = request.name().strip();
        if (name.length() < 2) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tên nhóm tối thiểu 2 ký tự.");
        }
        group.setName(name);
        group.setDescription(request.description() == null || request.description().isBlank()
                ? null : request.description().strip());
    }

    private static void validateInvite(GroupInviteEntity invite, Instant now) {
        GroupEntity group = invite.getGroup();
        if (invite.getRevokedAt() != null || group.getDeletedAt() != null || group.getStatus() != GroupEntity.Status.ACTIVE) {
            throw new AppException(ErrorCode.INVITE_REVOKED, "Liên kết mời đã bị thu hồi.");
        }
        if (!invite.getExpiresAt().isAfter(now)) {
            throw new AppException(ErrorCode.INVITE_EXPIRED, "Liên kết mời đã hết hạn.");
        }
    }

    private static boolean isExhausted(GroupInviteEntity invite) {
        return invite.getMaxUses() != null && invite.getUsedCount() >= invite.getMaxUses();
    }

    static String hashToken(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static AppException groupNotFound() {
        return new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy nhóm.");
    }

    private static AppException inviteNotFound() {
        return new AppException(ErrorCode.NOT_FOUND, "Liên kết mời không hợp lệ.");
    }

    private static GroupResponse groupResponse(GroupEntity group, GroupRole role, List<GroupMemberEntity> members) {
        List<MemberResponse> memberResponses = members.stream().map(m -> new MemberResponse(m.getUser().getId(),
                m.getUser().getFullName(), m.getUser().getEmail(), m.getRole(), m.getJoinedAt())).toList();
        return new GroupResponse(group.getId(), group.getName(), group.getDescription(), group.getOwner().getId(),
                memberResponses.size(), role, group.getStatus(), group.getCreatedAt(), memberResponses);
    }

    private static InviteResponse inviteResponse(GroupInviteEntity invite, String url) {
        return new InviteResponse(invite.getId(), invite.getInviteType(), url,
                invite.getExpiresAt(), invite.getUsedCount(), invite.getMaxUses());
    }

    public record GroupRequest(
            @NotBlank(message = "Vui lòng nhập tên nhóm.") @Size(max = 150) String name,
            @Size(max = 500) String description
    ) {}

    public record InviteRequest(@NotNull InviteType inviteType, @NotNull Instant expiresAt,
                                @Positive Integer maxUses) {}

    public record GroupResponse(Long id, String name, String description, Long ownerId, int memberCount,
                                GroupRole myRole, GroupEntity.Status status, Instant createdAt,
                                List<MemberResponse> members) {}

    public record MemberResponse(Long userId, String fullName, String email, GroupRole role, Instant joinedAt) {}

    public record InviteResponse(Long id, InviteType inviteType, String inviteUrl,
                                 Instant expiresAt, int usedCount, Integer maxUses) {}

    public record InvitePreview(Long groupId, String groupName, InviteType inviteType,
                                Instant expiresAt, boolean hasRemainingUses) {}

    public record JoinResponse(Long groupId, boolean alreadyMember) {}

    public record SaveAvailabilityRequest(@NotNull LocalDate date,
                                          @NotNull @Size(max = 1440) List<@NotNull @Valid Slot> slots) {}

    public record MissingMember(Long userId, String fullName) {}

    public record AvailabilityResponse(LocalDate date, String timezone, int totalParticipants,
                                       List<MissingMember> missingMembers, List<Slot> mySlots,
                                       List<CommonSlot> heatmap, List<CommonSlot> rankedSlots) {}
}
