import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type { AuthUser } from '@/types/auth';

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  fullName: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export const authApi = {
  async login(payload: LoginPayload): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>('/auth/login', payload);
    return res.data.data;
  },
  async register(payload: RegisterPayload): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>('/auth/register', payload);
    return res.data.data;
  },
  async logout(): Promise<void> {
    await apiClient.post('/auth/logout');
  },
  async forgotPassword(email: string): Promise<void> {
    await apiClient.post('/auth/forgot-password', { email });
  },
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await apiClient.post('/auth/reset-password', { token, newPassword });
  },
  async me(): Promise<AuthUser> {
    const res = await apiClient.get<ApiResponse<AuthUser>>('/users/me');
    return res.data.data;
  },
  async updateProfile(payload: { fullName: string; timezone: string }): Promise<AuthUser> {
    const res = await apiClient.put<ApiResponse<AuthUser>>('/users/me', payload);
    return res.data.data;
  },
  async changePassword(payload: { currentPassword: string; newPassword: string }): Promise<void> {
    await apiClient.post('/users/me/change-password', payload);
  },
};
