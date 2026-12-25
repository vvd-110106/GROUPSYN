import { addDays, format } from 'date-fns';
import type { RecurrenceDayCode, RecurrenceFrequency, RecurrenceRuleDto } from '@/types/calendar';
import {
  formatDatePartInTimeZone,
  localDateToUtcRange,
  resolveDisplayTimeZone,
  zonedDateTimeToUtcIso,
} from '@/utils/format';

export const RECURRENCE_MIN_OCCURRENCES = 2;
export const RECURRENCE_MAX_OCCURRENCES = 52;
export const RECURRENCE_MAX_SPAN_DAYS = 90;
export const RECURRENCE_MAX_COUNT_SPAN_DAYS = 366;
export const RECURRENCE_MAX_INTERVAL = 30;
export const MAX_EVENT_DURATION_HOURS = 720;
export const MAX_EVENT_DURATION_MS = MAX_EVENT_DURATION_HOURS * 60 * 60_000;

export type RecurrenceEndMode = 'COUNT' | 'UNTIL';

export const WEEKDAY_OPTIONS: ReadonlyArray<{
  code: RecurrenceDayCode;
  short: string;
  label: string;
  isoIndex: number;
}> = [
  { code: 'MON', short: 'T2', label: 'Thứ 2', isoIndex: 0 },
  { code: 'TUE', short: 'T3', label: 'Thứ 3', isoIndex: 1 },
  { code: 'WED', short: 'T4', label: 'Thứ 4', isoIndex: 2 },
  { code: 'THU', short: 'T5', label: 'Thứ 5', isoIndex: 3 },
  { code: 'FRI', short: 'T6', label: 'Thứ 6', isoIndex: 4 },
  { code: 'SAT', short: 'T7', label: 'Thứ 7', isoIndex: 5 },
  { code: 'SUN', short: 'CN', label: 'Chủ nhật', isoIndex: 6 },
];

const CODE_TO_SHORT: Record<RecurrenceDayCode, string> = {
  MON: 'T2',
  TUE: 'T3',
  WED: 'T4',
  THU: 'T5',
  FRI: 'T6',
  SAT: 'T7',
  SUN: 'CN',
};

const CODE_TO_ISO_OFFSET: Record<RecurrenceDayCode, number> = {
  MON: 0,
  TUE: 1,
  WED: 2,
  THU: 3,
  FRI: 4,
  SAT: 5,
  SUN: 6,
};

const JS_DAY_TO_CODE: RecurrenceDayCode[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function parseLocalDateParts(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

export function getDayCodeFromDateString(dateStr: string): RecurrenceDayCode {
  const d = parseLocalDateParts(dateStr);
  return d ? JS_DAY_TO_CODE[d.getDay()] : 'MON';
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const d = parseLocalDateParts(dateStr);
  if (!d) return dateStr;
  return format(addDays(d, days), 'yyyy-MM-dd');
}

export function sortWeekdayCodes(codes: RecurrenceDayCode[]): RecurrenceDayCode[] {
  const unique = new Set(codes);
  return WEEKDAY_OPTIONS.map((o) => o.code).filter((c) => unique.has(c));
}

export interface RecurrenceFormInput {
  startDate: string;
  frequency: RecurrenceFrequency;
  intervalValue: number;
  daysOfWeek: RecurrenceDayCode[];
  endMode: RecurrenceEndMode;
  maxOccurrences: number;
  untilDate: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  timeZone?: string;
}

export interface RecurrencePreviewSlot {
  date: string;
  startTimeUtc: string;
  endTimeUtc: string;
}

export interface RecurrencePreviewResult {
  error: string | null;
  dates: string[];
  slots?: RecurrencePreviewSlot[];
}

export function previewRecurrenceDates(input: RecurrenceFormInput): RecurrencePreviewResult {
  const start = parseLocalDateParts(input.startDate);
  if (!start) return { error: 'Ngày bắt đầu chưa hợp lệ.', dates: [] };

  if (!Number.isInteger(input.intervalValue) || input.intervalValue < 1 || input.intervalValue > RECURRENCE_MAX_INTERVAL) {
    return { error: `Khoảng cách lặp phải từ 1 đến ${RECURRENCE_MAX_INTERVAL}.`, dates: [] };
  }

  let sortedDays: RecurrenceDayCode[] = [];
  if (input.frequency === 'WEEKLY') {
    sortedDays = sortWeekdayCodes(input.daysOfWeek);
    if (sortedDays.length === 0) {
      return { error: 'Vui lòng chọn ít nhất một thứ trong tuần.', dates: [] };
    }
  }

  let until: Date | null = null;
  let countCap = RECURRENCE_MAX_OCCURRENCES;
  if (input.endMode === 'COUNT') {
    if (
      !Number.isInteger(input.maxOccurrences) ||
      input.maxOccurrences < RECURRENCE_MIN_OCCURRENCES ||
      input.maxOccurrences > RECURRENCE_MAX_OCCURRENCES
    ) {
      return {
        error: `Số lần lặp phải từ ${RECURRENCE_MIN_OCCURRENCES} đến ${RECURRENCE_MAX_OCCURRENCES} lần.`,
        dates: [],
      };
    }
    countCap = input.maxOccurrences;
  } else {
    until = parseLocalDateParts(input.untilDate);
    if (!until) {
      return { error: 'Vui lòng chọn ngày kết thúc lặp hợp lệ.', dates: [] };
    }
    if (until < start) {
      return { error: 'Ngày kết thúc lặp không được trước ngày bắt đầu sự kiện.', dates: [] };
    }
    const maxUntil = addDays(start, RECURRENCE_MAX_SPAN_DAYS);
    if (until > maxUntil) {
      return {
        error: `Khoảng thời gian lặp tối đa là ${RECURRENCE_MAX_SPAN_DAYS} ngày kể từ ngày bắt đầu.`,
        dates: [],
      };
    }
  }

  const dates: string[] = [];
  const maxCountDate = addDays(start, RECURRENCE_MAX_COUNT_SPAN_DAYS);
  if (input.frequency === 'DAILY') {
    for (let step = 0; ; step += 1) {
      const candidate = addDays(start, step * input.intervalValue);
      if (until && candidate > until) break;
      if (dates.length === countCap) {
        if (input.endMode === 'UNTIL') {
          return {
            error: `Chuỗi lịch lặp vượt quá giới hạn tối đa ${RECURRENCE_MAX_OCCURRENCES} sự kiện. Hãy rút ngắn ngày kết thúc hoặc tăng khoảng cách lặp.`,
            dates: [],
          };
        }
        break;
      }
      if (!until && candidate > maxCountDate) {
        return {
          error: `Chuỗi lịch lặp theo số lần không được kéo dài quá ${RECURRENCE_MAX_COUNT_SPAN_DAYS} ngày kể từ ngày bắt đầu.`,
          dates: [],
        };
      }
      dates.push(format(candidate, 'yyyy-MM-dd'));
    }
  } else {
    const startIsoOffset = (start.getDay() + 6) % 7;
    const firstMonday = addDays(start, -startIsoOffset);
    outer: for (let week = 0; ; week += 1) {
      const weekMonday = addDays(firstMonday, week * input.intervalValue * 7);
      if (until && weekMonday > until) break;
      for (const code of sortedDays) {
        const candidate = addDays(weekMonday, CODE_TO_ISO_OFFSET[code]);
        if (candidate < start) continue;
        if (until && candidate > until) break outer;
        if (dates.length === countCap) {
          if (input.endMode === 'UNTIL') {
            return {
              error: `Chuỗi lịch lặp vượt quá giới hạn tối đa ${RECURRENCE_MAX_OCCURRENCES} sự kiện. Hãy rút ngắn ngày kết thúc hoặc giảm số ngày lặp mỗi tuần.`,
              dates: [],
            };
          }
          break outer;
        }
        if (!until && candidate > maxCountDate) {
          return {
            error: `Chuỗi lịch lặp theo số lần không được kéo dài quá ${RECURRENCE_MAX_COUNT_SPAN_DAYS} ngày kể từ ngày bắt đầu.`,
            dates: [],
          };
        }
        dates.push(format(candidate, 'yyyy-MM-dd'));
      }
    }
  }

  if (dates.length === 0) {
    return { error: 'Không có ngày nào khớp quy tắc lặp trong khoảng thời gian đã chọn.', dates: [] };
  }
  if (dates.length < RECURRENCE_MIN_OCCURRENCES) {
    return {
      error: `Chuỗi lịch lặp mới phải sinh tối thiểu ${RECURRENCE_MIN_OCCURRENCES} buổi. Nếu chỉ cần 1 buổi, hãy tắt lặp lại.`,
      dates: [],
    };
  }

  // Nếu có đủ giờ bắt đầu/kết thúc & múi giờ sự kiện, tính thời điểm UTC từng buổi để kiểm tra tự chồng lấn (kể cả ngày DST 23 giờ).
  if (input.startTime && input.endTime) {
    const tz = resolveDisplayTimeZone(input.timeZone);
    const firstStartRes = zonedDateTimeToUtcIso(input.startDate, input.startTime, tz);
    const firstEndRes = zonedDateTimeToUtcIso(input.endDate || input.startDate, input.endTime, tz);
    if (firstStartRes.iso && firstEndRes.iso) {
      const durationMs = Date.parse(firstEndRes.iso) - Date.parse(firstStartRes.iso);
      if (durationMs <= 0) {
        return { error: 'Thời gian kết thúc phải sau thời gian bắt đầu.', dates: [] };
      }
      if (durationMs > MAX_EVENT_DURATION_MS) {
        return { error: `Thời lượng một sự kiện không được vượt quá 30 ngày (${MAX_EVENT_DURATION_HOURS} giờ).`, dates: [] };
      }
      const slots: RecurrencePreviewSlot[] = [];
      for (const d of dates) {
        const occStart = zonedDateTimeToUtcIso(d, input.startTime, tz);
        if (!occStart.iso) {
          return {
            error: `Giờ ${input.startTime} ngày ${formatShortDateVi(d)} không tồn tại trong múi giờ ${tz} do đổi giờ DST.`,
            dates: [],
          };
        }
        const occStartMs = Date.parse(occStart.iso);
        const occEndIso = new Date(occStartMs + durationMs).toISOString();
        slots.push({ date: d, startTimeUtc: occStart.iso, endTimeUtc: occEndIso });
      }
      for (let i = 1; i < slots.length; i += 1) {
        const prevEnd = Date.parse(slots[i - 1].endTimeUtc);
        const curStart = Date.parse(slots[i].startTimeUtc);
        if (curStart < prevEnd) {
          return {
            error: 'Thời lượng mỗi buổi không được dài hơn khoảng cách giữa hai lần lặp liên tiếp (chuỗi tự chồng lấn).',
            dates: [],
          };
        }
      }
      return { error: null, dates, slots };
    }
  }

  return { error: null, dates };
}

export function buildUntilDateUtc(untilDateStr: string, timeZone?: string): string | null {
  const d = parseLocalDateParts(untilDateStr);
  if (!d) return null;
  // Tính 23:59:59.999 theo đúng múi giờ của sự kiện (không lệ thuộc múi giờ trình duyệt).
  return localDateToUtcRange(untilDateStr, 'end', timeZone);
}

export function formatShortDateVi(dateStr: string): string {
  const d = parseLocalDateParts(dateStr);
  return d ? format(d, 'dd/MM/yyyy') : dateStr;
}

export function formatRecurrenceSummary(
  rule: RecurrenceRuleDto,
  seriesCount?: number | null,
  timeZone?: string,
): string {
  const interval = rule.intervalValue || 1;
  const freqPart =
    rule.frequency === 'DAILY'
      ? interval === 1
        ? 'Hằng ngày'
        : `Mỗi ${interval} ngày`
      : interval === 1
        ? 'Hằng tuần'
        : `Mỗi ${interval} tuần`;

  const daysPart =
    rule.frequency === 'WEEKLY' && rule.daysOfWeek && rule.daysOfWeek.length > 0
      ? ` (${sortWeekdayCodes(rule.daysOfWeek)
          .map((c) => CODE_TO_SHORT[c])
          .join(', ')})`
      : '';

  const tailParts: string[] = [];
  if (seriesCount && seriesCount > 0) {
    tailParts.push(`${seriesCount} buổi`);
  } else if (rule.maxOccurrences) {
    tailParts.push(`${rule.maxOccurrences} buổi`);
  }
  if (rule.untilDateUtc) {
    const datePart = formatDatePartInTimeZone(rule.untilDateUtc, timeZone);
    tailParts.push(`đến ${formatShortDateVi(datePart)}`);
  }
  return tailParts.length > 0
    ? `${freqPart}${daysPart} · ${tailParts.join(' · ')}`
    : `${freqPart}${daysPart}`;
}
