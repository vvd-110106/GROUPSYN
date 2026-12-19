package com.groupsync.common.health;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.repository.PasswordResetTokenRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.JwtTokenProvider;
import com.groupsync.security.Role;
import com.groupsync.security.UserPrincipal;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthEndpoint;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HealthControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @MockitoBean
    private UserRepository users;

    @MockitoBean
    private PasswordResetTokenRepository passwordResetTokens;

    @MockitoBean
    private AuditLogRepository auditLogs;

    @MockitoBean
    private HealthEndpoint health;

    @Test
    void unavailableDependencyReturns503WithoutInternalDetails() throws Exception {
        when(health.health()).thenReturn(Health.down().withDetail("internal", "private").build());
        mockMvc.perform(get("/api/v1/health"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.data.status").value("DOWN"))
                .andExpect(jsonPath("$..internal").doesNotExist());
    }

    @Test
    void publicHealthEndpointReturnsUpWithTraceId() throws Exception {
        when(health.health()).thenReturn(Health.up().build());
        mockMvc.perform(get("/api/v1/health"))
                .andExpect(status().isOk())
                .andExpect(header().exists("X-Trace-Id"))
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.status").value("UP"));
    }

    @Test
    void adminPingRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/admin/health/ping"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
    }

    @Test
    void adminPingRejectsRegularUserWith403() throws Exception {
        when(users.findById(1L)).thenReturn(Optional.of(activeAccount("user@groupsync.vn", Role.USER)));
        String userToken = jwtTokenProvider.generateAccessToken(
                new UserPrincipal(1L, "user@groupsync.vn", Role.USER, true)
        );
        mockMvc.perform(get("/api/v1/admin/health/ping")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("FORBIDDEN"));
    }

    @Test
    void adminPingAllowsAdminRole() throws Exception {
        when(users.findById(99L)).thenReturn(Optional.of(activeAccount("admin@groupsync.vn", Role.ADMIN)));
        String adminToken = jwtTokenProvider.generateAccessToken(
                new UserPrincipal(99L, "admin@groupsync.vn", Role.ADMIN, true)
        );
        mockMvc.perform(get("/api/v1/admin/health/ping")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.scope").value("ADMIN"));
    }

    @Test
    void openApiDocsAccessible() throws Exception {
        mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.info.title").value("GROUPSYNC API"));
    }

    private static UserEntity activeAccount(String email, Role role) {
        UserEntity user = new UserEntity();
        user.setEmail(email);
        user.setRole(role);
        user.setStatus(UserEntity.Status.ACTIVE);
        return user;
    }
}
