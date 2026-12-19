package com.groupsync.modules.group;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.group.GroupService.AvailabilityResponse;
import com.groupsync.modules.group.GroupService.GroupRequest;
import com.groupsync.modules.group.GroupService.GroupResponse;
import com.groupsync.modules.group.GroupService.InvitePreview;
import com.groupsync.modules.group.GroupService.InviteRequest;
import com.groupsync.modules.group.GroupService.InviteResponse;
import com.groupsync.modules.group.GroupService.JoinResponse;
import com.groupsync.modules.group.GroupService.MemberResponse;
import com.groupsync.modules.group.GroupService.SaveAvailabilityRequest;
import com.groupsync.modules.group.entity.GroupMemberEntity.GroupRole;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class GroupController {

    private final GroupService groups;

    public GroupController(GroupService groups) {
        this.groups = groups;
    }

    @GetMapping("/groups")
    public ApiResponse<List<GroupResponse>> list(@AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(required = false) String search, @RequestParam(required = false) GroupRole role) {
        return ApiResponse.ok(groups.list(principal.userId(), search, role));
    }

    @PostMapping("/groups")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<GroupResponse> create(@AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody GroupRequest request) {
        return ApiResponse.ok(groups.create(principal.userId(), request));
    }

    @GetMapping("/groups/{groupId}")
    public ApiResponse<GroupResponse> detail(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long groupId) {
        return ApiResponse.ok(groups.detail(principal.userId(), groupId));
    }

    @GetMapping("/groups/{groupId}/members")
    public ApiResponse<List<MemberResponse>> members(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId) {
        return ApiResponse.ok(groups.detail(principal.userId(), groupId).members());
    }

    @GetMapping("/groups/{groupId}/common-slots")
    public ApiResponse<AvailabilityResponse> commonSlots(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return ApiResponse.ok(groups.commonSlots(principal.userId(), groupId, date));
    }

    @PutMapping("/groups/{groupId}/availability")
    public ApiResponse<AvailabilityResponse> saveAvailability(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @Valid @RequestBody SaveAvailabilityRequest request) {
        return ApiResponse.ok(groups.saveAvailability(principal.userId(), groupId, request));
    }

    @PutMapping("/groups/{groupId}")
    public ApiResponse<GroupResponse> update(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @Valid @RequestBody GroupRequest request) {
        return ApiResponse.ok(groups.update(principal.userId(), groupId, request));
    }

    @DeleteMapping("/groups/{groupId}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long groupId) {
        groups.delete(principal.userId(), groupId);
        return ApiResponse.ok(null);
    }

    @PostMapping("/groups/{groupId}/leave")
    public ApiResponse<Void> leave(@AuthenticationPrincipal UserPrincipal principal, @PathVariable Long groupId) {
        groups.leave(principal.userId(), groupId);
        return ApiResponse.ok(null);
    }

    @DeleteMapping("/groups/{groupId}/members/{userId}")
    public ApiResponse<Void> removeMember(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @PathVariable Long userId) {
        groups.removeMember(principal.userId(), groupId, userId);
        return ApiResponse.ok(null);
    }

    @GetMapping("/groups/{groupId}/invites")
    public ApiResponse<List<InviteResponse>> listInvites(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId) {
        return ApiResponse.ok(groups.listInvites(principal.userId(), groupId));
    }

    @PostMapping("/groups/{groupId}/invites")
    public ResponseEntity<ApiResponse<InviteResponse>> createInvite(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @Valid @RequestBody InviteRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(groups.createInvite(principal.userId(), groupId, request)));
    }

    @DeleteMapping("/groups/{groupId}/invites/{inviteId}")
    public ApiResponse<Void> revokeInvite(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long groupId, @PathVariable Long inviteId) {
        groups.revokeInvite(principal.userId(), groupId, inviteId);
        return ApiResponse.ok(null);
    }

    @GetMapping("/public/invites/{token}")
    public ResponseEntity<ApiResponse<InvitePreview>> previewInvite(@PathVariable String token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(groups.previewInvite(token)));
    }

    @PostMapping("/public/invites/{token}/accept")
    public ApiResponse<JoinResponse> acceptInvite(@AuthenticationPrincipal UserPrincipal principal,
            @PathVariable String token) {
        return ApiResponse.ok(groups.acceptInvite(principal.userId(), token));
    }
}
