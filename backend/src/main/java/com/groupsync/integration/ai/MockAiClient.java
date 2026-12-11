package com.groupsync.integration.ai;

import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class MockAiClient implements AiClient {

    @Override
    public String providerName() {
        return "MOCK";
    }

    @Override
    public Map<String, Object> generateStructuredJson(String promptKey, Map<String, Object> inputs) {
        return Map.of(
                "provider", providerName(),
                "promptKey", promptKey,
                "status", "MOCK_READY"
        );
    }
}
