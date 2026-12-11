import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type { PilotFeedbackDto } from '@/types/admin';
import type {
  AnalyticsSummaryDto,
  NotificationDto,
  NotificationPreferencesDto,
} from '@/types/notification';

export const notificationsApi = {
  async list(): Promise<NotificationDto[]> {
    const res = await apiClient.get<ApiResponse<NotificationDto[]>>('/notifications');
    return res.data.data;
  },
  async markRead(id: number): Promise<void> {
    await apiClient.patch(`/notifications/${id}/read`);
  },
  async markAllRead(): Promise<void> {
    await apiClient.post('/notifications/read-all');
  },
  async remove(id: number): Promise<void> {
    await apiClient.delete(`/notifications/${id}`);
  },
  async getPreferences(): Promise<NotificationPreferencesDto> {
    const res = await apiClient.get<ApiResponse<NotificationPreferencesDto>>(
      '/users/me/notification-preferences',
    );
    return res.data.data;
  },
  async updatePreferences(
    payload: Partial<NotificationPreferencesDto>,
  ): Promise<NotificationPreferencesDto> {
    const res = await apiClient.put<ApiResponse<NotificationPreferencesDto>>(
      '/users/me/notification-preferences',
      payload,
    );
    return res.data.data;
  },
  async analytics(period: 'WEEK' | 'MONTH' | 'QUARTER' = 'WEEK'): Promise<AnalyticsSummaryDto> {
    const res = await apiClient.get<ApiResponse<AnalyticsSummaryDto>>('/analytics/summary', {
      params: { period },
    });
    return res.data.data;
  },
  async submitFeedback(payload: {
    category: PilotFeedbackDto['category'];
    rating: number;
    message: string;
    pagePath?: string;
  }): Promise<PilotFeedbackDto> {
    const res = await apiClient.post<ApiResponse<PilotFeedbackDto>>('/feedbacks', payload);
    return res.data.data;
  },
};
