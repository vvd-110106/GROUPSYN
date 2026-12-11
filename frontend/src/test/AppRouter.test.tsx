import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';

function renderAt(path: string) {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('GROUPSYNC Base Routing, RBAC & Theme Foundation', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    useThemeStore.getState().setMode('light');
    document.documentElement.classList.remove('dark');
  });

  it('renders public landing page and toggles light/dark mode', async () => {
    const user = userEvent.setup();
    renderAt('/');

    expect(screen.getByText('GROUPSYNC — Trang giới thiệu')).toBeInTheDocument();
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    await user.click(screen.getByRole('button', { name: /chuyển giao diện sáng tối/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('redirects unauthenticated user from /app/dashboard to /login', () => {
    renderAt('/app/dashboard');
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
  });

  it('blocks ROLE_USER from /admin/dashboard with 403 Forbidden', () => {
    useAuthStore.getState().setSession(
      {
        id: 1,
        email: 'user@groupsync.vn',
        fullName: 'Minh Nguyen',
        role: 'USER',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      'mock-user-token',
    );

    renderAt('/admin/dashboard');
    expect(screen.getByText('403 Forbidden')).toBeInTheDocument();
  });

  it('allows ROLE_ADMIN to access /admin/dashboard', () => {
    useAuthStore.getState().setSession(
      {
        id: 99,
        email: 'admin@groupsync.vn',
        fullName: 'System Admin',
        role: 'ADMIN',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      'mock-admin-token',
    );

    renderAt('/admin/dashboard');
    expect(screen.getByRole('heading', { name: 'Tổng quan quản trị' })).toBeInTheDocument();
  });

  it('renders 404 Not Found for unknown route', () => {
    renderAt('/unknown-page-xyz');
    expect(screen.getByText('404 Not Found')).toBeInTheDocument();
  });
});
