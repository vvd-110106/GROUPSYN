import type { EventFormat, TravelPlanDto } from '@/types/travel';

export type EventCategory = 'WORK' | 'STUDY' | 'PERSONAL' | 'GROUP' | 'HEALTH' | 'OTHER';
export type EventStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
export type RecurrenceFrequency = 'DAILY' | 'WEEKLY';
export type RecurrenceScope = 'SINGLE' | 'SERIES';
export type RecurrenceDayCode = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export interface RecurrenceRuleDto {
  frequency: RecurrenceFrequency;
  intervalValue: number;
  daysOfWeek?: RecurrenceDayCode[] | null;
  maxOccurrences?: number | null;
  untilDateUtc?: string | null;
}

export interface CalendarEventDto {
  id: number;
  title: string;
  description?: string;
  format?: EventFormat;
  location?: string;
  category: EventCategory;
  startTimeUtc: string;
  endTimeUtc: string;
  timezone: string;
  allDay: boolean;
  status: EventStatus;
  reminderMinutes?: number | null;
  departureReminderMinutes?: number | null;
  travelPlan?: TravelPlanDto;
  groupId?: number;
  recurrenceRuleId?: number | null;
  recurrenceRule?: RecurrenceRuleDto | null;
  seriesCount?: number | null;
}

export interface TravelConflictDto {
  previousEventId: number;
  previousEventTitle: string;
  previousLocation: string;
  previousEndTimeUtc: string;
  availableGapMinutes: number;
  requiredTravelMinutes: number;
  shortageMinutes: number;
}

export interface ConflictCheckResponse {
  hasConflict: boolean;
  conflicts: CalendarEventDto[];
  travelConflicts?: TravelConflictDto[];
  suggestedSlots: Array<{ startTimeUtc: string; endTimeUtc: string }>;
  conflictingOccurrenceCount?: number;
}

export interface CalendarShareDto {
  id: number;
  shareUrl: string;
  permission: CalendarSharePermission;
  expiresAt?: string | null;
  createdAt: string;
}

export type CalendarSharePermission = 'FREE_BUSY' | 'READ_DETAILS';

export interface SharedCalendarDto {
  permission: CalendarSharePermission;
  timezone: string;
  events: Array<{
    uid: string;
    startTimeUtc: string;
    endTimeUtc: string;
    allDay: boolean;
    title?: string;
    description?: string;
    location?: string;
  }>;
}
