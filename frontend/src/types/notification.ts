export type NotificationType =
  | 'EVENT_REMINDER'
  | 'DEPARTURE_REMINDER'
  | 'TRAVEL_INSUFFICIENT'
  | 'SCHEDULE_CONFLICT'
  | 'GROUP_INVITE'
  | 'POLL_FINALIZED'
  | 'PLAN_CHANGED'
  | 'CHECKLIST_ASSIGNED'
  | 'SYSTEM';

export interface NotificationDto {
  id: number;
  type: NotificationType;
  title: string;
  body: string;
  read: boolean;
  relatedPath?: string;
  referenceType?: string;
  referenceId?: number;
  createdAt: string;
}

export interface NotificationPageDto {
  items: NotificationDto[];
  unreadCount: number;
  totalItems: number;
  hasNext: boolean;
}

export interface NotificationPreferencesDto {
  inAppEnabled: boolean;
  webPushEnabled: boolean;
  personalReminder: boolean;
  groupReminder: boolean;
  departureReminder: boolean;
  conflictAlert: boolean;
  checklistReminder: boolean;
  defaultReminderMinutes: number;
  defaultPrepReminderMinutes: number;
}

export interface AnalyticsSummaryDto {
  period: 'WEEK' | 'MONTH' | 'QUARTER';
  totalHours: number;
  completedRate: number;
  groupHours: number;
  busiestDay: string;
  byCategory: Array<{ category: string; label: string; hours: number; color: string }>;
  byDay: Array<{ day: string; personal: number; group: number }>;
}
