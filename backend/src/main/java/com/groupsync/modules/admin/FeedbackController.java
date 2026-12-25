package com.groupsync.modules.admin;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.groupsync.common.response.ApiResponse;
import com.groupsync.common.response.ErrorResponse;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.admin.entity.PilotFeedbackEntity;
import com.groupsync.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.IOException;
import java.util.List;
import java.util.Locale;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Feedbacks", description = "Gửi phản hồi pilot từ người dùng đã đăng nhập")
public class FeedbackController {

    private final AdminMonitoringService adminMonitoringService;

    public FeedbackController(AdminMonitoringService adminMonitoringService) {
        this.adminMonitoringService = adminMonitoringService;
    }

    // Hỗ trợ đường dẫn chuẩn /feedbacks và giữ đường dẫn tương thích ngược /feedback theo tài liệu hợp đồng API.
    @PostMapping({"/feedbacks", "/feedback"})
    @Operation(summary = "Gửi phản hồi pilot từ người dùng đã đăng nhập")
    public ResponseEntity<ApiResponse<AdminMonitoringService.PilotFeedbackItem>> submitFeedback(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody CreateFeedbackRequest request
    ) {
        PilotFeedbackEntity.Category category = parseCategory(request != null ? request.category() : null);
        AdminMonitoringService.PilotFeedbackItem created = adminMonitoringService.createFeedback(
                principal.userId(),
                category,
                request != null ? request.rating() : null,
                request != null ? request.message() : null,
                request != null ? request.pagePath() : null
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(created, "Đã gửi phản hồi thành công"));
    }

    private static PilotFeedbackEntity.Category parseCategory(String raw) {
        if (raw == null || raw.isBlank()) {
            return PilotFeedbackEntity.Category.OTHER;
        }
        try {
            return PilotFeedbackEntity.Category.valueOf(raw.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new AppException(
                    ErrorCode.VALIDATION_ERROR,
                    "Danh mục phản hồi không hợp lệ",
                    List.of(new ErrorResponse.FieldErrorItem("category", "Danh mục phản hồi không hợp lệ"))
            );
        }
    }

    // Từ chối ép kiểu ngầm số/boolean/object/array thành chuỗi cho các trường văn bản của phản hồi và quản trị.
    static final class StrictStringDeserializer extends JsonDeserializer<String> {
        @Override
        public String deserialize(JsonParser parser, DeserializationContext ctxt) throws IOException {
            if (parser.currentToken() == JsonToken.VALUE_NULL) {
                return null;
            }
            if (parser.currentToken() != JsonToken.VALUE_STRING) {
                String field = parser.currentName() != null ? parser.currentName() : "value";
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Kiểu dữ liệu không hợp lệ",
                        List.of(new ErrorResponse.FieldErrorItem(field, "Giá trị phải là chuỗi văn bản"))
                );
            }
            return parser.getText();
        }
    }

    // Từ chối số thập phân hoặc chuỗi ép kiểu cho rating thay vì để Jackson âm thầm cắt phần thập phân.
    static final class StrictIntegerDeserializer extends JsonDeserializer<Integer> {
        @Override
        public Integer deserialize(JsonParser parser, DeserializationContext ctxt) throws IOException {
            if (parser.currentToken() == JsonToken.VALUE_NULL) {
                return null;
            }
            if (parser.currentToken() != JsonToken.VALUE_NUMBER_INT) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Đánh giá sao phải là số nguyên từ 1 đến 5",
                        List.of(new ErrorResponse.FieldErrorItem("rating", "Đánh giá sao phải là số nguyên từ 1 đến 5"))
                );
            }
            long value = parser.getLongValue();
            if (value < Integer.MIN_VALUE || value > Integer.MAX_VALUE) {
                throw new AppException(
                        ErrorCode.VALIDATION_ERROR,
                        "Đánh giá sao phải nằm trong khoảng từ 1 đến 5",
                        List.of(new ErrorResponse.FieldErrorItem("rating", "Đánh giá sao phải nằm trong khoảng từ 1 đến 5"))
                );
            }
            return (int) value;
        }
    }

    record CreateFeedbackRequest(
            @JsonDeserialize(using = StrictStringDeserializer.class) String category,
            @JsonDeserialize(using = StrictIntegerDeserializer.class) Integer rating,
            @JsonDeserialize(using = StrictStringDeserializer.class) String message,
            @JsonDeserialize(using = StrictStringDeserializer.class) String pagePath
    ) {}
}
