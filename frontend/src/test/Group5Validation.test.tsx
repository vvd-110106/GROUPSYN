import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { LoginPage } from '@/features/auth/LoginPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { CalendarSharePage } from '@/features/sharing/CalendarSharePage';
import { handlers } from '@/mocks/handlers';
import { useAuthStore } from '@/stores/authStore';

const API = env.apiBaseUrl;
const server = setupServer(...handlers);

function loginUser(timezone = 'Asia/Ho_Chi_Minh') {
  act(() => {
    useAuthStore.getState().setSession(
      {
        id: 10,
        email: 'user@groupsync.vn',
        fullName: 'Minh Nguyễn',
        role: 'USER',
        timezone,
      },
      'test-user-jwt-g5',
    );
  });
}

describe('Nhóm 5 — Validation Auth, Profile, Change Password & Calendar Sharing (VAL-015, VAL-016, VAL-032)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    act(() => useAuthStore.getState().clearSession());
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    server.resetHandlers();
    act(() => useAuthStore.getState().clearSession());
  });
  afterAll(() => server.close());

  it('VAL-015: LoginPage chuẩn hóa trim email đầu/cuối, không trim mật khẩu và giữ lỗi tiếng Việt', async () => {
    const user = userEvent.setup();
    const capturedLogins: Array<{ email?: string; password?: string }> = [];

    server.use(
      http.post(`${API}/auth/login`, async ({ request }) => {
        const body = (await request.json()) as { email?: string; password?: string };
        capturedLogins.push(body);
        return HttpResponse.json({
          success: true,
          data: {
            accessToken: 'jwt-ok',
            user: {
              id: 10,
              email: 'user@groupsync.vn',
              fullName: 'Minh Nguyễn',
              role: 'USER',
              timezone: 'Asia/Ho_Chi_Minh',
            },
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        });
      }),
    );

    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AppProviders>,
    );

    const emailInput = screen.getByLabelText(/Email/i);
    const passwordInput = screen.getByLabelText(/^Mật khẩu/i);

    await user.type(emailInput, '   user@groupsync.vn   ');
    await user.type(passwordInput, '  secretPass123  ');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await waitFor(() => expect(capturedLogins).toHaveLength(1));
    expect(capturedLogins[0]).toEqual({
      email: 'user@groupsync.vn',
      password: '  secretPass123  ',
    });
  }, 15_000);

  it('VAL-015 & VAL-016: SettingsPage chặn họ tên 1 ký tự, yêu cầu xác nhận mật khẩu mới, chặn mật khẩu mới trùng cũ và xóa dữ liệu nhạy cảm sau khi đóng', async () => {
    const user = userEvent.setup();
    const capturedProfilePuts: Array<Record<string, unknown>> = [];
    const capturedPasswordPuts: Array<Record<string, unknown>> = [];

    server.use(
      http.get(`${API}/users/me`, () =>
        HttpResponse.json({
          success: true,
          data: {
            id: 10,
            email: 'user@groupsync.vn',
            fullName: 'Minh Nguyễn',
            role: 'USER',
            timezone: 'Asia/Ho_Chi_Minh',
            themePreference: 'SYSTEM',
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
      http.put(`${API}/users/me`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedProfilePuts.push(body);
        return HttpResponse.json({
          success: true,
          data: {
            id: 10,
            email: 'user@groupsync.vn',
            fullName: body.fullName,
            role: 'USER',
            timezone: body.timezone,
            themePreference: body.themePreference,
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        });
      }),
      http.put(`${API}/users/me/password`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedPasswordPuts.push(body);
        return HttpResponse.json({
          success: true,
          data: null,
          message: 'Đã đổi mật khẩu.',
          timestamp: new Date().toISOString(),
        });
      }),
    );

    loginUser();
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/settings']}>
          <SettingsPage />
        </MemoryRouter>
      </AppProviders>,
    );

    const nameInput = await screen.findByLabelText('Họ và tên');
    await waitFor(() => expect(nameInput).toHaveValue('Minh Nguyễn'));

    // Họ tên chỉ 1 ký tự sau trim -> chặn, báo lỗi tiếng Việt và focus ô họ tên
    await user.clear(nameInput);
    await user.type(nameInput, '  A  ');
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Vui lòng nhập họ và tên từ 2 đến 120 ký tự.')).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
    expect(capturedProfilePuts).toHaveLength(0);

    // Đúng 2 ký tự sau trim -> lưu hợp lệ
    await user.clear(nameInput);
    await user.type(nameInput, '  An  ');
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(capturedProfilePuts).toHaveLength(1));
    expect(capturedProfilePuts[0].fullName).toBe('An');

    // Mở modal đổi mật khẩu
    await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    const currentInput = screen.getByLabelText('Mật khẩu hiện tại');
    const newInput = screen.getByLabelText('Mật khẩu mới');
    const confirmInput = screen.getByLabelText('Xác nhận mật khẩu mới');
    const submitPwBtn = screen.getAllByRole('button', { name: 'Đổi mật khẩu' }).at(-1)!;

    // 1. Mật khẩu mới trùng mật khẩu hiện tại -> chặn trên FE, không gọi API
    await user.type(currentInput, 'OldPass123!');
    await user.type(newInput, 'OldPass123!');
    await user.type(confirmInput, 'OldPass123!');
    await user.click(submitPwBtn);
    expect(await screen.findByText('Mật khẩu mới phải khác mật khẩu hiện tại.')).toBeInTheDocument();
    expect(newInput).toHaveFocus();
    expect(capturedPasswordPuts).toHaveLength(0);

    // 2. Xác nhận mật khẩu mới không khớp -> chặn trên FE, focus ô xác nhận
    await user.clear(newInput);
    await user.type(newInput, 'NewPass456!');
    await user.clear(confirmInput);
    await user.type(confirmInput, 'Different789!');
    await user.click(submitPwBtn);
    expect(await screen.findByText('Mật khẩu xác nhận không khớp.')).toBeInTheDocument();
    expect(confirmInput).toHaveFocus();
    expect(capturedPasswordPuts).toHaveLength(0);

    // Kiểm tra nút hiện/ẩn mật khẩu hoạt động độc lập cho 3 ô
    await user.click(screen.getByRole('button', { name: 'Hiện mật khẩu xác nhận' }));
    expect(currentInput).toHaveAttribute('type', 'password');
    expect(newInput).toHaveAttribute('type', 'password');
    expect(confirmInput).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Ẩn mật khẩu xác nhận' }));
    expect(confirmInput).toHaveAttribute('type', 'password');

    // 3. Khớp hợp lệ -> gửi đúng payload (không chứa confirmPassword thừa) và đóng modal
    await user.clear(confirmInput);
    await user.type(confirmInput, 'NewPass456!');
    await user.click(submitPwBtn);
    await waitFor(() => expect(capturedPasswordPuts).toHaveLength(1));
    expect(capturedPasswordPuts[0]).toEqual({
      currentPassword: 'OldPass123!',
      newPassword: 'NewPass456!',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Mở lại modal -> các ô mật khẩu phải rỗng sạch
    await user.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveValue('');
    expect(screen.getByLabelText('Mật khẩu mới')).toHaveValue('');
    expect(screen.getByLabelText('Xác nhận mật khẩu mới')).toHaveValue('');
  }, 20_000);

  it('VAL-032: CalendarSharePage kiểm tra biên ngày qua 23:59 -> 00:00, năm nhuận, timezone khác nhau và vô hiệu nút chia sẻ cho link hết hạn', async () => {
    // Khóa đồng hồ ở 2026-12-31 23:59:30 giờ VN (= 2026-12-31T16:59:30Z)
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-31T16:59:30Z'));

    const capturedBodies: Array<Record<string, unknown>> = [];
    server.use(
      http.get(`${API}/shares`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              id: 77,
              shareUrl: '/shared/expired-val032-token',
              permission: 'FREE_BUSY',
              expiresAt: '2026-12-30T16:59:59.999Z',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
      http.post(`${API}/shares`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedBodies.push(body);
        return HttpResponse.json(
          {
            success: true,
            data: {
              id: 78,
              shareUrl: '/shared/future-val032-token',
              permission: body.permission,
              expiresAt: body.expiresAt,
              createdAt: new Date().toISOString(),
            },
            message: 'OK',
            timestamp: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    loginUser('Asia/Ho_Chi_Minh');
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/calendar/share']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Đã hết hạn')).toBeInTheDocument();
    // Link đã hết hạn không cho sao chép/mở QR gây hiểu nhầm, vẫn cho thu hồi dọn dẹp
    expect(screen.getByRole('button', { name: 'Sao chép' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mã QR' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thu hồi' })).toBeEnabled();

    // Mở form lúc 23:59:30 ngày 31/12/2026 -> link hết hạn lúc 23:59:59.999 vẫn đang hoạt động, sau đó bước qua 00:00:10 KHÔNG reload/KHÔNG nhập liệu phải tự đổi trạng thái
    fireEvent.click(screen.getByRole('button', { name: 'Tạo liên kết chia sẻ' }));
    const expiryInput = screen.getByLabelText('Ngày hết hạn (không bắt buộc)');
    expect(expiryInput).toHaveAttribute('min', '2026-12-31');

    // Chọn đúng hôm nay (2026-12-31), rồi cho thời gian tự trôi 40 giây qua nửa đêm (23:59:30 -> 00:00:10 ngày 01/01/2027)
    fireEvent.change(expiryInput, { target: { value: '2026-12-31' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    // Không cần reload hay ép rerender: min tự đổi sang 2027-01-01
    expect(expiryInput).toHaveAttribute('min', '2027-01-01');
    fireEvent.click(screen.getByRole('button', { name: 'Tạo liên kết' }));
    expect(await screen.findByText('Thời hạn liên kết phải sau thời điểm hiện tại.')).toBeInTheDocument();
    expect(capturedBodies).toHaveLength(0);

    // Đổi sang năm nhuận 2028-02-29 -> hợp lệ
    fireEvent.change(expiryInput, { target: { value: '2028-02-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo liên kết' }));
    await waitFor(() => expect(capturedBodies).toHaveLength(1));
    expect(capturedBodies[0]).toEqual({
      permission: 'FREE_BUSY',
      expiresAt: '2028-02-29T16:59:59.999Z',
    });
  });

  it('VAL-032: liên kết đang mở tự chuyển sang Đã hết hạn và khóa nút Sao chép/Mã QR khi qua 23:59:59.999 mà không cần reload hay tương tác', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-12-31 23:59:30 giờ VN (= 2026-12-31T16:59:30Z)
    vi.setSystemTime(new Date('2026-12-31T16:59:30Z'));

    server.use(
      http.get(`${API}/shares`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              id: 88,
              shareUrl: '/shared/expiring-at-midnight-token',
              permission: 'READ_DETAILS',
              expiresAt: '2026-12-31T16:59:59.999Z',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
    );

    loginUser('Asia/Ho_Chi_Minh');
    render(
      <AppProviders>
        <MemoryRouter>
          <CalendarSharePage />
        </MemoryRouter>
      </AppProviders>,
    );

    // Tại 23:59:30: liên kết còn hạn -> chưa hiện badge Đã hết hạn, nút Sao chép và Mã QR đang mở
    expect(await screen.findByText(/expiring-at-midnight-token/)).toBeInTheDocument();
    expect(screen.queryByText('Đã hết hạn')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sao chép' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Mã QR' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Thu hồi' })).toBeEnabled();

    // Thời gian tự trôi 40 giây sang 00:00:10 ngày 01/01/2027 (không reload, không nhập liệu, không rerender thủ công)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });

    expect(screen.getByText('Đã hết hạn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sao chép' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mã QR' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thu hồi' })).toBeEnabled();
  });

  it('VAL-032: CalendarSharePage tôn trọng múi giờ hồ sơ UTC ngay cả khi trình duyệt khác múi giờ', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-12-25T20:00:00Z -> tại UTC là 25/12, tại VN là 26/12
    vi.setSystemTime(new Date('2026-12-25T20:00:00Z'));

    server.use(
      http.get(`${API}/shares`, () =>
        HttpResponse.json({
          success: true,
          data: [],
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
    );

    loginUser('UTC');
    render(
      <AppProviders>
        <MemoryRouter>
          <CalendarSharePage />
        </MemoryRouter>
      </AppProviders>,
    );

    const createButtons = await screen.findAllByRole('button', { name: 'Tạo liên kết chia sẻ' });
    fireEvent.click(createButtons[0]);
    expect(screen.getByLabelText('Ngày hết hạn (không bắt buộc)')).toHaveAttribute('min', '2026-12-25');
  });
});
