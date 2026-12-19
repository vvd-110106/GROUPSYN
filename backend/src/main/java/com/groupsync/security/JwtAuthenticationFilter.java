package com.groupsync.security;

import com.groupsync.modules.admin.AdminUserService;
import com.groupsync.modules.admin.repository.AuditLogRepository;
import com.groupsync.modules.auth.repository.PasswordResetTokenRepository;
import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtTokenProvider jwtTokenProvider;
    private final UserRepository users;
    private final PasswordResetTokenRepository passwordResetTokens;
    private final AuditLogRepository auditLogs;

    public JwtAuthenticationFilter(
            JwtTokenProvider jwtTokenProvider,
            UserRepository users,
            PasswordResetTokenRepository passwordResetTokens,
            AuditLogRepository auditLogs
    ) {
        this.jwtTokenProvider = jwtTokenProvider;
        this.users = users;
        this.passwordResetTokens = passwordResetTokens;
        this.auditLogs = auditLogs;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authHeader != null && authHeader.startsWith(BEARER_PREFIX)) {
            String token = authHeader.substring(BEARER_PREFIX.length()).trim();
            if (jwtTokenProvider.validateToken(token)) {
                UserPrincipal principal = jwtTokenProvider.extractPrincipal(token);
                Instant issuedAt = jwtTokenProvider.issuedAt(token);
                if (isSessionStillValid(principal, issuedAt)) {
                    UsernamePasswordAuthenticationToken authentication = new UsernamePasswordAuthenticationToken(
                            principal,
                            null,
                            principal.getAuthorities()
                    );
                    authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                    SecurityContextHolder.getContext().setAuthentication(authentication);
                }
            }
        }
        filterChain.doFilter(request, response);
    }

    private boolean isSessionStillValid(UserPrincipal principal, Instant issuedAt) {
        UserEntity user = users.findById(principal.userId()).orElse(null);
        // Từ chối ngay mọi Access JWT nếu tài khoản đã bị khóa, đổi vai trò hoặc bị thu hồi phiên sau lúc cấp token.
        if (user == null || user.getStatus() != UserEntity.Status.ACTIVE || user.getRole() != principal.role()) {
            return false;
        }
        if (passwordResetTokens.existsByUserIdAndUsedAtGreaterThanEqual(user.getId(), issuedAt)) {
            return false;
        }
        return !auditLogs.existsByTargetTypeAndTargetIdAndActionInAndCreatedAtGreaterThanEqual(
                AdminUserService.TARGET_USER,
                user.getId(),
                AdminUserService.SESSION_REVOCATION_ACTIONS,
                issuedAt
        );
    }
}
