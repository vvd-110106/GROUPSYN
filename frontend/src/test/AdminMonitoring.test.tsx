import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { PilotFeedbackModal } from '@/components/feedback/PilotFeedbackModal';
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

function loginAs(role: 'ADMIN' | 'USER', id = 99, email = 'admin@groupsync.vn') {
  useAuthStore.getState().setSession(
    {
      id,
      email,
      fullName: role === 'ADMIN' ? 'Quản trị viên' : 'Người dùng thử',
      role,
      timezone: 'Asia/Ho_Chi_Minh',
    },
    `test-jwt-${role}-${id}`,
  );
}

describe('T88 Admin AI Usage, System Health & Pilot Feedbacks', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });
  afterEach(() => {
    cleanup();
    server.resetHandlers();
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });
  afterAll(() => server.close());

  it('renders AdminAiUsagePage metrics, Redis unavailable + emergency stop alerts, filters, empty state, and error recovery', async () => {
    const user = userEvent.setup();
    const capturedUrls: URL[] = [];
    let shouldFail = false;

    server.use(
      http.get(`${API}/admin/ai-usage`, ({ request }) => {
        const url = new URL(request.url);
        capturedUrls.push(url);
        if (shouldFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải thống kê AI' },
              timestamp: '2026-12-23T00:00:00Z',
            },
            { status: 500 },
          );
        }
        const days = Number(url.searchParams.get('days') ?? '7');
        if (days === 1) {
          return HttpResponse.json({
            success: true,
            data: {
              quotaLimitDaily: 40,
              userDailyLimit: 5,
              minuteLimit: 5,
              usedToday: 0,
              minuteUsedCurrent: 0,
              configuredMode: 'mock',
              externalCallsAllowed: false,
              emergencyStopActive: false,
              quotaStoreStatus: 'UNAVAILABLE',
              totalCalls: 0,
              totalCallsToday: 0,
              avgLatencyMs: 0,
              successRate: 0,
              errorCount: 0,
              rateLimitErrorCount: 0,
              fallbackCount: 0,
              fallbackRate: 0,
              totalEstimatedTokens: 0,
              windowDays: 1,
              timezone: 'UTC',
              byProvider: [
                { provider: 'GEMINI', count: 0 },
                { provider: 'MOCK', count: 0 },
                { provider: 'FALLBACK', count: 0 },
              ],
              dailySeries: [
                { date: '23/12', gemini: 0, mock: 0, fallback: 0, errorCount: 0, latencyMs: 0 },
              ],
              recentLogs: [],
            },
            message: 'OK',
            timestamp: '2026-12-23T00:00:00Z',
          });
        }
        return HttpResponse.json({
          success: true,
          data: {
            quotaLimitDaily: 40,
            userDailyLimit: 5,
            minuteLimit: 5,
            usedToday: 2,
            minuteUsedCurrent: 1,
            configuredMode: 'mock',
            externalCallsAllowed: false,
            emergencyStopActive: true,
            quotaStoreStatus: 'UNAVAILABLE',
            totalCalls: 6,
            totalCallsToday: 3,
            avgLatencyMs: 520,
            successRate: 66.7,
            errorCount: 2,
            rateLimitErrorCount: 1,
            fallbackCount: 2,
            fallbackRate: 33.3,
            totalEstimatedTokens: 320,
            windowDays: days,
            timezone: 'UTC',
            byProvider: [
              { provider: 'GEMINI', count: 2 },
              { provider: 'MOCK', count: 2 },
              { provider: 'FALLBACK', count: 2 },
            ],
            dailySeries: [
              { date: '23/12', gemini: 2, mock: 2, fallback: 2, errorCount: 2, latencyMs: 520 },
            ],
            recentLogs: [
              {
                id: 901,
                featureType: 'ITINERARY_GENERATE',
                provider: 'FALLBACK',
                modelName: 'gemini-3.1-flash-lite',
                promptVersion: 'itinerary-v2',
                httpStatus: 429,
                latencyMs: 65,
                estimatedTokens: 45,
                errorCode: 'GEMINI_RATE_LIMITED',
                createdAt: '2026-12-23T02:15:00Z',
              },
            ],
          },
          message: 'OK',
          timestamp: '2026-12-23T02:20:00Z',
        });
      }),
    );

    loginAs('ADMIN');
    renderAt('/admin/ai-usage');

    expect(await screen.findByRole('heading', { name: 'Mức sử dụng AI' })).toBeInTheDocument();
    expect(await screen.findByText(/Khóa khẩn cấp AI đang bật/i)).toBeInTheDocument();
    expect(screen.getByText(/Redis quota không khả dụng/i)).toBeInTheDocument();
    expect(screen.getByText(/không gộp lượt MOCK/i)).toBeInTheDocument();
    expect(screen.getByText(/GEMINI_RATE_LIMITED/)).toBeInTheDocument();
    expect(screen.getByText(/itinerary-v2/)).toBeInTheDocument();
    expect(screen.getByText(/Lỗi 429: 1/)).toBeInTheDocument();

    // Đổi nhanh liên tiếp hai bộ lọc provider & featureType (tái hiện race searchParams) không làm rơi tham số
    act(() => {
      fireEvent.change(screen.getByLabelText('Lọc log AI theo nhà cung cấp'), {
        target: { value: 'FALLBACK' },
      });
      fireEvent.change(screen.getByLabelText('Lọc log AI theo chức năng'), {
        target: { value: 'ITINERARY_GENERATE' },
      });
    });
    await waitFor(() => {
      expect(
        capturedUrls.some(
          (u) =>
            u.searchParams.get('provider') === 'FALLBACK' &&
            u.searchParams.get('featureType') === 'ITINERARY_GENERATE',
        ),
      ).toBe(true);
    });

    // Đổi cửa sổ sang 1 ngày (trạng thái rỗng, không chia cho 0)
    await user.selectOptions(screen.getByLabelText('Khoảng thời gian thống kê AI'), '1');
    expect(await screen.findByText(/Chưa có nhật ký gọi AI/i)).toBeInTheDocument();

    // Mô phỏng lỗi 500 rồi thử lại thành công
    shouldFail = true;
    await user.selectOptions(screen.getByLabelText('Khoảng thời gian thống kê AI'), '14');
    expect(
      await screen.findByText('Lỗi tải thống kê AI', {}, { timeout: 3000 }),
    ).toBeInTheDocument();

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/GEMINI_RATE_LIMITED/)).toBeInTheDocument();
  });

  it('renders all 8 health components honestly with nullable latency/uptime, liveProbe distinction, and DOWN vs DEGRADED handling', async () => {
    const user = userEvent.setup();
    let dbDown = false;

    server.use(
      http.get(`${API}/admin/health`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              code: 'backend',
              name: 'Backend API',
              status: 'UP',
              latencyMs: 0,
              uptimePercent: null,
              liveProbe: true,
              detail: 'Spring Boot hoạt động bình thường',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'database',
              name: 'Cơ sở dữ liệu (MySQL)',
              status: dbDown ? 'DOWN' : 'UP',
              latencyMs: 5,
              uptimePercent: null,
              liveProbe: true,
              detail: dbDown
                ? 'Không thể kết nối tới cơ sở dữ liệu'
                : 'Kết nối cơ sở dữ liệu phản hồi bình thường',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'redis',
              name: 'Redis Cache & Quota',
              status: 'UP',
              latencyMs: 2,
              uptimePercent: null,
              liveProbe: true,
              detail: 'Kết nối Redis phản hồi PONG bình thường',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'reminders',
              name: 'Bộ lập lịch nhắc lịch',
              status: 'UP',
              latencyMs: null,
              uptimePercent: null,
              liveProbe: true,
              detail: 'Tác vụ nhắc lịch hoàn tất đúng chu kỳ',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'ai_gateway',
              name: 'Cổng AI (Gemini / Mock)',
              status: 'UP',
              latencyMs: null,
              uptimePercent: null,
              liveProbe: false,
              detail: 'Đang chạy chế độ mock cục bộ (0 VNĐ)',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'places_provider',
              name: 'Nguồn địa điểm (Catalog / OSM)',
              status: 'UP',
              latencyMs: null,
              uptimePercent: null,
              liveProbe: false,
              detail: 'Đang dùng danh mục địa điểm cục bộ',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'email_smtp',
              name: 'Dịch vụ Email / SMTP',
              status: 'UP',
              latencyMs: null,
              uptimePercent: null,
              liveProbe: false,
              detail: 'Đang dùng SMTP cục bộ (Mailpit)',
              checkedAt: '2026-12-23T02:30:00Z',
            },
            {
              code: 'weather_provider',
              name: 'Dịch vụ thời tiết',
              status: 'DEGRADED',
              latencyMs: null,
              uptimePercent: null,
              liveProbe: false,
              detail: 'Chưa tích hợp nhà cung cấp thời tiết trực tiếp (T106)',
              checkedAt: '2026-12-23T02:30:00Z',
            },
          ],
          message: 'OK',
          timestamp: '2026-12-23T02:30:00Z',
        }),
      ),
    );

    loginAs('ADMIN');
    renderAt('/admin/health');

    expect(await screen.findByText('Backend API')).toBeInTheDocument();
    expect(screen.getByText('Dịch vụ thời tiết')).toBeInTheDocument();
    // Không báo lỗi hệ thống chỉ vì weather_provider đang DEGRADED
    expect(screen.getByText(/Thành phần lõi ổn định/i)).toBeInTheDocument();
    expect(screen.queryByText(/99\.9/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Kiểm tra trực tiếp')).toHaveLength(4);
    expect(screen.getAllByText('Đánh giá cấu hình')).toHaveLength(4);

    // Khi DB gặp sự cố DOWN -> làm mới hiện cảnh báo sự cố rõ ràng
    dbDown = true;
    await user.click(screen.getByRole('button', { name: /Làm mới/i }));
    expect(await screen.findByText(/1 thành phần đang gặp sự cố/i)).toBeInTheDocument();
    expect(screen.getByText('Không thể kết nối tới cơ sở dữ liệu')).toBeInTheDocument();
  });

  it('filters AdminFeedbacksPage, shows anonymous user, preserves existing adminNote on status-only PATCH, clears note on empty string, and preserves input on PATCH error', async () => {
    const user = userEvent.setup();
    const capturedGetUrls: URL[] = [];
    const capturedPatches: Array<{ id: string; body: Record<string, unknown> }> = [];
    let patchShouldFail = false;

    const feedbackState = [
      {
        id: 101,
        userEmail: null as string | null,
        category: 'BUG' as const,
        rating: 4,
        message: 'Phản hồi từ tài khoản đã xóa cần xem xét',
        pagePath: '/app/calendar',
        status: 'NEW' as 'NEW' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED',
        adminNote: 'Ghi chú cũ cần giữ nguyên' as string | null,
        createdAt: '2026-12-23T01:00:00Z',
        updatedAt: '2026-12-23T01:00:00Z',
      },
    ];

    server.use(
      http.get(`${API}/admin/feedbacks`, ({ request }) => {
        capturedGetUrls.push(new URL(request.url));
        return HttpResponse.json({
          success: true,
          data: {
            items: feedbackState.map((item) => ({ ...item })),
            page: 0,
            size: 10,
            totalItems: feedbackState.length,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: '2026-12-23T02:00:00Z',
        });
      }),
      http.patch(`${API}/admin/feedbacks/:id`, async ({ params, request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedPatches.push({ id: String(params.id), body });
        if (patchShouldFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Không thể lưu cập nhật phản hồi' },
              timestamp: '2026-12-23T02:00:00Z',
            },
            { status: 500 },
          );
        }
        const target = feedbackState[0];
        target.status = body.status as typeof target.status;
        if ('adminNote' in body && body.adminNote !== null) {
          const raw = String(body.adminNote).trim();
          target.adminNote = raw.length > 0 ? raw : null;
        }
        return HttpResponse.json({
          success: true,
          data: { ...target },
          message: 'Đã cập nhật trạng thái phản hồi',
          timestamp: '2026-12-23T02:05:00Z',
        });
      }),
    );

    loginAs('ADMIN');
    renderAt('/admin/feedbacks');

    expect(await screen.findByText('Phản hồi từ tài khoản đã xóa cần xem xét')).toBeInTheDocument();
    expect(screen.getByText('Người dùng đã xóa / Ẩn danh')).toBeInTheDocument();

    // Kiểm tra các bộ lọc đồng bộ gửi đúng query params (bao gồm múi giờ VN -> UTC)
    await user.selectOptions(screen.getByLabelText('Lọc phản hồi theo phân loại'), 'BUG');
    await user.selectOptions(screen.getByLabelText('Lọc phản hồi theo đánh giá'), '4');
    await user.type(screen.getByLabelText('Từ ngày'), '2026-12-23');
    await user.type(screen.getByLabelText('Đến ngày'), '2026-12-23');
    await waitFor(() => {
      expect(
        capturedGetUrls.some(
          (u) =>
            u.searchParams.get('category') === 'BUG' &&
            u.searchParams.get('rating') === '4' &&
            u.searchParams.get('from') === '2026-12-22T17:00:00.000Z' &&
            u.searchParams.get('to') === '2026-12-23T16:59:59.999Z',
        ),
      ).toBe(true);
    });

    // 1. Chỉ đổi status mà không sửa ghi chú -> KHÔNG gửi adminNote trong payload để giữ nguyên ghi chú cũ
    await user.click(screen.getByRole('button', { name: 'Xử lý' }));
    const dialog1 = screen.getByRole('dialog');
    await user.selectOptions(within(dialog1).getByLabelText('Trạng thái xử lý'), 'IN_REVIEW');
    await user.click(within(dialog1).getByRole('button', { name: 'Lưu trạng thái phản hồi' }));

    await waitFor(() => expect(capturedPatches).toHaveLength(1));
    expect(capturedPatches[0].body).toEqual({ status: 'IN_REVIEW' });
    expect('adminNote' in capturedPatches[0].body).toBe(false);

    // 2. Xóa trắng ghi chú -> gửi adminNote: "" tường minh để xóa trên backend
    await user.click(screen.getByRole('button', { name: 'Xử lý' }));
    const dialog2 = screen.getByRole('dialog');
    const noteBox = within(dialog2).getByLabelText('Ghi chú quản trị');
    expect(noteBox).toHaveValue('Ghi chú cũ cần giữ nguyên');
    await user.clear(noteBox);
    expect(within(dialog2).getByText(/Ghi chú cũ sẽ bị xóa khi lưu/i)).toBeInTheDocument();
    await user.click(within(dialog2).getByRole('button', { name: 'Lưu trạng thái phản hồi' }));

    await waitFor(() => expect(capturedPatches).toHaveLength(2));
    expect(capturedPatches[1].body).toEqual({ status: 'IN_REVIEW', adminNote: '' });

    // 3. Khi PATCH thất bại -> không đóng dialog, hiện thông báo lỗi và giữ nguyên nội dung admin đã gõ
    patchShouldFail = true;
    await user.click(screen.getByRole('button', { name: 'Xử lý' }));
    const dialog3 = screen.getByRole('dialog');
    await user.selectOptions(within(dialog3).getByLabelText('Trạng thái xử lý'), 'RESOLVED');
    await user.type(within(dialog3).getByLabelText('Ghi chú quản trị'), 'Ghi chú mới cần giữ khi lỗi');
    await user.click(within(dialog3).getByRole('button', { name: 'Lưu trạng thái phản hồi' }));

    expect(await within(dialog3).findByText('Không thể lưu cập nhật phản hồi')).toBeInTheDocument();
    expect(within(dialog3).getByLabelText('Ghi chú quản trị')).toHaveValue('Ghi chú mới cần giữ khi lỗi');
  });

  it('submits PilotFeedbackModal cleanly with sanitized pagePath, validates length, blocks double submit, and preserves input on error', async () => {
    const user = userEvent.setup();
    const submittedPayloads: Array<Record<string, unknown>> = [];
    let releaseRequest: (() => void) | undefined;
    let shouldFail = true;

    server.use(
      http.post(`${API}/feedbacks`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        submittedPayloads.push(body);
        if (shouldFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Không thể gửi phản hồi lúc này' },
              timestamp: '2026-12-23T02:00:00Z',
            },
            { status: 500 },
          );
        }
        await new Promise<void>((resolve) => {
          releaseRequest = resolve;
        });
        return HttpResponse.json(
          {
            success: true,
            data: {
              id: 301,
              userEmail: 'user@groupsync.vn',
              category: body.category ?? 'OTHER',
              rating: body.rating ?? null,
              message: body.message,
              pagePath: body.pagePath ?? null,
              status: 'NEW',
              adminNote: null,
              createdAt: '2026-12-23T02:10:00Z',
              updatedAt: '2026-12-23T02:10:00Z',
            },
            message: 'Đã gửi phản hồi thành công',
            timestamp: '2026-12-23T02:10:00Z',
          },
          { status: 201 },
        );
      }),
    );

    const onClose = vi.fn();
    loginAs('USER', 5, 'user@groupsync.vn');
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/calendar?token=secret-jwt#day']}>
          <PilotFeedbackModal open onClose={onClose} />
        </MemoryRouter>
      </AppProviders>,
    );

    const textarea = screen.getByLabelText(/Nội dung góp ý/i);
    // Quá ngắn -> báo lỗi validation cục bộ, không gọi API
    await user.type(textarea, 'Quá ngắn');
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(screen.getByText(/tối thiểu 10 ký tự/i)).toBeInTheDocument();
    expect(submittedPayloads).toHaveLength(0);

    // Nhập hợp lệ nhưng API lỗi -> hiện lỗi và giữ nguyên nội dung đã gõ
    await user.clear(textarea);
    await user.type(textarea, '  Trải nghiệm lịch nhóm mượt mà, cần thêm phím tắt  ');
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Không thể gửi phản hồi lúc này')).toBeInTheDocument();
    expect(textarea).toHaveValue('  Trải nghiệm lịch nhóm mượt mà, cần thêm phím tắt  ');
    expect(onClose).not.toHaveBeenCalled();

    // Bấm gửi liên tục 2 lần khi API đang xử lý -> chỉ gửi đúng 1 request, pagePath bỏ sạch query & hash
    shouldFail = false;
    const submitBtn = screen.getByRole('button', { name: 'Gửi phản hồi' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(submittedPayloads).toHaveLength(2));
    expect(submittedPayloads[1]).toEqual({
      category: 'UX',
      rating: 5,
      message: 'Trải nghiệm lịch nhóm mượt mà, cần thêm phím tắt',
      pagePath: '/app/calendar',
    });

    act(() => {
      releaseRequest?.();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('activates all three T88 Admin routes and PilotFeedbackModal in real API mode without preview placeholder', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_MODE', 'real');
    try {
      const [
        { AppProviders: RealProviders },
        { AppRoutes: RealRoutes },
        { PilotFeedbackModal: RealFeedbackModal },
        { useAuthStore: realAuth },
      ] = await Promise.all([
        import('@/app/providers/AppProviders'),
        import('@/app/router/AppRouter'),
        import('@/components/feedback/PilotFeedbackModal'),
        import('@/stores/authStore'),
      ]);

      realAuth.getState().setSession(
        {
          id: 99,
          email: 'admin@groupsync.vn',
          fullName: 'Quản trị viên',
          role: 'ADMIN',
          timezone: 'Asia/Ho_Chi_Minh',
        },
        'real-mode-admin-jwt',
      );

      for (const route of ['/admin/ai-usage', '/admin/health', '/admin/feedbacks']) {
        const view = render(
          <RealProviders>
            <MemoryRouter initialEntries={[route]}>
              <RealRoutes />
            </MemoryRouter>
          </RealProviders>,
        );
        expect(screen.queryByText(/Chức năng này chưa khả dụng/i)).not.toBeInTheDocument();
        view.unmount();
      }

      const modalView = render(
        <RealProviders>
          <MemoryRouter initialEntries={['/app/dashboard']}>
            <RealFeedbackModal open onClose={() => {}} />
          </MemoryRouter>
        </RealProviders>,
      );
      expect(screen.queryByText(/Chức năng gửi phản hồi chưa khả dụng/i)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Gửi phản hồi' })).toBeInTheDocument();
      modalView.unmount();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
