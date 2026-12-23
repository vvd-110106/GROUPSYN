import { apiClient } from '@/services/apiClient';
import type { ApiResponse, PageResponse } from '@/types/api';
import type {
  AdminAiUsageDto,
  AdminDashboardDto,
  AdminGroupMetadataDto,
  AdminServiceHealthDto,
  AdminUserDto,
  AuditLogDto,
  PilotFeedbackDto,
} from '@/types/admin';

export const adminApi = {
  async dashboard(signal?: AbortSignal): Promise<AdminDashboardDto> {
    const res = await apiClient.get<ApiResponse<AdminDashboardDto>>('/admin/dashboard', {
      signal,
    });
    return res.data.data;
  },
  async listUsers(
    params?: {
      page?: number;
      size?: number;
      search?: string;
      status?: string;
      role?: string;
      sort?: string;
    },
    signal?: AbortSignal,
  ): Promise<PageResponse<AdminUserDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AdminUserDto>>>('/admin/users', {
      params,
      signal,
    });
    return res.data.data;
  },
  async userDetail(userId: number, signal?: AbortSignal): Promise<AdminUserDto> {
    const res = await apiClient.get<ApiResponse<AdminUserDto>>(`/admin/users/${userId}`, {
      signal,
    });
    return res.data.data;
  },
  async updateUserStatus(
    userId: number,
    payload: { status: 'ACTIVE' | 'LOCKED'; reason: string },
  ): Promise<AdminUserDto> {
    const res = await apiClient.patch<ApiResponse<AdminUserDto>>(
      `/admin/users/${userId}/status`,
      payload,
    );
    return res.data.data;
  },
  async listGroups(
    params?: {
      page?: number;
      size?: number;
      search?: string;
      status?: string;
      sort?: string;
    },
    signal?: AbortSignal,
  ): Promise<PageResponse<AdminGroupMetadataDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AdminGroupMetadataDto>>>(
      '/admin/groups',
      { params, signal },
    );
    return res.data.data;
  },
  async groupDetail(groupId: number, signal?: AbortSignal): Promise<AdminGroupMetadataDto> {
    const res = await apiClient.get<ApiResponse<AdminGroupMetadataDto>>(
      `/admin/groups/${groupId}`,
      { signal },
    );
    return res.data.data;
  },
  async listAuditLogs(
    params?: {
      page?: number;
      size?: number;
      action?: string;
      actor?: string;
      targetType?: string;
      from?: string;
      to?: string;
      sort?: string;
    },
    signal?: AbortSignal,
  ): Promise<PageResponse<AuditLogDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AuditLogDto>>>('/admin/audit-logs', {
      params,
      signal,
    });
    return res.data.data;
  },
  async aiUsage(
    params?: {
      days?: number;
      recentLimit?: number;
      provider?: string;
      featureType?: string;
    },
    signal?: AbortSignal,
  ): Promise<AdminAiUsageDto> {
    const res = await apiClient.get<ApiResponse<AdminAiUsageDto>>('/admin/ai-usage', {
      params,
      signal,
    });
    return res.data.data;
  },
  async serviceHealth(signal?: AbortSignal): Promise<AdminServiceHealthDto[]> {
    const res = await apiClient.get<ApiResponse<AdminServiceHealthDto[]>>('/admin/health', {
      signal,
    });
    return res.data.data;
  },
  async listFeedbacks(
    params?: {
      page?: number;
      size?: number;
      status?: string;
      category?: string;
      rating?: number;
      search?: string;
      from?: string;
      to?: string;
      sort?: string;
    },
    signal?: AbortSignal,
  ): Promise<PageResponse<PilotFeedbackDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<PilotFeedbackDto>>>(
      '/admin/feedbacks',
      { params, signal },
    );
    return res.data.data;
  },
  async updateFeedback(
    id: number,
    payload: { status: PilotFeedbackDto['status']; adminNote?: string | null },
  ): Promise<PilotFeedbackDto> {
    const res = await apiClient.patch<ApiResponse<PilotFeedbackDto>>(
      `/admin/feedbacks/${id}`,
      payload,
    );
    return res.data.data;
  },
};
