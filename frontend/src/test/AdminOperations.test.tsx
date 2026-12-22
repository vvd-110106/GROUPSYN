import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRoutes } from '@/app/router/AppRouter';
import { handlers } from '@/mocks/handlers';
import { useAuthStore } from '@/stores/authStore';
import { formatDateTimeInTimeZone, localDateToUtcRange } from '@/utils/format';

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

function loginAsAdmin(id = 99, email = 'admin@groupsync.vn') {
  useAuthStore.getState().setSession(
    {
      id,
      email,
      fullName: 'Quản trị viên',
      role: 'ADMIN',
      timezone: 'Asia/Ho_Chi_Minh',
    },
    `test-admin-jwt-${id}`,
  );
}

describe('T86 + DX-FE-01 Admin Dashboard, Groups Metadata & Audit Logs', () => {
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

  it('renders Admin Dashboard KPIs, UTC timezone convention, and empty audit state', async () => {
    server.use(
      http.get(`${API}/admin/dashboard`, () =>
        HttpResponse.json({
          success: true,
          data: {
            totalUsers: 12,
            activeUsers: 10,
            lockedUsers: 2,
            totalGroups: 4,
            aiCallsToday: 0,
            newFeedbackCount: 1,
            dailyTrend: [
              { date: '13/12', newUsers: 0, aiCalls: 0 },
              { date: '14/12', newUsers: 0, aiCalls: 0 },
              { date: '15/12', newUsers: 0, aiCalls: 0 },
              { date: '16/12', newUsers: 0, aiCalls: 0 },
              { date: '17/12', newUsers: 0, aiCalls: 0 },
              { date: '18/12', newUsers: 0, aiCalls: 0 },
              { date: '19/12', newUsers: 0, aiCalls: 0 },
            ],
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        }),
      ),
      http.get(`${API}/admin/audit-logs`, () =>
        HttpResponse.json({
          success: true,
          data: { items: [], page: 0, size: 5, totalItems: 0, totalPages: 0 },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        }),
      ),
    );

    loginAsAdmin();
    renderAt('/admin/dashboard');

    expect(await screen.findByText(/10 đang hoạt động/)).toBeInTheDocument();
    expect(
      screen.getByText(/Thống kê trong ngày và xu hướng 7 ngày tính theo mốc UTC/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Chưa có nhật ký quản trị nào/i)).toBeInTheDocument();
    expect(screen.getByText(/Chưa có lượt gọi AI hoặc người dùng mới/i)).toBeInTheDocument();
  });

  it('handles partial error when KPI succeeds and Audit Logs fails, then recovers on retry', async () => {
    const user = userEvent.setup();
    let auditFail = true;
    server.use(
      http.get(`${API}/admin/dashboard`, () =>
        HttpResponse.json({
          success: true,
          data: {
            totalUsers: 18,
            activeUsers: 15,
            lockedUsers: 3,
            totalGroups: 5,
            aiCallsToday: 2,
            newFeedbackCount: 0,
            dailyTrend: [{ date: '19/12', newUsers: 2, aiCalls: 2 }],
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        }),
      ),
      http.get(`${API}/admin/audit-logs`, () => {
        if (auditFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải nhật ký quản trị' },
              timestamp: '2026-12-19T00:00:00Z',
            },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                id: 90,
                actorEmail: 'admin@groupsync.vn',
                action: 'SESSION_REVOKED',
                targetType: 'USER',
                targetId: 12,
                reason: 'Thu hồi phiên khẩn cấp',
                createdAt: '2026-12-19T02:00:00Z',
              },
            ],
            page: 0,
            size: 5,
            totalItems: 1,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/dashboard');

    expect(await screen.findByText(/15 đang hoạt động/)).toBeInTheDocument();
    expect(
      await screen.findByText('Lỗi tải nhật ký quản trị', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Thử lại' })).toHaveLength(1);

    auditFail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Thu hồi phiên khẩn cấp')).toBeInTheDocument();
    expect(screen.getByText('Thu hồi phiên')).toBeInTheDocument();
  });

  it('handles partial error when KPI fails without duplicate ErrorState while Audit Logs remains usable, and handles both failing', async () => {
    const user = userEvent.setup();
    let statsFail = true;
    let logsFail = false;

    server.use(
      http.get(`${API}/admin/dashboard`, () => {
        if (statsFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải số liệu tổng quan' },
              timestamp: '2026-12-19T00:00:00Z',
            },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            totalUsers: 22,
            activeUsers: 20,
            lockedUsers: 2,
            totalGroups: 6,
            aiCallsToday: 1,
            newFeedbackCount: 1,
            dailyTrend: [{ date: '19/12', newUsers: 1, aiCalls: 1 }],
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
      http.get(`${API}/admin/audit-logs`, () => {
        if (logsFail) {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải nhật ký gần đây' },
              timestamp: '2026-12-19T00:00:00Z',
            },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                id: 91,
                actorEmail: 'admin@groupsync.vn',
                action: 'USER_LOCKED',
                targetType: 'USER',
                targetId: 33,
                reason: 'Nhật ký vẫn hoạt động bình thường',
                createdAt: '2026-12-19T03:00:00Z',
              },
            ],
            page: 0,
            size: 5,
            totalItems: 1,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    const firstView = renderAt('/admin/dashboard');

    expect(await screen.findByText('Nhật ký vẫn hoạt động bình thường')).toBeInTheDocument();
    expect(
      await screen.findByText('Lỗi tải số liệu tổng quan', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    // Không hiển thị hai ErrorState trùng nhau cho cùng một request /admin/dashboard bị lỗi.
    expect(screen.getAllByText('Lỗi tải số liệu tổng quan')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Thử lại' })).toHaveLength(1);

    statsFail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/20 đang hoạt động/)).toBeInTheDocument();
    firstView.unmount();

    // Khi cả hai API cùng lỗi -> mỗi khu vực hiển thị đúng một ErrorState riêng biệt.
    statsFail = true;
    logsFail = true;
    renderAt('/admin/dashboard');
    expect(
      await screen.findByText('Lỗi tải số liệu tổng quan', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Lỗi tải nhật ký gần đây', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Thử lại' })).toHaveLength(2);
  });

  it('sends server-side search, status, sort, pagination for Admin Groups, preserves server order, resets page on filter change, and ignores slower stale responses', async () => {
    const user = userEvent.setup();
    const capturedUrls: URL[] = [];
    let releaseSlowSearch: (() => void) | undefined;

    server.use(
      http.get(`${API}/admin/groups`, async ({ request }) => {
        const url = new URL(request.url);
        capturedUrls.push(url);
        const search = url.searchParams.get('search') ?? '';
        const status = url.searchParams.get('status') ?? '';
        const sort = url.searchParams.get('sort') ?? 'createdAt,desc';
        const page = Number(url.searchParams.get('page') ?? '0');

        if (search === 'cham') {
          await new Promise<void>((resolve) => {
            releaseSlowSearch = resolve;
          });
          return HttpResponse.json({
            success: true,
            data: {
              items: [
                {
                  id: 500,
                  name: 'Nhóm cũ trả về chậm',
                  ownerEmail: 'slow@groupsync.vn',
                  memberCount: 1,
                  status: 'ACTIVE',
                  createdAt: '2026-12-01T00:00:00Z',
                },
              ],
              page: 0,
              size: 10,
              totalItems: 1,
              totalPages: 1,
            },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          });
        }

        if (search === 'cham2') {
          return HttpResponse.json({
            success: true,
            data: {
              items: [
                {
                  id: 501,
                  name: 'Nhóm mới trả về nhanh',
                  ownerEmail: 'fast@groupsync.vn',
                  memberCount: 9,
                  status: 'ACTIVE',
                  createdAt: '2026-12-19T00:00:00Z',
                },
              ],
              page: 0,
              size: 10,
              totalItems: 1,
              totalPages: 1,
            },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          });
        }

        // Trả thứ tự cố ý ngược alphabet để xác minh FE tuyệt đối không tự sort lại phía client.
        const items =
          status === 'ARCHIVED'
            ? [
                {
                  id: 30,
                  name: 'Nhóm Lưu trữ A',
                  ownerEmail: 'archive@groupsync.vn',
                  memberCount: 2,
                  status: 'ARCHIVED',
                  createdAt: '2026-12-05T08:00:00Z',
                },
              ]
            : page === 1
              ? [
                  {
                    id: 11,
                    name: 'Nhóm Trang Hai',
                    ownerEmail: 'page2@groupsync.vn',
                    memberCount: 3,
                    status: 'ACTIVE',
                    createdAt: '2026-12-09T08:00:00Z',
                  },
                ]
              : [
                  {
                    id: 2,
                    name: 'Zeta Đứng Đầu Từ Server',
                    ownerEmail: 'zeta@groupsync.vn',
                    memberCount: 12,
                    status: 'ACTIVE',
                    createdAt: '2026-12-10T08:00:00Z',
                  },
                  {
                    id: 1,
                    name: 'Alpha Đứng Sau Từ Server',
                    ownerEmail: 'alpha@groupsync.vn',
                    memberCount: 4,
                    status: 'ACTIVE',
                    createdAt: '2026-12-18T08:00:00Z',
                  },
                ];

        return HttpResponse.json({
          success: true,
          data: {
            items,
            page,
            size: 10,
            totalItems: status === 'ARCHIVED' ? 1 : 11,
            totalPages: status === 'ARCHIVED' ? 1 : 2,
          },
          message: `sorted:${sort}`,
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/groups');

    // Kiểm tra thứ tự từ server được giữ nguyên (Zeta trước Alpha dù createdAt Alpha mới hơn)
    const links = await screen.findAllByRole('link', { name: /Đứng .* Từ Server/ });
    expect(links.map((el) => el.textContent)).toEqual([
      'Zeta Đứng Đầu Từ Server',
      'Alpha Đứng Sau Từ Server',
    ]);
    expect(
      screen.getByText(
        (_, el) => el?.tagName === 'SPAN' && /Tổng cộng:\s*11\s*nhóm/i.test(el.textContent ?? ''),
      ),
    ).toBeInTheDocument();

    // Sang trang 2 rồi đổi bộ lọc trạng thái -> page phải đặt lại về 0
    await user.click(screen.getByRole('button', { name: 'Sau' }));
    expect(await screen.findByText('Nhóm Trang Hai')).toBeInTheDocument();

    const statusSelect = screen.getByLabelText('Lọc nhóm theo trạng thái');
    await user.selectOptions(statusSelect, 'ARCHIVED');
    expect(await screen.findByText('Nhóm Lưu trữ A')).toBeInTheDocument();
    expect(
      capturedUrls.some(
        (u) => u.searchParams.get('status') === 'ARCHIVED' && u.searchParams.get('page') === '0',
      ),
    ).toBe(true);

    // Đổi sắp xếp sang memberCount gửi sort=memberCount,asc lên server và cập nhật aria-sort
    await user.click(screen.getByRole('button', { name: 'Số thành viên' }));
    await waitFor(() => {
      expect(
        capturedUrls.some(
          (u) =>
            u.searchParams.get('sort') === 'memberCount,asc' && u.searchParams.get('page') === '0',
        ),
      ).toBe(true);
    });
    expect(screen.getByRole('columnheader', { name: 'Số thành viên' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await user.click(screen.getByRole('button', { name: 'Số thành viên' }));
    await waitFor(() => {
      expect(
        screen.getByRole('columnheader', { name: 'Số thành viên' }),
      ).toHaveAttribute('aria-sort', 'descending');
    });

    // Xóa bộ lọc khôi phục mặc định và không gửi request thừa vì query mặc định vẫn còn trong cache
    const requestCountBeforeReset = capturedUrls.length;
    await user.click(screen.getByRole('button', { name: /Xóa bộ lọc/i }));
    expect(await screen.findByText('Zeta Đứng Đầu Từ Server')).toBeInTheDocument();
    expect(statusSelect).toHaveValue('');
    expect(screen.queryByRole('button', { name: /Xóa bộ lọc/i })).not.toBeInTheDocument();
    expect(capturedUrls.length).toBe(requestCountBeforeReset);

    // Debounce & Race condition: gõ nhanh "cham" chỉ gọi 1 request (không gọi từng phím c/ch/cha),
    // sau đó gõ thêm "2" thì request "cham" trả về chậm không được ghi đè UI.
    const searchBox = screen.getByRole('searchbox');
    const callsBeforeType = capturedUrls.length;
    await user.type(searchBox, 'cham');
    await waitFor(
      () => {
        expect(capturedUrls.some((u) => u.searchParams.get('search') === 'cham')).toBe(true);
      },
      { timeout: 1500 },
    );
    const searchRequestsAfterCham = capturedUrls
      .slice(callsBeforeType)
      .map((u) => u.searchParams.get('search'));
    expect(searchRequestsAfterCham).toEqual(['cham']);

    await user.type(searchBox, '2');
    expect(await screen.findByText('Nhóm mới trả về nhanh', {}, { timeout: 1500 })).toBeInTheDocument();
    releaseSlowSearch?.();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText('Nhóm mới trả về nhanh')).toBeInTheDocument();
    expect(screen.queryByText('Nhóm cũ trả về chậm')).not.toBeInTheDocument();

    // Chỉ đọc: không có nút chỉnh sửa hoặc xóa nhóm
    expect(screen.queryByRole('button', { name: /Xóa nhóm|Chỉnh sửa/i })).not.toBeInTheDocument();
  });

  it('handles AdminGroupDetailPage read-only metadata, 404 not found, and invalid group id', async () => {
    server.use(
      http.get(`${API}/admin/groups/:id`, ({ params }) => {
        if (params.id === '9999') {
          return HttpResponse.json(
            {
              success: false,
              error: { code: 'NOT_FOUND', message: 'Không tìm thấy nhóm' },
              timestamp: '2026-12-19T00:00:00Z',
            },
            { status: 404 },
          );
        }
        return HttpResponse.json({
          success: true,
          data: {
            id: 42,
            name: 'Nhóm Chỉ Đọc Metadata',
            ownerEmail: 'owner42@groupsync.vn',
            memberCount: 7,
            status: 'ACTIVE',
            createdAt: '2026-12-12T08:30:00Z',
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    const first = renderAt('/admin/groups/42');
    expect(await screen.findByRole('heading', { name: 'Nhóm Chỉ Đọc Metadata' })).toBeInTheDocument();
    expect(screen.getByText('owner42@groupsync.vn')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sửa|Xóa/i })).not.toBeInTheDocument();
    first.unmount();

    const notFound = renderAt('/admin/groups/9999');
    expect(await screen.findByText('Không tìm thấy nhóm')).toBeInTheDocument();
    notFound.unmount();

    renderAt('/admin/groups/khong-hop-le');
    expect(await screen.findByText(/Mã nhóm không hợp lệ/i)).toBeInTheDocument();
  });

  it('sends actor, action, targetType, from, to, sort filters to Admin Audit Logs and validates date range', async () => {
    const user = userEvent.setup();
    const capturedUrls: URL[] = [];

    server.use(
      http.get(`${API}/admin/audit-logs`, ({ request }) => {
        const url = new URL(request.url);
        capturedUrls.push(url);
        return HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                id: 77,
                actorEmail: 'admin.ops@groupsync.vn',
                action: 'USER_LOCKED',
                targetType: 'USER',
                targetId: 15,
                reason: 'Vi phạm nội quy kiểm thử T86',
                createdAt: '2026-12-19T09:15:00Z',
              },
            ],
            page: 0,
            size: 10,
            totalItems: 1,
            totalPages: 1,
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/audit-logs');

    expect(await screen.findByText('Vi phạm nội quy kiểm thử T86')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Lọc nhật ký theo hành động'), 'SESSION_REVOKED');
    await user.selectOptions(screen.getByLabelText('Lọc nhật ký theo hành động'), 'USER_LOCKED');
    await user.type(screen.getByLabelText('Lọc theo email người thực hiện'), 'admin.ops');
    await user.selectOptions(screen.getByLabelText('Lọc theo loại đối tượng'), 'USER');
    await user.type(screen.getByLabelText('Từ ngày'), '2026-12-01');
    await user.type(screen.getByLabelText('Đến ngày'), '2026-12-19');

    await waitFor(
      () => {
        expect(
          capturedUrls.some(
            (u) =>
              u.searchParams.get('action') === 'USER_LOCKED' &&
              u.searchParams.get('actor') === 'admin.ops' &&
              u.searchParams.get('targetType') === 'USER' &&
              u.searchParams.get('from') === '2026-11-30T17:00:00.000Z' &&
              u.searchParams.get('to') === '2026-12-19T16:59:59.999Z',
          ),
        ).toBe(true);
      },
      { timeout: 1500 },
    );

    // Mở chi tiết audit log: chỉ đọc, cột thao tác có tiêu đề rõ ràng trên mobile, không có nút sửa/xóa
    expect(screen.getByRole('columnheader', { name: 'Thao tác' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/USER #15/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Xóa|Chỉnh sửa/i })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Nếu from > to hiển thị cảnh báo hợp lệ
    const fromInput = screen.getByLabelText('Từ ngày');
    await user.clear(fromInput);
    await user.type(fromInput, '2026-12-25');
    expect(await screen.findByText(/Ngày bắt đầu không được sau ngày kết thúc/i)).toBeInTheDocument();
  });

  it('preserves all audit log filters when changed rapidly back-to-back', async () => {
    const capturedUrls: URL[] = [];
    server.use(
      http.get(`${API}/admin/audit-logs`, ({ request }) => {
        capturedUrls.push(new URL(request.url));
        return HttpResponse.json({
          success: true,
          data: { items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 },
          message: 'OK',
          timestamp: '2026-12-21T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/audit-logs');
    await waitFor(() => expect(capturedUrls.length).toBeGreaterThanOrEqual(1));

    // Thay đổi đồng loạt nhiều bộ lọc liên tiếp trước khi router kịp commit render trung gian (tái hiện race trên Chrome)
    act(() => {
      fireEvent.change(screen.getByLabelText('Lọc nhật ký theo hành động'), {
        target: { value: 'USER_UNLOCKED' },
      });
      fireEvent.change(screen.getByLabelText('Lọc theo email người thực hiện'), {
        target: { value: 'admin1.e2e@groupsync.test' },
      });
      fireEvent.change(screen.getByLabelText('Lọc theo loại đối tượng'), {
        target: { value: 'USER' },
      });
      fireEvent.change(screen.getByLabelText('Từ ngày'), {
        target: { value: '2026-12-21' },
      });
      fireEvent.change(screen.getByLabelText('Đến ngày'), {
        target: { value: '2026-12-21' },
      });
    });

    await waitFor(
      () => {
        expect(
          capturedUrls.some(
            (u) =>
              u.searchParams.get('action') === 'USER_UNLOCKED' &&
              u.searchParams.get('actor') === 'admin1.e2e@groupsync.test' &&
              u.searchParams.get('targetType') === 'USER' &&
              u.searchParams.get('from') === '2026-12-20T17:00:00.000Z' &&
              u.searchParams.get('to') === '2026-12-21T16:59:59.999Z',
          ),
        ).toBe(true);
      },
      { timeout: 1500 },
    );
  });

  it('clears cached Admin queries immediately when session changes across accounts', async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/admin/dashboard`, () => {
        calls++;
        return HttpResponse.json({
          success: true,
          data: {
            totalUsers: calls === 1 ? 10 : 25,
            activeUsers: calls === 1 ? 9 : 24,
            lockedUsers: 1,
            totalGroups: calls === 1 ? 2 : 8,
            aiCallsToday: 0,
            newFeedbackCount: 0,
            dailyTrend: [{ date: '19/12', newUsers: 1, aiCalls: 0 }],
          },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
      http.get(`${API}/admin/audit-logs`, () =>
        HttpResponse.json({
          success: true,
          data: { items: [], page: 0, size: 5, totalItems: 0, totalPages: 0 },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        }),
      ),
    );

    loginAsAdmin(99, 'admin-a@groupsync.vn');
    renderAt('/admin/dashboard');
    expect(await screen.findByText(/9 đang hoạt động/)).toBeInTheDocument();

    // Đổi sang phiên quản trị khác phải xóa sạch cache của phiên trước và tải lại dữ liệu mới
    act(() => {
      loginAsAdmin(100, 'admin-b@groupsync.vn');
    });
    expect(await screen.findByText(/24 đang hoạt động/)).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('converts Vietnam local dates to exact UTC bounds for DX-ADM-02 across 00:00, 00:30, 06:59, 07:00, 23:59, day/month/year boundaries, and from-only/to-only filters', async () => {
    const tz = 'Asia/Ho_Chi_Minh';
    // Mốc 19/12/2026 theo giờ Việt Nam (UTC+7): từ 2026-12-18T17:00:00.000Z đến 2026-12-19T16:59:59.999Z.
    const startDec19 = localDateToUtcRange('2026-12-19', 'start', tz);
    const endDec19 = localDateToUtcRange('2026-12-19', 'end', tz);
    expect(startDec19).toBe('2026-12-18T17:00:00.000Z');
    expect(endDec19).toBe('2026-12-19T16:59:59.999Z');

    const startMs = Date.parse(startDec19);
    const endMs = Date.parse(endDec19);
    // Các mốc trong ngày 19/12 giờ Việt Nam: 00:00, 00:30, 06:59, 07:00, 23:59
    for (const [isoUtc, expectedLabel] of [
      ['2026-12-18T17:00:00.000Z', '19/12/2026 00:00'],
      ['2026-12-18T17:30:00.000Z', '19/12/2026 00:30'],
      ['2026-12-18T23:59:00.000Z', '19/12/2026 06:59'],
      ['2026-12-19T00:00:00.000Z', '19/12/2026 07:00'],
      ['2026-12-19T16:59:00.000Z', '19/12/2026 23:59'],
    ] as const) {
      const ts = Date.parse(isoUtc);
      expect(ts).toBeGreaterThanOrEqual(startMs);
      expect(ts).toBeLessThanOrEqual(endMs);
      expect(formatDateTimeInTimeZone(isoUtc, tz)).toBe(expectedLabel);
    }

    // Chuyển ngày: 18/12 23:59:59.999 VN và 20/12 00:00:00.000 VN phải nằm ngoài ngày 19/12
    expect(Date.parse('2026-12-18T16:59:59.999Z')).toBeLessThan(startMs);
    expect(Date.parse('2026-12-19T17:00:00.000Z')).toBeGreaterThan(endMs);

    // Chuyển tháng (01/03/2026 -> bắt đầu từ 28/02 17:00 UTC) và chuyển năm (01/01/2026 -> bắt đầu từ 31/12/2025 17:00 UTC)
    expect(localDateToUtcRange('2026-03-01', 'start', tz)).toBe('2026-02-28T17:00:00.000Z');
    expect(localDateToUtcRange('2026-03-01', 'end', tz)).toBe('2026-03-01T16:59:59.999Z');
    expect(localDateToUtcRange('2026-01-01', 'start', tz)).toBe('2025-12-31T17:00:00.000Z');
    expect(localDateToUtcRange('2026-01-01', 'end', tz)).toBe('2026-01-01T16:59:59.999Z');

    // Trường hợp chỉ có from hoặc chỉ có to qua UI AdminAuditLogsPage
    const user = userEvent.setup();
    const capturedUrls: URL[] = [];
    server.use(
      http.get(`${API}/admin/audit-logs`, ({ request }) => {
        capturedUrls.push(new URL(request.url));
        return HttpResponse.json({
          success: true,
          data: { items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 },
          message: 'OK',
          timestamp: '2026-12-19T00:00:00Z',
        });
      }),
    );

    loginAsAdmin();
    renderAt('/admin/audit-logs');
    await waitFor(() => expect(capturedUrls.length).toBeGreaterThanOrEqual(1));

    const fromInput = screen.getByLabelText('Từ ngày');
    const toInput = screen.getByLabelText('Đến ngày');

    await user.type(fromInput, '2026-01-01');
    await waitFor(() => {
      expect(
        capturedUrls.some(
          (u) =>
            u.searchParams.get('from') === '2025-12-31T17:00:00.000Z' &&
            u.searchParams.get('to') === null,
        ),
      ).toBe(true);
    });

    await user.clear(fromInput);
    await user.type(toInput, '2026-03-01');
    await waitFor(() => {
      expect(
        capturedUrls.some(
          (u) =>
            u.searchParams.get('from') === null &&
            u.searchParams.get('to') === '2026-03-01T16:59:59.999Z',
        ),
      ).toBe(true);
    });
  });

  it('keeps all four T86 admin routes active in real API mode without preview placeholder', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_MODE', 'real');
    try {
      const [{ AppProviders: RealProviders }, { AppRoutes: RealRoutes }, { useAuthStore: realAuth }] =
        await Promise.all([
          import('@/app/providers/AppProviders'),
          import('@/app/router/AppRouter'),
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

      for (const route of ['/admin/dashboard', '/admin/groups', '/admin/groups/1', '/admin/audit-logs']) {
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
      realAuth.getState().clearSession();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
