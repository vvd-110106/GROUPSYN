import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type {
  CalendarEventDto,
  CalendarShareDto,
  CalendarSharePermission,
  ConflictCheckResponse,
  RecurrenceRuleDto,
  RecurrenceScope,
  SharedCalendarDto,
} from '@/types/calendar';

export const eventsApi = {
  async get(id: number, signal: AbortSignal): Promise<CalendarEventDto> {
    const res = await apiClient.get<ApiResponse<CalendarEventDto>>(`/events/${id}`, { signal });
    return res.data.data;
  },
  async list(params?: { from?: string; to?: string }): Promise<CalendarEventDto[]> {
    const res = await apiClient.get<ApiResponse<CalendarEventDto[]>>('/events', { params });
    return res.data.data;
  },
  async create(
    payload: Omit<CalendarEventDto, 'id'>,
    options?: { idempotencyKey?: string },
  ): Promise<CalendarEventDto> {
    const res = await apiClient.post<ApiResponse<CalendarEventDto>>('/events', payload, {
      headers: options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : undefined,
    });
    return res.data.data;
  },
  async update(
    id: number,
    payload: Partial<CalendarEventDto>,
    scope: RecurrenceScope = 'SINGLE',
    options?: { confirmRegenerate?: boolean },
  ): Promise<CalendarEventDto> {
    const params: Record<string, string | boolean> = {};
    if (scope === 'SERIES') params.scope = scope;
    if (options?.confirmRegenerate) params.confirmRegenerate = true;
    const res = await apiClient.put<ApiResponse<CalendarEventDto>>(`/events/${id}`, payload, {
      params: Object.keys(params).length > 0 ? params : undefined,
    });
    return res.data.data;
  },
  async remove(
    id: number,
    scope: RecurrenceScope = 'SINGLE',
  ): Promise<{ deletedId: number; deletedCount?: number }> {
    const res = await apiClient.delete<ApiResponse<{ deletedId: number; deletedCount?: number }>>(
      `/events/${id}`,
      { params: scope === 'SERIES' ? { scope } : undefined },
    );
    return res.data.data ?? { deletedId: id };
  },
  async checkConflicts(
    startTimeUtc: string,
    endTimeUtc: string,
    options?: {
      location?: string;
      travelDurationMinutes?: number;
      bufferMinutes?: number;
      excludeEventId?: number;
      timezone?: string;
      recurrenceRule?: RecurrenceRuleDto;
      excludeRecurrenceRuleId?: number;
    },
  ): Promise<ConflictCheckResponse> {
    const res = await apiClient.post<ApiResponse<ConflictCheckResponse>>('/events/check-conflicts', {
      startTimeUtc,
      endTimeUtc,
      ...options,
    });
    return res.data.data;
  },
  async listShares(): Promise<CalendarShareDto[]> {
    const res = await apiClient.get<ApiResponse<CalendarShareDto[]>>('/shares');
    return res.data.data;
  },
  async createShare(payload: {
    permission: CalendarSharePermission;
    expiresAt?: string;
  }): Promise<CalendarShareDto> {
    const res = await apiClient.post<ApiResponse<CalendarShareDto>>('/shares', payload);
    return res.data.data;
  },
  async revokeShare(id: number): Promise<void> {
    await apiClient.delete(`/shares/${id}`);
  },
  async readSharedCalendar(token: string, signal: AbortSignal): Promise<SharedCalendarDto> {
    const res = await apiClient.get<ApiResponse<SharedCalendarDto>>(
      `/public/shares/${encodeURIComponent(token)}`, { signal },
    );
    return res.data.data;
  },
  async downloadSharedCalendar(token: string): Promise<Blob> {
    const res = await apiClient.get<Blob>(`/public/shares/${encodeURIComponent(token)}/ics`, {
      responseType: 'blob',
    });
    return res.data;
  },
};
