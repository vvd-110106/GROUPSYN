import { delay, http, HttpResponse } from 'msw';
import { env } from '@/app/env';
import { mockDb } from '@/mocks/db';
import type { PilotFeedbackDto } from '@/types/admin';
import type { CalendarEventDto, CalendarShareDto, TravelConflictDto } from '@/types/calendar';
import type { GroupDto, GroupInviteDto, PollDto } from '@/types/group';
import type { BudgetCategory, ItineraryDto, ItineraryItemDto, RsvpResponse } from '@/types/itinerary';
import type { NotificationPreferencesDto } from '@/types/notification';
import type { SavedPlaceDto, TransportMode } from '@/types/travel';

const API = env.apiBaseUrl;

function ok<T>(data: T, message = 'OK', status = 200) {
  return HttpResponse.json(
    {
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
      traceId: `mock_${Math.random().toString(36).slice(2, 10)}`,
    },
    { status },
  );
}

function fail(
  code: string,
  message: string,
  status: number,
  fieldErrors?: Array<{ field: string; message: string }>,
) {
  return HttpResponse.json(
    {
      success: false,
      error: { code, message, fieldErrors },
      timestamp: new Date().toISOString(),
      traceId: `mock_${Math.random().toString(36).slice(2, 10)}`,
    },
    { status },
  );
}

// Hỗ trợ mô phỏng lỗi tập trung qua query ?mockScenario=401|403|429|500|network|empty khi kiểm thử UI.
function checkScenario(request: Request) {
  const url = new URL(request.url);
  const scenario = url.searchParams.get('mockScenario') || request.headers.get('X-Mock-Scenario');
  if (scenario === 'network') return HttpResponse.error();
  if (scenario === '401') return fail('TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn', 401);
  if (scenario === '403') return fail('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này', 403);
  if (scenario === '429') return fail('AI_QUOTA_EXCEEDED', 'Đã hết hạn mức AI, đang dùng gợi ý dự phòng', 429);
  if (scenario === '500') return fail('INTERNAL_ERROR', 'Đã xảy ra lỗi hệ thống', 500);
  return null;
}

function recalcBudget() {
  const b = mockDb.budget;
  b.totalEstimated = b.items.reduce((sum, i) => sum + i.estimatedAmount, 0);
  b.totalActual = b.items.reduce((sum, i) => sum + (i.actualAmount ?? 0), 0);
  b.perPersonEstimated = b.participantCount > 0 ? Math.round(b.totalEstimated / b.participantCount) : 0;
  b.overBudget = b.totalEstimated > b.budgetLimit;
}

function estimateTravel(origin: string, destination: string, mode: TransportMode) {
  if (mode === 'OTHER') {
    return {
      distanceKm: null,
      durationMinutes: null,
      dataSource: 'UNSUPPORTED' as const,
      message: 'Phương tiện này chưa được API định tuyến hỗ trợ tự động. Vui lòng nhập thời gian di chuyển thủ công.',
    };
  }
  const combined = `${origin} ${destination}`.toLowerCase();
  const baseKm = combined.includes('hà đông')
    ? 11.5
    : combined.includes('yên sở')
      ? 9.8
      : combined.includes('thống nhất')
        ? 7.2
        : combined.includes('xuân thủy') || combined.includes('cầu giấy')
          ? 6.4
          : 4.6;

  const speedKmh: Record<Exclude<TransportMode, 'OTHER'>, number> = {
    MOTORBIKE: 28,
    CAR: 25,
    PUBLIC_TRANSIT: 18,
    BICYCLE: 14,
    WALKING: 5,
  };

  // Trùng đúng ví dụ kinh điển Cầu Giấy (Xuân Thủy) <-> Nhà riêng = 25 phút xe máy
  const minutes =
    mode === 'MOTORBIKE' && baseKm === 6.4
      ? 25
      : Math.max(5, Math.round((baseKm / speedKmh[mode]) * 60));

  return {
    distanceKm: baseKm,
    durationMinutes: minutes,
    dataSource: 'OPENROUTESERVICE' as const,
  };
}

export const handlers = [
  http.get(`${API}/health`, async ({ request }) => {
    const err = checkScenario(request);
    if (err) return err;
    return ok({
      service: 'groupsync-mock-api',
      status: 'UP',
      timezone: 'UTC',
      serverTimeUtc: new Date().toISOString(),
    });
  }),

  http.post(`${API}/auth/login`, async ({ request }) => {
    await delay(150);
    const body = (await request.json()) as { email?: string; password?: string };
    if (!body.email || !body.password) {
      return fail('VALIDATION_ERROR', 'Vui lòng nhập đầy đủ email và mật khẩu', 400, [
        { field: 'email', message: 'Email không được để trống' },
      ]);
    }
    const found = mockDb.users.find((u) => u.email.toLowerCase() === body.email?.toLowerCase());
    if (!found) {
      return fail('UNAUTHORIZED', 'Email hoặc mật khẩu không chính xác', 401);
    }
    if (found.status === 'LOCKED') {
      return fail('ACCOUNT_LOCKED', 'Tài khoản của bạn đã bị khóa bởi quản trị viên', 403);
    }
    return ok({
      accessToken: `mock-jwt-${found.role.toLowerCase()}-${found.id}`,
      user: {
        id: found.id,
        email: found.email,
        fullName: found.fullName,
        role: found.role,
        timezone: 'Asia/Ho_Chi_Minh',
      },
    });
  }),

  http.post(`${API}/auth/register`, async ({ request }) => {
    await delay(150);
    const body = (await request.json()) as { email?: string; fullName?: string; password?: string };
    if (!body.email || !body.fullName || !body.password || body.password.length < 8) {
      return fail('VALIDATION_ERROR', 'Thông tin đăng ký chưa hợp lệ', 400);
    }
    const exists = mockDb.users.some((u) => u.email.toLowerCase() === body.email?.toLowerCase());
    if (exists) {
      return fail('CONFLICT', 'Email này đã được đăng ký', 409);
    }
    const nextId = Math.max(...mockDb.users.map((u) => u.id)) + 1;
    const newUser = {
      id: nextId,
      email: body.email.toLowerCase(),
      fullName: body.fullName,
      role: 'USER' as const,
      status: 'ACTIVE' as const,
      createdAt: new Date().toISOString(),
    };
    mockDb.users.push(newUser);
    return ok(
      {
        accessToken: `mock-jwt-user-${nextId}`,
        user: {
          id: newUser.id,
          email: newUser.email,
          fullName: newUser.fullName,
          role: 'USER',
          timezone: 'Asia/Ho_Chi_Minh',
        },
      },
      'Đăng ký thành công',
      201,
    );
  }),

  http.post(`${API}/auth/logout`, () => ok({ loggedOut: true })),
  http.post(`${API}/auth/forgot-password`, async () => {
    await delay(150);
    return ok({ sent: true }, 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi');
  }),
  http.post(`${API}/auth/reset-password`, async () => {
    await delay(150);
    return ok({ reset: true }, 'Đặt lại mật khẩu thành công');
  }),
  http.put(`${API}/users/me`, async ({ request }) => {
    const body = (await request.json()) as { fullName?: string; timezone?: string };
    const u = mockDb.users[0];
    if (body.fullName) u.fullName = body.fullName;
    return ok({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      timezone: body.timezone || 'Asia/Ho_Chi_Minh',
    });
  }),
  http.post(`${API}/users/me/change-password`, async () => {
    await delay(150);
    return ok({ changed: true }, 'Đổi mật khẩu thành công');
  }),

  http.post(`${API}/travel/estimate`, async ({ request }) => {
    await delay(220);
    const body = (await request.json()) as {
      origin: string;
      destination: string;
      transportMode: TransportMode;
      simulateTimeout?: boolean;
    };
    if (body.simulateTimeout) {
      return fail(
        'API_TIMEOUT',
        'Dịch vụ bản đồ phản hồi quá thời gian. Vui lòng thử lại hoặc nhập thời gian di chuyển thủ công.',
        504,
      );
    }
    return ok(estimateTravel(body.origin || '', body.destination || '', body.transportMode));
  }),

  http.get(`${API}/users/me/places`, () => ok(mockDb.savedPlaces)),
  http.post(`${API}/users/me/places`, async ({ request }) => {
    const body = (await request.json()) as Omit<SavedPlaceDto, 'id'>;
    const created: SavedPlaceDto = { ...body, id: Date.now() };
    mockDb.savedPlaces.push(created);
    return ok(created, 'Đã thêm địa điểm thường xuyên', 201);
  }),
  http.put(`${API}/users/me/places/:id`, async ({ params, request }) => {
    const id = Number(params.id);
    const patch = (await request.json()) as Partial<SavedPlaceDto>;
    const idx = mockDb.savedPlaces.findIndex((p) => p.id === id);
    if (idx === -1) return fail('NOT_FOUND', 'Không tìm thấy địa điểm', 404);
    mockDb.savedPlaces[idx] = { ...mockDb.savedPlaces[idx], ...patch };
    return ok(mockDb.savedPlaces[idx], 'Đã cập nhật địa điểm');
  }),
  http.delete(`${API}/users/me/places/:id`, ({ params }) => {
    const id = Number(params.id);
    mockDb.savedPlaces = mockDb.savedPlaces.filter((p) => p.id !== id);
    return ok({ deletedId: id }, 'Đã xóa địa điểm');
  }),

  http.get(`${API}/users/me/notification-preferences`, () => ok(mockDb.notificationPrefs)),
  http.put(`${API}/users/me/notification-preferences`, async ({ request }) => {
    const patch = (await request.json()) as Partial<NotificationPreferencesDto>;
    mockDb.notificationPrefs = { ...mockDb.notificationPrefs, ...patch };
    return ok(mockDb.notificationPrefs, 'Đã lưu cài đặt thông báo');
  }),

  http.get(`${API}/events`, async ({ request }) => {
    const err = checkScenario(request);
    if (err) return err;
    const url = new URL(request.url);
    if (url.searchParams.get('mockScenario') === 'empty') return ok([]);
    return ok(mockDb.events);
  }),

  http.post(`${API}/events`, async ({ request }) => {
    const body = (await request.json()) as Omit<CalendarEventDto, 'id'>;
    const created: CalendarEventDto = { ...body, id: Date.now() };
    mockDb.events.push(created);
    return ok(created, 'Tạo sự kiện thành công', 201);
  }),

  http.put(`${API}/events/:id`, async ({ params, request }) => {
    const id = Number(params.id);
    const patch = (await request.json()) as Partial<CalendarEventDto>;
    const idx = mockDb.events.findIndex((e) => e.id === id);
    if (idx === -1) return fail('NOT_FOUND', 'Không tìm thấy sự kiện', 404);
    mockDb.events[idx] = { ...mockDb.events[idx], ...patch };
    return ok(mockDb.events[idx], 'Cập nhật sự kiện thành công');
  }),

  http.delete(`${API}/events/:id`, ({ params }) => {
    const id = Number(params.id);
    mockDb.events = mockDb.events.filter((e) => e.id !== id);
    return ok({ deletedId: id }, 'Đã xóa sự kiện');
  }),

  http.post(`${API}/events/check-conflicts`, async ({ request }) => {
    const {
      startTimeUtc,
      endTimeUtc,
      travelDurationMinutes = 0,
      bufferMinutes = 0,
      excludeEventId,
    } = (await request.json()) as {
      startTimeUtc: string;
      endTimeUtc: string;
      travelDurationMinutes?: number;
      bufferMinutes?: number;
      excludeEventId?: number;
    };
    const start = new Date(startTimeUtc).getTime();
    const end = new Date(endTimeUtc).getTime();
    const activeEvents = mockDb.events.filter(
      (ev) => ev.status !== 'CANCELLED' && ev.id !== excludeEventId,
    );

    const conflicts = activeEvents.filter((ev) => {
      const s = new Date(ev.startTimeUtc).getTime();
      const e = new Date(ev.endTimeUtc).getTime();
      return start < e && end > s;
    });

    const requiredMinutes = Math.max(0, travelDurationMinutes + bufferMinutes);
    const travelConflicts: TravelConflictDto[] = [];
    if (requiredMinutes > 0 && conflicts.length === 0) {
      for (const prev of activeEvents) {
        if (prev.format === 'ONLINE' || prev.format === 'NO_LOCATION') continue;
        const prevEnd = new Date(prev.endTimeUtc).getTime();
        const gapMinutes = Math.round((start - prevEnd) / 60_000);
        // Nếu sự kiện mới bắt đầu ngay sau sự kiện trực tiếp trước đó trong vòng 120 phút nhưng gap < requiredMinutes
        if (gapMinutes >= 0 && gapMinutes <= 120 && gapMinutes < requiredMinutes) {
          travelConflicts.push({
            previousEventId: prev.id,
            previousEventTitle: prev.title,
            previousLocation: prev.location || 'Địa điểm trước đó',
            previousEndTimeUtc: prev.endTimeUtc,
            availableGapMinutes: gapMinutes,
            requiredTravelMinutes: requiredMinutes,
            shortageMinutes: requiredMinutes - gapMinutes,
          });
        }
      }
    }

    const hasAny = conflicts.length > 0 || travelConflicts.length > 0;
    const latestPrevEnd =
      travelConflicts.length > 0
        ? new Date(travelConflicts[0].previousEndTimeUtc).getTime() + requiredMinutes * 60_000
        : end + 30 * 60_000;

    const suggestedSlots = hasAny
      ? [
          {
            startTimeUtc: new Date(latestPrevEnd + 5 * 60_000).toISOString(),
            endTimeUtc: new Date(latestPrevEnd + 5 * 60_000 + (end - start)).toISOString(),
          },
          {
            startTimeUtc: new Date(start + 24 * 60 * 60_000).toISOString(),
            endTimeUtc: new Date(end + 24 * 60 * 60_000).toISOString(),
          },
        ]
      : [];

    return ok({
      hasConflict: hasAny,
      conflicts,
      travelConflicts,
      suggestedSlots,
    });
  }),

  http.get(`${API}/shares`, () => ok(mockDb.shares)),
  http.post(`${API}/shares`, async ({ request }) => {
    const body = (await request.json()) as { permission: 'FREE_BUSY' | 'READ_DETAILS'; expiresAt?: string };
    const token = Math.random().toString(36).slice(2, 10);
    const created: CalendarShareDto = {
      id: Date.now(),
      shareUrl: `${window.location.origin}/shared/${token}`,
      permission: body.permission,
      expiresAt: body.expiresAt,
      createdAt: new Date().toISOString(),
    };
    mockDb.shares.unshift(created);
    return ok(created, 'Tạo liên kết chia sẻ thành công', 201);
  }),
  http.delete(`${API}/shares/:id`, ({ params }) => {
    const id = Number(params.id);
    mockDb.shares = mockDb.shares.filter((s) => s.id !== id);
    return ok({ revokedId: id }, 'Đã thu hồi liên kết chia sẻ');
  }),

  http.get(`${API}/groups`, ({ request }) => {
    const search = new URL(request.url).searchParams.get('search')?.toLowerCase() || '';
    const filtered = search
      ? mockDb.groups.filter(
          (g) =>
            g.name.toLowerCase().includes(search) ||
            (g.description || '').toLowerCase().includes(search),
        )
      : mockDb.groups;
    return ok(filtered);
  }),

  http.get(`${API}/groups/:groupId`, ({ params }) => {
    const id = Number(params.groupId);
    const found = mockDb.groups.find((g) => g.id === id);
    if (!found) return fail('NOT_FOUND', 'Không tìm thấy nhóm', 404);
    return ok(found);
  }),

  http.post(`${API}/groups`, async ({ request }) => {
    const body = (await request.json()) as { name: string; description?: string };
    const nextId = Math.max(0, ...mockDb.groups.map((g) => g.id)) + 1;
    const created: GroupDto = {
      id: nextId,
      name: body.name,
      description: body.description,
      ownerId: 1,
      memberCount: 1,
      myRole: 'OWNER',
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      members: [
        {
          userId: 1,
          fullName: 'Minh Nguyễn',
          email: 'user@groupsync.vn',
          role: 'OWNER',
          joinedAt: new Date().toISOString(),
        },
      ],
    };
    mockDb.groups.unshift(created);
    mockDb.adminGroups.unshift({
      id: nextId,
      name: created.name,
      ownerEmail: 'user@groupsync.vn',
      memberCount: 1,
      status: 'ACTIVE',
      createdAt: created.createdAt,
    });
    return ok(created, 'Tạo nhóm thành công', 201);
  }),

  http.get(`${API}/groups/:groupId/common-slots`, () => ok(mockDb.commonSlots)),
  http.get(`${API}/groups/:groupId/invites`, () => ok(mockDb.invites)),
  http.post(`${API}/groups/:groupId/invites`, async ({ request }) => {
    const body = (await request.json()) as { inviteType: 'MEMBER_JOIN' | 'GUEST_ACCESS'; maxUses?: number };
    const token = Math.random().toString(36).slice(2, 10);
    const created: GroupInviteDto = {
      id: Date.now(),
      inviteType: body.inviteType,
      inviteUrl: `${window.location.origin}/guest/invite/${token}`,
      expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      usedCount: 0,
      maxUses: body.maxUses ?? 10,
    };
    mockDb.invites.unshift(created);
    return ok(created, 'Tạo liên kết mời thành công', 201);
  }),
  http.delete(`${API}/invites/:inviteId`, ({ params }) => {
    const id = Number(params.inviteId);
    mockDb.invites = mockDb.invites.filter((i) => i.id !== id);
    return ok({ deletedId: id }, 'Đã thu hồi liên kết mời');
  }),

  http.get(`${API}/groups/:groupId/polls`, ({ params }) => {
    const groupId = Number(params.groupId);
    return ok(mockDb.polls.filter((p) => p.groupId === groupId));
  }),

  http.post(`${API}/groups/:groupId/polls`, async ({ params, request }) => {
    const groupId = Number(params.groupId);
    const body = (await request.json()) as {
      title: string;
      description?: string;
      options: Array<{ startTimeUtc: string; endTimeUtc: string; locationHint?: string }>;
    };
    const nextPollId = Math.max(0, ...mockDb.polls.map((p) => p.id)) + 1;
    const created: PollDto = {
      id: nextPollId,
      groupId,
      title: body.title,
      description: body.description,
      status: 'OPEN',
      closesAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      options: body.options.map((o, idx) => ({
        id: Date.now() + idx,
        startTimeUtc: o.startTimeUtc,
        endTimeUtc: o.endTimeUtc,
        locationHint: o.locationHint,
        voteCount: 1,
        votedByMe: true,
      })),
    };
    mockDb.polls.unshift(created);
    return ok(created, 'Tạo phiên bình chọn thành công', 201);
  }),

  http.put(`${API}/polls/:pollId/votes`, async ({ params, request }) => {
    const pollId = Number(params.pollId);
    const { optionIds } = (await request.json()) as { optionIds: number[] };
    const poll = mockDb.polls.find((p) => p.id === pollId);
    if (!poll) return fail('NOT_FOUND', 'Không tìm thấy phiên bình chọn', 404);
    if (poll.status !== 'OPEN') return fail('POLL_CLOSED', 'Phiên bình chọn đã đóng', 409);

    poll.options = poll.options.map((opt) => {
      const selected = optionIds.includes(opt.id);
      const delta = (selected ? 1 : 0) - (opt.votedByMe ? 1 : 0);
      return { ...opt, votedByMe: selected, voteCount: Math.max(0, opt.voteCount + delta) };
    });
    return ok(poll, 'Đã cập nhật bình chọn');
  }),

  http.post(`${API}/polls/:pollId/finalize`, async ({ params, request }) => {
    const pollId = Number(params.pollId);
    const { winningOptionId } = (await request.json()) as { winningOptionId: number };
    const poll = mockDb.polls.find((p) => p.id === pollId);
    if (!poll) return fail('NOT_FOUND', 'Không tìm thấy phiên bình chọn', 404);
    poll.status = 'FINALIZED';
    poll.winningOptionId = winningOptionId;
    const chosen = poll.options.find((o) => o.id === winningOptionId);
    if (chosen) {
      mockDb.events.push({
        id: Date.now(),
        title: `[Chốt nhóm] ${poll.title}`,
        format: chosen.locationHint?.toLowerCase().includes('online') ? 'ONLINE' : 'IN_PERSON',
        location: chosen.locationHint || 'Online',
        category: 'GROUP',
        startTimeUtc: chosen.startTimeUtc,
        endTimeUtc: chosen.endTimeUtc,
        timezone: 'Asia/Ho_Chi_Minh',
        allDay: false,
        status: 'SCHEDULED',
        reminderMinutes: 30,
        groupId: poll.groupId,
      });
    }
    return ok(poll, 'Đã chốt lịch và đồng bộ vào lịch cá nhân');
  }),

  http.post(`${API}/recommendations/search`, async ({ request }) => {
    await delay(150);
    const body = (await request.json()) as {
      interest?: string;
      maxDistanceKm?: number;
      maxBudgetVnd?: number;
    };
    const filtered = mockDb.recommendations.filter((p) => {
      const matchInterest =
        !body.interest ||
        body.interest === 'Tất cả' ||
        p.category.toLowerCase().includes(body.interest.toLowerCase()) ||
        p.name.toLowerCase().includes(body.interest.toLowerCase());
      const matchDist = !body.maxDistanceKm || p.distanceKm <= body.maxDistanceKm;
      const matchBudget = !body.maxBudgetVnd || p.estimatedCostVnd <= body.maxBudgetVnd;
      return matchInterest && matchDist && matchBudget;
    });
    return ok(filtered);
  }),

  http.get(`${API}/itineraries`, () => ok(mockDb.itineraries)),
  http.get(`${API}/itineraries/:id`, ({ params }) => {
    const id = Number(params.id);
    const found = mockDb.itineraries.find((i) => i.id === id);
    if (!found) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    return ok(found);
  }),

  http.post(`${API}/itineraries/generate`, async ({ request }) => {
    await delay(450);
    const body = (await request.json()) as {
      title: string;
      destination: string;
      planDate: string;
      groupId?: number;
      budgetLimit?: number;
      interests?: string[];
    };
    const nextId = Math.max(0, ...mockDb.itineraries.map((i) => i.id)) + 1;
    const created: ItineraryDto = {
      id: nextId,
      groupId: body.groupId,
      title: body.title || `Kế hoạch AI tại ${body.destination}`,
      destination: body.destination || 'Hà Nội',
      planDate: body.planDate || '2026-12-28',
      status: 'DRAFT',
      aiGenerated: true,
      items: [
        {
          id: Date.now() + 1,
          sortOrder: 1,
          title: 'Cà phê gặp mặt đầu ngày',
          placeName: 'Cà phê Yên',
          address: '184 Quán Thánh, Ba Đình, Hà Nội',
          startTimeUtc: `${body.planDate || '2026-12-28'}T02:00:00Z`,
          endTimeUtc: `${body.planDate || '2026-12-28'}T03:30:00Z`,
          estimatedCost: 240000,
          costIsEstimated: true,
          dataSource: 'OpenStreetMap',
          locked: false,
        },
        {
          id: Date.now() + 2,
          sortOrder: 2,
          title: 'Hoạt động trải nghiệm chính',
          placeName: 'Tổ hợp Complex 01',
          address: '167 Tây Sơn, Đống Đa, Hà Nội',
          startTimeUtc: `${body.planDate || '2026-12-28'}T04:00:00Z`,
          endTimeUtc: `${body.planDate || '2026-12-28'}T06:30:00Z`,
          estimatedCost: 400000,
          costIsEstimated: true,
          dataSource: 'AI_Estimated',
          locked: false,
        },
      ],
    };
    mockDb.itineraries.unshift(created);
    return ok(created, 'Đã sinh lịch trình AI thành công', 201);
  }),

  http.patch(`${API}/itineraries/:id/items/:itemId/lock`, async ({ params, request }) => {
    const id = Number(params.id);
    const itemId = Number(params.itemId);
    const { locked } = (await request.json()) as { locked: boolean };
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    itin.items = itin.items.map((item) => (item.id === itemId ? { ...item, locked } : item));
    return ok(itin, locked ? 'Đã khóa hoạt động' : 'Đã mở khóa hoạt động');
  }),

  http.put(`${API}/itineraries/:id/items/reorder`, async ({ params, request }) => {
    const id = Number(params.id);
    const { itemIds } = (await request.json()) as { itemIds: number[] };
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    const map = new Map(itin.items.map((i) => [i.id, i]));
    itin.items = itemIds
      .map((itemId, idx) => {
        const it = map.get(itemId);
        return it ? { ...it, sortOrder: idx + 1 } : null;
      })
      .filter((x): x is ItineraryItemDto => Boolean(x));
    return ok(itin, 'Đã cập nhật thứ tự lịch trình');
  }),

  http.post(`${API}/itineraries/:id/items`, async ({ params, request }) => {
    const id = Number(params.id);
    const body = (await request.json()) as Omit<ItineraryItemDto, 'id' | 'sortOrder'>;
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    itin.items.push({ ...body, id: Date.now(), sortOrder: itin.items.length + 1 });
    return ok(itin, 'Đã thêm hoạt động vào lịch trình', 201);
  }),

  http.put(`${API}/itineraries/:id/items/:itemId`, async ({ params, request }) => {
    const id = Number(params.id);
    const itemId = Number(params.itemId);
    const patch = (await request.json()) as Partial<ItineraryItemDto>;
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    itin.items = itin.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
    return ok(itin, 'Đã cập nhật hoạt động');
  }),

  http.delete(`${API}/itineraries/:id/items/:itemId`, ({ params }) => {
    const id = Number(params.id);
    const itemId = Number(params.itemId);
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    itin.items = itin.items.filter((it) => it.id !== itemId);
    return ok(itin, 'Đã xóa hoạt động');
  }),

  http.post(`${API}/itineraries/:id/regenerate`, async ({ params }) => {
    await delay(400);
    const id = Number(params.id);
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    const altPlaces = [
      { title: 'Workshop sáng tạo cuối tuần', placeName: 'Tổ hợp Complex 01', cost: 280000 },
      { title: 'Dạo bộ & chụp ảnh không gian xanh', placeName: 'Công viên Yên Sở', cost: 120000 },
    ];
    let altIdx = 0;
    itin.items = itin.items.map((item) => {
      if (item.locked) return item;
      const alt = altPlaces[altIdx % altPlaces.length];
      altIdx += 1;
      return {
        ...item,
        title: alt.title,
        placeName: alt.placeName,
        estimatedCost: alt.cost,
        dataSource: 'AI_Estimated',
      };
    });
    return ok(itin, 'Đã tái tạo các hoạt động chưa khóa bằng AI');
  }),

  http.get(`${API}/itineraries/:id/budget`, () => ok(mockDb.budget)),
  http.patch(`${API}/itineraries/:id/budget`, async ({ request }) => {
    const body = (await request.json()) as { budgetLimit?: number; participantCount?: number };
    if (typeof body.budgetLimit === 'number') mockDb.budget.budgetLimit = body.budgetLimit;
    if (typeof body.participantCount === 'number') mockDb.budget.participantCount = body.participantCount;
    recalcBudget();
    return ok(mockDb.budget, 'Đã cập nhật cấu hình ngân sách');
  }),
  http.post(`${API}/itineraries/:id/budget/items`, async ({ request }) => {
    const body = (await request.json()) as {
      title: string;
      category: BudgetCategory;
      estimatedAmount: number;
      actualAmount?: number;
    };
    mockDb.budget.items.push({
      id: Date.now(),
      title: body.title,
      category: body.category,
      estimatedAmount: body.estimatedAmount,
      actualAmount: body.actualAmount,
      estimated: body.actualAmount === undefined,
    });
    recalcBudget();
    return ok(mockDb.budget, 'Đã thêm khoản chi', 201);
  }),
  http.delete(`${API}/itineraries/:id/budget/items/:itemId`, ({ params }) => {
    const itemId = Number(params.itemId);
    mockDb.budget.items = mockDb.budget.items.filter((i) => i.id !== itemId);
    recalcBudget();
    return ok(mockDb.budget, 'Đã xóa khoản chi');
  }),

  http.get(`${API}/itineraries/:id/checklist`, () => ok(mockDb.checklist)),
  http.post(`${API}/itineraries/:id/checklist`, async ({ request }) => {
    const body = (await request.json()) as { title: string; assigneeName?: string };
    const created = {
      id: Date.now(),
      title: body.title,
      assigneeName: body.assigneeName || 'Minh Nguyễn',
      done: false,
    };
    mockDb.checklist.push(created);
    return ok(created, 'Đã thêm công việc', 201);
  }),
  http.patch(`${API}/itineraries/:id/checklist/:itemId`, async ({ params, request }) => {
    const itemId = Number(params.itemId);
    const patch = (await request.json()) as { done?: boolean; title?: string };
    const item = mockDb.checklist.find((c) => c.id === itemId);
    if (!item) return fail('NOT_FOUND', 'Không tìm thấy công việc', 404);
    Object.assign(item, patch);
    return ok(item);
  }),
  http.delete(`${API}/itineraries/:id/checklist/:itemId`, ({ params }) => {
    const itemId = Number(params.itemId);
    mockDb.checklist = mockDb.checklist.filter((c) => c.id !== itemId);
    return ok({ deletedId: itemId });
  }),

  http.get(`${API}/itineraries/:id/rsvp`, () => ok(mockDb.rsvps)),
  http.put(`${API}/itineraries/:id/rsvp`, async ({ request }) => {
    const body = (await request.json()) as { response: RsvpResponse; note?: string };
    const mine = mockDb.rsvps.find((r) => r.userId === 1);
    if (mine) {
      mine.response = body.response;
      mine.note = body.note;
      mine.respondedAt = new Date().toISOString();
    } else {
      mockDb.rsvps.unshift({
        userId: 1,
        fullName: 'Minh Nguyễn',
        response: body.response,
        note: body.note,
        respondedAt: new Date().toISOString(),
      });
    }
    return ok(mockDb.rsvps, 'Đã cập nhật xác nhận tham gia');
  }),

  http.get(`${API}/itineraries/:id/weather`, () => ok(mockDb.weather)),

  http.get(`${API}/notifications`, () => ok(mockDb.notifications)),
  http.patch(`${API}/notifications/:id/read`, ({ params }) => {
    const id = Number(params.id);
    const n = mockDb.notifications.find((item) => item.id === id);
    if (n) n.read = true;
    return ok(n);
  }),
  http.post(`${API}/notifications/read-all`, () => {
    mockDb.notifications.forEach((n) => {
      n.read = true;
    });
    return ok({ updated: mockDb.notifications.length });
  }),
  http.delete(`${API}/notifications/:id`, ({ params }) => {
    const id = Number(params.id);
    mockDb.notifications = mockDb.notifications.filter((n) => n.id !== id);
    return ok({ deletedId: id });
  }),

  http.get(`${API}/analytics/summary`, ({ request }) => {
    const period = (new URL(request.url).searchParams.get('period') || 'WEEK') as
      | 'WEEK'
      | 'MONTH'
      | 'QUARTER';
    const mult = period === 'WEEK' ? 1 : period === 'MONTH' ? 4 : 12;
    return ok({
      period,
      totalHours: 24.5 * mult,
      completedRate: period === 'WEEK' ? 86 : period === 'MONTH' ? 82 : 88,
      groupHours: 9.5 * mult,
      busiestDay: 'Thứ 5',
      byCategory: [
        { category: 'WORK', label: 'Công việc', hours: 8 * mult, color: '#4F46E5' },
        { category: 'STUDY', label: 'Học tập', hours: 6.5 * mult, color: '#7C3AED' },
        { category: 'GROUP', label: 'Nhóm', hours: 5.5 * mult, color: '#0284C7' },
        { category: 'PERSONAL', label: 'Cá nhân', hours: 2.5 * mult, color: '#16A34A' },
        { category: 'HEALTH', label: 'Sức khỏe', hours: 2 * mult, color: '#D97706' },
      ],
      byDay: [
        { day: 'T2', personal: 2.5, group: 1.5 },
        { day: 'T3', personal: 3.0, group: 1.0 },
        { day: 'T4', personal: 2.0, group: 2.0 },
        { day: 'T5', personal: 3.5, group: 2.5 },
        { day: 'T6', personal: 2.5, group: 1.0 },
        { day: 'T7', personal: 1.0, group: 1.5 },
        { day: 'CN', personal: 0.5, group: 0.0 },
      ],
    });
  }),

  http.post(`${API}/feedbacks`, async ({ request }) => {
    const body = (await request.json()) as {
      category: PilotFeedbackDto['category'];
      rating: number;
      message: string;
      pagePath?: string;
    };
    const created: PilotFeedbackDto = {
      id: Date.now(),
      userEmail: 'user@groupsync.vn',
      category: body.category,
      rating: body.rating,
      message: body.message,
      pagePath: body.pagePath,
      status: 'NEW',
      createdAt: new Date().toISOString(),
    };
    mockDb.feedbacks.unshift(created);
    return ok(created, 'Cảm ơn bạn đã gửi phản hồi!', 201);
  }),

  http.get(`${API}/admin/dashboard`, () =>
    ok({
      totalUsers: mockDb.users.length,
      activeUsers: mockDb.users.filter((u) => u.status === 'ACTIVE').length,
      lockedUsers: mockDb.users.filter((u) => u.status === 'LOCKED').length,
      totalGroups: mockDb.adminGroups.length,
      aiCallsToday: mockDb.aiUsage.usedToday,
      newFeedbackCount: mockDb.feedbacks.filter((f) => f.status === 'NEW').length,
      dailyTrend: [
        { date: '05/12', newUsers: 2, aiCalls: 23 },
        { date: '06/12', newUsers: 3, aiCalls: 31 },
        { date: '07/12', newUsers: 1, aiCalls: 30 },
        { date: '08/12', newUsers: 4, aiCalls: 36 },
        { date: '09/12', newUsers: 2, aiCalls: 41 },
        { date: '10/12', newUsers: 3, aiCalls: 38 },
        { date: '11/12', newUsers: 5, aiCalls: 42 },
      ],
    }),
  ),

  http.get(`${API}/admin/users`, ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') || 0);
    const size = Number(url.searchParams.get('size') || 20);
    const search = (url.searchParams.get('search') || '').toLowerCase();
    const status = url.searchParams.get('status') || '';

    const filtered = mockDb.users.filter((u) => {
      const matchSearch =
        !search ||
        u.email.toLowerCase().includes(search) ||
        u.fullName.toLowerCase().includes(search);
      const matchStatus = !status || u.status === status;
      return matchSearch && matchStatus;
    });

    const start = page * size;
    return ok({
      items: filtered.slice(start, start + size),
      page,
      size,
      totalItems: filtered.length,
      totalPages: Math.max(1, Math.ceil(filtered.length / size)),
    });
  }),

  http.get(`${API}/admin/users/:id`, ({ params }) => {
    const id = Number(params.id);
    const user = mockDb.users.find((u) => u.id === id);
    if (!user) return fail('NOT_FOUND', 'Không tìm thấy người dùng', 404);
    return ok(user);
  }),

  http.patch(`${API}/admin/users/:id/status`, async ({ params, request }) => {
    const id = Number(params.id);
    const body = (await request.json()) as { status: 'ACTIVE' | 'LOCKED'; reason?: string };
    const user = mockDb.users.find((u) => u.id === id);
    if (!user) return fail('NOT_FOUND', 'Không tìm thấy người dùng', 404);
    if (user.role === 'ADMIN' && body.status === 'LOCKED') {
      return fail('FORBIDDEN', 'Không thể khóa tài khoản quản trị viên cuối cùng', 403);
    }
    if (!body.reason || !body.reason.trim()) {
      return fail('VALIDATION_ERROR', 'Bắt buộc nhập lý do thay đổi trạng thái', 400, [
        { field: 'reason', message: 'Lý do không được để trống' },
      ]);
    }
    user.status = body.status;
    user.lockReason = body.status === 'LOCKED' ? body.reason : undefined;
    mockDb.auditLogs.unshift({
      id: Date.now(),
      actorEmail: 'admin@groupsync.vn',
      action: body.status === 'LOCKED' ? 'USER_LOCKED' : 'USER_UNLOCKED',
      targetType: 'USER',
      targetId: user.id,
      reason: body.reason,
      createdAt: new Date().toISOString(),
    });
    return ok(user, 'Cập nhật trạng thái thành công');
  }),

  http.get(`${API}/admin/groups`, ({ request }) => {
    const url = new URL(request.url);
    const search = (url.searchParams.get('search') || '').toLowerCase();
    const filtered = search
      ? mockDb.adminGroups.filter(
          (g) =>
            g.name.toLowerCase().includes(search) || g.ownerEmail.toLowerCase().includes(search),
        )
      : mockDb.adminGroups;
    return ok({
      items: filtered,
      page: 0,
      size: 20,
      totalItems: filtered.length,
      totalPages: 1,
    });
  }),

  http.get(`${API}/admin/groups/:id`, ({ params }) => {
    const id = Number(params.id);
    const g = mockDb.adminGroups.find((item) => item.id === id);
    if (!g) return fail('NOT_FOUND', 'Không tìm thấy nhóm', 404);
    return ok(g);
  }),

  http.get(`${API}/admin/audit-logs`, ({ request }) => {
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';
    const filtered = action
      ? mockDb.auditLogs.filter((l) => l.action === action)
      : mockDb.auditLogs;
    return ok({
      items: filtered,
      page: 0,
      size: 25,
      totalItems: filtered.length,
      totalPages: 1,
    });
  }),

  http.get(`${API}/admin/ai-usage`, () => ok(mockDb.aiUsage)),
  http.get(`${API}/admin/health`, () => ok(mockDb.serviceHealth)),

  http.get(`${API}/admin/feedbacks`, ({ request }) => {
    const status = new URL(request.url).searchParams.get('status') || '';
    const filtered = status
      ? mockDb.feedbacks.filter((f) => f.status === status)
      : mockDb.feedbacks;
    return ok({
      items: filtered,
      page: 0,
      size: 20,
      totalItems: filtered.length,
      totalPages: 1,
    });
  }),

  http.patch(`${API}/admin/feedbacks/:id`, async ({ params, request }) => {
    const id = Number(params.id);
    const body = (await request.json()) as {
      status: PilotFeedbackDto['status'];
      adminNote?: string;
    };
    const fb = mockDb.feedbacks.find((f) => f.id === id);
    if (!fb) return fail('NOT_FOUND', 'Không tìm thấy phản hồi', 404);
    fb.status = body.status;
    fb.adminNote = body.adminNote;
    mockDb.auditLogs.unshift({
      id: Date.now(),
      actorEmail: 'admin@groupsync.vn',
      action: 'FEEDBACK_UPDATED',
      targetType: 'PILOT_FEEDBACK',
      targetId: fb.id,
      reason: `Chuyển trạng thái sang ${body.status}`,
      createdAt: new Date().toISOString(),
    });
    return ok(fb, 'Đã cập nhật phản hồi');
  }),
];
