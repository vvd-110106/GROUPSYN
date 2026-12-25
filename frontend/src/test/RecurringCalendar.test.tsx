import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { CalendarPage } from '@/features/calendar/CalendarPage';
import {
  buildUntilDateUtc,
  formatRecurrenceSummary,
  previewRecurrenceDates,
} from '@/features/calendar/recurrenceUtils';
import { handlers } from '@/mocks/handlers';
import { eventsApi } from '@/services/endpoints/events.api';
import type { CalendarEventDto } from '@/types/calendar';
import {
  formatDatePartInTimeZone,
  formatTimePartInTimeZone,
  getDefaultFutureEventSlot,
  zonedDateTimeToUtcIso,
} from '@/utils/format';

function renderCalendar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/app/calendar']}>
          <CalendarPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('T48 Recurrence Utils & CalendarPage Recurring Scheduling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates recurrence boundaries and computes daily/weekly/leap-year previews accurately', () => {
    // Hằng ngày qua năm nhuận 2028-02-29
    const leap = previewRecurrenceDates({
      startDate: '2028-02-28',
      frequency: 'DAILY',
      intervalValue: 1,
      daysOfWeek: [],
      endMode: 'COUNT',
      maxOccurrences: 3,
      untilDate: '',
    });
    expect(leap.error).toBeNull();
    expect(leap.dates).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);

    // Hằng tuần chọn T2 & T4 qua năm mới
    const weekly = previewRecurrenceDates({
      startDate: '2026-12-28',
      frequency: 'WEEKLY',
      intervalValue: 1,
      daysOfWeek: ['WED', 'MON'],
      endMode: 'COUNT',
      maxOccurrences: 4,
      untilDate: '',
    });
    expect(weekly.error).toBeNull();
    expect(weekly.dates).toEqual(['2026-12-28', '2026-12-30', '2027-01-04', '2027-01-06']);

    // Ngày kết thúc đúng ngày bắt đầu chỉ sinh 1 buổi -> bị chặn theo DEC-04 (tối thiểu 2 buổi)
    const sameDayUntil = previewRecurrenceDates({
      startDate: '2026-12-31',
      frequency: 'DAILY',
      intervalValue: 1,
      daysOfWeek: [],
      endMode: 'UNTIL',
      maxOccurrences: 4,
      untilDate: '2026-12-31',
    });
    expect(sameDayUntil.error).toContain('tối thiểu 2 buổi');
    expect(sameDayUntil.dates).toEqual([]);

    // COUNT vượt trần 366 ngày địa phương (WEEKLY interval=30 x 52) -> bị chặn theo DEC-03
    expect(
      previewRecurrenceDates({
        startDate: '2027-01-04',
        frequency: 'WEEKLY',
        intervalValue: 30,
        daysOfWeek: ['MON'],
        endMode: 'COUNT',
        maxOccurrences: 52,
        untilDate: '',
      }).error,
    ).toContain('366');

    // Vượt trần 52 buổi và vượt 90 ngày đều báo lỗi
    expect(
      previewRecurrenceDates({
        startDate: '2026-12-28',
        frequency: 'DAILY',
        intervalValue: 1,
        daysOfWeek: [],
        endMode: 'COUNT',
        maxOccurrences: 53,
        untilDate: '',
      }).error,
    ).toContain('52');

    expect(
      previewRecurrenceDates({
        startDate: '2026-12-28',
        frequency: 'WEEKLY',
        intervalValue: 1,
        daysOfWeek: ['MON'],
        endMode: 'UNTIL',
        maxOccurrences: 4,
        untilDate: '2027-03-29',
      }).error,
    ).toContain('90');

    expect(
      formatRecurrenceSummary(
        { frequency: 'WEEKLY', intervalValue: 2, daysOfWeek: ['FRI', 'MON'], maxOccurrences: 6 },
        6,
      ),
    ).toBe('Mỗi 2 tuần (T2, T6) · 6 buổi');
  });

  it('submits weekly recurring event with weekday selection and validates limits before API call', async () => {
    vi.spyOn(eventsApi, 'list').mockResolvedValue([]);
    const checkSpy = vi.spyOn(eventsApi, 'checkConflicts').mockResolvedValue({
      hasConflict: false,
      conflicts: [],
      suggestedSlots: [],
      conflictingOccurrenceCount: 0,
    });
    const createSpy = vi.spyOn(eventsApi, 'create').mockImplementation(async (payload) => ({
      ...payload,
      id: 901,
      recurrenceRuleId: 77,
      seriesCount: 4,
    }));

    renderCalendar();
    await screen.findByText('0 sự kiện');

    fireEvent.click(screen.getByRole('button', { name: 'Tạo sự kiện' }));
    const dialog = screen.getByRole('dialog', { name: 'Tạo sự kiện mới' });

    fireEvent.change(within(dialog).getByPlaceholderText(/Ví dụ: Đi học/i), {
      target: { value: 'Họp nhóm sáng' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Ngày bắt đầu/i), {
      target: { value: '2026-12-28' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Giờ bắt đầu/i), {
      target: { value: '08:00' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Giờ kết thúc/i), {
      target: { value: '09:30' },
    });

    // Bật lịch lặp -> chọn thêm Thứ 4, nhập số lần vượt biên 60 -> chặn trước khi gọi API
    fireEvent.click(within(dialog).getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thứ 4' }));
    fireEvent.change(within(dialog).getByLabelText(/Số lần lặp/i), { target: { value: '60' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu sự kiện' }));

    expect(createSpy).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText(/2 đến 52 lần/i).length).toBeGreaterThan(0);

    // Sửa lại số lần hợp lệ = 4 và lưu
    fireEvent.change(within(dialog).getByLabelText(/Số lần lặp/i), { target: { value: '4' } });
    expect(within(dialog).getByText(/4 buổi/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu sự kiện' }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(checkSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({
        recurrenceRule: expect.objectContaining({
          frequency: 'WEEKLY',
          intervalValue: 1,
          daysOfWeek: ['MON', 'WED'],
          maxOccurrences: 4,
          untilDateUtc: null,
        }),
      }),
    );
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Họp nhóm sáng',
        recurrenceRule: expect.objectContaining({
          frequency: 'WEEKLY',
          intervalValue: 1,
          daysOfWeek: ['MON', 'WED'],
          maxOccurrences: 4,
        }),
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
  });

  it('defaults edit and delete scope to SINGLE and allows switching to SERIES explicitly', async () => {
    const futureBase = new Date(Date.now() + 2 * 86_400_000);
    const start = new Date(futureBase.getFullYear(), futureBase.getMonth(), futureBase.getDate(), 9, 0, 0);
    const end = new Date(futureBase.getFullYear(), futureBase.getMonth(), futureBase.getDate(), 10, 0, 0);
    const recurringItem: CalendarEventDto = {
      id: 501,
      title: 'Tập thể dục',
      category: 'HEALTH',
      startTimeUtc: start.toISOString(),
      endTimeUtc: end.toISOString(),
      timezone: 'Asia/Ho_Chi_Minh',
      allDay: false,
      status: 'SCHEDULED',
      reminderMinutes: 15,
      recurrenceRuleId: 88,
      seriesCount: 5,
      recurrenceRule: {
        frequency: 'DAILY',
        intervalValue: 1,
        maxOccurrences: 5,
      },
    };

    vi.spyOn(eventsApi, 'list').mockResolvedValue([recurringItem]);
    const checkSpy = vi.spyOn(eventsApi, 'checkConflicts').mockResolvedValue({
      hasConflict: false,
      conflicts: [],
      suggestedSlots: [],
      conflictingOccurrenceCount: 0,
    });
    const updateSpy = vi.spyOn(eventsApi, 'update').mockResolvedValue({
      ...recurringItem,
      title: 'Tập thể dục buổi sáng',
    });
    const removeSpy = vi.spyOn(eventsApi, 'remove').mockResolvedValue({
      deletedId: 501,
      deletedCount: 5,
    });

    renderCalendar();
    const chip = await screen.findByText(/Tập thể dục/);
    fireEvent.click(chip);

    const detail = screen.getByRole('dialog', { name: 'Tập thể dục' });
    expect(within(detail).getByText(/Hằng ngày · 5 buổi/)).toBeInTheDocument();

    // 1. Mở Chỉnh sửa -> mặc định là SINGLE, chuyển sang SERIES -> gửi scope='SERIES' & excludeRecurrenceRuleId=88
    fireEvent.click(within(detail).getByRole('button', { name: 'Chỉnh sửa' }));
    const editDialog = screen.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
    const singleRadio = within(editDialog).getByLabelText(/Chỉ sự kiện này/i) as HTMLInputElement;
    const seriesRadio = within(editDialog).getByLabelText(/Toàn bộ chuỗi/i) as HTMLInputElement;
    expect(singleRadio.checked).toBe(true);

    fireEvent.click(seriesRadio);
    fireEvent.change(within(editDialog).getByPlaceholderText(/Ví dụ: Đi học/i), {
      target: { value: 'Tập thể dục buổi sáng' },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Cập nhật sự kiện' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(checkSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ excludeRecurrenceRuleId: 88 }),
    );
    expect(updateSpy).toHaveBeenCalledWith(
      501,
      expect.objectContaining({ title: 'Tập thể dục buổi sáng' }),
      'SERIES',
      { confirmRegenerate: false },
    );

    // 2. Mở Xóa -> mặc định SINGLE, chọn SERIES -> gửi remove(501, 'SERIES')
    fireEvent.click(await screen.findByText(/Tập thể dục/));
    const detail2 = screen.getByRole('dialog', { name: 'Tập thể dục' });
    fireEvent.click(within(detail2).getByRole('button', { name: 'Xóa' }));

    const deleteDialog = screen.getByRole('dialog', { name: /Xóa sự kiện lặp/i });
    expect((within(deleteDialog).getByLabelText(/Chỉ xóa sự kiện này/i) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(deleteDialog).getByLabelText(/Xóa toàn bộ chuỗi/i));
    fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Xóa toàn bộ chuỗi' }));

    await waitFor(() => expect(removeSpy).toHaveBeenCalledWith(501, 'SERIES'));
  });

  it('preserves user input when API creation fails', async () => {
    vi.spyOn(eventsApi, 'list').mockResolvedValue([]);
    vi.spyOn(eventsApi, 'checkConflicts').mockResolvedValue({
      hasConflict: false,
      conflicts: [],
      suggestedSlots: [],
      conflictingOccurrenceCount: 0,
    });
    vi.spyOn(eventsApi, 'create').mockRejectedValue({
      message: 'Lỗi máy chủ khi lưu lịch lặp.',
    });

    renderCalendar();
    await screen.findByText('0 sự kiện');

    fireEvent.click(screen.getByRole('button', { name: 'Tạo sự kiện' }));
    const dialog = screen.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    const titleInput = within(dialog).getByPlaceholderText(/Ví dụ: Đi học/i) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'Giữ lại nội dung' } });
    fireEvent.click(within(dialog).getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu sự kiện' }));

    expect(await within(dialog).findByText('Lỗi máy chủ khi lưu lịch lặp.')).toBeInTheDocument();
    expect(titleInput.value).toBe('Giữ lại nội dung');
  });

  it('handles VAL-006 cross-timezone conversions, DST gaps/repeats, self-overlap preview, and smart future defaults', () => {
    // 1. buildUntilDateUtc dùng đúng múi giờ sự kiện (không phụ thuộc múi giờ trình duyệt)
    expect(buildUntilDateUtc('2027-01-10', 'Asia/Ho_Chi_Minh')).toBe('2027-01-10T16:59:59.999Z');
    expect(buildUntilDateUtc('2027-01-10', 'UTC')).toBe('2027-01-10T23:59:59.999Z');
    expect(buildUntilDateUtc('2027-01-10', 'America/New_York')).toBe('2027-01-11T04:59:59.999Z');

    // 2. Giờ không tồn tại ở DST mùa xuân America/New_York (2027-03-14 02:30) bị báo lỗi, không tự dịch giờ
    expect(zonedDateTimeToUtcIso('2027-03-14', '02:30', 'America/New_York')).toEqual({
      iso: null,
      reason: 'NON_EXISTENT_DST',
    });
    // Giờ lặp DST mùa thu (2026-11-01 01:30 America/New_York) khớp Java ZonedDateTime (mốc sớm EDT 05:30Z)
    expect(zonedDateTimeToUtcIso('2026-11-01', '01:30', 'America/New_York')).toEqual({
      iso: '2026-11-01T05:30:00.000Z',
    });

    // 3. Preview phát hiện chuỗi tự chồng lấn (DAILY 26h và DAILY 24h qua ngày DST 23h) nhưng cho chạm biên 24h ngày thường
    expect(
      previewRecurrenceDates({
        startDate: '2027-01-10',
        startTime: '08:00',
        endDate: '2027-01-11',
        endTime: '08:00',
        timeZone: 'Asia/Ho_Chi_Minh',
        frequency: 'DAILY',
        intervalValue: 1,
        daysOfWeek: [],
        endMode: 'COUNT',
        maxOccurrences: 3,
        untilDate: '',
      }).error,
    ).toBeNull();
    expect(
      previewRecurrenceDates({
        startDate: '2027-01-10',
        startTime: '08:00',
        endDate: '2027-01-11',
        endTime: '10:00',
        timeZone: 'Asia/Ho_Chi_Minh',
        frequency: 'DAILY',
        intervalValue: 1,
        daysOfWeek: [],
        endMode: 'COUNT',
        maxOccurrences: 3,
        untilDate: '',
      }).error,
    ).toContain('tự chồng lấn');
    expect(
      previewRecurrenceDates({
        startDate: '2027-03-13',
        startTime: '00:00',
        endDate: '2027-03-14',
        endTime: '00:00',
        timeZone: 'America/New_York',
        frequency: 'DAILY',
        intervalValue: 1,
        daysOfWeek: [],
        endMode: 'COUNT',
        maxOccurrences: 3,
        untilDate: '',
      }).error,
    ).toContain('tự chồng lấn');

    // 4. Mặc định khung giờ tương lai lúc cuối ngày tự chuyển sang ngày hôm sau
    const lateSlot = getDefaultFutureEventSlot(
      new Date('2026-12-24T16:45:00Z'), // 23:45 VN
      'Asia/Ho_Chi_Minh',
      new Date('2026-12-24T16:45:00Z'),
    );
    expect(lateSlot.startDate).toBe('2026-12-25');
    expect(lateSlot.startTime).toBe('00:30');
    expect(formatDatePartInTimeZone('2026-12-24T16:45:00Z', 'America/New_York')).toBe('2026-12-24');
    expect(formatTimePartInTimeZone('2026-12-24T16:45:00Z', 'America/New_York')).toBe('11:45');
  });

  it('enforces VAL-005 past-time guard, VAL-014 reminder=0 & overdue hint, VAL-010 confirmRegenerate & delete error, and VAL-012 idempotency retry', async () => {
    const futureStart = new Date(Date.now() + 3 * 86_400_000);
    const futureEnd = new Date(futureStart.getTime() + 3_600_000);
    const seriesEvent: CalendarEventDto = {
      id: 701,
      title: 'Họp định kỳ',
      category: 'WORK',
      startTimeUtc: futureStart.toISOString(),
      endTimeUtc: futureEnd.toISOString(),
      timezone: 'America/New_York',
      allDay: false,
      status: 'SCHEDULED',
      reminderMinutes: 0,
      recurrenceRuleId: 91,
      seriesCount: 3,
      recurrenceRule: { frequency: 'DAILY', intervalValue: 1, maxOccurrences: 4 },
    };

    vi.spyOn(eventsApi, 'list').mockResolvedValue([seriesEvent]);
    vi.spyOn(eventsApi, 'checkConflicts').mockResolvedValue({
      hasConflict: false,
      conflicts: [],
      suggestedSlots: [],
      conflictingOccurrenceCount: 0,
    });

    const createSpy = vi
      .spyOn(eventsApi, 'create')
      .mockRejectedValueOnce({ status: 0, code: 'NETWORK_ERROR', message: 'Mất kết nối tạm thời.' })
      .mockImplementationOnce(async (payload) => ({ ...payload, id: 799 }));

    renderCalendar();
    await screen.findByText(/Họp định kỳ/);

    // 1. Tạo sự kiện quá khứ bị chặn trước khi gọi API; đặt nhắc 0 phút và retry sau lỗi dùng lại đúng Idempotency-Key
    fireEvent.click(screen.getByRole('button', { name: 'Tạo sự kiện' }));
    const createDialog = screen.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    fireEvent.change(within(createDialog).getByLabelText(/Tiêu đề sự kiện/i), {
      target: { value: 'Kiểm thử quá khứ & idempotency' },
    });
    fireEvent.change(within(createDialog).getByLabelText(/Ngày bắt đầu/i), {
      target: { value: '2020-01-01' },
    });
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Lưu sự kiện' }));
    expect(createSpy).not.toHaveBeenCalled();
    expect(within(createDialog).getAllByText(/quá khứ hoặc hiện tại/i).length).toBeGreaterThan(0);

    // Chuyển sang ngày tương lai & chọn nhắc đúng giờ (0 phút) -> không bị đổi thành 10 phút
    fireEvent.change(within(createDialog).getByLabelText(/Ngày bắt đầu/i), {
      target: { value: '2028-05-10' },
    });
    fireEvent.change(within(createDialog).getByLabelText(/Nhắc trước giờ bắt đầu/i), {
      target: { value: '0' },
    });
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Lưu sự kiện' }));
    expect(await within(createDialog).findByText('Mất kết nối tạm thời.')).toBeInTheDocument();

    // Retry cùng nội dung -> dùng lại đúng Idempotency-Key
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Lưu sự kiện' }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tạo sự kiện mới' })).not.toBeInTheDocument());
    expect(createSpy.mock.calls[0][0].reminderMinutes).toBe(0);
    expect(createSpy.mock.calls[0][1]?.idempotencyKey).toBeTruthy();
    expect(createSpy.mock.calls[1][1]?.idempotencyKey).toBe(createSpy.mock.calls[0][1]?.idempotencyKey);

    // 2. VAL-010 & DEC-06: Mở sửa SERIES -> nhận 409 RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED -> mở dialog xác nhận riêng
    const updateSpy = vi
      .spyOn(eventsApi, 'update')
      .mockRejectedValueOnce({
        status: 409,
        code: 'RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED',
        message: 'Bạn đã từng xóa một số buổi trong chuỗi này.',
      })
      .mockRejectedValueOnce({
        status: 409,
        code: 'RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED',
        message: 'Cần xác nhận.',
      })
      .mockResolvedValueOnce({ ...seriesEvent, title: 'Họp định kỳ' });

    // Quay về tháng hiện tại (sau khi bước tạo 2028 chuyển lịch sang năm 2028) để thao tác chuỗi đang hiển thị
    fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
    fireEvent.click(await screen.findByText(/Họp định kỳ/));
    const detailDialog = await screen.findByRole('dialog', { name: 'Họp định kỳ' });
    fireEvent.click(within(detailDialog).getByRole('button', { name: 'Chỉnh sửa' }));
    const editDialog = screen.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
    // Kiểm tra hiển thị múi giờ gốc America/New_York của sự kiện
    expect(within(editDialog).getByText(/America\/New_York/)).toBeInTheDocument();
    fireEvent.click(within(editDialog).getByLabelText(/Toàn bộ chuỗi/i));
    fireEvent.change(within(editDialog).getByLabelText(/Tần suất/i), { target: { value: 'WEEKLY' } });
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Cập nhật sự kiện' }));

    const confirmRegen = await screen.findByRole('dialog', { name: 'Xác nhận cập nhật quy tắc lịch lặp' });
    expect(within(confirmRegen).getByText(/tạo lại các buổi đó/i)).toBeInTheDocument();

    // Bấm "Quay lại" -> không gọi thêm API và giữ nguyên form
    fireEvent.click(within(confirmRegen).getByRole('button', { name: 'Quay lại' }));
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // Thử lại và bấm "Xác nhận cập nhật" -> gửi confirmRegenerate: true
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Cập nhật sự kiện' }));
    const confirmRegen2 = await screen.findByRole('dialog', { name: 'Xác nhận cập nhật quy tắc lịch lặp' });
    fireEvent.click(within(confirmRegen2).getByRole('button', { name: 'Xác nhận cập nhật' }));
    await waitFor(() =>
      expect(updateSpy).toHaveBeenLastCalledWith(
        701,
        expect.anything(),
        'SERIES',
        { confirmRegenerate: true },
      ),
    );

    // 3. VAL-010: Lỗi 409 khi xóa SERIES giữ dialog mở và hiển thị thông báo rõ ràng
    vi.spyOn(eventsApi, 'remove').mockRejectedValueOnce({
      status: 409,
      code: 'NO_FUTURE_OCCURRENCES',
      message: 'Không còn buổi tương lai hợp lệ nào trong chuỗi để xóa.',
    });
    // Quay về tháng hiện tại (sau khi bước tạo 2028 chuyển lịch sang năm 2028) để thao tác chuỗi đang hiển thị
    fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
    fireEvent.click(await screen.findByText(/Họp định kỳ/));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Họp định kỳ' })).getByRole('button', { name: 'Xóa' }));
    const delDialog = screen.getByRole('dialog', { name: /Xóa sự kiện lặp/i });
    fireEvent.click(within(delDialog).getByLabelText(/Xóa toàn bộ chuỗi/i));
    fireEvent.click(within(delDialog).getByRole('button', { name: 'Xóa toàn bộ chuỗi' }));
    expect(
      await within(delDialog).findByText('Không còn buổi tương lai hợp lệ nào trong chuỗi để xóa.'),
    ).toBeInTheDocument();
  }, 15_000);

  it('allows editing title and description of a near-start event whose reminder time has already passed', async () => {
    const startSoon = new Date(Date.now() + 5 * 60_000);
    const endSoon = new Date(startSoon.getTime() + 60 * 60_000);
    const nearEvent: CalendarEventDto = {
      id: 812,
      title: 'Họp sắp diễn ra',
      description: 'Ghi chú ban đầu',
      category: 'WORK',
      startTimeUtc: startSoon.toISOString(),
      endTimeUtc: endSoon.toISOString(),
      timezone: 'Asia/Ho_Chi_Minh',
      allDay: false,
      status: 'SCHEDULED',
      reminderMinutes: 15,
    };

    vi.spyOn(eventsApi, 'list').mockResolvedValue([nearEvent]);
    vi.spyOn(eventsApi, 'checkConflicts').mockResolvedValue({
      hasConflict: false,
      conflicts: [],
      suggestedSlots: [],
      conflictingOccurrenceCount: 0,
    });
    const updateSpy = vi.spyOn(eventsApi, 'update').mockResolvedValue({
      ...nearEvent,
      title: 'Họp sắp diễn ra (đã bổ sung)',
      description: 'Cập nhật tài liệu',
    });

    renderCalendar();
    fireEvent.click(await screen.findByText(/Họp sắp diễn ra/));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Họp sắp diễn ra' })).getByRole('button', { name: 'Chỉnh sửa' }));
    const editDialog = screen.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });

    // Không đổi giờ và không đổi reminderMinutes (15p đã qua) -> vẫn cho sửa tiêu đề và ghi chú bình thường
    fireEvent.change(within(editDialog).getByLabelText(/Tiêu đề sự kiện/i), {
      target: { value: 'Họp sắp diễn ra (đã bổ sung)' },
    });
    fireEvent.change(within(editDialog).getByLabelText(/Ghi chú/i), {
      target: { value: 'Cập nhật tài liệu' },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Cập nhật sự kiện' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(
      812,
      expect.objectContaining({
        title: 'Họp sắp diễn ra (đã bổ sung)',
        description: 'Cập nhật tài liệu',
        reminderMinutes: 15,
      }),
      'SINGLE',
      { confirmRegenerate: false },
    );
  });
});

describe('VAL-009 MSW Calendar Contract Parity with Backend 1A+1B', () => {
  const server = setupServer(...handlers);

  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('enforces past-time, idempotency, delete-exception confirmation, and conflict parity in MSW', async () => {
    const base = 'http://localhost:8080/api/v1';

    // 1. Quá khứ bị chặn 400
    const pastRes = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Quá khứ MSW',
        category: 'WORK',
        startTimeUtc: '2020-01-01T02:00:00Z',
        endTimeUtc: '2020-01-01T03:00:00Z',
        timezone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(pastRes.status).toBe(400);

    // 2. Idempotency-Key: cùng payload trả cùng ID, khác payload trả 409 IDEMPOTENCY_CONFLICT
    const key = `msw-idem-${Date.now()}`;
    const validBody = {
      title: 'Chuỗi MSW',
      category: 'WORK',
      startTimeUtc: '2035-06-01T02:00:00Z',
      endTimeUtc: '2035-06-01T03:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      reminderMinutes: 0,
      recurrenceRule: { frequency: 'DAILY', intervalValue: 1, maxOccurrences: 3 },
    };
    const r1 = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(validBody),
    });
    expect(r1.status).toBe(201);
    const d1 = (await r1.json()).data as CalendarEventDto;

    const r2 = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(validBody),
    });
    expect(r2.status).toBe(201);
    expect((await r2.json()).data.id).toBe(d1.id);

    const rConflict = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ ...validBody, title: 'Payload khác' }),
    });
    expect(rConflict.status).toBe(409);
    expect((await rConflict.json()).error.code).toBe('IDEMPOTENCY_CONFLICT');

    // 3. Xóa SINGLE 1 buổi -> đổi quy tắc chưa xác nhận trả 409 RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED
    const delRes = await fetch(`${base}/events/${d1.id + 1}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);

    const regenBlocked = await fetch(`${base}/events/${d1.id}?scope=SERIES`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recurrenceRule: { frequency: 'DAILY', intervalValue: 2, maxOccurrences: 3 },
      }),
    });
    expect(regenBlocked.status).toBe(409);
    expect((await regenBlocked.json()).error.code).toBe('RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED');

    const regenOk = await fetch(`${base}/events/${d1.id}?scope=SERIES&confirmRegenerate=true`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recurrenceRule: { frequency: 'DAILY', intervalValue: 2, maxOccurrences: 3 },
      }),
    });
    expect(regenOk.status).toBe(200);
  });
});
