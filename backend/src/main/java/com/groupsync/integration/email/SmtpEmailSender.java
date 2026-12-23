package com.groupsync.integration.email;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

@Component
public class SmtpEmailSender implements EmailSender {

    private static final Logger log = LoggerFactory.getLogger(SmtpEmailSender.class);
    private static final String GMAIL_HOST = "smtp.gmail.com";
    private static final Set<String> LOCAL_HOSTS = Set.of("localhost", "127.0.0.1", "::1", "mailpit");

    private final JavaMailSender mailSender;
    private final String smtpHost;
    private final String senderAddress;
    private final boolean externalBlocked;

    public SmtpEmailSender(JavaMailSender mailSender, MailProperties smtp, String senderAddress) {
        this(mailSender, smtp, senderAddress, false, "");
    }

    public SmtpEmailSender(JavaMailSender mailSender, MailProperties smtp, String senderAddress,
                           boolean allowExternalSmtp) {
        this(mailSender, smtp, senderAddress, allowExternalSmtp, "");
    }

    @Autowired
    public SmtpEmailSender(JavaMailSender mailSender, MailProperties smtp,
                           @Value("${app.password-reset.sender}") String senderAddress,
                           @Value("${app.mail.allow-external-smtp:false}") boolean allowExternalSmtp,
                           @Value("${app.mail.approved-external-hosts:}") String approvedExternalHosts) {
        this.mailSender = mailSender;
        this.smtpHost = smtp.getHost() == null ? "" : smtp.getHost().strip();
        this.senderAddress = senderAddress;
        boolean localHost = isLocalHost(this.smtpHost);
        boolean hostApproved = !localHost && parseApprovedHosts(approvedExternalHosts)
                .contains(this.smtpHost.toLowerCase(Locale.ROOT));
        // Chặn gửi SMTP ngoài trừ khi đồng thời bật cờ cho phép và khai báo tường minh máy chủ đã xác minh 0 VNĐ.
        this.externalBlocked = !localHost && (!allowExternalSmtp || !hostApproved);
        boolean auth = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.auth"));
        boolean startTls = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.starttls.enable"));
        boolean requireStartTls = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.starttls.required"));

        if (externalBlocked) {
            log.warn("SMTP bên ngoài ({}:{}) đang tạm khóa theo cấu hình bảo vệ ngân sách 0 VNĐ (allowExternal={}, hostApproved={}).",
                    this.smtpHost, smtp.getPort(), allowExternalSmtp, hostApproved);
            return;
        }

        if (GMAIL_HOST.equalsIgnoreCase(this.smtpHost)) {
            if (!Integer.valueOf(587).equals(smtp.getPort()) || !auth || !startTls || !requireStartTls) {
                throw new IllegalStateException("Gmail SMTP yêu cầu MAIL_PORT=587, MAIL_SMTP_AUTH=true và MAIL_SMTP_STARTTLS=true.");
            }
            String username = smtp.getUsername();
            if (username == null || !username.matches("(?i)[^\\s@]+@gmail\\.com")
                    || !username.equalsIgnoreCase(senderAddress)) {
                throw new IllegalStateException("MAIL_USERNAME và MAIL_FROM phải cùng là một địa chỉ Gmail cá nhân.");
            }
            if (smtp.getPassword() == null || smtp.getPassword().isBlank()) {
                throw new IllegalStateException("Hãy cấu hình MAIL_PASSWORD bằng Mật khẩu ứng dụng của Gmail.");
            }
        } else if (!localHost && (!auth || !startTls || !requireStartTls
                || smtp.getUsername() == null || smtp.getUsername().isBlank()
                || smtp.getPassword() == null || smtp.getPassword().isBlank())) {
            throw new IllegalStateException("SMTP bên ngoài yêu cầu xác thực, STARTTLS bắt buộc và thông tin đăng nhập hợp lệ.");
        }

        log.info("SMTP đang dùng {}:{} (xác thực={}, STARTTLS bắt buộc={})",
                this.smtpHost, smtp.getPort(), auth, startTls && requireStartTls);
    }

    private static Set<String> parseApprovedHosts(String rawHosts) {
        if (rawHosts == null || rawHosts.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(rawHosts.split(","))
                .map(value -> value.strip().toLowerCase(Locale.ROOT))
                .filter(host -> !host.isEmpty() && host.matches("[a-z0-9.-]+") && !host.startsWith(".") && !host.endsWith("."))
                .collect(Collectors.toUnmodifiableSet());
    }

    @Override
    public void sendPasswordResetEmail(String recipientEmail, String code) {
        send(recipientEmail, "Mã xác minh đặt lại mật khẩu GROUPSYNC",
                "Mã xác minh đặt lại mật khẩu GROUPSYNC:\n\n" + code + "\n\nMã có hiệu lực trong 10 phút."
                        + "\n\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.");
    }

    @Override
    public void sendPasswordChangedEmail(String recipientEmail) {
        send(recipientEmail, "Mật khẩu GROUPSYNC đã được đổi",
                "Mật khẩu của tài khoản GROUPSYNC đã được đổi. Nếu bạn không thực hiện thay đổi này, "
                        + "hãy đặt lại mật khẩu ngay từ trang đăng nhập GROUPSYNC.");
    }

    private void send(String recipientEmail, String subject, String body) {
        if (externalBlocked) {
            throw new AppException(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
                    "Dịch vụ gửi email bên ngoài đang tạm khóa theo cấu hình bảo vệ chi phí.");
        }
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(senderAddress);
        message.setTo(recipientEmail);
        message.setSubject(subject);
        message.setText(body);
        mailSender.send(message);
        log.info("SMTP {} đã chấp nhận thư: {}", smtpHost, subject);
    }

    public boolean isLocalHost() {
        return isLocalHost(this.smtpHost);
    }

    public boolean isExternalBlocked() {
        return externalBlocked;
    }

    private static boolean isLocalHost(String host) {
        return host != null && LOCAL_HOSTS.contains(host.strip().toLowerCase(Locale.ROOT));
    }
}
