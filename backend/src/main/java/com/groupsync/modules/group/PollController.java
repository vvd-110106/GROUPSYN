package com.groupsync.modules.group;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.group.PollService.CreatePoll;
import com.groupsync.modules.group.PollService.GuestPoll;
import com.groupsync.modules.group.PollService.GuestSession;
import com.groupsync.modules.group.PollService.PollInvite;
import com.groupsync.modules.group.PollService.PollResponse;
import com.groupsync.modules.group.PollService.Selection;
import com.groupsync.security.UserPrincipal;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.WebUtils;

@RestController
@RequestMapping("/api/v1")
public class PollController {

    private static final String INVITE_HEADER = "X-Guest-Token";
    private final PollService polls;

    public PollController(PollService polls) {
        this.polls = polls;
    }

    @GetMapping("/groups/{groupId}/polls")
    public ApiResponse<List<PollResponse>> list(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long groupId) {
        return ApiResponse.ok(polls.list(principal.userId(), groupId));
    }

    @PostMapping("/groups/{groupId}/polls")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<PollResponse> create(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long groupId,
                                             @Valid @RequestBody CreatePoll request) {
        return ApiResponse.ok(polls.create(principal.userId(), groupId, request));
    }

    @PutMapping("/polls/{pollId}/votes")
    public ApiResponse<PollResponse> vote(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long pollId,
            @RequestHeader(name = INVITE_HEADER, required = false) String invite, HttpServletRequest servlet,
            @Valid @RequestBody Selection request) {
        Long userId = principal == null ? null : principal.userId();
        return ApiResponse.ok(polls.vote(pollId, userId, invite, guestCookie(servlet, pollId), request));
    }

    @PostMapping("/polls/{pollId}/finalize")
    public ApiResponse<PollResponse> finalizePoll(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long pollId,
                                                  @Valid @RequestBody Winner request) {
        return ApiResponse.ok(polls.finalizePoll(principal.userId(), pollId, request.winningOptionId()));
    }

    @PostMapping("/polls/{pollId}/cancel")
    public ApiResponse<PollResponse> cancel(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long pollId) {
        return ApiResponse.ok(polls.cancel(principal.userId(), pollId));
    }

    @GetMapping("/polls/{pollId}/invites")
    public ResponseEntity<ApiResponse<List<PollInvite>>> listInvites(@AuthenticationPrincipal UserPrincipal principal,
                                                                     @PathVariable Long pollId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(polls.listInvites(principal.userId(), pollId)));
    }

    @PostMapping("/polls/{pollId}/invites")
    public ResponseEntity<ApiResponse<PollInvite>> createInvite(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long pollId, @Valid @RequestBody Invite request) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(polls.createInvite(principal.userId(), pollId, request.expiresAt())));
    }

    @GetMapping("/public/polls/{pollId}")
    public ResponseEntity<ApiResponse<GuestPoll>> guestPoll(@PathVariable Long pollId,
            @RequestHeader(name = INVITE_HEADER, required = false) String invite, HttpServletRequest servlet) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(polls.guestPoll(pollId, invite, guestCookie(servlet, pollId))));
    }

    @PostMapping("/public/polls/{pollId}/session")
    public ResponseEntity<ApiResponse<GuestPoll>> guestSession(@PathVariable Long pollId,
            @RequestHeader(name = INVITE_HEADER, required = false) String invite,
            @Valid @RequestBody GuestName request, HttpServletRequest servlet) {
        GuestSession session = polls.guestSession(pollId, invite, guestCookie(servlet, pollId), request.displayName());
        ResponseCookie cookie = ResponseCookie.from(cookieName(pollId), session.cookie()).httpOnly(true).secure(true)
                .sameSite("Lax").path("/api/v1").maxAge(session.lifetime()).build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.ok(session.data()));
    }

    private static String guestCookie(HttpServletRequest request, Long pollId) {
        Cookie cookie = WebUtils.getCookie(request, cookieName(pollId));
        return cookie == null ? null : cookie.getValue();
    }

    private static String cookieName(Long pollId) {
        return "poll_guest_" + pollId;
    }

    record Winner(@NotNull @Positive Long winningOptionId) {}

    record Invite(@NotNull Instant expiresAt) {}

    record GuestName(@NotBlank @Size(max = 100) String displayName) {}
}
