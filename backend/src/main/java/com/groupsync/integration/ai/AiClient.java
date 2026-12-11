package com.groupsync.integration.ai;

import java.util.Map;

public interface AiClient {
    String providerName();
    Map<String, Object> generateStructuredJson(String promptKey, Map<String, Object> inputs);
}
