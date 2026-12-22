package com.groupsync.integration.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

@ExtendWith(OutputCaptureExtension.class)
class SmtpEmailSenderTest {

    @Test
    void blocksUnverifiedExternalSmtpHostEvenWhenSingleExternalFlagIsTrue() {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties sendgrid = new MailProperties();
        sendgrid.setHost("smtp.sendgrid.net");
        sendgrid.setPort(587);
        sendgrid.setUsername("apikey");
        sendgrid.setPassword("unused-paid-smtp-secret");
        sendgrid.getProperties().put("mail.smtp.auth", "true");
        sendgrid.getProperties().put("mail.smtp.starttls.enable", "true");
        sendgrid.getProperties().put("mail.smtp.starttls.required", "true");

        SmtpEmailSender sender = new SmtpEmailSender(mail, sendgrid, "no-reply@groupsync.test", true);

        assertThatThrownBy(() -> sender.sendPasswordResetEmail("recipient@example.test", "123456"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        verifyNoInteractions(mail);
    }

    @Test
    void blocksGmailDomainAloneWhenNoApprovedExternalHostIsConfigured() {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties smtp = gmail();
        SmtpEmailSender sender = new SmtpEmailSender(mail, smtp, smtp.getUsername(), true);

        assertThatThrownBy(() -> sender.sendPasswordResetEmail("recipient@example.test", "123456"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        verifyNoInteractions(mail);
    }

    @Test
    void rejectsWildcardApprovedHostAndStillBlocksApprovedHostWhenFlagIsFalse() {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties smtp = gmail();

        SmtpEmailSender wildcardSender = new SmtpEmailSender(mail, smtp, smtp.getUsername(), true, "*");
        assertThatThrownBy(() -> wildcardSender.sendPasswordResetEmail("recipient@example.test", "123456"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));

        SmtpEmailSender flagOffSender = new SmtpEmailSender(mail, smtp, smtp.getUsername(), false, "smtp.gmail.com");
        assertThatThrownBy(() -> flagOffSender.sendPasswordResetEmail("recipient@example.test", "123456"))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> assertThat(((AppException) ex).getErrorCode()).isEqualTo(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE));
        verifyNoInteractions(mail);
    }

    @Test
    void allowsLocalMailpitWithoutExternalApprovalAndNeverLogsCredentials(CapturedOutput output) {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties mailpit = new MailProperties();
        mailpit.setHost("mailpit");
        mailpit.setPort(1025);
        mailpit.setUsername("local-only-user");
        mailpit.setPassword("secret-never-logged-123");

        SmtpEmailSender sender = new SmtpEmailSender(mail, mailpit, "no-reply@groupsync.local", false, "");
        sender.sendPasswordResetEmail("user@example.test", "987654");

        verify(mail).send(org.mockito.ArgumentMatchers.any(SimpleMailMessage.class));
        assertThat(output.getAll()).doesNotContain("secret-never-logged-123", "local-only-user", "987654", "user@example.test");
    }

    @Test
    void usesConfiguredGmailSenderAndTheRegisteredRecipient(CapturedOutput output) {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties smtp = gmail();
        SmtpEmailSender sender = new SmtpEmailSender(mail, smtp, smtp.getUsername(), true, "smtp.gmail.com");

        sender.sendPasswordResetEmail("recipient@example.test", "012345");

        ArgumentCaptor<SimpleMailMessage> message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(message.capture());
        assertThat(message.getValue().getFrom()).isEqualTo(smtp.getUsername());
        assertThat(message.getValue().getTo()).containsExactly("recipient@example.test");
        assertThat(message.getValue().getSubject()).isEqualTo("Mã xác minh đặt lại mật khẩu GROUPSYNC");
        assertThat(message.getValue().getText()).contains("\n\n012345\n\n", "10 phút");
        assertThat(output.getAll()).doesNotContain("unused-test-value", "012345", "recipient@example.test");
    }

    @Test
    void rejectsGmailWhenStartTlsIsNotRequired() {
        MailProperties smtp = gmail();
        smtp.getProperties().put("mail.smtp.starttls.required", "false");
        assertThatThrownBy(() -> new SmtpEmailSender(mock(JavaMailSender.class), smtp, smtp.getUsername(), true, "smtp.gmail.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_SMTP_STARTTLS");
    }

    @Test
    void rejectsGmailWithDifferentFromOrMissingAppPassword() {
        MailProperties smtp = gmail();
        JavaMailSender mail = mock(JavaMailSender.class);
        assertThatThrownBy(() -> new SmtpEmailSender(mail, smtp, "other@gmail.com", true, "smtp.gmail.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_FROM");

        smtp.setPassword("");
        assertThatThrownBy(() -> new SmtpEmailSender(mail, smtp, smtp.getUsername(), true, "smtp.gmail.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_PASSWORD");
    }

    private MailProperties gmail() {
        MailProperties smtp = new MailProperties();
        smtp.setHost("smtp.gmail.com");
        smtp.setPort(587);
        smtp.setUsername("sender-example@gmail.com");
        smtp.setPassword("unused-test-value");
        smtp.getProperties().put("mail.smtp.auth", "true");
        smtp.getProperties().put("mail.smtp.starttls.enable", "true");
        smtp.getProperties().put("mail.smtp.starttls.required", "true");
        return smtp;
    }
}
