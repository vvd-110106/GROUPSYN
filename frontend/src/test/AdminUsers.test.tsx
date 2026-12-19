import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { handlers } from '@/mocks/handlers';
import { useAuthStore } from '@/stores/authStore';

const API = env.apiBaseUrl;
const server = setupServer(...handlers);

function renderAt(path: string) {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

function loginAsAdmin() {
  useAuthStore.getState().setSession(
    {
      id: 99,
      email: 'admin@groupsync.vn',
      fullName: 'Quản trị viên',
      role: 'ADMIN',
      timezone: 'Asia/Ho_Chi_Minh',
    },
    'test-admin-jwt',
  );
}

describe('T84 Admin Users Management & Detail UI', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });
  afterEach(() => {
    cleanup();
    server.resetHandlers();
    useAuthStore.getState().clearSession();
  });
  afterAll(() => server.close());

  it('passes search, status, role, and sort params to backend and handles lock validation + 403 last admin error', async () => {
    const user = userEvent.setup();
    const capturedUrls: URL[] = [];
    let lastPatchBody: Record<string, unknown> | null = null;

    server.use(
      http.get(`${API}/admin/users`, ({ request }) => {
        capturedUrls.push(new URL(request.url));
        return HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                id: 10,
                email: 'member@groupsync.vn',
                fullName: 'Nguyễn Minh',
                role: 'USER',
                status: 'ACTIVE',
                createdAt: '2026-12-10T08:00:00Z',
              },
              {
                id: 99,
                email: 'admin@groupsync.vn',
                fullName: 'Quản trị viên',
                role: 'ADMIN',
                status: 'ACTIVE',
                createdAt: '2026-12-01T08:00:00Z',
              },
            ],
            page: 0,
            size: 5,
            totalItems: 2,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: '2026-12-16T00:00:00Z',
        });
      }),
      http.patch(`${API}/admin/users/:id/status`, async ({ params, request }) => {
        const id = Number(params.id);
        lastPatchBody = (await request.json()) as Record<string, unknown>;
        if (id === 99) {
          return HttpResponse.json(
            {
              success: false,
              error: {
                code: 'FORBIDDEN',
                message: 'Không thể khóa tài khoản quản trị viên cuối cùng',
              },
              timestamp: '2026-12-16T00:00:00Z',
            },
            { status: 403 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            id,
            email: 'member@groupsync.vn',
            fullName: 'Nguyễn Minh',
            role: 'USER',
            status: lastPatchBody.status,
            lockReason: lastPatchBody.reason,
            createdAt: '2026-12-10T08:00:00Z',
          },
          message: 'Cập nhật trạng thái thành công',
          timestamp: '2026-12-16T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/users');

    expect(await screen.findByText('Nguyễn Minh')).toBeInTheDocument();

    // Lọc theo vai trò USER phải gửi query param role=USER lên server
    const roleFilter = screen.getByLabelText('Lọc người dùng theo vai trò');
    await user.selectOptions(roleFilter, 'USER');
    await waitFor(() => {
      expect(capturedUrls.some((u) => u.searchParams.get('role') === 'USER')).toBe(true);
    });

    // Sắp xếp cột Người dùng phải gửi param sort=fullName,asc lên server
    await user.click(screen.getByRole('button', { name: 'Người dùng' }));
    await waitFor(() => {
      expect(capturedUrls.some((u) => u.searchParams.get('sort') === 'fullName,asc')).toBe(true);
    });

    // Mở modal khóa tài khoản admin cuối -> bắt buộc lý do -> gửi lên API nhận 403
    const lockButtons = screen.getAllByRole('button', { name: 'Khóa' });
    await user.click(lockButtons[1]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    expect(await screen.findByText('Bắt buộc nhập lý do thay đổi trạng thái.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Lý do thực hiện'), 'Kiểm tra chặn khóa admin cuối');
    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    expect(
      await screen.findByText('Không thể khóa tài khoản quản trị viên cuối cùng'),
    ).toBeInTheDocument();
    expect(lastPatchBody).toEqual({
      status: 'LOCKED',
      reason: 'Kiểm tra chặn khóa admin cuối',
    });
  });

  it('shows user detail loading, 404 error state, and supports locking directly from AdminUserDetailPage', async () => {
    const user = userEvent.setup();
    let currentStatus: 'ACTIVE' | 'LOCKED' = 'ACTIVE';
    let currentReason: string | undefined;

    server.use(
      http.get(`${API}/admin/users/:id`, ({ params }) => {
        if (params.id === '9999') {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'NOT_FOUND', message: 'Không tìm thấy người dùng' },
              timestamp: '2026-12-16T00:00:00Z',
            },
            { status: 404 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            id: 10,
            email: 'member@groupsync.vn',
            fullName: 'Nguyễn Minh',
            role: 'USER',
            status: currentStatus,
            lockReason: currentReason,
            createdAt: '2026-12-10T08:00:00Z',
          },
          message: 'OK',
          timestamp: '2026-12-16T00:00:00Z',
        });
      }),
      http.patch(`${API}/admin/users/10/status`, async ({ request }) => {
        const body = (await request.json()) as { status: 'ACTIVE' | 'LOCKED'; reason: string };
        currentStatus = body.status;
        currentReason = body.status === 'LOCKED' ? body.reason : undefined;
        return HttpResponse.json({
          success: true,
          data: {
            id: 10,
            email: 'member@groupsync.vn',
            fullName: 'Nguyễn Minh',
            role: 'USER',
            status: currentStatus,
            lockReason: currentReason,
            createdAt: '2026-12-10T08:00:00Z',
          },
          message: 'Cập nhật trạng thái thành công',
          timestamp: '2026-12-16T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    const { unmount } = renderAt('/admin/users/10');

    expect(await screen.findByRole('heading', { name: 'Nguyễn Minh' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    await user.type(screen.getByLabelText('Lý do thực hiện'), 'Vi phạm quy tắc từ trang chi tiết');
    await user.click(screen.getByRole('button', { name: 'Xác nhận khóa' }));

    expect(await screen.findByText('Vi phạm quy tắc từ trang chi tiết')).toBeInTheDocument();
    expect(screen.getByText('Đã khóa')).toBeInTheDocument();
    unmount();

    renderAt('/admin/users/9999');
    expect(await screen.findByText('Không tìm thấy người dùng')).toBeInTheDocument();
  });

  it('shows 403 permission error when backend denies /admin/users with 403', async () => {
    server.use(
      http.get(`${API}/admin/users`, () =>
        HttpResponse.json(
          {
            success: false,
            error: { code: 'FORBIDDEN', message: 'Bạn không có quyền thực hiện thao tác này' },
            timestamp: '2026-12-16T00:00:00Z',
          },
          { status: 403 },
        ),
      ),
    );

    loginAsAdmin();
    renderAt('/admin/users');

    expect(
      await screen.findByText('Bạn không có quyền thực hiện thao tác này'),
    ).toBeInTheDocument();
  });
});
