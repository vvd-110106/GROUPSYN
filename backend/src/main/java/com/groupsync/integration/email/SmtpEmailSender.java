package com.groupsync.integration.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

@Component
public class SmtpEmailSender implements EmailSender {

    private static final Logger log = LoggerFactory.getLogger(SmtpEmailSender.class);
    private static final String GMAIL_HOST = "smtp.gmail.com";

    private final JavaMailSender mailSender;
    private final String smtpHost;
    private final String senderAddress;

    public SmtpEmailSender(JavaMailSender mailSender, MailProperties smtp,
                           @Value("${app.password-reset.sender}") String senderAddress) {
        this.mailSender = mailSender;
        this.smtpHost = smtp.getHost();
        this.senderAddress = senderAddress;
        boolean auth = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.auth"));
        boolean startTls = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.starttls.enable"));
        boolean requireStartTls = Boolean.parseBoolean(smtp.getProperties().get("mail.smtp.starttls.required"));

        if (GMAIL_HOST.equalsIgnoreCase(smtpHost)) {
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
        }

        log.info("SMTP đang dùng {}:{} (xác thực={}, STARTTLS bắt buộc={})",
                smtpHost, smtp.getPort(), auth, startTls && requireStartTls);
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
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(senderAddress);
        message.setTo(recipientEmail);
        message.setSubject(subject);
        message.setText(body);
        mailSender.send(message);
        log.info("SMTP {} đã chấp nhận thư: {}", smtpHost, subject);
    }
}
