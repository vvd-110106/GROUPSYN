import { delay, http, HttpResponse } from 'msw';
import { env } from '@/app/env';
import {
  getDayCodeFromDateString,
  MAX_EVENT_DURATION_MS,
  previewRecurrenceDates,
} from '@/features/calendar/recurrenceUtils';
import {
  formatDatePartInTimeZone,
  formatTimePartInTimeZone,
  resolveDisplayTimeZone,
} from '@/utils/format';
import { mockDb } from '@/mocks/db';
import type { PilotFeedbackDto } from '@/types/admin';
import type { PageResponse } from '@/types/api';
import type { AuthUser, ThemePreference } from '@/types/auth';
import type { CalendarEventDto, CalendarShareDto, SharedCalendarDto, TravelConflictDto } from '@/types/calendar';
import type { AvailabilitySlotDto, GroupAvailabilityDto, GroupDto, GroupInviteDto, PollDto } from '@/types/group';
import type { BudgetCategory, ItineraryDto, ItineraryItemDto, RsvpResponse } from '@/types/itinerary';
import type { NotificationPreferencesDto } from '@/types/notification';
import type { SavedPlaceDto, TransportMode } from '@/types/travel';

const API = env.apiBaseUrl;
const profilePreferences = new Map<number, { timezone: string; themePreference: ThemePreference }>();
const mockResetCodes = new Map<string, number>();
const mockResetTokens = new Map<string, number>();
const mockEventIdempotency = new Map<string, { payloadHash: string; eventId: number }>();
const mockSeriesDeletedFlags = new Set<number>();
const mockRevokedShareTokens = new Set<string>();
const MAX_MOCK_OFFSET = 2_147_483_647;
const MIN_HISTORY_UTC_MS = Date.parse('1000-01-01T00:00:00Z');
const MAX_HISTORY_SPAN_MS = 1827 * 86_400_000;

function checkUnsupportedMediaType(request: Request) {
  const contentType = request.headers.get('content-type');
  if (contentType && !contentType.toLowerCase().includes('application/json')) {
    return fail('UNSUPPORTED_MEDIA_TYPE', 'Định dạng dữ liệu gửi lên không được hỗ trợ', 415);
  }
  return null;
}

function hashMockEventPayload(body: Omit<CalendarEventDto, 'id'>): string {
  return JSON.stringify({
    title: (body.title ?? '').trim(),
    description: body.description ?? null,
    location: body.location ?? null,
    category: body.category ?? null,
    startTimeUtc: body.startTimeUtc,
    endTimeUtc: body.endTimeUtc,
    timezone: body.timezone ?? 'Asia/Ho_Chi_Minh',
    allDay: Boolean(body.allDay),
    status: body.status ?? 'SCHEDULED',
    reminderMinutes: body.reminderMinutes ?? null,
    format: body.format ?? null,
    recurrenceRule: body.recurrenceRule ?? null,
  });
}

function isEditableFutureMockEvent(ev: CalendarEventDto, nowMs: number): boolean {
  return Date.parse(ev.startTimeUtc) > nowMs && ev.status === 'SCHEDULED';
}

function sameMockRecurrenceRule(
  a: CalendarEventDto['recurrenceRule'],
  b: CalendarEventDto['recurrenceRule'],
): boolean {
  if (!a || !b) return false;
  return (
    a.frequency === b.frequency &&
    (a.intervalValue || 1) === (b.intervalValue || 1) &&
    JSON.stringify(a.daysOfWeek ?? null) === JSON.stringify(b.daysOfWeek ?? null) &&
    (a.maxOccurrences ?? null) === (b.maxOccurrences ?? null) &&
    (a.untilDateUtc ?? null) === (b.untilDateUtc ?? null)
  );
}

const mockAvailability = new Map<string, AvailabilitySlotDto[]>();

function availabilityKey(groupId: number, userId: number, date: string) {
  return [groupId, userId, date].join(':');
}

function mockAvailabilityDay(date: string) {
  const start = new Date(date + 'T00:00:00+07:00').getTime();
  return [new Date(start).toISOString(), new Date(start + 86_400_000).toISOString()] as const;
}

function readMockAvailability(group: GroupDto, userId: number, date: string): GroupAvailabilityDto {
  const [dayStart, dayEnd] = mockAvailabilityDay(date);
  const members = group.members ?? [];
  const slotsByMember = members.map((member, index) => {
    const stored = mockAvailability.get(availabilityKey(group.id, member.userId, date));
    if (stored) return stored;
    if (group.id !== 1) return [];
    return mockDb.commonSlots
      .filter((slot) => index < slot.availableCount && slot.startTimeUtc >= dayStart && slot.endTimeUtc <= dayEnd)
      .map(({ startTimeUtc, endTimeUtc }) => ({ startTimeUtc, endTimeUtc }));
  });
  const points = [...new Set([dayStart, dayEnd, ...slotsByMember.flatMap((slots) =>
    slots.flatMap((slot) => [slot.startTimeUtc, slot.endTimeUtc]))])].sort();
  const heatmap = points.slice(0, -1).map((startTimeUtc, index) => {
    const endTimeUtc = points[index + 1];
    const availableCount = slotsByMember.filter((slots) =>
      slots.some((slot) => slot.startTimeUtc <= startTimeUtc && slot.endTimeUtc >= endTimeUtc)).length;
    return {
      startTimeUtc, endTimeUtc, availableCount, totalParticipants: members.length,
      score: members.length ? Math.round(100 * availableCount / members.length) : 0,
    };
  });
  const nowMs = Date.now();
  const stepMs = 15 * 60_000;
  const nextFutureMs = (Math.floor(nowMs / stepMs) + 1) * stepMs;
  const rankedSlots = heatmap
    .filter((slot) => slot.availableCount > 0 && Date.parse(slot.endTimeUtc) > nowMs)
    .flatMap((slot) => {
      const startMs = Date.parse(slot.startTimeUtc);
      const endMs = Date.parse(slot.endTimeUtc);
      if (startMs > nowMs) return [slot];
      if (nextFutureMs < endMs) {
        return [{ ...slot, startTimeUtc: new Date(nextFutureMs).toISOString() }];
      }
      return [];
    })
    .sort((a, b) =>
      b.availableCount - a.availableCount ||
      (Date.parse(b.endTimeUtc) - Date.parse(b.startTimeUtc)) - (Date.parse(a.endTimeUtc) - Date.parse(a.startTimeUtc)) ||
      a.startTimeUtc.localeCompare(b.startTimeUtc));
  return {
    date, timezone: 'Asia/Ho_Chi_Minh', totalParticipants: members.length, heatmap,
    missingMembers: members.filter((_, index) => slotsByMember[index].length === 0)
      .map(({ userId, fullName }) => ({ userId, fullName })),
    mySlots: slotsByMember[members.findIndex((member) => member.userId === userId)] ?? [],
    rankedSlots,
  };
}

function findProfileUser(request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer mock-jwt-(?:user|admin)-(\d+)$/);
  return mockDb.users.find((user) => user.id === Number(token?.[1]));
}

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

function paginate<T>(items: T[], params: URLSearchParams, defaultSize: number): PageResponse<T> {
  const requestedPage = Number(params.get('page'));
  const requestedSize = Number(params.get('size'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 0 ? requestedPage : 0;
  const size = Number.isInteger(requestedSize) && requestedSize > 0 ? requestedSize : defaultSize;
  const start = page * size;
  return {
    items: items.slice(start, start + size),
    page,
    size,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / size)),
  };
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

async function handleCreateFeedback(request: Request) {
  const mediaErr = checkUnsupportedMediaType(request);
  if (mediaErr) return mediaErr;
  const body = (await request.json()) as {
    category?: PilotFeedbackDto['category'];
    rating?: number | null;
    message?: string;
    pagePath?: string | null;
  };
  const message = (body.message ?? '').trim();
  if (message.length < 10 || message.length > 2000) {
    return fail('VALIDATION_ERROR', 'Nội dung phản hồi phải từ 10 đến 2000 ký tự', 400);
  }
  if (body.category && !['BUG', 'UX', 'FEATURE', 'PERFORMANCE', 'OTHER'].includes(body.category)) {
    return fail('VALIDATION_ERROR', 'Phân loại phản hồi không hợp lệ', 400);
  }
  if (body.rating != null && (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5)) {
    return fail('VALIDATION_ERROR', 'Đánh giá sao phải nằm trong khoảng từ 1 đến 5', 400);
  }
  let cleanPath: string | null = null;
  if (body.pagePath && body.pagePath.trim()) {
    const trimmedPath = body.pagePath.trim().split(/[?#]/)[0];
    if (!trimmedPath.startsWith('/') || trimmedPath.startsWith('//') || trimmedPath.length > 200) {
      return fail('VALIDATION_ERROR', 'Đường dẫn trang phản hồi không hợp lệ', 400);
    }
    cleanPath = trimmedPath;
  }
  const now = new Date().toISOString();
  const created: PilotFeedbackDto = {
    id: Date.now(),
    userEmail: 'user@groupsync.vn',
    category: body.category || 'OTHER',
    rating: body.rating ?? null,
    message,
    pagePath: cleanPath,
    status: 'NEW',
    adminNote: null,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.feedbacks.unshift(created);
  return ok(created, 'Đã gửi phản hồi thành công', 201);
}

function readMockCalendarShare(token: string) {
  if (mockRevokedShareTokens.has(token)) {
    return fail('SHARE_REVOKED', 'Liên kết chia sẻ lịch đã bị thu hồi.', 410);
  }
  const share = mockDb.shares.find((item) => item.shareUrl.endsWith('/shared/' + token));
  if (!share) return fail('NOT_FOUND', 'Không tìm thấy liên kết chia sẻ lịch.', 404);
  if (share.expiresAt && new Date(share.expiresAt).getTime() <= Date.now()) {
    return fail('SHARE_EXPIRED', 'Liên kết chia sẻ lịch đã hết hạn.', 410);
  }

  const showDetails = share.permission === 'READ_DETAILS';
  const calendar: SharedCalendarDto = {
    permission: share.permission,
    timezone: 'Asia/Ho_Chi_Minh',
    events: mockDb.events.filter((event) => event.status !== 'CANCELLED').map((event) => ({
      uid: 'mock-' + event.id,
      startTimeUtc: event.startTimeUtc,
      endTimeUtc: event.endTimeUtc,
      allDay: event.allDay,
      title: showDetails ? event.title : undefined,
      description: showDetails ? event.description : undefined,
      location: showDetails ? event.location : undefined,
    })),
  };
  return calendar;
}

function formatMockIcsDate(value: string) {
  return new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

function escapeMockIcsText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/([;,])/g, '\\$1');
}

// Hỗ trợ mô phỏng lỗi tập trung qua query ?mockScenario=401|403|429|500|network|empty khi kiểm thử UI.
function checkScenario(request: Request) {
  const url = new URL(request.url);
  const scenario = url.searchParams.get('mockScenario') || request.headers.get('X-Mock-Scenario');
  if (scenario === 'network') return HttpResponse.error();
  if (scenario === '401') return fail('TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn', 401);
  if (scenario === '403') return fail('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này', 403);
  if (scenario === '415') return fail('UNSUPPORTED_MEDIA_TYPE', 'Định dạng dữ liệu gửi lên không được hỗ trợ', 415);
  if (scenario === '429') return fail('AI_QUOTA_EXCEEDED', 'Đã hết hạn mức AI, đang dùng gợi ý dự phòng', 429);
  if (scenario === '500') return fail('INTERNAL_ERROR', 'Đã xảy ra lỗi hệ thống', 500);
  return null;
}

function recalcBudget() {
  const b = mockDb.budget;
  b.totalEstimated = b.items.reduce((sum, i) => sum + (i.estimatedAmount ?? 0), 0);
  b.totalActual = b.items.reduce((sum, i) => sum + (i.actualAmount ?? 0), 0);
  b.perPersonEstimated = b.participantCount > 0 ? Math.floor(b.totalEstimated / b.participantCount) : 0;
  b.remainderVnd = b.participantCount > 0 ? b.totalEstimated % b.participantCount : 0;
  b.missingEstimateCount = b.items.filter((item) => item.estimatedAmount == null).length;
  b.overBudget = b.totalEstimated > b.budgetLimit;
  b.remainingVnd = Math.max(0, b.budgetLimit - b.totalEstimated);
  b.excessVnd = Math.max(0, b.totalEstimated - b.budgetLimit);
  b.usagePercent = b.budgetLimit === 0 ? null : Math.round((b.totalEstimated * 10000) / b.budgetLimit) / 100;
  b.actualOverBudget = b.totalActual > b.budgetLimit;
  b.actualRemainingVnd = Math.max(0, b.budgetLimit - b.totalActual);
  b.actualExcessVnd = Math.max(0, b.totalActual - b.budgetLimit);
  b.actualUsagePercent = b.budgetLimit === 0 ? null : Math.round((b.totalActual * 10000) / b.budgetLimit) / 100;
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
    const mediaErr = checkUnsupportedMediaType(request);
    if (mediaErr) return mediaErr;
    await delay(150);
    const body = (await request.json()) as { email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('VALIDATION_ERROR', 'Email không đúng định dạng.', 400, [
        { field: 'email', message: !email ? 'Vui lòng nhập email.' : 'Email không đúng định dạng.' },
      ]);
    }
    if (!password.trim()) {
      return fail('VALIDATION_ERROR', 'Vui lòng nhập mật khẩu.', 400, [
        { field: 'password', message: 'Vui lòng nhập mật khẩu.' },
      ]);
    }
    const found = mockDb.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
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
    const mediaErr = checkUnsupportedMediaType(request);
    if (mediaErr) return mediaErr;
    await delay(150);
    const body = (await request.json()) as { email?: string; fullName?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
      return fail('VALIDATION_ERROR', 'Email không đúng định dạng.', 400, [
        { field: 'email', message: 'Email không đúng định dạng.' },
      ]);
    }
    if (fullName.length < 2 || fullName.length > 120) {
      return fail('VALIDATION_ERROR', 'Họ và tên phải từ 2 đến 120 ký tự.', 400, [
        { field: 'fullName', message: 'Họ và tên phải từ 2 đến 120 ký tự.' },
      ]);
    }
    if (!password.trim() || password.length < 8 || new TextEncoder().encode(password).length > 72) {
      return fail('VALIDATION_ERROR', 'Mật khẩu phải từ 8 đến 72 ký tự.', 400, [
        { field: 'password', message: 'Mật khẩu phải từ 8 đến 72 ký tự.' },
      ]);
    }
    const exists = mockDb.users.some((u) => u.email.toLowerCase() === email.toLowerCase());
    if (exists) {
      return fail('CONFLICT', 'Email này đã được đăng ký', 409);
    }
    const nextId = Math.max(...mockDb.users.map((u) => u.id)) + 1;
    const newUser = {
      id: nextId,
      email: email.toLowerCase(),
      fullName,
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
  http.post(`${API}/auth/refresh`, () => fail('TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn', 401)),
  http.post(`${API}/auth/forgot-password`, async ({ request }) => {
    const { email } = (await request.json()) as { email: string };
    await delay(150);
    mockResetCodes.set(email.trim().toLowerCase(), Date.now() + 600_000);
    return ok({ retryAfterSeconds: 60 }, 'Nếu email này đã đăng ký với GROUPSYNC, bạn sẽ nhận được mã xác minh.');
  }),
  http.post(`${API}/auth/verify-reset-code`, async ({ request }) => {
    const { email, code } = (await request.json()) as { email: string; code: string };
    const address = email.trim().toLowerCase();
    if ((mockResetCodes.get(address) ?? 0) <= Date.now()) {
      return fail('TOKEN_EXPIRED', 'Mã không còn hiệu lực. Vui lòng yêu cầu mã mới.', 401);
    }
    if (code !== '012345' || !mockDb.users.some((user) => user.email.toLowerCase() === address && user.status !== 'LOCKED')) {
      return fail('UNAUTHORIZED', 'Mã xác minh không đúng. Vui lòng nhập lại.', 401);
    }
    mockResetCodes.delete(address);
    const token = crypto.randomUUID();
    mockResetTokens.set(token, Date.now() + 300_000);
    return ok({ token });
  }),
  http.post(`${API}/auth/reset-password`, async ({ request }) => {
    const { token } = (await request.json()) as { token: string };
    await delay(150);
    if ((mockResetTokens.get(token) ?? 0) <= Date.now()) {
      return fail('UNAUTHORIZED', 'Phiên đặt lại mật khẩu không còn hiệu lực.', 401);
    }
    mockResetTokens.delete(token);
    return ok({ reset: true }, 'Đặt lại mật khẩu thành công');
  }),
  http.get(`${API}/users/me`, ({ request }) => {
    const user = findProfileUser(request);
    if (!user) return fail('UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục', 401);
    const preferences = profilePreferences.get(user.id);
    return ok<AuthUser>({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      timezone: preferences?.timezone ?? 'Asia/Ho_Chi_Minh',
      themePreference: preferences?.themePreference ?? 'SYSTEM',
    });
  }),
  http.put(`${API}/users/me`, async ({ request }) => {
    const mediaErr = checkUnsupportedMediaType(request);
    if (mediaErr) return mediaErr;
    const user = findProfileUser(request);
    if (!user) return fail('UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục', 401);
    const body = (await request.json()) as {
      fullName?: string;
      timezone?: string;
      themePreference?: ThemePreference;
    };
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    if (fullName.length < 2 || fullName.length > 120) {
      return fail('VALIDATION_ERROR', 'Họ và tên phải từ 2 đến 120 ký tự.', 400, [
        { field: 'fullName', message: 'Họ và tên phải từ 2 đến 120 ký tự.' },
      ]);
    }
    const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : '';
    if (!timezone) {
      return fail('VALIDATION_ERROR', 'Vui lòng chọn múi giờ.', 400, [
        { field: 'timezone', message: 'Vui lòng chọn múi giờ.' },
      ]);
    }
    const themePreference = body.themePreference ?? 'SYSTEM';
    user.fullName = fullName;
    profilePreferences.set(user.id, { timezone, themePreference });
    return ok<AuthUser>({ id: user.id, email: user.email, fullName, role: user.role, timezone, themePreference });
  }),
  http.put(`${API}/users/me/password`, async ({ request }) => {
    const mediaErr = checkUnsupportedMediaType(request);
    if (mediaErr) return mediaErr;
    const user = findProfileUser(request);
    if (!user) return fail('UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục', 401);
    await delay(150);
    const body = (await request.json()) as { currentPassword?: string; newPassword?: string };
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword.trim()) {
      return fail('VALIDATION_ERROR', 'Vui lòng nhập mật khẩu hiện tại.', 400, [
        { field: 'currentPassword', message: 'Vui lòng nhập mật khẩu hiện tại.' },
      ]);
    }
    if (!newPassword.trim() || newPassword.length < 8 || new TextEncoder().encode(newPassword).length > 72) {
      return fail('VALIDATION_ERROR', 'Mật khẩu mới phải từ 8 đến 72 ký tự.', 400, [
        { field: 'newPassword', message: 'Mật khẩu mới phải từ 8 đến 72 ký tự.' },
      ]);
    }
    if (newPassword === currentPassword) {
      return fail('VALIDATION_ERROR', 'Mật khẩu mới phải khác mật khẩu hiện tại.', 400, [
        { field: 'newPassword', message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' },
      ]);
    }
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
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (from && Number.isNaN(Date.parse(from))) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ.', 400);
    }
    if (to && Number.isNaN(Date.parse(to))) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ.', 400);
    }
    if (from && to) {
      const fromMs = Date.parse(from);
      const toMs = Date.parse(to);
      if (toMs <= fromMs) {
        return fail('VALIDATION_ERROR', 'Thời gian kết thúc phải sau thời gian bắt đầu.', 400);
      }
      if (toMs - fromMs > 366 * 5 * 86_400_000) {
        return fail('VALIDATION_ERROR', 'Khoảng thời gian truy vấn tối đa là 5 năm.', 400);
      }
    }
    return ok(mockDb.events.filter((event) =>
      (!from || new Date(event.endTimeUtc) > new Date(from))
      && (!to || new Date(event.startTimeUtc) < new Date(to)),
    ));
  }),

  http.post(`${API}/events`, async ({ request }) => {
    const body = (await request.json()) as Omit<CalendarEventDto, 'id'>;
    const nowMs = Date.now();
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() || null;
    if (request.headers.has('Idempotency-Key') && (!idempotencyKey || idempotencyKey.length > 128)) {
      return fail('VALIDATION_ERROR', 'Khóa chống tạo trùng (Idempotency-Key) không hợp lệ.', 400);
    }
    const payloadHash = idempotencyKey ? hashMockEventPayload(body) : null;
    if (idempotencyKey && mockEventIdempotency.has(idempotencyKey)) {
      const stored = mockEventIdempotency.get(idempotencyKey)!;
      if (stored.payloadHash !== payloadHash) {
        return fail(
          'IDEMPOTENCY_CONFLICT',
          'Khóa chống tạo trùng đã được dùng cho một yêu cầu có nội dung khác.',
          409,
        );
      }
      const existing = mockDb.events.find((e) => e.id === stored.eventId);
      if (!existing) {
        return fail('CONFLICT', 'Yêu cầu tạo sự kiện trước đó đã được xử lý nhưng sự kiện tương ứng đã bị xóa.', 409);
      }
      return ok(existing, 'Đã tạo sự kiện.', 201);
    }

    if ((body.title ?? '').trim().length < 2) {
      return fail('VALIDATION_ERROR', 'Tiêu đề sự kiện phải có ít nhất 2 ký tự.', 400);
    }
    if (body.status && body.status !== 'SCHEDULED') {
      return fail('VALIDATION_ERROR', 'Sự kiện tạo mới phải ở trạng thái đã lên lịch (SCHEDULED).', 400);
    }
    const startMs = Date.parse(body.startTimeUtc);
    const endMs = Date.parse(body.endTimeUtc);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc phải sau thời gian bắt đầu.', 400);
    }
    if (endMs - startMs > MAX_EVENT_DURATION_MS) {
      return fail('VALIDATION_ERROR', 'Thời lượng một sự kiện không được vượt quá 30 ngày (720 giờ).', 400);
    }
    if (startMs <= nowMs) {
      return fail('VALIDATION_ERROR', 'Không thể tạo sự kiện với thời gian bắt đầu ở quá khứ hoặc hiện tại.', 400);
    }
    if (body.reminderMinutes !== undefined && body.reminderMinutes !== null) {
      if (!Number.isInteger(body.reminderMinutes) || body.reminderMinutes < 0 || body.reminderMinutes > 10_080) {
        return fail('VALIDATION_ERROR', 'Số phút nhắc sự kiện phải là số nguyên từ 0 đến 10080 phút.', 400);
      }
      if (startMs - body.reminderMinutes * 60_000 <= nowMs) {
        return fail(
          'VALIDATION_ERROR',
          'Thời điểm nhắc nhở đã trôi qua. Vui lòng chọn số phút nhắc nhỏ hơn, nhắc đúng giờ (0 phút) hoặc chọn không nhắc nhở.',
          400,
        );
      }
    }

    if (!body.recurrenceRule) {
      const created: CalendarEventDto = {
        ...body,
        title: body.title.trim(),
        status: 'SCHEDULED',
        id: Date.now(),
      };
      mockDb.events.push(created);
      if (idempotencyKey && payloadHash) {
        mockEventIdempotency.set(idempotencyKey, { payloadHash, eventId: created.id });
      }
      return ok(created, 'Đã tạo sự kiện.', 201);
    }

    const tz = resolveDisplayTimeZone(body.timezone);
    const startDate = formatDatePartInTimeZone(body.startTimeUtc, tz);
    const endDate = formatDatePartInTimeZone(body.endTimeUtc, tz);
    const startTime = formatTimePartInTimeZone(body.startTimeUtc, tz);
    const endTime = formatTimePartInTimeZone(body.endTimeUtc, tz);
    const rule = body.recurrenceRule;
    const endMode = rule.untilDateUtc && !rule.maxOccurrences ? 'UNTIL' : 'COUNT';
    const preview = previewRecurrenceDates({
      startDate,
      frequency: rule.frequency,
      intervalValue: rule.intervalValue || 1,
      daysOfWeek:
        rule.frequency === 'WEEKLY'
          ? (rule.daysOfWeek?.length ? rule.daysOfWeek : [getDayCodeFromDateString(startDate)])
          : [],
      endMode,
      maxOccurrences: rule.maxOccurrences ?? 4,
      untilDate: rule.untilDateUtc ? formatDatePartInTimeZone(rule.untilDateUtc, tz) : startDate,
      startTime,
      endDate,
      endTime,
      timeZone: tz,
    });
    if (preview.error || !preview.slots?.length) {
      return fail('VALIDATION_ERROR', preview.error || 'Cấu hình lịch lặp không hợp lệ.', 400);
    }
    const baseId = Date.now();
    const ruleId = baseId;
    const createdEvents: CalendarEventDto[] = preview.slots.map((slot, index) => ({
      ...body,
      title: body.title.trim(),
      status: 'SCHEDULED',
      timezone: tz,
      id: baseId + index + 1,
      startTimeUtc: slot.startTimeUtc,
      endTimeUtc: slot.endTimeUtc,
      recurrenceRuleId: ruleId,
      seriesCount: preview.slots!.length,
    }));
    mockDb.events.push(...createdEvents);
    if (idempotencyKey && payloadHash) {
      mockEventIdempotency.set(idempotencyKey, { payloadHash, eventId: createdEvents[0].id });
    }
    return ok(createdEvents[0], `Đã tạo chuỗi ${createdEvents.length} sự kiện lặp.`, 201);
  }),

  http.put(`${API}/events/:id`, async ({ params, request }) => {
    const id = Number(params.id);
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') ?? 'SINGLE';
    const confirmRegenerate = url.searchParams.get('confirmRegenerate') === 'true';
    const patch = (await request.json()) as Partial<CalendarEventDto>;
    const idx = mockDb.events.findIndex((e) => e.id === id);
    if (idx === -1) return fail('NOT_FOUND', 'Không tìm thấy sự kiện', 404);
    const target = mockDb.events[idx];
    const nowMs = Date.now();

    if (patch.reminderMinutes !== undefined && patch.reminderMinutes !== null) {
      if (!Number.isInteger(patch.reminderMinutes) || patch.reminderMinutes < 0 || patch.reminderMinutes > 10_080) {
        return fail('VALIDATION_ERROR', 'Số phút nhắc sự kiện phải là số nguyên từ 0 đến 10080 phút.', 400);
      }
    }

    if (scope === 'SERIES' && target.recurrenceRuleId) {
      const ruleId = target.recurrenceRuleId;
      const series = mockDb.events
        .filter((e) => e.recurrenceRuleId === ruleId)
        .sort((a, b) => Date.parse(a.startTimeUtc) - Date.parse(b.startTimeUtc));
      const editableFuture = series.filter((e) => isEditableFutureMockEvent(e, nowMs));
      const protectedIds = new Set(series.filter((e) => !isEditableFutureMockEvent(e, nowMs)).map((e) => e.id));
      if (editableFuture.length === 0) {
        return fail('NO_FUTURE_OCCURRENCES', 'Không còn buổi tương lai hợp lệ nào trong chuỗi để cập nhật.', 409);
      }

      if (patch.recurrenceRule === null) {
        const kept = isEditableFutureMockEvent(target, nowMs) ? target : editableFuture[0];
        const futureDeleteIds = new Set(editableFuture.filter((e) => e.id !== kept.id).map((e) => e.id));
        mockDb.events = mockDb.events
          .filter((e) => !futureDeleteIds.has(e.id))
          .map((e) => {
            if (protectedIds.has(e.id)) return { ...e, recurrenceRuleId: null, recurrenceRule: null, seriesCount: null };
            if (e.id === kept.id) {
              return { ...e, ...patch, recurrenceRuleId: null, recurrenceRule: null, seriesCount: null };
            }
            return e;
          });
        mockSeriesDeletedFlags.delete(ruleId);
        return ok(mockDb.events.find((e) => e.id === kept.id)!, 'Đã cập nhật sự kiện.');
      }

      const changingRule =
        patch.recurrenceRule !== undefined &&
        patch.recurrenceRule !== null &&
        !sameMockRecurrenceRule(target.recurrenceRule, patch.recurrenceRule);

      if (changingRule) {
        if (mockSeriesDeletedFlags.has(ruleId) && !confirmRegenerate) {
          return fail(
            'RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED',
            'Bạn đã từng xóa một số buổi trong chuỗi này. Việc thay đổi quy tắc lặp có thể tạo lại các buổi đó.',
            409,
          );
        }
        const firstFuture = editableFuture[0];
        const tz = resolveDisplayTimeZone(patch.timezone ?? firstFuture.timezone);
        const anchorStart = patch.startTimeUtc ?? firstFuture.startTimeUtc;
        const anchorEnd = patch.endTimeUtc ?? firstFuture.endTimeUtc;
        const preview = previewRecurrenceDates({
          startDate: formatDatePartInTimeZone(anchorStart, tz),
          frequency: patch.recurrenceRule!.frequency,
          intervalValue: patch.recurrenceRule!.intervalValue || 1,
          daysOfWeek:
            patch.recurrenceRule!.frequency === 'WEEKLY'
              ? (patch.recurrenceRule!.daysOfWeek?.length
                  ? patch.recurrenceRule!.daysOfWeek
                  : [getDayCodeFromDateString(formatDatePartInTimeZone(anchorStart, tz))])
              : [],
          endMode: patch.recurrenceRule!.untilDateUtc && !patch.recurrenceRule!.maxOccurrences ? 'UNTIL' : 'COUNT',
          maxOccurrences: patch.recurrenceRule!.maxOccurrences ?? 4,
          untilDate: patch.recurrenceRule!.untilDateUtc
            ? formatDatePartInTimeZone(patch.recurrenceRule!.untilDateUtc, tz)
            : formatDatePartInTimeZone(anchorStart, tz),
          startTime: formatTimePartInTimeZone(anchorStart, tz),
          endDate: formatDatePartInTimeZone(anchorEnd, tz),
          endTime: formatTimePartInTimeZone(anchorEnd, tz),
          timeZone: tz,
        });
        if (preview.error || !preview.slots?.length) {
          return fail('VALIDATION_ERROR', preview.error || 'Cấu hình lịch lặp không hợp lệ.', 400);
        }
        const obsoleteFutureIds = new Set(editableFuture.filter((e) => e.id !== firstFuture.id).map((e) => e.id));
        const baseId = Date.now();
        const rebuilt: CalendarEventDto[] = preview.slots.map((slot, index) => ({
          ...firstFuture,
          title: patch.title?.trim() ?? firstFuture.title,
          description: patch.description ?? firstFuture.description,
          location: patch.location ?? firstFuture.location,
          category: patch.category ?? firstFuture.category,
          reminderMinutes: patch.reminderMinutes !== undefined ? patch.reminderMinutes : firstFuture.reminderMinutes,
          timezone: tz,
          id: index === 0 ? firstFuture.id : baseId + index,
          startTimeUtc: slot.startTimeUtc,
          endTimeUtc: slot.endTimeUtc,
          recurrenceRuleId: ruleId,
          recurrenceRule: patch.recurrenceRule!,
          seriesCount: preview.slots!.length,
        }));
        mockDb.events = [
          ...mockDb.events
            .filter((e) => !obsoleteFutureIds.has(e.id) && e.id !== firstFuture.id)
            .map((e) => (protectedIds.has(e.id) ? { ...e, recurrenceRuleId: null, recurrenceRule: null, seriesCount: null } : e)),
          ...rebuilt,
        ];
        mockSeriesDeletedFlags.delete(ruleId);
        return ok(rebuilt[0], 'Đã cập nhật sự kiện.');
      }

      const editableIds = new Set(editableFuture.map((e) => e.id));
      mockDb.events = mockDb.events.map((e) =>
        editableIds.has(e.id)
          ? {
              ...e,
              title: patch.title?.trim() ?? e.title,
              description: patch.description ?? e.description,
              location: patch.location ?? e.location,
              category: patch.category ?? e.category,
              reminderMinutes: patch.reminderMinutes !== undefined ? patch.reminderMinutes : e.reminderMinutes,
            }
          : e,
      );
      const updated = mockDb.events.find((e) => e.id === (editableIds.has(id) ? id : editableFuture[0].id))!;
      return ok(updated, 'Đã cập nhật sự kiện.');
    }

    const oldStartMs = Date.parse(target.startTimeUtc);
    const nextStart = patch.startTimeUtc ?? target.startTimeUtc;
    const nextEnd = patch.endTimeUtc ?? target.endTimeUtc;
    const nextStartMs = Date.parse(nextStart);
    const nextEndMs = Date.parse(nextEnd);
    const timeChanged = nextStart !== target.startTimeUtc || nextEnd !== target.endTimeUtc;
    if (nextEndMs <= nextStartMs) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc phải sau thời gian bắt đầu.', 400);
    }
    if (nextEndMs - nextStartMs > MAX_EVENT_DURATION_MS) {
      return fail('VALIDATION_ERROR', 'Thời lượng một sự kiện không được vượt quá 30 ngày (720 giờ).', 400);
    }
    if (oldStartMs <= nowMs && timeChanged) {
      return fail('VALIDATION_ERROR', 'Không thể thay đổi thời gian của sự kiện đã bắt đầu hoặc đã diễn ra.', 400);
    }
    if (oldStartMs > nowMs && timeChanged && nextStartMs <= nowMs) {
      return fail('VALIDATION_ERROR', 'Không thể dời sự kiện tương lai về thời điểm quá khứ hoặc hiện tại.', 400);
    }
    if (target.recurrenceRuleId && timeChanged) {
      const siblingOverlap = mockDb.events.some(
        (e) =>
          e.recurrenceRuleId === target.recurrenceRuleId &&
          e.id !== target.id &&
          e.status !== 'CANCELLED' &&
          nextStartMs < Date.parse(e.endTimeUtc) &&
          nextEndMs > Date.parse(e.startTimeUtc),
      );
      if (siblingOverlap) {
        return fail('VALIDATION_ERROR', 'Thời gian mới làm buổi này chồng lấn với một buổi khác trong cùng chuỗi lịch lặp.', 400);
      }
    }
    mockDb.events[idx] = { ...target, ...patch };
    return ok(mockDb.events[idx], 'Đã cập nhật sự kiện.');
  }),

  http.delete(`${API}/events/:id`, ({ params, request }) => {
    const id = Number(params.id);
    const scope = new URL(request.url).searchParams.get('scope') ?? 'SINGLE';
    const target = mockDb.events.find((e) => e.id === id);
    if (!target) return fail('NOT_FOUND', 'Không tìm thấy sự kiện', 404);
    const nowMs = Date.now();

    if (scope === 'SERIES' && target.recurrenceRuleId) {
      const ruleId = target.recurrenceRuleId;
      const series = mockDb.events.filter((e) => e.recurrenceRuleId === ruleId);
      const deletableIds = new Set(series.filter((e) => isEditableFutureMockEvent(e, nowMs)).map((e) => e.id));
      if (deletableIds.size === 0) {
        return fail('NO_FUTURE_OCCURRENCES', 'Không còn buổi tương lai hợp lệ nào trong chuỗi để xóa.', 409);
      }
      mockDb.events = mockDb.events
        .filter((e) => !deletableIds.has(e.id))
        .map((e) =>
          e.recurrenceRuleId === ruleId
            ? { ...e, recurrenceRuleId: null, recurrenceRule: null, seriesCount: null }
            : e,
        );
      mockSeriesDeletedFlags.delete(ruleId);
      return ok({ deletedId: id, deletedCount: deletableIds.size }, 'Đã xóa sự kiện.');
    }

    mockDb.events = mockDb.events.filter((e) => e.id !== id);
    if (target.recurrenceRuleId) {
      const remaining = mockDb.events.filter((e) => e.recurrenceRuleId === target.recurrenceRuleId).length;
      if (remaining > 0) {
        mockSeriesDeletedFlags.add(target.recurrenceRuleId);
        mockDb.events = mockDb.events.map((e) =>
          e.recurrenceRuleId === target.recurrenceRuleId ? { ...e, seriesCount: remaining } : e,
        );
      } else {
        mockSeriesDeletedFlags.delete(target.recurrenceRuleId);
      }
    }
    return ok({ deletedId: id, deletedCount: 1 }, 'Đã xóa sự kiện.');
  }),

  http.post(`${API}/events/check-conflicts`, async ({ request }) => {
    const {
      startTimeUtc,
      endTimeUtc,
      travelDurationMinutes = 0,
      bufferMinutes = 0,
      excludeEventId,
      excludeRecurrenceRuleId,
      timezone,
      recurrenceRule,
    } = (await request.json()) as {
      startTimeUtc?: string;
      endTimeUtc?: string;
      travelDurationMinutes?: number;
      bufferMinutes?: number;
      excludeEventId?: number;
      excludeRecurrenceRuleId?: number;
      timezone?: string;
      recurrenceRule?: CalendarEventDto['recurrenceRule'];
    };
    if (!startTimeUtc || !endTimeUtc) {
      return fail('VALIDATION_ERROR', 'Thời gian bắt đầu và kết thúc không được để trống.', 400);
    }
    const start = Date.parse(startTimeUtc);
    const end = Date.parse(endTimeUtc);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc phải sau thời gian bắt đầu.', 400);
    }
    if (end - start > MAX_EVENT_DURATION_MS) {
      return fail('VALIDATION_ERROR', 'Thời lượng một sự kiện không được vượt quá 30 ngày (720 giờ).', 400);
    }

    let slotsToCheck: Array<{ startMs: number; endMs: number }> = [{ startMs: start, endMs: end }];
    if (recurrenceRule) {
      const tz = resolveDisplayTimeZone(timezone);
      const startDate = formatDatePartInTimeZone(startTimeUtc, tz);
      const preview = previewRecurrenceDates({
        startDate,
        frequency: recurrenceRule.frequency,
        intervalValue: recurrenceRule.intervalValue || 1,
        daysOfWeek:
          recurrenceRule.frequency === 'WEEKLY'
            ? (recurrenceRule.daysOfWeek?.length
                ? recurrenceRule.daysOfWeek
                : [getDayCodeFromDateString(startDate)])
            : [],
        endMode: recurrenceRule.untilDateUtc && !recurrenceRule.maxOccurrences ? 'UNTIL' : 'COUNT',
        maxOccurrences: recurrenceRule.maxOccurrences ?? 4,
        untilDate: recurrenceRule.untilDateUtc
          ? formatDatePartInTimeZone(recurrenceRule.untilDateUtc, tz)
          : startDate,
        startTime: formatTimePartInTimeZone(startTimeUtc, tz),
        endDate: formatDatePartInTimeZone(endTimeUtc, tz),
        endTime: formatTimePartInTimeZone(endTimeUtc, tz),
        timeZone: tz,
      });
      if (preview.error || !preview.slots?.length) {
        return fail('VALIDATION_ERROR', preview.error || 'Cấu hình lịch lặp không hợp lệ.', 400);
      }
      slotsToCheck = preview.slots.map((s) => ({
        startMs: Date.parse(s.startTimeUtc),
        endMs: Date.parse(s.endTimeUtc),
      }));
    }

    const activeEvents = mockDb.events.filter(
      (ev) =>
        ev.status !== 'CANCELLED' &&
        ev.id !== excludeEventId &&
        (!excludeRecurrenceRuleId || ev.recurrenceRuleId !== excludeRecurrenceRuleId),
    );

    const uniqueConflicts = new Map<number, CalendarEventDto>();
    let conflictingOccurrenceCount = 0;
    let firstConflictSlot: { startMs: number; endMs: number } | null = null;
    for (const slot of slotsToCheck) {
      let slotHit = false;
      for (const ev of activeEvents) {
        const s = Date.parse(ev.startTimeUtc);
        const e = Date.parse(ev.endTimeUtc);
        if (slot.startMs < e && slot.endMs > s) {
          uniqueConflicts.set(ev.id, ev);
          slotHit = true;
        }
      }
      if (slotHit) {
        conflictingOccurrenceCount += 1;
        if (!firstConflictSlot) firstConflictSlot = slot;
      }
    }
    const conflicts = [...uniqueConflicts.values()];

    const requiredMinutes = Math.max(0, travelDurationMinutes + bufferMinutes);
    const travelConflicts: TravelConflictDto[] = [];
    if (requiredMinutes > 0 && conflicts.length === 0) {
      for (const prev of activeEvents) {
        if (prev.format === 'ONLINE' || prev.format === 'NO_LOCATION') continue;
        const prevEnd = Date.parse(prev.endTimeUtc);
        const gapMinutes = Math.round((start - prevEnd) / 60_000);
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
    const nowMs = Date.now();
    const baseSlot = firstConflictSlot ?? { startMs: start, endMs: end };
    const durationMs = baseSlot.endMs - baseSlot.startMs;
    const rawSuggestStart =
      travelConflicts.length > 0
        ? Date.parse(travelConflicts[0].previousEndTimeUtc) + (requiredMinutes + 5) * 60_000
        : baseSlot.endMs + 30 * 60_000;
    const earliestFutureSuggest = Math.max(rawSuggestStart, nowMs + 60_000);

    const suggestedSlots = hasAny
      ? [
          {
            startTimeUtc: new Date(earliestFutureSuggest).toISOString(),
            endTimeUtc: new Date(earliestFutureSuggest + durationMs).toISOString(),
          },
          {
            startTimeUtc: new Date(Math.max(baseSlot.startMs + 86_400_000, earliestFutureSuggest + durationMs)).toISOString(),
            endTimeUtc: new Date(Math.max(baseSlot.startMs + 86_400_000, earliestFutureSuggest + durationMs) + durationMs).toISOString(),
          },
        ]
      : [];

    return ok({
      hasConflict: hasAny,
      conflicts,
      travelConflicts,
      suggestedSlots,
      conflictingOccurrenceCount,
    });
  }),

  http.get(`${API}/shares`, () => ok(mockDb.shares)),
  http.post(`${API}/shares`, async ({ request }) => {
    const mediaErr = checkUnsupportedMediaType(request);
    if (mediaErr) return mediaErr;
    const body = (await request.json()) as { permission?: string; expiresAt?: string | null };
    if (body.permission !== 'FREE_BUSY' && body.permission !== 'READ_DETAILS') {
      return fail('VALIDATION_ERROR', 'Vui lòng chọn quyền hiển thị hợp lệ.', 400, [
        { field: 'permission', message: 'Quyền hiển thị phải là FREE_BUSY hoặc READ_DETAILS.' },
      ]);
    }
    let expiresAt: string | undefined;
    if (body.expiresAt != null && body.expiresAt !== '') {
      const parsed = Date.parse(body.expiresAt);
      if (Number.isNaN(parsed) || parsed <= Date.now()) {
        return fail('VALIDATION_ERROR', 'Thời hạn liên kết phải sau thời điểm hiện tại.', 400, [
          { field: 'expiresAt', message: 'Thời hạn liên kết phải sau thời điểm hiện tại.' },
        ]);
      }
      expiresAt = new Date(parsed).toISOString();
    }
    const token = Math.random().toString(36).slice(2, 10);
    const created: CalendarShareDto = {
      id: Date.now(),
      shareUrl: `${window.location.origin}/shared/${token}`,
      permission: body.permission,
      expiresAt,
      createdAt: new Date().toISOString(),
    };
    mockDb.shares.unshift(created);
    return ok(created, 'Tạo liên kết chia sẻ thành công', 201);
  }),
  http.delete(`${API}/shares/:id`, ({ params }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã liên kết chia sẻ không hợp lệ.', 400, [
        { field: 'id', message: 'Mã liên kết chia sẻ phải là số nguyên dương.' },
      ]);
    }
    const found = mockDb.shares.find((s) => s.id === id);
    if (!found) {
      return fail('NOT_FOUND', 'Không tìm thấy liên kết chia sẻ lịch.', 404);
    }
    const token = found.shareUrl.split('/').at(-1);
    if (token) mockRevokedShareTokens.add(token);
    mockDb.shares = mockDb.shares.filter((s) => s.id !== id);
    return ok({ revokedId: id }, 'Đã thu hồi liên kết chia sẻ');
  }),
  http.get(`${API}/public/shares/:token`, ({ params }) => {
    const calendar = readMockCalendarShare(String(params.token));
    return calendar instanceof HttpResponse ? calendar : ok(calendar);
  }),
  http.get(`${API}/public/shares/:token/ics`, ({ params }) => {
    const calendar = readMockCalendarShare(String(params.token));
    if (calendar instanceof HttpResponse) return calendar;
    const stamp = formatMockIcsDate(new Date().toISOString());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GROUPSYNC//Demo Calendar//VI'];
    for (const event of calendar.events) {
      lines.push('BEGIN:VEVENT', 'UID:' + event.uid + '@groupsync.vn', 'DTSTAMP:' + stamp,
        'DTSTART:' + formatMockIcsDate(event.startTimeUtc), 'DTEND:' + formatMockIcsDate(event.endTimeUtc),
        'SUMMARY:' + escapeMockIcsText(event.title ?? 'Bận'));
      if (event.description) lines.push('DESCRIPTION:' + escapeMockIcsText(event.description));
      if (event.location) lines.push('LOCATION:' + escapeMockIcsText(event.location));
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR', '');
    return HttpResponse.text(lines.join('\r\n'), { headers: { 'Content-Type': 'text/calendar; charset=UTF-8' } });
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

  http.put(`${API}/groups/:groupId`, async ({ params, request }) => {
    const group = mockDb.groups.find((item) => item.id === Number(params.groupId));
    if (!group) return fail('NOT_FOUND', 'Không tìm thấy nhóm', 404);
    const { name, description } = (await request.json()) as { name: string; description: string };
    Object.assign(group, { name, description });
    return ok(group);
  }),
  http.delete(`${API}/groups/:groupId`, ({ params }) => {
    const groupId = Number(params.groupId);
    const nowMs = Date.now();
    mockDb.groups = mockDb.groups.filter((item) => item.id !== groupId);
    mockDb.invites.filter((invite) => invite.groupId === groupId).forEach((invite) => { invite.revoked = true; });
    mockDb.events = mockDb.events.filter((ev) => ev.groupId !== groupId || Date.parse(ev.startTimeUtc) <= nowMs);
    return ok(null);
  }),
  http.post(`${API}/groups/:groupId/leave`, ({ params }) => {
    const groupId = Number(params.groupId);
    const group = mockDb.groups.find((item) => item.id === groupId);
    if (group && group.myRole !== 'OWNER') {
      const nowMs = Date.now();
      mockDb.groups = mockDb.groups.filter((item) => item.id !== groupId);
      // Ẩn vĩnh viễn sự kiện nhóm tương lai và vô hiệu phiếu của người rời trên poll OPEN, giữ nguyên poll FINALIZED (DEC-07).
      mockDb.events = mockDb.events.filter((ev) => ev.groupId !== groupId || Date.parse(ev.startTimeUtc) <= nowMs);
      for (const poll of mockDb.polls) {
        if (poll.groupId === groupId && poll.status === 'OPEN') {
          poll.options = poll.options.map((opt) =>
            opt.votedByMe ? { ...opt, voteCount: Math.max(0, opt.voteCount - 1), votedByMe: false } : opt,
          );
        }
      }
    }
    return ok(null);
  }),
  http.delete(`${API}/groups/:groupId/members/:userId`, ({ params }) => {
    const group = mockDb.groups.find((item) => item.id === Number(params.groupId));
    if (!group) return fail('NOT_FOUND', 'Không tìm thấy nhóm', 404);
    group.members = group.members?.filter((member) => member.userId !== Number(params.userId) || member.role === 'OWNER');
    group.memberCount = group.members?.length ?? group.memberCount;
    return ok(null);
  }),

  http.get(`${API}/groups/:groupId/common-slots`, ({ params, request }) => {
    const group = mockDb.groups.find((item) => item.id === Number(params.groupId));
    const user = findProfileUser(request);
    if (!group || !user || !group.members?.some((member) => member.userId === user.id)) {
      return fail('FORBIDDEN', 'Bạn không có quyền truy cập nhóm này.', 403);
    }
    const date = new URL(request.url).searchParams.get('date') ?? new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date());
    if (Number.isNaN(Date.parse(date + 'T00:00:00+07:00'))) {
      return fail('VALIDATION_ERROR', 'Ngày nhập giờ rảnh không hợp lệ.', 400);
    }
    return ok(readMockAvailability(group, user.id, date));
  }),
  http.put(`${API}/groups/:groupId/availability`, async ({ params, request }) => {
    const group = mockDb.groups.find((item) => item.id === Number(params.groupId));
    const user = findProfileUser(request);
    if (!group || !user || !group.members?.some((member) => member.userId === user.id)) {
      return fail('FORBIDDEN', 'Bạn không có quyền truy cập nhóm này.', 403);
    }
    const { date, slots } = await request.json() as { date: string; slots: AvailabilitySlotDto[] };
    if (Number.isNaN(Date.parse(date + 'T00:00:00+07:00'))) {
      return fail('VALIDATION_ERROR', 'Ngày nhập giờ rảnh không hợp lệ.', 400);
    }
    const nowMs = Date.now();
    const todayInVn = formatDatePartInTimeZone(new Date(nowMs).toISOString(), 'Asia/Ho_Chi_Minh');
    if (date < todayInVn) {
      return fail('VALIDATION_ERROR', 'Không thể đăng ký hoặc thay đổi giờ rảnh cho ngày trong quá khứ.', 400);
    }
    const [start, end] = mockAvailabilityDay(date);
    const key = availabilityKey(group.id, user.id, date);
    const existingHistorical = (mockAvailability.get(key) ?? []).filter((slot) => Date.parse(slot.startTimeUtc) <= nowMs);
    const historicalKeys = new Set(existingHistorical.map((s) => `${Date.parse(s.startTimeUtc)}|${Date.parse(s.endTimeUtc)}`));
    const futureSlots: AvailabilitySlotDto[] = [];
    for (const slot of slots) {
      const sMs = Date.parse(slot.startTimeUtc);
      const eMs = Date.parse(slot.endTimeUtc);
      if (Number.isNaN(sMs) || Number.isNaN(eMs) || sMs < Date.parse(start) || eMs > Date.parse(end) || sMs >= eMs) {
        return fail('VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu và nằm trong ngày đã chọn.', 400);
      }
      if (sMs <= nowMs) {
        if (!historicalKeys.has(`${sMs}|${eMs}`)) {
          return fail('VALIDATION_ERROR', 'Không thể thêm hoặc chỉnh sửa khung giờ rảnh đã bắt đầu hoặc ở quá khứ.', 400);
        }
      } else {
        futureSlots.push(slot);
      }
    }
    mockAvailability.set(key, [...existingHistorical, ...futureSlots]);
    return ok(readMockAvailability(group, user.id, date));
  }),
  http.get(`${API}/groups/:groupId/invites`, ({ params }) =>
    ok(mockDb.invites.filter((invite) => invite.groupId === Number(params.groupId) && !invite.revoked)),
  ),
  http.post(`${API}/groups/:groupId/invites`, async ({ params, request }) => {
    const body = (await request.json()) as Pick<GroupInviteDto, 'inviteType' | 'expiresAt' | 'maxUses'>;
    const token = Math.random().toString(36).slice(2, 10);
    const created = {
      id: Date.now(),
      groupId: Number(params.groupId),
      inviteType: body.inviteType,
      inviteUrl: `/guest/invite/${token}`,
      expiresAt: body.expiresAt,
      usedCount: 0,
      maxUses: body.maxUses,
    };
    mockDb.invites.unshift(created);
    return ok(created, 'Tạo liên kết mời thành công', 201);
  }),
  http.delete(`${API}/groups/:groupId/invites/:inviteId`, ({ params }) => {
    const invite = mockDb.invites.find((item) => item.id === Number(params.inviteId) && item.groupId === Number(params.groupId));
    if (!invite) return fail('NOT_FOUND', 'Liên kết mời không hợp lệ.', 404);
    invite.revoked = true;
    return ok(null, 'Đã thu hồi liên kết mời');
  }),
  http.get(`${API}/public/invites/:token`, ({ params }) => {
    const invite = mockDb.invites.find((item) => item.inviteUrl?.endsWith(`/${params.token}`));
    if (!invite) return fail('NOT_FOUND', 'Liên kết mời không hợp lệ.', 404);
    if (invite.revoked) return fail('INVITE_REVOKED', 'Liên kết mời đã bị thu hồi.', 410);
    if (Date.parse(invite.expiresAt) <= Date.now()) return fail('INVITE_EXPIRED', 'Liên kết mời đã hết hạn.', 410);
    const group = mockDb.groups.find((item) => item.id === invite.groupId);
    if (!group) return fail('NOT_FOUND', 'Liên kết mời không hợp lệ.', 404);
    return ok({
      groupId: group.id, groupName: group.name, inviteType: invite.inviteType, expiresAt: invite.expiresAt,
      hasRemainingUses: invite.maxUses == null || invite.usedCount < invite.maxUses,
    });
  }),
  http.post(`${API}/public/invites/:token/accept`, ({ params, request }) => {
    const user = findProfileUser(request);
    if (!user) return fail('UNAUTHORIZED', 'Vui lòng đăng nhập để tham gia.', 401);
    const invite = mockDb.invites.find((item) => item.inviteUrl?.endsWith(`/${params.token}`));
    if (!invite) return fail('NOT_FOUND', 'Liên kết mời không hợp lệ.', 404);
    if (invite.revoked) return fail('INVITE_REVOKED', 'Liên kết mời đã bị thu hồi.', 410);
    if (Date.parse(invite.expiresAt) <= Date.now()) return fail('INVITE_EXPIRED', 'Liên kết mời đã hết hạn.', 410);
    if (invite.inviteType !== 'MEMBER_JOIN') return fail('FORBIDDEN', 'Liên kết này chỉ mở không gian khách mời.', 403);
    const group = mockDb.groups.find((item) => item.id === invite.groupId);
    if (!group) return fail('NOT_FOUND', 'Liên kết mời không hợp lệ.', 404);
    const alreadyMember = Boolean(group.members?.some((member) => member.userId === user.id));
    if (!alreadyMember) {
      if (invite.maxUses != null && invite.usedCount >= invite.maxUses) {
        return fail('INVITE_EXHAUSTED', 'Liên kết mời đã hết lượt sử dụng.', 410);
      }
      group.members = [...(group.members ?? []), {
        userId: user.id, fullName: user.fullName, email: user.email, role: 'MEMBER', joinedAt: new Date().toISOString(),
      }];
      group.memberCount += 1;
      invite.usedCount += 1;
    }
    return ok({ groupId: group.id, alreadyMember });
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
      closesAt: string;
      options: Array<{ startTimeUtc: string; endTimeUtc: string; locationHint?: string }>;
    };
    const nowMs = Date.now();
    const trimmedTitle = (body.title ?? '').trim();
    if (trimmedTitle.length < 2 || trimmedTitle.length > 200) {
      return fail('VALIDATION_ERROR', 'Tiêu đề bình chọn phải có từ 2 đến 200 ký tự.', 400);
    }
    if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 50) {
      return fail('VALIDATION_ERROR', 'Phiên bình chọn cần từ 2 đến 50 phương án.', 400);
    }
    const closesMs = Date.parse(body.closesAt ?? '');
    if (Number.isNaN(closesMs) || closesMs <= nowMs) {
      return fail('VALIDATION_ERROR', 'Thời hạn phải ở tương lai.', 400);
    }
    const seen = new Set<string>();
    let earliestStartMs = Number.POSITIVE_INFINITY;
    for (const opt of body.options) {
      const sMs = Date.parse(opt.startTimeUtc);
      const eMs = Date.parse(opt.endTimeUtc);
      if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) {
        return fail('VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.', 400);
      }
      if (eMs - sMs > MAX_EVENT_DURATION_MS) {
        return fail('VALIDATION_ERROR', 'Thời lượng mỗi phương án không được vượt quá 30 ngày (720 giờ).', 400);
      }
      if (sMs <= nowMs) {
        return fail('VALIDATION_ERROR', 'Không thể tạo phương án bình chọn có thời gian bắt đầu ở quá khứ hoặc hiện tại.', 400);
      }
      const key = `${sMs}|${eMs}`;
      if (seen.has(key)) {
        return fail('VALIDATION_ERROR', 'Các phương án bình chọn không được trùng lặp khoảng thời gian.', 400);
      }
      seen.add(key);
      if (sMs < earliestStartMs) earliestStartMs = sMs;
    }
    if (closesMs >= earliestStartMs) {
      return fail('VALIDATION_ERROR', 'Hạn nhận phiếu phải kết thúc trước thời điểm bắt đầu sớm nhất trong các phương án.', 400);
    }
    const nextPollId = Math.max(0, ...mockDb.polls.map((p) => p.id)) + 1;
    const created: PollDto = {
      id: nextPollId,
      groupId,
      title: trimmedTitle,
      description: body.description?.trim() || undefined,
      status: 'OPEN',
      closesAt: body.closesAt,
      votingOpen: true,
      options: body.options.map((o, idx) => ({
        id: Date.now() + idx,
        startTimeUtc: o.startTimeUtc,
        endTimeUtc: o.endTimeUtc,
        locationHint: o.locationHint,
        voteCount: 0,
        votedByMe: false,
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
    const nowMs = Date.now();
    if (poll.status !== 'OPEN' || (poll.closesAt && Date.parse(poll.closesAt) <= nowMs)) {
      return fail('POLL_CLOSED', 'Phiên bình chọn đã ngừng nhận phiếu.', 409);
    }
    for (const id of optionIds) {
      const opt = poll.options.find((o) => o.id === id);
      if (!opt) return fail('VALIDATION_ERROR', 'Có khung giờ không thuộc phiên bình chọn này.', 400);
      if (Date.parse(opt.startTimeUtc) <= nowMs) {
        return fail('VALIDATION_ERROR', 'Không thể bình chọn cho khung giờ đã bắt đầu hoặc đã trôi qua.', 400);
      }
    }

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
    if (poll.status === 'FINALIZED' && poll.winningOptionId === winningOptionId) return ok(poll);
    if (poll.status !== 'OPEN') return fail('POLL_CLOSED', 'Phiên bình chọn đã đóng.', 409);
    const highest = Math.max(0, ...poll.options.map((option) => option.voteCount));
    const chosen = poll.options.find((o) => o.id === winningOptionId);
    if (highest === 0 || !chosen || chosen.voteCount !== highest) {
      return fail('CONFLICT', 'Chỉ có thể chốt khung giờ dẫn đầu có ít nhất một phiếu.', 409);
    }
    if (Date.parse(chosen.startTimeUtc) <= Date.now()) {
      return fail('CONFLICT', 'Không thể chốt khung giờ đã bắt đầu hoặc đã trôi qua. Vui lòng hủy bình chọn hoặc tạo phiên mới.', 409);
    }
    poll.status = 'FINALIZED';
    poll.winningOptionId = winningOptionId;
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
    return ok(poll, 'Đã chốt lịch và đồng bộ vào lịch cá nhân');
  }),
  http.post(`${API}/polls/:pollId/cancel`, ({ params }) => {
    const poll = mockDb.polls.find((item) => item.id === Number(params.pollId));
    if (!poll) return fail('NOT_FOUND', 'Không tìm thấy phiên bình chọn.', 404);
    if (poll.status === 'FINALIZED') return fail('POLL_CLOSED', 'Phiên bình chọn đã chốt.', 409);
    poll.status = 'CANCELLED';
    return ok(poll, 'Đã hủy phiên bình chọn.');
  }),

  http.post(`${API}/recommendations/search`, async ({ request }) => {
    await delay(150);
    const body = (await request.json()) as {
      interest?: string;
      maxDistanceKm?: number;
      maxBudgetVnd?: number;
      latitude?: number;
      longitude?: number;
    };
    if (body.maxDistanceKm != null && (typeof body.maxDistanceKm !== 'number' || !Number.isFinite(body.maxDistanceKm) || body.maxDistanceKm <= 0 || body.maxDistanceKm > 10)) {
      return fail('VALIDATION_ERROR', 'Bán kính tìm kiếm phải lớn hơn 0 và tối đa 10 km.', 400);
    }
    if (body.maxBudgetVnd != null && (!Number.isSafeInteger(body.maxBudgetVnd) || body.maxBudgetVnd < 0)) {
      return fail('VALIDATION_ERROR', 'Ngân sách phải là số nguyên không âm hợp lệ.', 400);
    }
    if ((body.latitude != null) !== (body.longitude != null)) {
      return fail('VALIDATION_ERROR', 'Cần cung cấp đủ cả vĩ độ và kinh độ.', 400);
    }
    if (body.latitude != null && body.longitude != null && (
      !Number.isFinite(body.latitude) || !Number.isFinite(body.longitude)
      || body.latitude < -90 || body.latitude > 90 || body.longitude < -180 || body.longitude > 180
    )) {
      return fail('VALIDATION_ERROR', 'Tọa độ không hợp lệ.', 400);
    }
    if (body.latitude != null && body.longitude != null && (
      Math.abs(body.latitude - 21.0287) > 0.001 || Math.abs(body.longitude - 105.8523) > 0.001
    )) {
      return fail('VALIDATION_ERROR', 'Khám phá bản MVP hiện chỉ hỗ trợ tìm kiếm quanh Hồ Hoàn Kiếm, Hà Nội (21.0287, 105.8523); chưa hỗ trợ tọa độ tùy chỉnh.', 400);
    }
    const filtered = mockDb.recommendations.filter((p) => {
      const matchInterest =
        !body.interest ||
        body.interest === 'Tất cả' ||
        p.category.toLowerCase().includes(body.interest.toLowerCase()) ||
        p.name.toLowerCase().includes(body.interest.toLowerCase());
      const matchDist = body.maxDistanceKm == null || (p.distanceKm != null && p.distanceKm <= body.maxDistanceKm);
      const matchBudget = body.maxBudgetVnd == null || p.estimatedCostVnd == null || p.estimatedCostVnd <= body.maxBudgetVnd;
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
      windowStart?: string;
      windowEnd?: string;
      interests?: string[];
    };
    const nowMs = Date.now();
    const todayInVn = formatDatePartInTimeZone(new Date(nowMs).toISOString(), 'Asia/Ho_Chi_Minh');
    if (body.planDate && body.planDate < todayInVn) {
      return fail('VALIDATION_ERROR', 'Không thể tạo lịch trình cho ngày trong quá khứ.', 400);
    }
    if (body.planDate && body.windowStart) {
      const startMs = Date.parse(`${body.planDate}T${body.windowStart}:00+07:00`);
      if (!Number.isNaN(startMs) && startMs <= nowMs) {
        return fail('VALIDATION_ERROR', 'Khung giờ bắt đầu đã trôi qua hoặc trùng thời điểm hiện tại.', 400);
      }
    }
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
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.', 409);
    }
    itin.items = itin.items.map((item) => (item.id === itemId ? { ...item, locked } : item));
    return ok(itin, locked ? 'Đã khóa hoạt động' : 'Đã mở khóa hoạt động');
  }),

  http.put(`${API}/itineraries/:id/items/reorder`, async ({ params, request }) => {
    const id = Number(params.id);
    const { itemIds } = (await request.json()) as { itemIds: number[] };
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.', 409);
    }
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
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.', 409);
    }
    if (!Number.isSafeInteger(body.estimatedCost) || body.estimatedCost < 0) {
      return fail('VALIDATION_ERROR', 'Chi phí dự kiến phải là số nguyên không âm hợp lệ.', 400);
    }
    if (body.startTimeUtc && Date.parse(body.startTimeUtc) <= Date.now()) {
      return fail('VALIDATION_ERROR', 'Không thể thêm hoạt động có thời gian bắt đầu ở quá khứ hoặc hiện tại.', 400);
    }
    itin.items.push({ ...body, id: Date.now(), sortOrder: itin.items.length + 1 });
    return ok(itin, 'Đã thêm hoạt động vào lịch trình', 201);
  }),

  http.put(`${API}/itineraries/:id/items/:itemId`, async ({ params, request }) => {
    const id = Number(params.id);
    const itemId = Number(params.itemId);
    const patch = (await request.json()) as Partial<ItineraryItemDto>;
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.', 409);
    }
    itin.items = itin.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
    return ok(itin, 'Đã cập nhật hoạt động');
  }),

  http.delete(`${API}/itineraries/:id/items/:itemId`, ({ params }) => {
    const id = Number(params.id);
    const itemId = Number(params.itemId);
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.', 409);
    }
    itin.items = itin.items.filter((it) => it.id !== itemId);
    return ok(itin, 'Đã xóa hoạt động');
  }),

  http.post(`${API}/itineraries/:id/regenerate`, async ({ params }) => {
    await delay(400);
    const id = Number(params.id);
    const itin = mockDb.itineraries.find((i) => i.id === id);
    if (!itin) return fail('NOT_FOUND', 'Không tìm thấy lịch trình', 404);
    if (itin.status === 'COMPLETED' || itin.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hoàn thành hoặc đã hủy nên không thể tạo lại hoạt động.', 409);
    }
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
  http.put(`${API}/itineraries/:id/budget`, async ({ params, request }) => {
    const itin = mockDb.itineraries.find((i) => i.id === Number(params.id));
    if (itin?.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hủy nên không thể chỉnh sửa ngân sách hoặc khoản chi.', 409);
    }
    const body = (await request.json()) as { budgetLimit?: number; participantCount?: number };
    if (typeof body.budgetLimit === 'number') mockDb.budget.budgetLimit = body.budgetLimit;
    if (typeof body.participantCount === 'number') mockDb.budget.participantCount = body.participantCount;
    recalcBudget();
    return ok(mockDb.budget, 'Đã cập nhật cấu hình ngân sách');
  }),
  http.post(`${API}/itineraries/:id/budget/items`, async ({ params, request }) => {
    const itin = mockDb.itineraries.find((i) => i.id === Number(params.id));
    if (itin?.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hủy nên không thể chỉnh sửa ngân sách hoặc khoản chi.', 409);
    }
    const body = (await request.json()) as {
      title: string;
      category: BudgetCategory;
      estimatedAmount: number | null;
      actualAmount?: number | null;
    };
    mockDb.budget.items.push({
      id: Date.now(),
      title: body.title,
      category: body.category,
      estimatedAmount: body.estimatedAmount,
      actualAmount: body.actualAmount,
      estimated: body.estimatedAmount != null,
    });
    recalcBudget();
    return ok(mockDb.budget, 'Đã thêm khoản chi', 201);
  }),
  http.put(`${API}/itineraries/:id/budget/items/:itemId`, async ({ params, request }) => {
    const itin = mockDb.itineraries.find((i) => i.id === Number(params.id));
    if (itin?.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hủy nên không thể chỉnh sửa ngân sách hoặc khoản chi.', 409);
    }
    const item = mockDb.budget.items.find((entry) => entry.id === Number(params.itemId));
    if (!item) return fail('NOT_FOUND', 'Không tìm thấy khoản chi', 404);
    const body = (await request.json()) as {
      title: string; category: BudgetCategory; estimatedAmount: number | null; actualAmount: number | null;
    };
    Object.assign(item, body, { estimated: body.estimatedAmount != null });
    recalcBudget();
    return ok(mockDb.budget, 'Đã cập nhật khoản chi');
  }),
  http.delete(`${API}/itineraries/:id/budget/items/:itemId`, ({ params }) => {
    const itin = mockDb.itineraries.find((i) => i.id === Number(params.id));
    if (itin?.status === 'CANCELLED') {
      return fail('CONFLICT', 'Kế hoạch đã hủy nên không thể chỉnh sửa ngân sách hoặc khoản chi.', 409);
    }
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

  http.get(`${API}/notifications`, ({ request }) => {
    const params = new URL(request.url).searchParams;
    const rawPage = params.get('page');
    const rawSize = params.get('size');
    const rawUnreadOnly = (params.get('unreadOnly') ?? '').trim().toLowerCase();
    if (rawUnreadOnly && rawUnreadOnly !== 'true' && rawUnreadOnly !== 'false') {
      return fail('VALIDATION_ERROR', 'Tham số unreadOnly chỉ chấp nhận giá trị true hoặc false.', 400, [
        { field: 'unreadOnly', message: 'Chỉ chấp nhận true hoặc false.' },
      ]);
    }
    const page = rawPage === null || rawPage === '' ? 0 : Number(rawPage);
    const size = rawSize === null || rawSize === '' ? 20 : Number(rawSize);
    if (!Number.isInteger(page) || page < 0) {
      return fail('VALIDATION_ERROR', 'Số trang thông báo không hợp lệ.', 400, [
        { field: 'page', message: 'Số trang phải lớn hơn hoặc bằng 0.' },
      ]);
    }
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      return fail('VALIDATION_ERROR', 'Kích thước trang thông báo phải từ 1 đến 100.', 400, [
        { field: 'size', message: 'Kích thước trang phải từ 1 đến 100.' },
      ]);
    }
    if (page * size > MAX_MOCK_OFFSET) {
      return fail('VALIDATION_ERROR', 'Phân trang thông báo vượt quá giới hạn cho phép.', 400, [
        { field: 'page', message: 'Vị trí trang vượt quá giới hạn cho phép.' },
      ]);
    }
    const unread = mockDb.notifications.filter((item) => !item.read);
    const all = rawUnreadOnly === 'true' ? unread : mockDb.notifications;
    return ok({
      items: all.slice(page * size, (page + 1) * size),
      totalItems: all.length,
      hasNext: (page + 1) * size < all.length,
      unreadCount: unread.length,
    });
  }),
  http.patch(`${API}/notifications/:id/read`, ({ params }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã thông báo không hợp lệ.', 400, [
        { field: 'id', message: 'Mã thông báo phải là số nguyên dương.' },
      ]);
    }
    const n = mockDb.notifications.find((item) => item.id === id);
    if (!n) {
      return fail('NOT_FOUND', 'Không tìm thấy thông báo.', 404);
    }
    n.read = true;
    return ok({ id });
  }),
  http.patch(`${API}/notifications/read-all`, () => {
    let updated = 0;
    mockDb.notifications.forEach((n) => {
      if (!n.read) {
        n.read = true;
        updated += 1;
      }
    });
    return ok({ updated });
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

  http.post(`${API}/feedbacks`, async ({ request }) => handleCreateFeedback(request)),
  http.post(`${API}/feedback`, async ({ request }) => handleCreateFeedback(request)),

  http.get(`${API}/admin/dashboard`, () =>
    ok({
      totalUsers: mockDb.users.length,
      activeUsers: mockDb.users.filter((u) => u.status === 'ACTIVE').length,
      lockedUsers: mockDb.users.filter((u) => u.status === 'LOCKED').length,
      totalGroups: mockDb.adminGroups.length,
      aiCallsToday: mockDb.aiUsage.totalCallsToday,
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
    const rawPage = url.searchParams.get('page');
    const rawSize = url.searchParams.get('size');
    const page = rawPage === null ? 0 : Number(rawPage);
    const size = rawSize === null ? 20 : Number(rawSize);
    if (!Number.isInteger(page) || page < 0 || page * size > MAX_MOCK_OFFSET) {
      return fail('VALIDATION_ERROR', 'Số trang không hợp lệ', 400);
    }
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      return fail('VALIDATION_ERROR', 'Kích thước trang phải từ 1 đến 100', 400);
    }
    const rawSearch = (url.searchParams.get('search') || '').trim();
    if (rawSearch.length > 255) {
      return fail('VALIDATION_ERROR', 'Từ khóa tìm kiếm tối đa 255 ký tự', 400);
    }
    const search = rawSearch.toLowerCase();
    const status = url.searchParams.get('status') || '';
    const role = url.searchParams.get('role') || '';
    const sort = url.searchParams.get('sort') || 'createdAt,desc';

    const filtered = mockDb.users.filter((u) => {
      const matchSearch =
        !search ||
        u.email.toLowerCase().includes(search) ||
        u.fullName.toLowerCase().includes(search);
      const matchStatus = !status || u.status === status;
      const matchRole = !role || u.role === role;
      return matchSearch && matchStatus && matchRole;
    });

    const [sortField = 'createdAt', sortDir = 'desc'] = sort.split(',');
    const dir = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const left = String(a[sortField as keyof typeof a] ?? '');
      const right = String(b[sortField as keyof typeof b] ?? '');
      return left.localeCompare(right) * dir;
    });
    return ok(paginate(filtered, url.searchParams, 20));
  }),

  http.get(`${API}/admin/users/:id`, ({ params }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã người dùng không hợp lệ', 400);
    }
    const user = mockDb.users.find((u) => u.id === id);
    if (!user) return fail('NOT_FOUND', 'Không tìm thấy người dùng', 404);
    return ok(user);
  }),

  http.patch(`${API}/admin/users/:id/status`, async ({ params, request }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã người dùng không hợp lệ', 400);
    }
    const body = (await request.json()) as { status?: 'ACTIVE' | 'LOCKED'; reason?: string };
    if (body.status !== 'ACTIVE' && body.status !== 'LOCKED') {
      return fail('VALIDATION_ERROR', 'Vui lòng chọn trạng thái tài khoản', 400, [
        { field: 'status', message: 'Trạng thái tài khoản không hợp lệ' },
      ]);
    }
    const trimmedReason = (body.reason ?? '').trim();
    if (!trimmedReason) {
      return fail('VALIDATION_ERROR', 'Bắt buộc nhập lý do thay đổi trạng thái', 400, [
        { field: 'reason', message: 'Bắt buộc nhập lý do thay đổi trạng thái' },
      ]);
    }
    if (trimmedReason.length > 500) {
      return fail('VALIDATION_ERROR', 'Lý do thay đổi trạng thái tối đa 500 ký tự', 400, [
        { field: 'reason', message: 'Lý do thay đổi trạng thái tối đa 500 ký tự' },
      ]);
    }
    const user = mockDb.users.find((u) => u.id === id);
    if (!user) return fail('NOT_FOUND', 'Không tìm thấy người dùng', 404);
    if (user.role === 'ADMIN' && body.status === 'LOCKED') {
      return fail('FORBIDDEN', 'Không thể khóa tài khoản quản trị viên cuối cùng', 403);
    }
    if (user.status === body.status) {
      return fail(
        'CONFLICT',
        body.status === 'LOCKED' ? 'Tài khoản này hiện đã bị khóa.' : 'Tài khoản này hiện đang hoạt động.',
        409,
      );
    }
    user.status = body.status;
    user.lockReason = body.status === 'LOCKED' ? trimmedReason : undefined;
    mockDb.auditLogs.unshift({
      id: Date.now(),
      actorEmail: 'admin@groupsync.vn',
      action: body.status === 'LOCKED' ? 'USER_LOCKED' : 'USER_UNLOCKED',
      targetType: 'USER',
      targetId: user.id,
      reason: trimmedReason,
      createdAt: new Date().toISOString(),
    });
    return ok(user, 'Cập nhật trạng thái thành công');
  }),

  http.get(`${API}/admin/groups`, ({ request }) => {
    const url = new URL(request.url);
    const rawPage = url.searchParams.get('page');
    const rawSize = url.searchParams.get('size');
    const page = rawPage === null ? 0 : Number(rawPage);
    const size = rawSize === null ? 20 : Number(rawSize);
    if (!Number.isInteger(page) || page < 0 || page * size > MAX_MOCK_OFFSET) {
      return fail('VALIDATION_ERROR', 'Số trang không hợp lệ', 400);
    }
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      return fail('VALIDATION_ERROR', 'Kích thước trang phải từ 1 đến 100', 400);
    }

    const search = (url.searchParams.get('search') || '').trim();
    if (search.length > 255) {
      return fail('VALIDATION_ERROR', 'Từ khóa tìm kiếm tối đa 255 ký tự', 400);
    }
    const status = (url.searchParams.get('status') || '').trim().toUpperCase();
    if (status && status !== 'ACTIVE' && status !== 'ARCHIVED') {
      return fail('VALIDATION_ERROR', 'Trạng thái nhóm lọc không hợp lệ', 400);
    }

    const rawSort = (url.searchParams.get('sort') || '').trim();
    let sortField = 'createdAt';
    let sortDir = 'desc';
    if (rawSort) {
      const parts = rawSort.split(',');
      const field = (parts[0] || '').trim();
      if (!['createdAt', 'name', 'status', 'memberCount'].includes(field) || parts.length > 2) {
        return fail('VALIDATION_ERROR', 'Tham số sắp xếp không hợp lệ', 400);
      }
      sortField = field;
      if (parts.length === 2 && parts[1].trim()) {
        const dirRaw = parts[1].trim().toLowerCase();
        if (dirRaw !== 'asc' && dirRaw !== 'desc') {
          return fail('VALIDATION_ERROR', 'Chiều sắp xếp không hợp lệ', 400);
        }
        sortDir = dirRaw;
      }
    }

    const lowered = search.toLowerCase();
    const filtered = mockDb.adminGroups.filter((g) => {
      const matchSearch =
        !lowered ||
        g.name.toLowerCase().includes(lowered) ||
        g.ownerEmail.toLowerCase().includes(lowered);
      const matchStatus = !status || g.status === status;
      return matchSearch && matchStatus;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      const primary =
        sortField === 'memberCount'
          ? (a.memberCount - b.memberCount) * dir
          : String(a[sortField as keyof typeof a] ?? '').localeCompare(
              String(b[sortField as keyof typeof b] ?? ''),
            ) * dir;
      return primary !== 0 ? primary : b.id - a.id;
    });
    const start = page * size;
    return ok({
      items: sorted.slice(start, start + size),
      page,
      size,
      totalItems: sorted.length,
      totalPages: Math.ceil(sorted.length / size),
    });
  }),

  http.get(`${API}/admin/groups/:id`, ({ params }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã nhóm không hợp lệ', 400);
    }
    const g = mockDb.adminGroups.find((item) => item.id === id);
    if (!g) return fail('NOT_FOUND', 'Không tìm thấy nhóm', 404);
    return ok(g);
  }),

  http.get(`${API}/admin/audit-logs`, ({ request }) => {
    const url = new URL(request.url);
    const rawPage = url.searchParams.get('page');
    const rawSize = url.searchParams.get('size');
    const page = rawPage === null ? 0 : Number(rawPage);
    const size = rawSize === null ? 20 : Number(rawSize);
    if (!Number.isInteger(page) || page < 0 || page * size > MAX_MOCK_OFFSET) {
      return fail('VALIDATION_ERROR', 'Số trang không hợp lệ', 400);
    }
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      return fail('VALIDATION_ERROR', 'Kích thước trang phải từ 1 đến 100', 400);
    }

    const action = (url.searchParams.get('action') || '').trim().toUpperCase();
    if (action.length > 80) {
      return fail('VALIDATION_ERROR', 'Mã hành động lọc tối đa 80 ký tự', 400);
    }
    const actor = (url.searchParams.get('actor') || '').trim();
    if (actor.length > 255) {
      return fail('VALIDATION_ERROR', 'Email người thực hiện tối đa 255 ký tự', 400);
    }
    const targetType = (url.searchParams.get('targetType') || '').trim().toUpperCase();
    if (targetType.length > 50) {
      return fail('VALIDATION_ERROR', 'Loại đối tượng lọc tối đa 50 ký tự', 400);
    }

    const rawSort = (url.searchParams.get('sort') || '').trim();
    let sortField = 'createdAt';
    let sortDir = 'desc';
    if (rawSort) {
      const parts = rawSort.split(',');
      const field = (parts[0] || '').trim();
      if (!['createdAt', 'action', 'targetType'].includes(field) || parts.length > 2) {
        return fail('VALIDATION_ERROR', 'Tham số sắp xếp không hợp lệ', 400);
      }
      sortField = field;
      if (parts.length === 2 && parts[1].trim()) {
        const dirRaw = parts[1].trim().toLowerCase();
        if (dirRaw !== 'asc' && dirRaw !== 'desc') {
          return fail('VALIDATION_ERROR', 'Chiều sắp xếp không hợp lệ', 400);
        }
        sortDir = dirRaw;
      }
    }

    const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();
    let fromMs: number | null = null;
    let toInclusiveMs: number | null = null;
    let toExclusiveMs: number | null = null;

    if (from) {
      const parsed = Date.parse(dateOnlyRegex.test(from) ? `${from}T00:00:00.000Z` : from);
      if (Number.isNaN(parsed)) {
        return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
      }
      fromMs = parsed;
    }
    if (to) {
      if (dateOnlyRegex.test(to)) {
        const startOfDay = Date.parse(`${to}T00:00:00.000Z`);
        if (Number.isNaN(startOfDay)) {
          return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
        }
        toExclusiveMs = startOfDay + 86_400_000;
      } else {
        const parsed = Date.parse(to);
        if (Number.isNaN(parsed)) {
          return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
        }
        toInclusiveMs = parsed;
      }
    }
    if (fromMs !== null && toInclusiveMs !== null && fromMs > toInclusiveMs) {
      return fail('VALIDATION_ERROR', 'Thời gian bắt đầu không được sau thời gian kết thúc', 400);
    }
    if (fromMs !== null && toExclusiveMs !== null && fromMs >= toExclusiveMs) {
      return fail('VALIDATION_ERROR', 'Thời gian bắt đầu không được sau thời gian kết thúc', 400);
    }
    const nowMs = Date.now();
    const maxDateUtcPlus14 = new Date(nowMs + 14 * 3_600_000).toISOString().slice(0, 10);
    if (from) {
      if (dateOnlyRegex.test(from) && from > maxDateUtcPlus14) {
        return fail('VALIDATION_ERROR', 'Thời gian bắt đầu tra cứu lịch sử không được ở tương lai', 400);
      }
      if (!dateOnlyRegex.test(from) && fromMs !== null && fromMs > nowMs) {
        return fail('VALIDATION_ERROR', 'Thời gian bắt đầu tra cứu lịch sử không được ở tương lai', 400);
      }
    }
    if (fromMs !== null && fromMs < MIN_HISTORY_UTC_MS) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian bắt đầu nằm ngoài phạm vi hợp lệ', 400);
    }
    if (to && dateOnlyRegex.test(to) && to > maxDateUtcPlus14) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc tra cứu lịch sử không được ở tương lai', 400);
    }
    const effectiveEndMs = toInclusiveMs ?? (toExclusiveMs !== null ? toExclusiveMs - 1 : null);
    if (effectiveEndMs !== null && effectiveEndMs < MIN_HISTORY_UTC_MS) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian kết thúc nằm ngoài phạm vi hợp lệ', 400);
    }
    if (toInclusiveMs !== null && toInclusiveMs > nowMs + 86_400_000) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc tra cứu lịch sử không được ở tương lai', 400);
    }
    if (fromMs !== null && effectiveEndMs !== null && effectiveEndMs - fromMs > MAX_HISTORY_SPAN_MS) {
      return fail('VALIDATION_ERROR', 'Khoảng thời gian tra cứu tối đa là 5 năm', 400);
    }

    const actorLower = actor.toLowerCase();
    const filtered = mockDb.auditLogs.filter((l) => {
      const matchAction = !action || l.action === action;
      const matchActor = !actorLower || l.actorEmail.toLowerCase().includes(actorLower);
      const matchTarget = !targetType || l.targetType === targetType;
      const createdMs = Date.parse(l.createdAt);
      const matchFrom = fromMs === null || createdMs >= fromMs;
      const matchToInc = toInclusiveMs === null || createdMs <= toInclusiveMs;
      const matchToExc = toExclusiveMs === null || createdMs < toExclusiveMs;
      return matchAction && matchActor && matchTarget && matchFrom && matchToInc && matchToExc;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      const primary =
        String(a[sortField as keyof typeof a] ?? '').localeCompare(
          String(b[sortField as keyof typeof b] ?? ''),
        ) * dir;
      return primary !== 0 ? primary : b.id - a.id;
    });
    const start = page * size;
    return ok({
      items: sorted.slice(start, start + size),
      page,
      size,
      totalItems: sorted.length,
      totalPages: Math.ceil(sorted.length / size),
    });
  }),

  http.get(`${API}/admin/ai-usage`, ({ request }) => {
    const url = new URL(request.url);
    const rawDays = url.searchParams.get('days');
    const days = rawDays === null ? mockDb.aiUsage.windowDays : Number(rawDays);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      return fail('VALIDATION_ERROR', 'Số ngày thống kê phải từ 1 đến 30', 400);
    }
    const rawLimit = url.searchParams.get('recentLimit');
    const recentLimit = rawLimit === null ? 20 : Number(rawLimit);
    if (!Number.isInteger(recentLimit) || recentLimit < 1 || recentLimit > 100) {
      return fail('VALIDATION_ERROR', 'Số lượng nhật ký gần đây phải từ 1 đến 100', 400);
    }
    const provider = (url.searchParams.get('provider') || '').trim().toUpperCase();
    const featureType = (url.searchParams.get('featureType') || '').trim().toUpperCase();
    const recentLogs = mockDb.aiUsage.recentLogs
      .filter((log) => (!provider || log.provider === provider) && (!featureType || log.featureType === featureType))
      .slice(0, recentLimit);
    return ok({
      ...mockDb.aiUsage,
      windowDays: days,
      recentLogs,
    });
  }),

  http.get(`${API}/admin/health`, () => ok(mockDb.serviceHealth)),

  http.get(`${API}/admin/feedbacks`, ({ request }) => {
    const url = new URL(request.url);
    const { searchParams } = url;
    const rawPage = searchParams.get('page');
    const rawSize = searchParams.get('size');
    const page = rawPage === null ? 0 : Number(rawPage);
    const size = rawSize === null ? 20 : Number(rawSize);
    if (!Number.isInteger(page) || page < 0 || page * size > MAX_MOCK_OFFSET) {
      return fail('VALIDATION_ERROR', 'Số trang không hợp lệ', 400);
    }
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      return fail('VALIDATION_ERROR', 'Kích thước trang phải từ 1 đến 100', 400);
    }

    const status = (searchParams.get('status') || '').trim().toUpperCase();
    if (status && !['NEW', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'].includes(status)) {
      return fail('VALIDATION_ERROR', 'Trạng thái phản hồi không hợp lệ', 400);
    }
    const category = (searchParams.get('category') || '').trim().toUpperCase();
    if (category && !['BUG', 'UX', 'FEATURE', 'PERFORMANCE', 'OTHER'].includes(category)) {
      return fail('VALIDATION_ERROR', 'Phân loại phản hồi không hợp lệ', 400);
    }
    const rawRating = (searchParams.get('rating') || '').trim();
    let rating: number | null = null;
    if (rawRating) {
      const parsedRating = Number(rawRating);
      if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
        return fail('VALIDATION_ERROR', 'Đánh giá sao phải nằm trong khoảng từ 1 đến 5', 400);
      }
      rating = parsedRating;
    }

    const rawSearch = (searchParams.get('search') || '').trim();
    if (rawSearch.length > 255) {
      return fail('VALIDATION_ERROR', 'Từ khóa tìm kiếm tối đa 255 ký tự', 400);
    }
    const search = rawSearch.toLowerCase();

    const rawSort = (searchParams.get('sort') || '').trim();
    let sortField = 'createdAt';
    let sortDir = 'desc';
    if (rawSort) {
      const parts = rawSort.split(',');
      const field = (parts[0] || '').trim();
      if (!['createdAt', 'updatedAt', 'status', 'category', 'rating'].includes(field) || parts.length > 2) {
        return fail('VALIDATION_ERROR', 'Tham số sắp xếp không hợp lệ', 400);
      }
      sortField = field;
      if (parts.length === 2 && parts[1].trim()) {
        const dirRaw = parts[1].trim().toLowerCase();
        if (dirRaw !== 'asc' && dirRaw !== 'desc') {
          return fail('VALIDATION_ERROR', 'Chiều sắp xếp không hợp lệ', 400);
        }
        sortDir = dirRaw;
      }
    }

    const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;
    const from = (searchParams.get('from') || '').trim();
    const to = (searchParams.get('to') || '').trim();
    let fromMs: number | null = null;
    let toInclusiveMs: number | null = null;
    let toExclusiveMs: number | null = null;

    if (from) {
      const parsed = Date.parse(dateOnlyRegex.test(from) ? `${from}T00:00:00.000Z` : from);
      if (Number.isNaN(parsed)) {
        return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
      }
      fromMs = parsed;
    }
    if (to) {
      if (dateOnlyRegex.test(to)) {
        const startOfDay = Date.parse(`${to}T00:00:00.000Z`);
        if (Number.isNaN(startOfDay)) {
          return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
        }
        toExclusiveMs = startOfDay + 86_400_000;
      } else {
        const parsed = Date.parse(to);
        if (Number.isNaN(parsed)) {
          return fail('VALIDATION_ERROR', 'Mốc thời gian truy vấn không hợp lệ', 400);
        }
        toInclusiveMs = parsed;
      }
    }
    if (fromMs !== null && toInclusiveMs !== null && fromMs > toInclusiveMs) {
      return fail('VALIDATION_ERROR', 'Thời gian bắt đầu không được sau thời gian kết thúc', 400);
    }
    if (fromMs !== null && toExclusiveMs !== null && fromMs >= toExclusiveMs) {
      return fail('VALIDATION_ERROR', 'Thời gian bắt đầu không được sau thời gian kết thúc', 400);
    }
    const nowMs = Date.now();
    const maxDateUtcPlus14 = new Date(nowMs + 14 * 3_600_000).toISOString().slice(0, 10);
    if (from) {
      if (dateOnlyRegex.test(from) && from > maxDateUtcPlus14) {
        return fail('VALIDATION_ERROR', 'Thời gian bắt đầu tra cứu lịch sử không được ở tương lai', 400);
      }
      if (!dateOnlyRegex.test(from) && fromMs !== null && fromMs > nowMs) {
        return fail('VALIDATION_ERROR', 'Thời gian bắt đầu tra cứu lịch sử không được ở tương lai', 400);
      }
    }
    if (fromMs !== null && fromMs < MIN_HISTORY_UTC_MS) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian bắt đầu nằm ngoài phạm vi hợp lệ', 400);
    }
    if (to && dateOnlyRegex.test(to) && to > maxDateUtcPlus14) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc tra cứu lịch sử không được ở tương lai', 400);
    }
    const effectiveEndMs = toInclusiveMs ?? (toExclusiveMs !== null ? toExclusiveMs - 1 : null);
    if (effectiveEndMs !== null && effectiveEndMs < MIN_HISTORY_UTC_MS) {
      return fail('VALIDATION_ERROR', 'Mốc thời gian kết thúc nằm ngoài phạm vi hợp lệ', 400);
    }
    if (toInclusiveMs !== null && toInclusiveMs > nowMs + 86_400_000) {
      return fail('VALIDATION_ERROR', 'Thời gian kết thúc tra cứu lịch sử không được ở tương lai', 400);
    }
    if (fromMs !== null && effectiveEndMs !== null && effectiveEndMs - fromMs > MAX_HISTORY_SPAN_MS) {
      return fail('VALIDATION_ERROR', 'Khoảng thời gian tra cứu tối đa là 5 năm', 400);
    }

    const filtered = mockDb.feedbacks.filter((f) => {
      const matchStatus = !status || f.status === status;
      const matchCategory = !category || f.category === category;
      const matchRating = rating === null || f.rating === rating;
      const matchSearch =
        !search ||
        f.message.toLowerCase().includes(search) ||
        (f.userEmail || '').toLowerCase().includes(search) ||
        (f.pagePath || '').toLowerCase().includes(search) ||
        (f.adminNote || '').toLowerCase().includes(search);
      const createdMs = Date.parse(f.createdAt);
      const matchFrom = fromMs === null || createdMs >= fromMs;
      const matchToInc = toInclusiveMs === null || createdMs <= toInclusiveMs;
      const matchToExc = toExclusiveMs === null || createdMs < toExclusiveMs;
      return matchStatus && matchCategory && matchRating && matchSearch && matchFrom && matchToInc && matchToExc;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      const primary =
        sortField === 'rating'
          ? ((a.rating ?? 0) - (b.rating ?? 0)) * dir
          : String(a[sortField as keyof typeof a] ?? '').localeCompare(
              String(b[sortField as keyof typeof b] ?? ''),
            ) * dir;
      return primary !== 0 ? primary : b.id - a.id;
    });
    const start = page * size;
    return ok({
      items: sorted.slice(start, start + size),
      page,
      size,
      totalItems: sorted.length,
      totalPages: Math.ceil(sorted.length / size),
    });
  }),

  http.patch(`${API}/admin/feedbacks/:id`, async ({ params, request }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('VALIDATION_ERROR', 'Mã phản hồi không hợp lệ', 400);
    }
    const body = (await request.json()) as {
      status?: PilotFeedbackDto['status'];
      adminNote?: string | null;
    };
    if (!body.status || !['NEW', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'].includes(body.status)) {
      return fail('VALIDATION_ERROR', 'Trạng thái phản hồi không hợp lệ', 400);
    }
    const fb = mockDb.feedbacks.find((f) => f.id === id);
    if (!fb) return fail('NOT_FOUND', 'Không tìm thấy phản hồi', 404);
    const prevStatus = fb.status;
    let noteAuditSuffix = '';
    if (body.adminNote !== undefined && body.adminNote !== null) {
      const trimmed = body.adminNote.trim();
      if (trimmed.length > 500) {
        return fail('VALIDATION_ERROR', 'Ghi chú xử lý tối đa 500 ký tự', 400);
      }
      fb.adminNote = trimmed.length > 0 ? trimmed : null;
      noteAuditSuffix = trimmed.length > 0 ? ` | Ghi chú: ${trimmed}` : ' | (đã xóa ghi chú)';
    }
    fb.status = body.status;
    fb.updatedAt = new Date().toISOString();
    mockDb.auditLogs.unshift({
      id: Date.now(),
      actorEmail: 'admin@groupsync.vn',
      action: 'FEEDBACK_UPDATED',
      targetType: 'PILOT_FEEDBACK',
      targetId: fb.id,
      reason: `Cập nhật phản hồi: ${prevStatus} -> ${body.status}${noteAuditSuffix}`,
      createdAt: fb.updatedAt,
    });
    return ok(fb, 'Đã cập nhật trạng thái phản hồi');
  }),
];
