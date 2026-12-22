import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { env } from '@/app/env';
import { useAuthStore } from '@/stores/authStore';
import type { ApiResponse, ErrorResponse, NormalizedApiError } from '@/types/api';
import type { AuthResponse } from '@/types/auth';

interface SessionRequest extends InternalAxiosRequestConfig {
  sessionVersion?: number;
  retriedAfterRefresh?: boolean;
}

const REFRESH_PATH = '/auth/refresh';
const LOGOUT_PATH = '/auth/logout';
const publicAuthPaths = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/auth/verify-reset-code',
  '/auth/reset-password',
  REFRESH_PATH,
]);
const sessionEndedError: NormalizedApiError = {
  status: 401,
  code: 'UNAUTHORIZED',
  message: 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.',
};

let pendingRefresh: { version: number; promise: Promise<void> } | undefined;
let pendingLogout: { version: number; promise: Promise<void> } | undefined;

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config: SessionRequest) => {
  if (config.url?.startsWith('/public/shares/')) {
    config.withCredentials = false;
    return config;
  }
  if (publicAuthPaths.has(config.url ?? '')) return config;
  if (config.headers.has('X-Guest-Token')) return config;

  const session = useAuthStore.getState();
  config.sessionVersion ??= session.sessionVersion;
  if (config.sessionVersion !== session.sessionVersion) throw sessionEndedError;
  if (session.accessToken) {
    config.headers.set('Authorization', `Bearer ${session.accessToken}`);
  }
  return config;
});

function normalizeError(error: AxiosError<ErrorResponse>): NormalizedApiError {
  const status = error.response?.status ?? 0;
  const payload = error.response?.data;
  const retryAfter = Number(error.response?.headers['retry-after']);
  return {
    status,
    code: payload?.error?.code ?? (status === 0 ? 'NETWORK_ERROR' : 'INTERNAL_ERROR'),
    message:
      payload?.error?.message ??
      (status === 0
        ? 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng.'
        : 'Đã xảy ra lỗi không mong muốn.'),
    fieldErrors: payload?.error?.fieldErrors,
    traceId: payload?.traceId,
    retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
  };
}

function refreshSession(version: number): Promise<void> {
  if (pendingRefresh?.version === version) return pendingRefresh.promise;

  // Các request dùng chung một lần refresh vì API thu hồi cookie cũ ngay khi đổi token.
  const promise = apiClient
    .post<ApiResponse<AuthResponse>>(REFRESH_PATH)
    .then(({ data }) => {
      const session = useAuthStore.getState();
      if (session.sessionVersion !== version || data.data.user.id !== session.user?.id) {
        throw sessionEndedError;
      }
      session.updateSession(data.data.user, data.data.accessToken);
    })
    .catch((error: NormalizedApiError) => {
      const session = useAuthStore.getState();
      if (
        session.sessionVersion === version &&
        pendingLogout?.version !== version &&
        (error.status === 401 || error.status === 403)
      ) {
        session.clearSession();
      }
      throw error;
    })
    .finally(() => {
      if (pendingRefresh?.version === version) pendingRefresh = undefined;
    });
  pendingRefresh = { version, promise };
  return promise;
}

apiClient.interceptors.response.use(
  (response) => {
    const request = response.config as SessionRequest;
    // Chặn phản hồi chậm của phiên cũ ghi đè lên dữ liệu hoặc cache của tài khoản mới sau khi đăng xuất/đổi phiên.
    if (
      request.sessionVersion !== undefined &&
      request.sessionVersion !== useAuthStore.getState().sessionVersion
    ) {
      throw sessionEndedError;
    }
    return response;
  },
  async (error: unknown) => {
    // Giữ nguyên lỗi hủy request (AbortController/CanceledError) để không hiểu nhầm thành lỗi mất mạng.
    if (axios.isCancel(error)) throw error;
    if (!axios.isAxiosError<ErrorResponse>(error)) throw error;

    const normalized = normalizeError(error);
    const request: SessionRequest | undefined = error.config;
    const session = useAuthStore.getState();
    if (
      normalized.status !== 401 ||
      !request ||
      request.sessionVersion !== session.sessionVersion ||
      !session.accessToken ||
      request.retriedAfterRefresh ||
      (pendingLogout?.version === session.sessionVersion && request.url !== LOGOUT_PATH)
    ) {
      throw normalized;
    }

    request.retriedAfterRefresh = true;
    if (request.headers.get('Authorization') === `Bearer ${session.accessToken}`) {
      await refreshSession(session.sessionVersion);
    }
    // Một phản hồi 401 đến muộn có thể dùng luôn token đã được request khác làm mới.
    return apiClient.request(request);
  },
);

export function logoutSession(): Promise<void> {
  const { sessionVersion: version } = useAuthStore.getState();
  if (pendingLogout?.version === version) return pendingLogout.promise;

  const promise = Promise.resolve()
    .then(async () => {
      // Chờ cookie mới nếu phiên đang làm mới để API thu hồi đúng token đang dùng.
      if (pendingRefresh?.version === version) await pendingRefresh.promise.catch(() => undefined);
      if (useAuthStore.getState().sessionVersion !== version) throw sessionEndedError;

      await apiClient.post(LOGOUT_PATH);
      const session = useAuthStore.getState();
      if (session.sessionVersion !== version) throw sessionEndedError;
      session.clearSession();
    })
    .finally(() => {
      if (pendingLogout?.version === version) pendingLogout = undefined;
    });
  pendingLogout = { version, promise };
  return promise;
}
