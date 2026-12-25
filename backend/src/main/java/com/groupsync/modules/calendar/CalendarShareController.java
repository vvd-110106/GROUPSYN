package com.groupsync.modules.calendar;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.calendar.CalendarShareService.CreateShareRequest;
import com.groupsync.modules.calendar.CalendarShareService.SharedCalendar;
import com.groupsync.modules.calendar.CalendarShareService.ShareResponse;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class CalendarShareController {

    private final CalendarShareService shares;
    private final Clock clock;

    public CalendarShareController(CalendarShareService shares, Clock clock) {
        this.shares = shares;
        this.clock = clock;
    }

    @GetMapping("/shares")
    public ResponseEntity<ApiResponse<List<ShareResponse>>> list(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(shares.list(principal.userId())));
    }

    @PostMapping("/shares")
    public ResponseEntity<ApiResponse<ShareResponse>> create(@AuthenticationPrincipal UserPrincipal principal,
                                                             @Valid @RequestBody CreateShareRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(shares.create(principal.userId(), request), "Đã tạo liên kết chia sẻ lịch."));
    }

    @DeleteMapping("/shares/{id}")
    public ResponseEntity<ApiResponse<Map<String, Long>>> revoke(@AuthenticationPrincipal UserPrincipal principal,
                                                                 @PathVariable Long id) {
        shares.revoke(principal.userId(), id);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("revokedId", id), "Đã thu hồi liên kết chia sẻ lịch."));
    }

    @GetMapping("/public/shares/{token}")
    public ResponseEntity<ApiResponse<SharedCalendar>> read(@PathVariable String token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(shares.read(token)));
    }

    @GetMapping("/public/shares/{token}/ics")
    public ResponseEntity<byte[]> download(@PathVariable String token) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(new MediaType("text", "calendar", UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename("groupsync-shared-calendar.ics").build().toString())
                .body(CalendarIcs.write(shares.read(token), clock.instant()).getBytes(UTF_8));
    }
}
