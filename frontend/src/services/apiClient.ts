import axios, { AxiosError } from 'axios';
import { env } from '@/app/env';
import { useAuthStore } from '@/stores/authStore';
import type { ErrorResponse, NormalizedApiError } from '@/types/api';

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ErrorResponse>) => {
    const status = error.response?.status ?? 0;
    const payload = error.response?.data;

    if (status === 401) {
      useAuthStore.getState().clearSession();
    }

    const normalized: NormalizedApiError = {
      status,
      code: payload?.error?.code ?? (status === 0 ? 'NETWORK_ERROR' : 'INTERNAL_ERROR'),
      message:
        payload?.error?.message ??
        (status === 0
          ? 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng.'
          : 'Đã xảy ra lỗi không mong muốn.'),
      fieldErrors: payload?.error?.fieldErrors,
      traceId: payload?.traceId,
    };

    return Promise.reject(normalized);
  },
);
