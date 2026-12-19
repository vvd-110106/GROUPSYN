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

export function formatEventTimeRange(startUtc: string, endUtc: string): string {
  const start = new Date(startUtc);
  const end = new Date(endUtc);
  const endLabel = format(end, isSameDay(start, end) ? 'HH:mm' : 'dd/MM/yyyy HH:mm');
  return `${formatDateTime(startUtc)} – ${endLabel}`;
}
