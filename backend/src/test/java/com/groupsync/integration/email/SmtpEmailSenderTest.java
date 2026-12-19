package com.groupsync.integration.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.autoconfigure.mail.MailProperties;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

class SmtpEmailSenderTest {

    @Test
    void usesConfiguredGmailSenderAndTheRegisteredRecipient() {
        JavaMailSender mail = mock(JavaMailSender.class);
        MailProperties smtp = gmail();
        SmtpEmailSender sender = new SmtpEmailSender(mail, smtp, smtp.getUsername());

        sender.sendPasswordResetEmail("recipient@example.test", "012345");

        ArgumentCaptor<SimpleMailMessage> message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(message.capture());
        assertThat(message.getValue().getFrom()).isEqualTo(smtp.getUsername());
        assertThat(message.getValue().getTo()).containsExactly("recipient@example.test");
        assertThat(message.getValue().getSubject()).isEqualTo("Mã xác minh đặt lại mật khẩu GROUPSYNC");
        assertThat(message.getValue().getText()).contains("\n\n012345\n\n", "10 phút");
    }

    @Test
    void rejectsGmailWhenStartTlsIsNotRequired() {
        MailProperties smtp = gmail();
        smtp.getProperties().put("mail.smtp.starttls.required", "false");
        assertThatThrownBy(() -> new SmtpEmailSender(mock(JavaMailSender.class), smtp, smtp.getUsername()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_SMTP_STARTTLS");
    }

    @Test
    void rejectsGmailWithDifferentFromOrMissingAppPassword() {
        MailProperties smtp = gmail();
        JavaMailSender mail = mock(JavaMailSender.class);
        assertThatThrownBy(() -> new SmtpEmailSender(mail, smtp, "other@gmail.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAIL_FROM");

        smtp.setPassword("");
        assertThatThrownBy(() -> new SmtpEmailSender(mail, smtp, smtp.getUsername()))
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
