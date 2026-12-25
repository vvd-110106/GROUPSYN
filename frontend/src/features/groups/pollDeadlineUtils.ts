import {
  formatDatePartInTimeZone,
  formatTimePartInTimeZone,
  resolveDisplayTimeZone,
  zonedDateTimeToUtcIso,
} from '@/utils/format';

export interface DefaultDeadlineResult {
  value: string;
  warning: string;
}

const DATETIME_LOCAL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

export function toLocalDateTimeInput(value: string | number, tz = resolveDisplayTimeZone()): string {
  const iso = typeof value === 'number' ? new Date(value).toISOString() : value;
  const datePart = formatDatePartInTimeZone(iso, tz);
  const timePart = formatTimePartInTimeZone(iso, tz);
  return datePart && timePart ? `${datePart}T${timePart}` : '';
}

export function parseLocalDateTimeToIso(raw: string, tz = resolveDisplayTimeZone()): string | null {
  const match = DATETIME_LOCAL_RE.exec(raw.trim());
  if (!match) return null;
  return zonedDateTimeToUtcIso(match[1], match[2], tz).iso;
}

/**
 * Tính hạn nhận phiếu mặc định thỏa mãn nghiêm ngặt now < closesAt < earliestOptionStart
 * ở độ chính xác từng phút của input datetime-local. Nếu không tồn tại mốc phút hợp lệ,
 * trả về chuỗi rỗng cùng cảnh báo hướng dẫn người dùng chọn khung giờ xa hơn.
 */
export function computeDefaultPollDeadline(
  optionStartsMs: number[],
  nowMs = Date.now(),
  tz = resolveDisplayTimeZone(),
): DefaultDeadlineResult {
  const validStarts = optionStartsMs.filter((ms) => !Number.isNaN(ms));
  const minValidMinute = (Math.floor(nowMs / 60_000) + 1) * 60_000;

  if (validStarts.length === 0) {
    return {
      value: toLocalDateTimeInput(nowMs + 3 * 86_400_000, tz),
      warning: '',
    };
  }

  const earliest = Math.min(...validStarts);
  if (earliest <= nowMs) {
    return {
      value: '',
      warning: 'Khung giờ bắt đầu sớm nhất đã trôi qua hoặc trùng hiện tại. Vui lòng chọn khung giờ ở tương lai.',
    };
  }

  const maxValidMinute = (Math.ceil(earliest / 60_000) - 1) * 60_000;
  if (minValidMinute > maxValidMinute) {
    return {
      value: '',
      warning: 'Khung giờ bắt đầu sớm nhất quá sát hiện tại nên chưa có mốc hạn nhận phiếu hợp lệ theo phút. Vui lòng chọn khung giờ bắt đầu cách hiện tại ít nhất 2 phút.',
    };
  }

  const threeDaysLater = Math.floor((nowMs + 3 * 86_400_000) / 60_000) * 60_000;
  const oneHourBefore = Math.floor((earliest - 60 * 60_000) / 60_000) * 60_000;
  const preferred = Math.min(threeDaysLater, oneHourBefore);

  let targetMs: number;
  if (preferred >= minValidMinute && preferred <= maxValidMinute) {
    targetMs = preferred;
  } else {
    const midpoint = Math.floor(((nowMs + earliest) / 2) / 60_000) * 60_000;
    targetMs = Math.min(maxValidMinute, Math.max(minValidMinute, midpoint));
  }

  return {
    value: toLocalDateTimeInput(targetMs, tz),
    warning: '',
  };
}
