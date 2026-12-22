import { act, render, renderHook, screen } from '@testing-library/react';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { env } from '@/app/env';
import { handlers } from '@/mocks/handlers';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';

function renderAt(path: string, state?: object) {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

const server = setupServer(
  ...['events', 'groups', 'itineraries'].map((path) =>
    http.get(`${env.apiBaseUrl}/${path}`, () => HttpResponse.json({ success: true, data: [] }))),
  ...handlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());

describe('GROUPSYNC Base Routing, RBAC & Theme Foundation', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    useThemeStore.getState().setMode('light');
    document.documentElement.classList.remove('dark');
  });

  it('renders public landing page and toggles light/dark mode', async () => {
    const user = userEvent.setup();
    renderAt('/');

    expect(screen.getByRole('heading', { name: 'Tìm giờ rảnh chung, chốt lịch cùng nhóm' })).toBeInTheDocument();
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    await user.click(screen.getByRole('button', { name: /chuyển giao diện sáng tối/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('waits for appinstalled after the browser accepts the install prompt', async () => {
    const { result } = renderHook(usePwaInstall);
    const prompt = Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => undefined,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    act(() => { window.dispatchEvent(prompt); });
    expect(result.current.canPrompt).toBe(true);
    await act(async () => { await result.current.triggerInstall(); });
    expect(result.current.isInstalled).toBe(false);
    expect(result.current.canPrompt).toBe(false);
    act(() => { window.dispatchEvent(new Event('appinstalled')); });
    expect(result.current.isInstalled).toBe(true);
  });

  it('keeps deployed requests on the current origin even with development variables', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_MODE', 'mock');
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8080/api/v1');
    try {
      const { env } = await import('@/app/env');
      expect([env.apiMode, env.apiBaseUrl]).toEqual(['real', '/api/v1']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('never suggests a fictional group or itinerary when the account has no data', async () => {
    useAuthStore.getState().setSession({
      id: 17, email: 'test@example.test', fullName: 'An', role: 'USER', timezone: 'Asia/Ho_Chi_Minh',
    }, 'test-token');
    renderAt('/app/dashboard');
    expect(await screen.findByText('Bạn chưa tham gia nhóm nào.')).toBeVisible();
    expect(await screen.findByText('Chưa có lịch trình.')).toBeVisible();
    expect(screen.getByRole('heading', { name: /Xin chào, An/ })).toBeVisible();
    expect(screen.queryByText(/Weekend Explorers/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem lịch trình gợi ý' })).not.toBeInTheDocument();
  });

  it('redirects unauthenticated user from /app/dashboard to /login', () => {
    renderAt('/app/dashboard');
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByText('Điền nhanh tài khoản dùng thử:')).not.toBeInTheDocument();
  });

  it.each([
    ['/login', 'Đăng nhập'],
    ['/forgot-password', 'Gửi mã xác minh'],
  ])('hiển thị lỗi email tiếng Việt tại %s', async (path, submit) => {
    const user = userEvent.setup();
    renderAt(path);
    await user.type(screen.getByRole('textbox'), 'abc@');
    await user.click(screen.getByRole('button', { name: submit }));
    expect(await screen.findByText('Email không đúng định dạng')).toBeVisible();
    if (path === '/login') {
      expect(screen.getByText('Mật khẩu tối thiểu 6 ký tự')).toBeVisible();
    }
  });

  it.each([
    ['/register', 'Đăng ký tài khoản'],
    ['/reset-password', 'Đặt lại mật khẩu'],
  ])('kiểm tra giới hạn UTF-8 và xác nhận mật khẩu tại %s', async (path, submit) => {
    const user = userEvent.setup();
    renderAt(path, { resetToken: 'test-only' });
    if (path === '/register') {
      await user.type(screen.getByPlaceholderText('Nguyễn Văn Minh'), 'An');
      await user.type(screen.getByPlaceholderText('minh@groupsync.vn'), 'an@example.test');
    }
    const password = screen.getByPlaceholderText('Tối thiểu 8 ký tự');
    await user.type(password, 'ệ'.repeat(24) + 'a');
    await user.type(screen.getByPlaceholderText(/^Nhập lại mật khẩu/), 'khác');
    await user.click(screen.getByRole('button', { name: submit }));
    expect(await screen.findByText('Mật khẩu tối đa 72 byte UTF-8')).toBeVisible();
    expect(screen.getByText('Mật khẩu xác nhận không khớp')).toBeVisible();
    await user.type(password, '{Backspace}');
    expect(screen.queryByText('Mật khẩu tối đa 72 byte UTF-8')).not.toBeInTheDocument();
    expect(screen.getByText('Mật khẩu xác nhận không khớp')).toBeVisible();
  });

  it.each(['/register', '/reset-password'])('toggles each password field independently on %s', async (path) => {
    const user = userEvent.setup();
    renderAt(path, { resetToken: 'test-only' });
    const password = screen.getByPlaceholderText('Tối thiểu 8 ký tự');
    const confirmation = screen.getByPlaceholderText(/^Nhập lại mật khẩu/);

    expect(password).toHaveAttribute('type', 'password');
    expect(confirmation).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(confirmation).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Hiện mật khẩu xác nhận' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(confirmation).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(password).toHaveAttribute('type', 'password');
    expect(confirmation).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Ẩn mật khẩu xác nhận' }));
    expect(confirmation).toHaveAttribute('type', 'password');
  });

  it('requires verified recovery before rendering the new password form', () => {
    renderAt('/reset-password');
    expect(screen.getByRole('alert')).toHaveTextContent('Bạn cần xác minh mã gửi về email');
    expect(screen.queryByPlaceholderText('Tối thiểu 8 ký tự')).not.toBeInTheDocument();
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

  it('keeps ItineraryNewPage free of unsubmitted fields while preserving real generation fields', async () => {
    useAuthStore.getState().setSession(
      {
        id: 17,
        email: 'itinerary-form@example.test',
        fullName: 'An',
        role: 'USER',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      'test-token',
    );
    renderAt('/app/itineraries/new');

    expect(await screen.findByRole('heading', { name: 'Tạo kế hoạch bằng AI' })).toBeVisible();
    expect(screen.getByLabelText(/Tên kế hoạch/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Điểm đến/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Mục đích chuyến đi/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Phương tiện di chuyển ưu tiên/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Yêu cầu bổ sung/)).not.toBeInTheDocument();
  });
});
