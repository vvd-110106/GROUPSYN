package com.groupsync.modules.group;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.calendar.entity.EventEntity;
import com.groupsync.modules.calendar.repository.EventRepository;
import com.groupsync.modules.group.PollGuestTokens.Guest;
import com.groupsync.modules.group.entity.GroupEntity;
import com.groupsync.modules.group.entity.GroupInviteEntity;
import com.groupsync.modules.group.entity.GroupInviteEntity.InviteType;
import com.groupsync.modules.group.entity.GroupMemberEntity;
import com.groupsync.modules.group.entity.PollEntity;
import com.groupsync.modules.group.entity.PollEntity.Status;
import com.groupsync.modules.group.entity.PollOptionEntity;
import com.groupsync.modules.group.entity.PollVoteEntity;
import com.groupsync.modules.group.repository.GroupInviteRepository;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.group.repository.PollOptionRepository;
import com.groupsync.modules.group.repository.PollRepository;
import com.groupsync.modules.group.repository.PollVoteRepository;
import com.groupsync.modules.notification.ReminderService;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class PollService {

    private static final Instant MIN_TIME = Instant.parse("1000-01-01T00:00:00Z");
    private static final Instant MAX_TIME = Instant.parse("9999-12-31T23:59:59.999Z");

    private final GroupService groups;
    private final GroupMemberRepository members;
    private final UserRepository users;
    private final PollRepository polls;
    private final PollOptionRepository options;
    private final PollVoteRepository votes;
    private final EventRepository events;
    private final GroupInviteRepository invites;
    private final PollGuestTokens tokens;
    private final ReminderService reminders;

    public PollService(GroupService groups, GroupMemberRepository members, UserRepository users, PollRepository polls,
                       PollOptionRepository options, PollVoteRepository votes, EventRepository events,
                       GroupInviteRepository invites, PollGuestTokens tokens, ReminderService reminders) {
        this.reminders = reminders;
        this.groups = groups;
        this.members = members;
        this.users = users;
        this.polls = polls;
        this.options = options;
        this.votes = votes;
        this.events = events;
        this.invites = invites;
        this.tokens = tokens;
    }

    public List<PollResponse> list(Long userId, Long groupId) {
        GroupService.requireActive(groups.requireMember(userId, groupId).getGroup());
        List<PollEntity> groupPolls = polls.findByGroupIdOrderByIdDesc(groupId);
        if (groupPolls.isEmpty()) return List.of();
        List<Long> ids = groupPolls.stream().map(PollEntity::getId).toList();
        var groupOptions = options.findByPollIdInOrderById(ids).stream()
                .collect(Collectors.groupingBy(option -> option.getPoll().getId()));
        var groupVotes = votes.findByPollIdIn(ids).stream().collect(Collectors.groupingBy(vote -> vote.getPoll().getId()));
        return groupPolls.stream().map(poll -> response(poll, groupOptions.getOrDefault(poll.getId(), List.of()),
                groupVotes.getOrDefault(poll.getId(), List.of()), memberKey(userId))).toList();
    }

    @Transactional
    public PollResponse create(Long ownerId, Long groupId, CreatePoll request) {
        GroupEntity group = groups.lockGroup(groupId);
        groups.requireOwner(ownerId, groupId);
        PollEntity poll = new PollEntity();
        poll.setGroup(group);
        poll.setCreatedBy(users.getReferenceById(ownerId));
        poll.setTitle(request.title().strip());
        poll.setDescription(optionalText(request.description()));
        poll.setClosesAt(future(request.closesAt()));
        polls.save(poll);

        List<PollOptionEntity> choices = new ArrayList<>();
        for (OptionInput input : request.options()) {
            Instant start = timestamp(input.startTimeUtc());
            Instant end = timestamp(input.endTimeUtc());
            if (!start.isBefore(end)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Giờ kết thúc phải sau giờ bắt đầu.");
            }
            PollOptionEntity option = new PollOptionEntity();
            option.setPoll(poll);
            option.setStartTimeUtc(start);
            option.setEndTimeUtc(end);
            option.setLocationHint(optionalText(input.locationHint()));
            choices.add(option);
        }
        return response(poll, options.saveAll(choices), List.of(), memberKey(ownerId));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PollResponse vote(Long pollId, Long userId, String inviteToken, String cookie, Selection request) {
        if (userId == null && inviteToken == null) throw new AppException(ErrorCode.UNAUTHORIZED);
        PollEntity poll = lockPollGroup(pollId);
        String voterKey;
        UserEntity voter = null;
        String guestName = null;
        if (inviteToken != null) {
            GroupInviteEntity invite = requireInvite(poll, inviteToken);
            Guest guest = tokens.readCookie(pollId, invite.getId(), cookie);
            if (guest == null) throw new AppException(ErrorCode.UNAUTHORIZED, "Vui lòng mở phiên khách để bỏ phiếu.");
            voterKey = guest.voterKey();
            guestName = guest.name();
        } else {
            voter = groups.requireMember(userId, poll.getGroup().getId()).getUser();
            voterKey = memberKey(userId);
        }
        requireReceiving(poll);
        List<PollOptionEntity> choices = options.findByPollIdInOrderById(List.of(pollId));
        Set<Long> selection = new HashSet<>(request.optionIds());
        if (!choices.stream().map(PollOptionEntity::getId).collect(Collectors.toSet()).containsAll(selection)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Có khung giờ không thuộc phiên bình chọn này.");
        }

        // Tập lựa chọn của một người được thay trọn vẹn dưới khóa nhóm, kể cả khi hai request đến đồng thời.
        votes.deleteSelection(pollId, voterKey);
        for (PollOptionEntity option : choices) {
            if (selection.contains(option.getId())) {
                PollVoteEntity vote = new PollVoteEntity();
                vote.setPoll(poll);
                vote.setOption(option);
                vote.setVoterKey(voterKey);
                vote.setUser(voter);
                vote.setGuestName(guestName);
                votes.save(vote);
            }
        }
        return response(poll, choices, votes.findByPollIdIn(List.of(pollId)), voterKey);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PollResponse finalizePoll(Long ownerId, Long pollId, Long winningOptionId) {
        PollEntity poll = lockPollGroup(pollId);
        groups.requireOwner(ownerId, poll.getGroup().getId());
        if (poll.getStatus() == Status.FINALIZED && Objects.equals(poll.getWinningOptionId(), winningOptionId)) {
            return response(poll, memberKey(ownerId));
        }
        requireOpen(poll);
        List<PollOptionEntity> choices = options.findByPollIdInOrderById(List.of(pollId));
        List<PollVoteEntity> pollVotes = votes.findByPollIdIn(List.of(pollId));
        Map<Long, Integer> counts = countVotes(pollVotes);
        int highest = counts.values().stream().mapToInt(Integer::intValue).max().orElse(0);
        if (highest == 0 || counts.getOrDefault(winningOptionId, 0) != highest) {
            throw new AppException(ErrorCode.CONFLICT, "Chỉ có thể chốt khung giờ dẫn đầu có ít nhất một phiếu.");
        }
        PollOptionEntity winner = choices.stream().filter(option -> option.getId().equals(winningOptionId))
                .findFirst().orElseThrow(PollService::notFound);
        poll.setStatus(Status.FINALIZED);
        poll.setWinningOptionId(winningOptionId);

        // Chốt và ghi lịch trong cùng giao dịch; request chốt lại trả kết quả trước khi tạo sự kiện.
        for (GroupMemberEntity member : members.findMembers(List.of(poll.getGroup().getId()))) {
            EventEntity event = new EventEntity();
            event.setUser(member.getUser());
            event.setGroupId(poll.getGroup().getId());
            event.setSourcePollId(pollId);
            event.setTitle(poll.getTitle());
            event.setDescription(poll.getDescription());
            event.setLocation(winner.getLocationHint());
            event.setStartTimeUtc(winner.getStartTimeUtc());
            event.setEndTimeUtc(winner.getEndTimeUtc());
            event.setCategory(EventEntity.Category.GROUP);
            events.save(event);
            reminders.schedule(event);
        }
        return response(poll, choices, pollVotes, memberKey(ownerId));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PollResponse cancel(Long ownerId, Long pollId) {
        PollEntity poll = lockPollGroup(pollId);
        groups.requireOwner(ownerId, poll.getGroup().getId());
        if (poll.getStatus() != Status.CANCELLED) {
            requireOpen(poll);
            poll.setStatus(Status.CANCELLED);
        }
        return response(poll, memberKey(ownerId));
    }

    public List<PollInvite> listInvites(Long ownerId, Long pollId) {
        PollEntity poll = findActive(pollId);
        groups.requireOwner(ownerId, poll.getGroup().getId());
        List<PollInvite> result = new ArrayList<>();
        for (GroupInviteEntity invite : invites.findActiveInvites(poll.getGroup().getId(), Instant.now())) {
            if (invite.getInviteType() != InviteType.GUEST_ACCESS) continue;
            String token = tokens.inviteToken(pollId, invite.getId());
            if (GroupService.hashToken(token).equals(invite.getTokenHash())) result.add(inviteResponse(pollId, invite, token));
        }
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PollInvite createInvite(Long ownerId, Long pollId, Instant expiresAt) {
        PollEntity poll = lockPollGroup(pollId);
        groups.requireOwner(ownerId, poll.getGroup().getId());
        requireReceiving(poll);
        GroupInviteEntity invite = new GroupInviteEntity();
        invite.setGroup(poll.getGroup());
        invite.setCreatedBy(users.getReferenceById(ownerId));
        invite.setInviteType(InviteType.GUEST_ACCESS);
        invite.setExpiresAt(future(expiresAt));
        // Dùng ID lời mời để tái tạo link theo đúng poll mà cơ sở dữ liệu vẫn chỉ giữ hash.
        invite.setTokenHash(GroupService.hashToken(UUID.randomUUID().toString()));
        invites.save(invite);
        String token = tokens.inviteToken(pollId, invite.getId());
        invite.setTokenHash(GroupService.hashToken(token));
        return inviteResponse(pollId, invite, token);
    }

    public GuestPoll guestPoll(Long pollId, String inviteToken, String cookie) {
        PollEntity poll = findActive(pollId);
        GroupInviteEntity invite = requireInvite(poll, inviteToken);
        Guest guest = tokens.readCookie(pollId, invite.getId(), cookie);
        return guestResponse(poll, guest);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public GuestSession guestSession(Long pollId, String inviteToken, String cookie, String displayName) {
        PollEntity poll = lockPollGroup(pollId);
        GroupInviteEntity invite = requireInvite(poll, inviteToken);
        requireReceiving(poll);
        Guest previous = tokens.readCookie(pollId, invite.getId(), cookie);
        String value = previous == null ? tokens.createCookie(pollId, invite.getId(), displayName.strip()) : cookie;
        Guest guest = previous == null ? tokens.readCookie(pollId, invite.getId(), value) : previous;
        return new GuestSession(value, Duration.between(Instant.now(), invite.getExpiresAt()).plusSeconds(1),
                guestResponse(poll, guest));
    }

    private GuestPoll guestResponse(PollEntity poll, Guest guest) {
        return new GuestPoll(response(poll, guest == null ? null : guest.voterKey()), guest == null ? null : guest.name());
    }

    private GroupInviteEntity requireInvite(PollEntity poll, String token) {
        if (token == null || !token.matches("poll\\.[A-Za-z0-9_-]{43}")) {
            throw new AppException(ErrorCode.FORBIDDEN, "Cần liên kết dành riêng cho phiên bình chọn này.");
        }
        GroupInviteEntity invite = invites.findByTokenHash(GroupService.hashToken(token))
                .orElseThrow(PollService::invalidInvite);
        if (invite.getInviteType() != InviteType.GUEST_ACCESS || !invite.getGroup().getId().equals(poll.getGroup().getId())
                || !tokens.inviteToken(poll.getId(), invite.getId()).equals(token)) throw invalidInvite();
        if (invite.getRevokedAt() != null) throw new AppException(ErrorCode.FORBIDDEN, "Liên kết bình chọn đã bị thu hồi.");
        if (!invite.getExpiresAt().isAfter(Instant.now())) {
            throw new AppException(ErrorCode.FORBIDDEN, "Liên kết bình chọn đã hết hạn.");
        }
        return invite;
    }

    private PollEntity lockPollGroup(Long pollId) {
        groups.lockGroup(polls.findGroupId(pollId).orElseThrow(PollService::notFound));
        return findActive(pollId);
    }

    private PollEntity findActive(Long pollId) {
        PollEntity poll = polls.findById(pollId).orElseThrow(PollService::notFound);
        GroupService.requireActive(poll.getGroup());
        return poll;
    }

    private PollResponse response(PollEntity poll, String voterKey) {
        List<Long> ids = List.of(poll.getId());
        return response(poll, options.findByPollIdInOrderById(ids), votes.findByPollIdIn(ids), voterKey);
    }

    private static PollResponse response(PollEntity poll, List<PollOptionEntity> options, List<PollVoteEntity> votes,
                                         String voterKey) {
        Map<Long, Integer> counts = countVotes(votes);
        Set<Long> selected = votes.stream().filter(vote -> vote.getVoterKey().equals(voterKey))
                .map(vote -> vote.getOption().getId()).collect(Collectors.toSet());
        List<OptionResponse> choices = options.stream().map(option -> new OptionResponse(option.getId(),
                option.getStartTimeUtc(), option.getEndTimeUtc(), option.getLocationHint(),
                counts.getOrDefault(option.getId(), 0), selected.contains(option.getId()))).toList();
        return new PollResponse(poll.getId(), poll.getGroup().getId(), poll.getTitle(), poll.getDescription(),
                poll.getStatus(), poll.getWinningOptionId(), poll.getClosesAt(), receivingAt(poll, Instant.now()), choices);
    }

    private static Map<Long, Integer> countVotes(List<PollVoteEntity> votes) {
        Map<Long, Integer> counts = new HashMap<>();
        for (PollVoteEntity vote : votes) counts.merge(vote.getOption().getId(), 1, Integer::sum);
        return counts;
    }

    static boolean receivingAt(PollEntity poll, Instant now) {
        return poll.getStatus() == Status.OPEN && (poll.getClosesAt() == null || now.isBefore(poll.getClosesAt()));
    }

    private static void requireOpen(PollEntity poll) {
        if (poll.getStatus() != Status.OPEN) throw new AppException(ErrorCode.POLL_CLOSED);
    }

    private static void requireReceiving(PollEntity poll) {
        if (!receivingAt(poll, Instant.now())) throw new AppException(ErrorCode.POLL_CLOSED);
    }

    private static PollInvite inviteResponse(Long pollId, GroupInviteEntity invite, String token) {
        return new PollInvite(invite.getId(), "/guest/polls/" + pollId + "/" + token, invite.getExpiresAt());
    }

    private static String memberKey(Long userId) {
        return "u:" + userId;
    }

    private static String optionalText(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static Instant timestamp(Instant value) {
        if (value.isBefore(MIN_TIME) || value.isAfter(MAX_TIME)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Mốc thời gian nằm ngoài khoảng hỗ trợ.");
        }
        return value.truncatedTo(ChronoUnit.MILLIS);
    }

    private static Instant future(Instant value) {
        Instant time = timestamp(value);
        if (!time.isAfter(Instant.now())) throw new AppException(ErrorCode.VALIDATION_ERROR, "Thời hạn phải ở tương lai.");
        return time;
    }

    private static AppException notFound() {
        return new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy phiên bình chọn.");
    }

    private static AppException invalidInvite() {
        return new AppException(ErrorCode.FORBIDDEN, "Liên kết không có quyền truy cập phiên bình chọn này.");
    }

    public record CreatePoll(@NotBlank @Size(max = 200) String title, @Size(max = 10000) String description,
                             @NotNull Instant closesAt, @NotNull @Size(min = 2, max = 50)
                             List<@NotNull @Valid OptionInput> options) {}

    public record OptionInput(@NotNull Instant startTimeUtc, @NotNull Instant endTimeUtc,
                              @Size(max = 255) String locationHint) {}

    public record Selection(@NotNull @Size(max = 50) List<@NotNull @Positive Long> optionIds) {}

    public record PollResponse(Long id, Long groupId, String title, String description, Status status,
                               Long winningOptionId, Instant closesAt, boolean votingOpen, List<OptionResponse> options) {}

    public record OptionResponse(Long id, Instant startTimeUtc, Instant endTimeUtc, String locationHint,
                                 int voteCount, boolean votedByMe) {}

    public record PollInvite(Long id, String inviteUrl, Instant expiresAt) {}

    public record GuestPoll(PollResponse poll, String guestName) {}

    public record GuestSession(String cookie, Duration lifetime, GuestPoll data) {}
}
