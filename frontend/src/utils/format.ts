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
