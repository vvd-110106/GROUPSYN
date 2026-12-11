import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { handlers } from '@/mocks/handlers';
import { adminApi } from '@/services/endpoints/admin.api';
import { authApi } from '@/services/endpoints/auth.api';
import { fetchHealthStatus } from '@/services/endpoints/health.api';

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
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

  it('lists paginated admin users and blocks locking last admin', async () => {
    const page = await adminApi.listUsers({ page: 0, size: 10 });
    expect(page.totalItems).toBeGreaterThanOrEqual(3);

    await expect(
      adminApi.updateUserStatus(99, { status: 'LOCKED', reason: 'Test lock' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});
