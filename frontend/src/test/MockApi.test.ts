import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { env } from '@/app/env';
import { handlers } from '@/mocks/handlers';
import { adminApi } from '@/services/endpoints/admin.api';
import { authApi } from '@/services/endpoints/auth.api';
import { fetchHealthStatus } from '@/services/endpoints/health.api';
import { useAuthStore } from '@/stores/authStore';
import type { AuthUser } from '@/types/auth';

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  useAuthStore.getState().clearSession();
});
afterAll(() => server.close());

describe('MSW Mock API Foundation', () => {
  it('returns mock health status', async () => {
    const health = await fetchHealthStatus();
    expect(health.service).toBe('groupsync-mock-api');
    expect(health.status).toBe('UP');
  });

  it('authenticates active user and blocks locked user', async () => {
    const auth = await authApi.login({ email: 'user@groupsync.vn', password: 'password123' });
    expect(auth.user.role).toBe('USER');
    expect(auth.accessToken).toContain('mock-jwt-user');

    await expect(
      authApi.login({ email: 'lan@groupsync.vn', password: 'password123' }),
    ).rejects.toMatchObject({ status: 403, code: 'ACCOUNT_LOCKED' });
  });

  it('reports an incompatible backend when password recovery returns the old response', async () => {
    server.use(http.post(`${env.apiBaseUrl}/auth/forgot-password`, () => HttpResponse.json({ data: null })));

    await expect(authApi.forgotPassword('user@example.test')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: expect.stringContaining('phiên bản backend'),
    });
  });

  const user: AuthUser = {
    id: 1,
    email: 't12@example.test',
    fullName: 'Kiểm thử',
    role: 'USER',
    timezone: 'Asia/Ho_Chi_Minh',
  };

  it.each([false, true])('sends each protected request at most twice (retry rejected: %s)', async (rejectRetry) => {
    useAuthStore.getState().setSession(user, 'expired-test-token');
    let refreshCalls = 0;
    let profileCalls = 0;
    server.use(
      http.post(`${env.apiBaseUrl}/auth/refresh`, () => {
        refreshCalls++;
        return HttpResponse.json({ data: { user, accessToken: 'renewed-test-token' } });
      }),
      http.get(`${env.apiBaseUrl}/users/me`, ({ request }) => {
        profileCalls++;
        if (!rejectRetry && request.headers.get('Authorization') === 'Bearer renewed-test-token') {
          return HttpResponse.json({ data: user });
        }
        return HttpResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
      }),
    );

    const results = await Promise.allSettled([authApi.me(), authApi.me()]);

    expect(results.map((result) => result.status)).toEqual(
      rejectRetry ? ['rejected', 'rejected'] : ['fulfilled', 'fulfilled'],
    );
    expect(refreshCalls).toBe(1);
    expect(profileCalls).toBe(4);
    expect(useAuthStore.getState().accessToken).toBe('renewed-test-token');
  });

  it('does not replace the current account when the refresh cookie belongs to another account', async () => {
    useAuthStore.getState().setSession(user, 'expired-test-token');
    server.use(
      http.get(`${env.apiBaseUrl}/users/me`, () => new HttpResponse(null, { status: 401 })),
      http.post(`${env.apiBaseUrl}/auth/refresh`, () =>
        HttpResponse.json({ data: { user: { ...user, id: 2 }, accessToken: 'other-account-token' } }),
      ),
    );

    await expect(authApi.me()).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('lists paginated admin users and blocks locking last admin', async () => {
    const page = await adminApi.listUsers({ page: 0, size: 10 });
    expect(page.totalItems).toBeGreaterThanOrEqual(3);

    await expect(
      adminApi.updateUserStatus(99, { status: 'LOCKED', reason: 'Test lock' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('preserves Axios CanceledError instead of turning aborted requests into NETWORK_ERROR', async () => {
    const controller = new AbortController();
    useAuthStore.getState().setSession(
      { id: 99, email: 'admin@groupsync.vn', fullName: 'Admin', role: 'ADMIN', timezone: 'Asia/Ho_Chi_Minh' },
      'mock-jwt-admin-99',
    );
    server.use(
      http.get(`${env.apiBaseUrl}/admin/dashboard`, async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return HttpResponse.json({ success: true, data: {} });
      }),
    );

    const pending = adminApi.dashboard(controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  });

  it('rejects stale in-flight response from previous session when user switches accounts mid-request', async () => {
    useAuthStore.getState().setSession(
      { id: 99, email: 'admin-a@groupsync.vn', fullName: 'Admin A', role: 'ADMIN', timezone: 'Asia/Ho_Chi_Minh' },
      'mock-jwt-admin-99',
    );
    let releaseResponse: (() => void) | undefined;
    server.use(
      http.get(`${env.apiBaseUrl}/admin/dashboard`, async () => {
        await new Promise<void>((resolve) => {
          releaseResponse = resolve;
        });
        return HttpResponse.json({
          success: true,
          data: { totalUsers: 999, activeUsers: 999, lockedUsers: 0, totalGroups: 99, aiCallsToday: 0, newFeedbackCount: 0, dailyTrend: [] },
        });
      }),
    );

    const inFlight = adminApi.dashboard();
    await new Promise((resolve) => setTimeout(resolve, 20));
    useAuthStore.getState().setSession(
      { id: 1, email: 'user@groupsync.vn', fullName: 'User', role: 'USER', timezone: 'Asia/Ho_Chi_Minh' },
      'mock-jwt-user-1',
    );
    releaseResponse?.();

    await expect(inFlight).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('validates invalid status, sort, pagination, and date range in MSW Admin handlers just like backend', async () => {
    await expect(adminApi.listGroups({ status: 'UNKNOWN' })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    await expect(adminApi.listGroups({ sort: 'owner.passwordHash,asc' })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    await expect(adminApi.listGroups({ page: -1 })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    await expect(adminApi.listGroups({ size: 101 })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    await expect(
      adminApi.listAuditLogs({ from: '2026-12-20', to: '2026-12-19' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(adminApi.listAuditLogs({ sort: 'actor.passwordHash,desc' })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });
});
