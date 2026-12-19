package com.groupsync.modules.recommendation;

import com.groupsync.common.response.ApiResponse;
import com.groupsync.modules.recommendation.RecommendationService.Search;
import com.groupsync.modules.recommendation.RecommendationService.Suggestion;
import com.groupsync.security.UserPrincipal;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class RecommendationController {
    private final RecommendationService recommendations;

    public RecommendationController(RecommendationService recommendations) {
        this.recommendations = recommendations;
    }

    @PostMapping("/api/v1/recommendations/search")
    public ApiResponse<List<Suggestion>> search(@AuthenticationPrincipal UserPrincipal principal,
                                                @Valid @RequestBody Search request) {
        var result = recommendations.search(principal.userId(), request);
        return result.notice() == null ? ApiResponse.ok(result.places()) : ApiResponse.ok(result.places(), result.notice());
    }
}
