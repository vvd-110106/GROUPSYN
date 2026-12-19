import { apiClient, logoutSession } from '@/services/apiClient';
import type { ApiResponse, NormalizedApiError } from '@/types/api';
import type { AuthResponse, AuthUser, ThemePreference } from '@/types/auth';

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  fullName: string;
}

export type { AuthResponse } from '@/types/auth';

export const authApi = {
  async login(payload: LoginPayload): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>('/auth/login', payload);
    return res.data.data;
  },
  async register(payload: RegisterPayload): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>('/auth/register', payload);
    return res.data.data;
  },
  logout: logoutSession,
  async forgotPassword(email: string): Promise<{ retryAfterSeconds: number }> {
    const response = await apiClient.post<ApiResponse<{ retryAfterSeconds: number } | null>>('/auth/forgot-password', { email });
    const retryAfterSeconds = response.data?.data?.retryAfterSeconds;
    if (typeof retryAfterSeconds !== 'number' || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
      const error: NormalizedApiError = {
        status: 502,
        code: 'INVALID_RESPONSE',
        message: 'Máy chủ chưa hỗ trợ gửi mã xác minh hoặc trả dữ liệu không hợp lệ. Vui lòng kiểm tra phiên bản backend.',
      };
      throw error;
    }
    return { retryAfterSeconds };
  },
  async verifyResetCode(email: string, code: string): Promise<{ token: string }> {
    const response = await apiClient.post<ApiResponse<{ token: string }>>('/auth/verify-reset-code', { email, code });
    return response.data.data;
  },
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await apiClient.post('/auth/reset-password', { token, newPassword });
  },
  async me(): Promise<AuthUser> {
    const res = await apiClient.get<ApiResponse<AuthUser>>('/users/me');
    return res.data.data;
  },
  async updateProfile(payload: {
    fullName: string;
    timezone: string;
    themePreference: ThemePreference;
  }): Promise<AuthUser> {
    const res = await apiClient.put<ApiResponse<AuthUser>>('/users/me', payload);
    return res.data.data;
  },
  async changePassword(payload: { currentPassword: string; newPassword: string }): Promise<void> {
    await apiClient.put('/users/me/password', payload);
  },
};
