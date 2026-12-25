import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { PilotFeedbackModal } from '@/components/feedback/PilotFeedbackModal';
import { CalendarSharePage } from '@/features/sharing/CalendarSharePage';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { handlers } from '@/mocks/handlers';
import { apiClient } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { validateHistoricalDateRange } from '@/utils/format';

const API = env.apiBaseUrl;
const server = setupServer(...handlers);

function loginUser(role: 'USER' | 'ADMIN' = 'USER', timezone = 'Asia/Ho_Chi_Minh') {
  act(() => {
    useAuthStore.getState().setSession(
      {
        id: role === 'ADMIN' ? 99 : 10,
        email: role === 'ADMIN' ? 'admin@groupsync.vn' : 'user@groupsync.vn',
        fullName: role === 'ADMIN' ? 'Quản trị viên' : 'Người dùng kiểm thử',
        role,
        timezone,
      },
      `test-${role.toLowerCase()}-jwt`,
    );
  });
}

describe('Nhóm 4 — Kiểm thử Frontend Validation & Error Handling (VAL-018, VAL-027, VAL-028, VAL-029, VAL-036)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    act(() => useAuthStore.getState().clearSession());
  });
  afterEach(() => {
    cleanup();
    server.resetHandlers();
    act(() => useAuthStore.getState().clearSession());
  });
  afterAll(() => server.close());

  it('VAL-018 & VAL-029: CalendarSharePage kiểm tra hạn quá khứ, focus trường lỗi, quy đổi đúng múi giờ VN và giữ dữ liệu khi API lỗi', async () => {
    const user = userEvent.setup();
    const capturedBodies: Array<Record<string, unknown>> = [];
    let shouldFail = true;

    server.use(
      http.get(`${API}/shares`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              id: 1,
              shareUrl: '/shared/expired-share-token',
              permission: 'FREE_BUSY',
              expiresAt: '2020-01-01T16:59:59.999Z',
              createdAt: '2019-12-01T00:00:00Z',
            },
          ],
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
      http.post(`${API}/shares`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedBodies.push(body);
        if (shouldFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'VALIDATION_ERROR', message: 'Thời hạn liên kết phải sau thời điểm hiện tại.' },
              timestamp: new Date().toISOString(),
            },
            { status: 400 },
          );
        }
        return HttpResponse.json(
          {
            success: true,
            data: {
              id: 2,
              shareUrl: '/shared/new-valid-token',
              permission: body.permission,
              expiresAt: body.expiresAt,
              createdAt: new Date().toISOString(),
            },
            message: 'Đã tạo liên kết chia sẻ lịch.',
            timestamp: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    loginUser('USER', 'Asia/Ho_Chi_Minh');
    render(
      <AppProviders>
        <MemoryRouter>
          <CalendarSharePage />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Đã hết hạn')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tạo liên kết chia sẻ' }));
    const expiryInput = screen.getByLabelText('Ngày hết hạn (không bắt buộc)');

    // Nhập ngày quá khứ -> lỗi inline + focus trường hết hạn + không gọi API
    fireEvent.change(expiryInput, { target: { value: '2020-01-01' } });
    await user.click(screen.getByRole('button', { name: 'Tạo liên kết' }));
    expect(await screen.findByText('Thời hạn liên kết phải sau thời điểm hiện tại.')).toBeInTheDocument();
    expect(expiryInput).toHaveFocus();
    expect(capturedBodies).toHaveLength(0);

    // Đổi sang ngày năm nhuận tương lai 2028-02-29 -> xóa lỗi cũ, gửi đúng 23:59:59.999 giờ VN (= 16:59:59.999Z)
    fireEvent.change(expiryInput, { target: { value: '2028-02-29' } });
    expect(screen.queryByText('Thời hạn liên kết phải sau thời điểm hiện tại.')).not.toBeInTheDocument();

    // Lần 1 API trả lỗi -> giữ nguyên dialog & giá trị người dùng đã chọn
    await user.click(screen.getByRole('button', { name: 'Tạo liên kết' }));
    await waitFor(() => expect(capturedBodies).toHaveLength(1));
    expect(capturedBodies[0]).toEqual({
      permission: 'FREE_BUSY',
      expiresAt: '2028-02-29T16:59:59.999Z',
    });
    expect(screen.getByRole('dialog')).toBeVisible();
    expect((expiryInput as HTMLInputElement).value).toBe('2028-02-29');

    // Lần 2 API thành công -> đóng modal sạch
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Tạo liên kết' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('VAL-036: apiClient phân tích lỗi JSON từ phản hồi Blob 410 khi tải .ics bị thu hồi', async () => {
    const user = userEvent.setup();
    let revoked = false;

    server.use(
      http.get(`${API}/public/shares/:token`, () => {
        if (revoked) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'SHARE_REVOKED', message: 'Liên kết chia sẻ lịch đã bị thu hồi.' },
              timestamp: new Date().toISOString(),
            },
            { status: 410 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: { permission: 'FREE_BUSY', timezone: 'Asia/Ho_Chi_Minh', events: [] },
          message: 'OK',
          timestamp: new Date().toISOString(),
        });
      }),
      http.get(`${API}/public/shares/:token/ics`, () => {
        revoked = true;
        return HttpResponse.json(
          {
            success: false,
            error: { code: 'SHARE_REVOKED', message: 'Liên kết chia sẻ lịch đã bị thu hồi.' },
            timestamp: new Date().toISOString(),
          },
          { status: 410 },
        );
      }),
    );

    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/shared/sample-token-val036']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    const exportBtn = await screen.findByRole('button', { name: 'Xuất file .ics' });
    await user.click(exportBtn);

    expect(await screen.findByText('Liên kết chia sẻ lịch đã bị thu hồi.')).toBeInTheDocument();
  });

  it('VAL-027: NotificationsPage chống unreadCount âm và không gửi trùng PATCH khi bấm liên tiếp', async () => {
    let patchCount = 0;

    server.use(
      http.get(`${API}/notifications`, () =>
        HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                id: 50,
                type: 'EVENT_REMINDER',
                title: 'Họp tuần',
                body: 'Còn 15 phút nữa bắt đầu',
                read: false,
                referenceType: 'EVENT',
                referenceId: 12,
                createdAt: '2026-12-25T08:00:00Z',
              },
            ],
            totalItems: 1,
            unreadCount: -3,
            hasNext: false,
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
      http.patch(`${API}/notifications/50/read`, async () => {
        patchCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 60));
        return HttpResponse.json({ success: true, data: { id: 50 }, message: 'OK', timestamp: new Date().toISOString() });
      }),
    );

    loginUser('USER');
    render(
      <AppProviders>
        <MemoryRouter>
          <NotificationsPage />
        </MemoryRouter>
      </AppProviders>,
    );

    // Chờ tải xong thông báo và xác minh không bao giờ hiển thị số chưa đọc âm
    expect(await screen.findByText('Họp tuần')).toBeInTheDocument();
    expect(screen.getByText('Chưa đọc (0)')).toBeInTheDocument();

    const markBtn = screen.getByRole('button', { name: 'Đánh dấu đã đọc' });
    fireEvent.click(markBtn);
    fireEvent.click(markBtn);
    await waitFor(() => expect(patchCount).toBe(1));
  });

  it('VAL-028 & VAL-029: AdminUsersPage kiểm tra lý do rỗng, quá 500 ký tự, focus trường lỗi và giữ nội dung khi 409', async () => {
    const user = userEvent.setup();

    server.use(
      http.get(`${API}/admin/users`, () =>
        HttpResponse.json({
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
            ],
            page: 0,
            size: 5,
            totalItems: 1,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
      http.patch(`${API}/admin/users/10/status`, () =>
        HttpResponse.json(
          {
            success: false,
            error: { code: 'CONFLICT', message: 'Tài khoản này hiện đã bị khóa.' },
            timestamp: new Date().toISOString(),
          },
          { status: 409 },
        ),
      ),
    );

    loginUser('ADMIN');
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/admin/users']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Nguyễn Minh')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Khóa' }));

    const reasonInput = screen.getByLabelText('Lý do thực hiện');
    // Chỉ khoảng trắng -> lỗi inline + focus
    await user.type(reasonInput, '     ');
    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    expect(await screen.findByText('Bắt buộc nhập lý do thay đổi trạng thái.')).toBeInTheDocument();
    expect(reasonInput).toHaveFocus();

    // Quá 500 ký tự -> lỗi inline + không gửi request
    fireEvent.change(reasonInput, { target: { value: 'a'.repeat(501) } });
    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    expect(await screen.findByText('Lý do thay đổi trạng thái tối đa 500 ký tự.')).toBeInTheDocument();

    // Hợp lệ nhưng API trả 409 -> hiển thị lỗi, giữ dialog mở và không mất nội dung đã nhập
    fireEvent.change(reasonInput, { target: { value: 'Lý do khóa hợp lệ' } });
    await user.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    expect(await screen.findByText('Tài khoản này hiện đã bị khóa.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeVisible();
    expect((reasonInput as HTMLTextAreaElement).value).toBe('Lý do khóa hợp lệ');
  });

  it('VAL-028 & VAL-029: validateHistoricalDateRange và PilotFeedbackModal focus lỗi & giữ dữ liệu khi API thất bại', async () => {
    const fixedNow = new Date('2026-12-25T10:00:00Z');
    expect(validateHistoricalDateRange('1999-12-31', '1999-12-31', 'Asia/Ho_Chi_Minh', fixedNow)).toBeNull();
    expect(validateHistoricalDateRange('2020-01-01', '2024-12-31', 'Asia/Ho_Chi_Minh', fixedNow)).toBeNull();
    expect(validateHistoricalDateRange('2026-12-01', '2026-12-25', 'Asia/Ho_Chi_Minh', fixedNow)).toBeNull();
    expect(validateHistoricalDateRange('2026-12-25', '2026-12-25', 'Asia/Ho_Chi_Minh', fixedNow)).toBeNull();
    expect(validateHistoricalDateRange('2026-12-20', '2026-12-10', 'Asia/Ho_Chi_Minh', fixedNow)).toContain('không được sau');
    expect(validateHistoricalDateRange('2026-02-30', '', 'Asia/Ho_Chi_Minh', fixedNow)).toContain('không tồn tại');
    expect(validateHistoricalDateRange('0999-12-31', '', 'Asia/Ho_Chi_Minh', fixedNow)).toContain('ngoài phạm vi');
    expect(validateHistoricalDateRange('2026-12-26', '', 'Asia/Ho_Chi_Minh', fixedNow)).toContain('tương lai');
    expect(validateHistoricalDateRange('2020-01-01', '2025-01-01', 'Asia/Ho_Chi_Minh', fixedNow)).toContain('5 năm');

    const user = userEvent.setup();
    server.use(
      http.post(`${API}/feedbacks`, () =>
        HttpResponse.json(
          {
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Không thể lưu phản hồi lúc này.' },
            timestamp: new Date().toISOString(),
          },
          { status: 500 },
        ),
      ),
    );

    loginUser('USER');
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/dashboard']}>
          <PilotFeedbackModal open onClose={() => {}} />
        </MemoryRouter>
      </AppProviders>,
    );

    const textarea = screen.getByLabelText('Nội dung góp ý');
    await user.type(textarea, '   ngắn   ');
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Vui lòng nhập nội dung phản hồi tối thiểu 10 ký tự.')).toBeInTheDocument();
    expect(textarea).toHaveFocus();

    fireEvent.change(textarea, { target: { value: 'Nội dung phản hồi đủ dài để gửi lên máy chủ' } });
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Không thể lưu phản hồi lúc này.')).toBeInTheDocument();
    expect((textarea as HTMLTextAreaElement).value).toBe('Nội dung phản hồi đủ dài để gửi lên máy chủ');
  });

  it('VAL-029: ConfirmDialog xử lý an toàn xác nhận, hủy, trả false, throw, reject, double-click và mở lại', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    // 1. Trả về false -> giữ dialog mở, không hiện alert lỗi, nút bấm lại được
    const returnFalse = vi.fn().mockResolvedValue(false);
    const { rerender } = render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={returnFalse}
        title="Kiểm tra hộp thoại"
        description="Mô tả thao tác"
        confirmLabel="Thực hiện"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Thực hiện' }));
    await waitFor(() => expect(returnFalse).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // 2. Promise reject -> hiển thị thông báo lỗi, giữ mở và xóa lỗi khi đóng mở lại
    const rejectConfirm = vi.fn().mockRejectedValue({ message: 'Xung đột dữ liệu 409' });
    rerender(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={rejectConfirm}
        title="Kiểm tra hộp thoại"
        description="Mô tả thao tác"
        confirmLabel="Thực hiện"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Thực hiện' }));
    expect(await screen.findByText('Xung đột dữ liệu 409')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <ConfirmDialog
        open={false}
        onClose={onClose}
        onConfirm={rejectConfirm}
        title="Kiểm tra hộp thoại"
        description="Mô tả thao tác"
        confirmLabel="Thực hiện"
      />,
    );
    rerender(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={rejectConfirm}
        title="Kiểm tra hộp thoại"
        description="Mô tả thao tác"
        confirmLabel="Thực hiện"
      />,
    );
    expect(screen.queryByText('Xung đột dữ liệu 409')).not.toBeInTheDocument();

    // 3. Double click trong lúc request đang chạy -> chỉ gọi onConfirm đúng 1 lần rồi đóng
    let resolveSlow!: () => void;
    const slowConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSlow = resolve;
        }),
    );
    rerender(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={slowConfirm}
        title="Kiểm tra hộp thoại"
        description="Mô tả thao tác"
        confirmLabel="Thực hiện"
      />,
    );
    const btn = screen.getByRole('button', { name: 'Thực hiện' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(slowConfirm).toHaveBeenCalledTimes(1);
    act(() => resolveSlow());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('VAL-036 & VAL-018: apiClient chuẩn hóa 415/429/503 HTML/rỗng/Blob và SharedCalendarPage an toàn với timezone lạ', async () => {
    server.use(
      http.post(`${API}/test-415`, () =>
        HttpResponse.json(
          {
            success: false,
            error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Định dạng dữ liệu gửi lên không được hỗ trợ' },
            timestamp: new Date().toISOString(),
            traceId: 'trace-415',
          },
          { status: 415 },
        ),
      ),
      http.get(`${API}/test-429`, () =>
        new HttpResponse('', { status: 429, headers: { 'Retry-After': '45' } }),
      ),
      http.get(`${API}/test-503-html`, () =>
        new HttpResponse('<html><body>503 Gateway Unavailable</body></html>', {
          status: 503,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
      http.get(`${API}/public/shares/ok-ics-blob/ics`, () =>
        new HttpResponse('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', {
          status: 200,
          headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
        }),
      ),
      http.get(`${API}/public/shares/revoked-blob-only/ics`, () =>
        HttpResponse.json(
          {
            success: false,
            error: { code: 'SHARE_REVOKED', message: 'Liên kết chia sẻ lịch đã bị thu hồi.' },
            timestamp: new Date().toISOString(),
            traceId: 'trace-blob-410',
          },
          { status: 410 },
        ),
      ),
      http.get(`${API}/public/shares/nonjson-blob/ics`, () =>
        new HttpResponse('plain error text', {
          status: 410,
          headers: { 'Content-Type': 'text/plain' },
        }),
      ),
      http.get(`${API}/public/shares/bad-tz-token`, () =>
        HttpResponse.json({
          success: true,
          data: {
            permission: 'FREE_BUSY',
            timezone: 'Invalid/Zone_Name',
            events: [
              {
                uid: 'u1',
                startTimeUtc: '2026-12-26T02:00:00Z',
                endTimeUtc: '2026-12-26T03:00:00Z',
                allDay: false,
              },
            ],
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      ),
    );

    await expect(apiClient.post('/test-415', 'plain')).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      traceId: 'trace-415',
    });

    await expect(apiClient.get('/test-429')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 45,
    });

    await expect(apiClient.get('/test-503-html')).rejects.toMatchObject({
      status: 503,
      code: 'EXTERNAL_SERVICE_UNAVAILABLE',
      message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại sau.',
    });

    const icsResp = await apiClient.get<Blob>('/public/shares/ok-ics-blob/ics', { responseType: 'blob' });
    expect(icsResp.data).toBeInstanceOf(Blob);
    const icsText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(icsResp.data);
    });
    expect(icsText).toContain('BEGIN:VCALENDAR');

    await expect(
      apiClient.get('/public/shares/revoked-blob-only/ics', { responseType: 'blob' }),
    ).rejects.toMatchObject({
      status: 410,
      code: 'SHARE_REVOKED',
      message: 'Liên kết chia sẻ lịch đã bị thu hồi.',
      traceId: 'trace-blob-410',
    });

    await expect(
      apiClient.get('/public/shares/nonjson-blob/ics', { responseType: 'blob' }),
    ).rejects.toMatchObject({
      status: 410,
      code: 'GONE',
      message: 'Liên kết hoặc tài nguyên này không còn hiệu lực.',
    });

    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/shared/bad-tz-token']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(await screen.findByText('Khung giờ bận')).toBeInTheDocument();
  });
});
