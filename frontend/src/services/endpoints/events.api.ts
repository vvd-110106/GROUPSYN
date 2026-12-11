import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type {
  CalendarEventDto,
  CalendarShareDto,
  ConflictCheckResponse,
} from '@/types/calendar';

export const eventsApi = {
  async list(params?: { from?: string; to?: string }): Promise<CalendarEventDto[]> {
    const res = await apiClient.get<ApiResponse<CalendarEventDto[]>>('/events', { params });
    return res.data.data;
  },
  async create(payload: Omit<CalendarEventDto, 'id'>): Promise<CalendarEventDto> {
    const res = await apiClient.post<ApiResponse<CalendarEventDto>>('/events', payload);
    return res.data.data;
  },
  async update(id: number, payload: Partial<CalendarEventDto>): Promise<CalendarEventDto> {
    const res = await apiClient.put<ApiResponse<CalendarEventDto>>(`/events/${id}`, payload);
    return res.data.data;
  },
  async remove(id: number): Promise<void> {
    await apiClient.delete(`/events/${id}`);
  },
  async checkConflicts(
    startTimeUtc: string,
    endTimeUtc: string,
    options?: {
      location?: string;
      travelDurationMinutes?: number;
      bufferMinutes?: number;
      excludeEventId?: number;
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
    permission: 'FREE_BUSY' | 'READ_DETAILS';
    expiresAt?: string;
  }): Promise<CalendarShareDto> {
    const res = await apiClient.post<ApiResponse<CalendarShareDto>>('/shares', payload);
    return res.data.data;
  },
  async revokeShare(id: number): Promise<void> {
    await apiClient.delete(`/shares/${id}`);
  },
};
