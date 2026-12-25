import { format, isSameDay } from 'date-fns';
import type { EventCategory, EventStatus } from '@/types/calendar';

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  WORK: 'Công việc',
  STUDY: 'Học tập',
  GROUP: 'Nhóm',
  PERSONAL: 'Cá nhân',
  HEALTH: 'Sức khỏe',
  OTHER: 'Khác',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  SCHEDULED: 'Đã lên lịch',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
};

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTime(isoUtc: string): string {
  return format(new Date(isoUtc), 'dd/MM/yyyy HH:mm');
}

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_HISTORY_RANGE_DAYS = 1827;

export function isValidIsoDateOnly(rawDate: string): boolean {
  const match = ISO_DATE_ONLY.exec(rawDate.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function validateHistoricalDateRange(
  from: string,
  to: string,
  timeZone?: string,
  now: Date = new Date(),
): string | null {
  const f = from.trim();
  const t = to.trim();
  const tz = resolveDisplayTimeZone(timeZone);
  const todayInTz = formatDatePartInTimeZone(now.toISOString(), tz);

  if (f) {
    if (!isValidIsoDateOnly(f)) {
      return 'Ngày bắt đầu không đúng định dạng hoặc không tồn tại.';
    }
    if (f < '1000-01-01') {
      return 'Ngày bắt đầu nằm ngoài phạm vi thời gian hợp lệ.';
    }
    if (f > todayInTz) {
      return 'Ngày bắt đầu tra cứu lịch sử không được ở tương lai.';
    }
  }
  if (t) {
    if (!isValidIsoDateOnly(t)) {
      return 'Ngày kết thúc không đúng định dạng hoặc không tồn tại.';
    }
    if (t < '1000-01-01') {
      return 'Ngày kết thúc nằm ngoài phạm vi thời gian hợp lệ.';
    }
    if (t > todayInTz) {
      return 'Ngày kết thúc tra cứu lịch sử không được ở tương lai.';
    }
  }
  if (f && t) {
    if (f > t) {
      return 'Ngày bắt đầu không được sau ngày kết thúc. Vui lòng chọn lại khoảng ngày hợp lệ.';
    }
    const inclusiveDays = (Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000 + 1;
    if (inclusiveDays > MAX_HISTORY_RANGE_DAYS) {
      return 'Khoảng thời gian tra cứu tối đa là 5 năm.';
    }
  }
  return null;
}

export function resolveDisplayTimeZone(preferred?: string): string {
  const candidates = [preferred, Intl.DateTimeFormat().resolvedOptions().timeZone, 'Asia/Ho_Chi_Minh'];
  for (const tz of candidates) {
    if (!tz) continue;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return tz;
    } catch {
      // Bỏ qua chuỗi múi giờ không hợp lệ để rơi về múi giờ thiết bị hoặc Việt Nam.
    }
  }
  return 'Asia/Ho_Chi_Minh';
}

export function formatDateTimeInTimeZone(isoUtc: string, timeZone?: string): string {
  const tz = resolveDisplayTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(isoUtc));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function getZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const num = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');
  const wallAsUtc = Date.UTC(
    num('year'),
    num('month') - 1,
    num('day'),
    num('hour'),
    num('minute'),
    num('second'),
  );
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

function zonedMidnightToUtcMs(year: number, month: number, day: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const offset1 = getZoneOffsetMs(guess, timeZone);
  const candidate = guess - offset1;
  const offset2 = getZoneOffsetMs(candidate, timeZone);
  return guess - offset2;
}

export function localDateToUtcRange(
  rawDate: string,
  bound: 'start' | 'end',
  timeZone?: string,
): string {
  const trimmed = rawDate.trim();
  const match = ISO_DATE_ONLY.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return trimmed;
  }

  const tz = resolveDisplayTimeZone(timeZone);
  if (bound === 'start') {
    return new Date(zonedMidnightToUtcMs(year, month, day, tz)).toISOString();
  }
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
  const nextMidnightMs = zonedMidnightToUtcMs(
    nextDay.getUTCFullYear(),
    nextDay.getUTCMonth() + 1,
    nextDay.getUTCDate(),
    tz,
  );
  return new Date(nextMidnightMs - 1).toISOString();
}

export function formatEventTimeRange(startUtc: string, endUtc: string): string {
  const start = new Date(startUtc);
  const end = new Date(endUtc);
  const endLabel = format(end, isSameDay(start, end) ? 'HH:mm' : 'dd/MM/yyyy HH:mm');
  return `${formatDateTime(startUtc)} – ${endLabel}`;
}

const TIME_HH_MM = /^(\d{2}):(\d{2})$/;

function getZonedDateTimeParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function formatDatePartInTimeZone(isoUtc: string, timeZone?: string): string {
  const tz = resolveDisplayTimeZone(timeZone);
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '';
  const p = getZonedDateTimeParts(d, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

export function formatTimePartInTimeZone(isoUtc: string, timeZone?: string): string {
  const tz = resolveDisplayTimeZone(timeZone);
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '';
  const p = getZonedDateTimeParts(d, tz);
  return `${p.hour}:${p.minute}`;
}

export interface ZonedConversionResult {
  iso: string | null;
  reason?: 'INVALID_DATE' | 'NON_EXISTENT_DST';
}

export function zonedDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone?: string,
): ZonedConversionResult {
  const dm = ISO_DATE_ONLY.exec(dateStr.trim());
  const tm = TIME_HH_MM.exec(timeStr.trim());
  if (!dm || !tm) return { iso: null, reason: 'INVALID_DATE' };
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  if (hour > 23 || minute > 59) return { iso: null, reason: 'INVALID_DATE' };

  const calCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calCheck.getUTCFullYear() !== year ||
    calCheck.getUTCMonth() !== month - 1 ||
    calCheck.getUTCDate() !== day
  ) {
    return { iso: null, reason: 'INVALID_DATE' };
  }

  const tz = resolveDisplayTimeZone(timeZone);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Thử mốc offset sớm hơn trước (khớp hành vi ZonedDateTime.of trong Java khi giờ bị lặp ở DST mùa thu).
  const offsetBefore = getZoneOffsetMs(wallAsUtc - 2 * 3_600_000, tz);
  const offsetAt = getZoneOffsetMs(wallAsUtc, tz);
  const candidate1 = wallAsUtc - offsetBefore;
  const candidate2 = wallAsUtc - getZoneOffsetMs(wallAsUtc - offsetAt, tz);

  const expectedDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const expectedTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  for (const ms of candidate1 <= candidate2 ? [candidate1, candidate2] : [candidate2, candidate1]) {
    const p = getZonedDateTimeParts(new Date(ms), tz);
    if (`${p.year}-${p.month}-${p.day}` === expectedDate && `${p.hour}:${p.minute}` === expectedTime) {
      return { iso: new Date(ms).toISOString() };
    }
  }
  // Giờ địa phương rơi vào khoảng trống DST tăng giờ mùa xuân (không tồn tại) -> báo lỗi thay vì tự dịch giờ.
  return { iso: null, reason: 'NON_EXISTENT_DST' };
}

export function getDefaultFutureEventSlot(
  anchorDate: Date,
  timeZone?: string,
  now: Date = new Date(),
): { startDate: string; endDate: string; startTime: string; endTime: string } {
  const tz = resolveDisplayTimeZone(timeZone);
  const todayInTz = formatDatePartInTimeZone(now.toISOString(), tz);
  const anchorInTz = format(anchorDate, 'yyyy-MM-dd');

  if (anchorInTz > todayInTz) {
    return { startDate: anchorInTz, endDate: '', startTime: '09:00', endTime: '10:30' };
  }

  // Làm tròn lên bội số 30 phút tiếp theo cách hiện tại tối thiểu 20 phút để nhắc nhở 15 phút mặc định luôn hợp lệ.
  const minFutureMs = now.getTime() + 20 * 60_000;
  const stepMs = 30 * 60_000;
  const startMs = Math.ceil(minFutureMs / stepMs) * stepMs;
  const endMs = startMs + 60 * 60_000;

  const startDate = formatDatePartInTimeZone(new Date(startMs).toISOString(), tz);
  const endDateActual = formatDatePartInTimeZone(new Date(endMs).toISOString(), tz);
  const startTime = formatTimePartInTimeZone(new Date(startMs).toISOString(), tz);
  const endTime = formatTimePartInTimeZone(new Date(endMs).toISOString(), tz);
  return {
    startDate,
    endDate: endDateActual === startDate ? '' : endDateActual,
    startTime,
    endTime,
  };
}
