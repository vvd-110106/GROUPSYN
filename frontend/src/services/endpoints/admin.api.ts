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
  async dashboard(): Promise<AdminDashboardDto> {
    const res = await apiClient.get<ApiResponse<AdminDashboardDto>>('/admin/dashboard');
    return res.data.data;
  },
  async listUsers(params?: {
    page?: number;
    size?: number;
    search?: string;
    status?: string;
    role?: string;
    sort?: string;
  }): Promise<PageResponse<AdminUserDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AdminUserDto>>>('/admin/users', {
      params,
    });
    return res.data.data;
  },
  async userDetail(userId: number): Promise<AdminUserDto> {
    const res = await apiClient.get<ApiResponse<AdminUserDto>>(`/admin/users/${userId}`);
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
  async listGroups(params?: {
    page?: number;
    size?: number;
    search?: string;
  }): Promise<PageResponse<AdminGroupMetadataDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AdminGroupMetadataDto>>>(
      '/admin/groups',
      { params },
    );
    return res.data.data;
  },
  async groupDetail(groupId: number): Promise<AdminGroupMetadataDto> {
    const res = await apiClient.get<ApiResponse<AdminGroupMetadataDto>>(`/admin/groups/${groupId}`);
    return res.data.data;
  },
  async listAuditLogs(params?: {
    page?: number;
    size?: number;
    action?: string;
  }): Promise<PageResponse<AuditLogDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<AuditLogDto>>>('/admin/audit-logs', {
      params,
    });
    return res.data.data;
  },
  async aiUsage(): Promise<AdminAiUsageDto> {
    const res = await apiClient.get<ApiResponse<AdminAiUsageDto>>('/admin/ai-usage');
    return res.data.data;
  },
  async serviceHealth(): Promise<AdminServiceHealthDto[]> {
    const res = await apiClient.get<ApiResponse<AdminServiceHealthDto[]>>('/admin/health');
    return res.data.data;
  },
  async listFeedbacks(params?: {
    page?: number;
    size?: number;
    status?: string;
  }): Promise<PageResponse<PilotFeedbackDto>> {
    const res = await apiClient.get<ApiResponse<PageResponse<PilotFeedbackDto>>>(
      '/admin/feedbacks',
      { params },
    );
    return res.data.data;
  },
  async updateFeedback(
    id: number,
    payload: { status: PilotFeedbackDto['status']; adminNote?: string },
  ): Promise<PilotFeedbackDto> {
    const res = await apiClient.patch<ApiResponse<PilotFeedbackDto>>(
      `/admin/feedbacks/${id}`,
      payload,
    );
    return res.data.data;
  },
};
