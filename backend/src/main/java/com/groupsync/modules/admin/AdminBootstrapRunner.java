package com.groupsync.modules.admin;

import com.groupsync.modules.user.entity.UserEntity;
import com.groupsync.modules.user.repository.UserRepository;
import com.groupsync.security.Role;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class AdminBootstrapRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminBootstrapRunner.class);
    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int BCRYPT_MAX_BYTES = 72;
    private static final String DEFAULT_FULL_NAME = "Quản trị viên GROUPSYNC";

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final String adminEmail;
    private final String adminPassword;
    private final String adminFullName;

    public AdminBootstrapRunner(
            UserRepository users,
            PasswordEncoder passwordEncoder,
            @Value("${app.admin.email:}") String adminEmail,
            @Value("${app.admin.password:}") String adminPassword,
            @Value("${app.admin.full-name:Quản trị viên GROUPSYNC}") String adminFullName
    ) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
        this.adminFullName = adminFullName;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        boolean hasEmail = adminEmail != null && !adminEmail.isBlank();
        boolean hasPassword = adminPassword != null && !adminPassword.isBlank();
        if (!hasEmail && !hasPassword) {
            return;
        }
        if (!hasEmail || !hasPassword) {
            throw new IllegalStateException(
                    "Cần cấu hình đồng thời APP_ADMIN_EMAIL và APP_ADMIN_PASSWORD để khởi tạo tài khoản Admin.");
        }

        String normalizedEmail = adminEmail.strip().toLowerCase(Locale.ROOT);
        validateBootstrapInputs(normalizedEmail, adminPassword);

        Optional<UserEntity> existingByEmail = users.findByEmail(normalizedEmail);
        if (existingByEmail.isPresent()) {
            // Không bao giờ tự nâng quyền tài khoản USER sẵn có hoặc ghi đè mật khẩu Admin đã tồn tại.
            if (existingByEmail.get().getRole() != Role.ADMIN) {
                log.warn("Bỏ qua khởi tạo Admin vì email đã thuộc tài khoản không phải ADMIN.");
            } else {
                log.info("Tài khoản Admin đã tồn tại, bỏ qua bước khởi tạo.");
            }
            return;
        }

        if (users.existsByRole(Role.ADMIN)) {
            log.info("Hệ thống đã có tài khoản ADMIN, bỏ qua bước seed Admin mới.");
            return;
        }

        UserEntity admin = new UserEntity();
        admin.setEmail(normalizedEmail);
        admin.setPasswordHash(passwordEncoder.encode(adminPassword));
        admin.setFullName(adminFullName == null || adminFullName.isBlank() ? DEFAULT_FULL_NAME : adminFullName.strip());
        admin.setRole(Role.ADMIN);
        admin.setStatus(UserEntity.Status.ACTIVE);

        try {
            users.saveAndFlush(admin);
            log.info("Đã khởi tạo tài khoản Admin.");
        } catch (DataIntegrityViolationException ex) {
            log.info("Tài khoản Admin đã được khởi tạo đồng thời, bỏ qua.");
        }
    }

    private static void validateBootstrapInputs(String normalizedEmail, String password) {
        int atIndex = normalizedEmail.indexOf('@');
        if (normalizedEmail.length() > 255
                || normalizedEmail.contains(" ")
                || atIndex <= 0
                || atIndex >= normalizedEmail.length() - 1) {
            throw new IllegalStateException("APP_ADMIN_EMAIL không đúng định dạng email hợp lệ.");
        }
        if (password.length() < MIN_PASSWORD_LENGTH) {
            throw new IllegalStateException("APP_ADMIN_PASSWORD phải có tối thiểu 8 ký tự.");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES) {
            throw new IllegalStateException("APP_ADMIN_PASSWORD vượt quá giới hạn 72 byte UTF-8 của BCrypt.");
        }
    }
}
