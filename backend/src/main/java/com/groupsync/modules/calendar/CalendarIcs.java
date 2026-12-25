package com.groupsync.modules.calendar;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.groupsync.modules.calendar.CalendarShareService.SharedCalendar;
import com.groupsync.modules.calendar.CalendarShareService.SharedEvent;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

final class CalendarIcs {

    private static final DateTimeFormatter UTC = DateTimeFormatter.ofPattern("uuuuMMdd'T'HHmmss'Z'", Locale.ROOT)
            .withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter DATE = DateTimeFormatter.BASIC_ISO_DATE;

    private static final ZoneId DEFAULT_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private CalendarIcs() {}

    static String write(SharedCalendar calendar) {
        return write(calendar, Instant.now());
    }

    static String write(SharedCalendar calendar, Instant generatedAt) {
        StringBuilder output = new StringBuilder("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"
                + "PRODID:-//GROUPSYNC//Shared Calendar//VI\r\n");
        String stamp = UTC.format(generatedAt != null ? generatedAt : Instant.now());
        ZoneId zone = resolveZone(calendar.timezone());
        for (SharedEvent event : calendar.events()) {
            output.append("BEGIN:VEVENT\r\n");
            output.append("UID:").append(event.uid()).append("@groupsync.vn\r\n");
            output.append("DTSTAMP:").append(stamp).append("\r\n");
            appendTimes(output, event, zone);
            appendText(output, "SUMMARY", event.title() == null ? "Bận" : event.title());
            if (event.description() != null) appendText(output, "DESCRIPTION", event.description());
            if (event.location() != null) appendText(output, "LOCATION", event.location());
            output.append("END:VEVENT\r\n");
        }
        return output.append("END:VCALENDAR\r\n").toString();
    }

    private static ZoneId resolveZone(String rawZone) {
        if (rawZone == null || rawZone.isBlank()) {
            return DEFAULT_ZONE;
        }
        try {
            return ZoneId.of(rawZone.strip());
        } catch (RuntimeException ignored) {
            return DEFAULT_ZONE;
        }
    }

    private static void appendTimes(StringBuilder output, SharedEvent event, ZoneId zone) {
        if (event.allDay()) {
            LocalDate start = event.startTimeUtc().atZone(zone).toLocalDate();
            LocalDate end = event.endTimeUtc().minusNanos(1).atZone(zone).toLocalDate().plusDays(1);
            output.append("DTSTART;VALUE=DATE:").append(DATE.format(start)).append("\r\n");
            output.append("DTEND;VALUE=DATE:").append(DATE.format(end)).append("\r\n");
            return;
        }
        output.append("DTSTART:").append(UTC.format(event.startTimeUtc())).append("\r\n");
        output.append("DTEND:").append(UTC.format(event.endTimeUtc())).append("\r\n");
    }

    private static void appendText(StringBuilder output, String property, String value) {
        String line = property + ":" + value.replace("\\", "\\\\").replace("\r\n", "\n")
                .replace('\r', '\n').replace("\n", "\\n").replace(";", "\\;").replace(",", "\\,");
        int bytes = 0;
        // iCalendar giới hạn dòng theo byte UTF-8, nên giữ nguyên ký tự tiếng Việt khi gấp dòng.
        for (int offset = 0; offset < line.length();) {
            int next = offset + Character.charCount(line.codePointAt(offset));
            String character = line.substring(offset, next);
            int width = character.getBytes(UTF_8).length;
            if (bytes + width > 75) {
                output.append("\r\n ");
                bytes = 1;
            }
            output.append(character);
            bytes += width;
            offset = next;
        }
        output.append("\r\n");
    }
}
