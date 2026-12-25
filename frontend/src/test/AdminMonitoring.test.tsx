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
              detail: 'Dịch vụ thời tiết chưa được tích hợp (giữ ngân sách 0 VNĐ).',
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
    expect(screen.queryByText(/\bT106\b|\bT53\b/)).not.toBeInTheDocument();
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
  }, 15_000);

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

  it('keeps MSW admin mocks aligned with backend T87 contract (REV-01 & REV-08)', async () => {
    const { mockDb } = await import('@/mocks/db');

    // REV-01: weather_provider trong mockDb không chứa mã task nội bộ T106/T53
    const weatherHealth = mockDb.serviceHealth.find((item) => item.code === 'weather_provider');
    expect(weatherHealth?.status).toBe('DEGRADED');
    expect(weatherHealth?.detail).not.toMatch(/T106|T53/);

    // REV-08: seed audit log dùng đúng mã FEEDBACK_UPDATED theo backend T87
    expect(mockDb.auditLogs.some((log) => log.action === 'FEEDBACK_REVIEWED')).toBe(false);
    expect(mockDb.auditLogs.some((log) => log.action === 'FEEDBACK_UPDATED')).toBe(true);

    // REV-08: dashboard aiCallsToday phản ánh totalCallsToday (không nhầm với usedToday của Gemini)
    const dashRes = await fetch(`${API}/admin/dashboard`);
    expect(dashRes.status).toBe(200);
    const dashJson = (await dashRes.json()) as { data: { aiCallsToday: number } };
    expect(dashJson.data.aiCallsToday).toBe(mockDb.aiUsage.totalCallsToday);

    // REV-08: alias POST /feedback hoạt động giống /feedbacks và làm sạch pagePath
    const aliasRes = await fetch(`${API}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'UX',
        rating: null,
        message: 'Kiểm thử alias POST /feedback đồng bộ với backend',
        pagePath: '/app/groups?token=secret#tab',
      }),
    });
    expect(aliasRes.status).toBe(201);
    const aliasJson = (await aliasRes.json()) as {
      data: { id: number; pagePath: string | null; rating: number | null; status: string };
    };
    expect(aliasJson.data.pagePath).toBe('/app/groups');
    expect(aliasJson.data.rating).toBeNull();
    expect(aliasJson.data.status).toBe('NEW');
    // Dọn bản ghi tạm khỏi mockDb để không ảnh hưởng test khác
    const createdIdx = mockDb.feedbacks.findIndex((f) => f.id === aliasJson.data.id);
    if (createdIdx >= 0) mockDb.feedbacks.splice(createdIdx, 1);

    // REV-08: GET /admin/feedbacks trả 400 VALIDATION_ERROR với tham số sai biên hoặc không hợp lệ
    for (const badQuery of [
      '?page=-1',
      '?size=0',
      '?size=101',
      '?status=UNKNOWN',
      '?category=INVALID',
      '?rating=0',
      '?rating=6',
      '?sort=passwordHash,asc',
      '?from=2026-12-25&to=2026-12-20',
      '?from=bad-date',
      `?search=${'a'.repeat(256)}`,
    ]) {
      const badRes = await fetch(`${API}/admin/feedbacks${badQuery}`);
      expect(badRes.status, badQuery).toBe(400);
      const badJson = (await badRes.json()) as { error?: { code?: string } };
      expect(badJson.error?.code, badQuery).toBe('VALIDATION_ERROR');
    }
  });

  it('shows updating indicator on AdminAiUsagePage when filters change slowly and keeps filters interactive (REV-02)', async () => {
    const user = userEvent.setup();
    const buildAiUsagePayload = (overrides: Record<string, unknown> = {}) => ({
      quotaLimitDaily: 40,
      userDailyLimit: 5,
      minuteLimit: 5,
      usedToday: 1,
      minuteUsedCurrent: 0,
      configuredMode: 'mock',
      externalCallsAllowed: false,
      emergencyStopActive: false,
      quotaStoreStatus: 'UP',
      totalCalls: 42,
      totalCallsToday: 3,
      avgLatencyMs: 180,
      successRate: 100,
      errorCount: 0,
      rateLimitErrorCount: 0,
      fallbackCount: 0,
      fallbackRate: 0,
      totalEstimatedTokens: 200,
      windowDays: 7,
      timezone: 'UTC',
      byProvider: [
        { provider: 'GEMINI', count: 1 },
        { provider: 'MOCK', count: 41 },
        { provider: 'FALLBACK', count: 0 },
      ],
      dailySeries: [
        { date: '23/12', gemini: 1, mock: 2, fallback: 0, errorCount: 0, latencyMs: 180 },
      ],
      recentLogs: [
        {
          id: 901,
          featureType: 'RECOMMENDATION',
          provider: 'MOCK',
          modelName: 'mock',
          promptVersion: 'recommendation-v1',
          httpStatus: 200,
          latencyMs: 12,
          estimatedTokens: 0,
          errorCode: null,
          createdAt: '2026-12-23T01:00:00Z',
        },
      ],
      ...overrides,
    });
    let releaseSlow14: (() => void) | undefined;
    let releaseFastGemini: (() => void) | undefined;

    server.use(
      http.get(`${API}/admin/ai-usage`, async ({ request }) => {
        const url = new URL(request.url);
        const days = Number(url.searchParams.get('days') || '7');
        const provider = url.searchParams.get('provider') || '';

        if (days === 14 && !provider) {
          await new Promise<void>((resolve) => {
            releaseSlow14 = resolve;
          });
          return HttpResponse.json({
            success: true,
            data: buildAiUsagePayload({ windowDays: 14, totalCalls: 99, usedToday: 3 }),
            message: 'OK',
            timestamp: '2026-12-23T02:01:00Z',
          });
        }

        if (days === 14 && provider === 'GEMINI') {
          await new Promise<void>((resolve) => {
            releaseFastGemini = resolve;
          });
          return HttpResponse.json({
            success: true,
            data: buildAiUsagePayload({
              windowDays: 14,
              totalCalls: 18,
              usedToday: 3,
              recentLogs: [],
            }),
            message: 'OK',
            timestamp: '2026-12-23T02:02:00Z',
          });
        }

        return HttpResponse.json({
          success: true,
          data: buildAiUsagePayload({ windowDays: 7, totalCalls: 42, usedToday: 1 }),
          message: 'OK',
          timestamp: '2026-12-23T02:00:00Z',
        });
      }),
    );

    loginAs('ADMIN');
    renderAt('/admin/ai-usage');

    try {
      expect(await screen.findByText('42')).toBeInTheDocument();

      // Đổi khoảng ngày sang 14 (request chậm): hiển thị "Đang cập nhật..." nhưng giữ nguyên dropdown
      const daysSelect = screen.getByLabelText('Khoảng thời gian thống kê AI');
      await user.selectOptions(daysSelect, '14');

      expect(await screen.findByText(/Đang cập nhật/i)).toBeInTheDocument();
      expect(screen.getByLabelText('Lọc log AI theo nhà cung cấp')).toBeInTheDocument();
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

      // Đổi tiếp sang lọc GEMINI khi request 14 ngày trước chưa về
      await user.selectOptions(screen.getByLabelText('Lọc log AI theo nhà cung cấp'), 'GEMINI');

      await waitFor(() => expect(releaseFastGemini).toBeDefined());
      act(() => {
        releaseFastGemini?.();
      });

      expect(await screen.findByText('18')).toBeInTheDocument();
      expect(await screen.findByText('Chưa có nhật ký gọi AI phù hợp')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText(/Đang cập nhật/i)).not.toBeInTheDocument();
      });

      // Giải phóng request cũ (days=14 không lọc) sau đó -> không được ghi đè kết quả mới
      act(() => {
        releaseSlow14?.();
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.getByText('18')).toBeInTheDocument();
      expect(screen.queryByText('99')).not.toBeInTheDocument();
    } finally {
      releaseSlow14?.();
      releaseFastGemini?.();
    }
  });

  it('ignores whitespace-only adminNote edits in AdminFeedbacksPage while still supporting explicit clearing (REV-06)', async () => {
    const user = userEvent.setup();
    const capturedPatches: Array<Record<string, unknown>> = [];
    const feedbackState = [
      {
        id: 501,
        userEmail: 'empty-note@groupsync.vn',
        category: 'UX' as const,
        rating: 5,
        message: 'Phản hồi chưa có ghi chú quản trị ban đầu',
        pagePath: '/app/dashboard',
        status: 'NEW' as const,
        adminNote: null as string | null,
        createdAt: '2026-12-23T01:00:00Z',
        updatedAt: '2026-12-23T01:00:00Z',
      },
      {
        id: 502,
        userEmail: 'has-note@groupsync.vn',
        category: 'BUG' as const,
        rating: 4,
        message: 'Phản hồi đã có ghi chú quản trị cần kiểm tra khoảng trắng',
        pagePath: '/app/groups',
        status: 'IN_REVIEW' as const,
        adminNote: 'Ghi chú ban đầu' as string | null,
        createdAt: '2026-12-23T01:10:00Z',
        updatedAt: '2026-12-23T01:10:00Z',
      },
    ];

    server.use(
      http.get(`${API}/admin/feedbacks`, () =>
        HttpResponse.json({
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
        }),
      ),
      http.patch(`${API}/admin/feedbacks/:id`, async ({ params, request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        capturedPatches.push({ id: Number(params.id), ...body });
        const target = feedbackState.find((item) => item.id === Number(params.id));
        if (target) {
          target.status = body.status as typeof target.status;
          if ('adminNote' in body && body.adminNote !== null) {
            const trimmed = String(body.adminNote).trim();
            target.adminNote = trimmed.length > 0 ? trimmed : null;
          }
        }
        return HttpResponse.json({
          success: true,
          data: target,
          message: 'Đã cập nhật trạng thái phản hồi',
          timestamp: '2026-12-23T02:05:00Z',
        });
      }),
    );

    loginAs('ADMIN');
    renderAt('/admin/feedbacks');

    expect(await screen.findByText('Phản hồi chưa có ghi chú quản trị ban đầu')).toBeInTheDocument();

    // 1. Ghi chú ban đầu rỗng + chỉ gõ dấu cách -> không coi là thay đổi, nút Lưu phải bị disabled
    const actionButtons = screen.getAllByRole('button', { name: 'Xử lý' });
    await user.click(actionButtons[0]);
    const dialog1 = screen.getByRole('dialog');
    await user.type(within(dialog1).getByLabelText('Ghi chú quản trị'), '     ');
    expect(within(dialog1).getByRole('button', { name: 'Lưu trạng thái phản hồi' })).toBeDisabled();
    expect(within(dialog1).queryByText(/Ghi chú cũ sẽ bị xóa khi lưu/i)).not.toBeInTheDocument();
    expect(capturedPatches).toHaveLength(0);
    await user.click(within(dialog1).getByRole('button', { name: 'Hủy' }));
    // Nếu có modal bỏ thay đổi thì xác nhận đóng
    const discardBtn = screen.queryByRole('button', { name: 'Bỏ thay đổi' });
    if (discardBtn) await user.click(discardBtn);

    // 2. Ghi chú ban đầu có nội dung + chỉ thêm khoảng trắng đầu/cuối -> không coi là đổi ghi chú
    await user.click(screen.getAllByRole('button', { name: 'Xử lý' })[1]);
    const dialog2 = screen.getByRole('dialog');
    const noteBox2 = within(dialog2).getByLabelText('Ghi chú quản trị');
    await user.clear(noteBox2);
    await user.type(noteBox2, '  Ghi chú ban đầu  ');
    expect(within(dialog2).getByRole('button', { name: 'Lưu trạng thái phản hồi' })).toBeDisabled();

    // Đổi trạng thái khi ghi chú chỉ khác khoảng trắng -> gửi PATCH KHÔNG chứa adminNote để giữ nguyên ghi chú cũ
    await user.selectOptions(within(dialog2).getByLabelText('Trạng thái xử lý'), 'RESOLVED');
    await user.click(within(dialog2).getByRole('button', { name: 'Lưu trạng thái phản hồi' }));
    await waitFor(() => expect(capturedPatches).toHaveLength(1));
    expect(capturedPatches[0]).toEqual({ id: 502, status: 'RESOLVED' });
    expect('adminNote' in capturedPatches[0]).toBe(false);

    // 3. Ghi chú ban đầu có nội dung + xóa thành khoảng trắng -> vẫn xóa tường minh bằng adminNote: ""
    await user.click(screen.getAllByRole('button', { name: 'Xử lý' })[1]);
    const dialog3 = screen.getByRole('dialog');
    const noteBox3 = within(dialog3).getByLabelText('Ghi chú quản trị');
    await user.clear(noteBox3);
    await user.type(noteBox3, '   ');
    expect(within(dialog3).getByText(/Ghi chú cũ sẽ bị xóa khi lưu/i)).toBeInTheDocument();
    await user.click(within(dialog3).getByRole('button', { name: 'Lưu trạng thái phản hồi' }));
    await waitFor(() => expect(capturedPatches).toHaveLength(2));
    expect(capturedPatches[1]).toEqual({ id: 502, status: 'RESOLVED', adminNote: '' });
  }, 15_000);

  it('clears stale API error in PilotFeedbackModal on field edit and reopen without dropping input (REV-07)', async () => {
    const user = userEvent.setup();
    let attempt = 0;

    server.use(
      http.post(`${API}/feedbacks`, async ({ request }) => {
        attempt += 1;
        const body = (await request.json()) as Record<string, unknown>;
        if (attempt <= 3) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: `Lỗi máy chủ lần ${attempt}` },
              timestamp: '2026-12-23T02:00:00Z',
            },
            { status: 500 },
          );
        }
        return HttpResponse.json(
          {
            success: true,
            data: {
              id: 777,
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

    const { rerender } = render(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/dashboard']}>
          <PilotFeedbackModal open onClose={onClose} />
        </MemoryRouter>
      </AppProviders>,
    );

    const textarea = screen.getByLabelText(/Nội dung góp ý/i);
    await user.type(textarea, 'Nội dung phản hồi kiểm thử lỗi cũ modal REV-07');
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Lỗi máy chủ lần 1')).toBeInTheDocument();

    // 1. Sửa nội dung -> thông báo lỗi API cũ biến mất ngay nhưng nội dung vẫn giữ nguyên
    await user.type(textarea, ' bổ sung');
    expect(screen.queryByText('Lỗi máy chủ lần 1')).not.toBeInTheDocument();
    expect(textarea).toHaveValue('Nội dung phản hồi kiểm thử lỗi cũ modal REV-07 bổ sung');

    // 2. Gửi lại gặp lỗi lần 2 -> đổi phân loại -> lỗi cũ cũng biến mất
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Lỗi máy chủ lần 2')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Phân loại phản hồi'), 'BUG');
    expect(screen.queryByText('Lỗi máy chủ lần 2')).not.toBeInTheDocument();

    // 3. Gửi lại gặp lỗi lần 3 -> đóng mở lại modal từ props -> không còn lỗi cũ
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    expect(await screen.findByText('Lỗi máy chủ lần 3')).toBeInTheDocument();

    rerender(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/dashboard']}>
          <PilotFeedbackModal open={false} onClose={onClose} />
        </MemoryRouter>
      </AppProviders>,
    );
    rerender(
      <AppProviders>
        <MemoryRouter initialEntries={['/app/dashboard']}>
          <PilotFeedbackModal open onClose={onClose} />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(screen.queryByText('Lỗi máy chủ lần 3')).not.toBeInTheDocument();

    // 4. Gửi lại lần 4 thành công -> gọi onClose
    await user.click(screen.getByRole('button', { name: 'Gửi phản hồi' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
