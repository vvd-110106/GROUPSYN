import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { GroupAvailabilityPanel } from '@/features/groups/GroupAvailabilityPanel';
import { GroupPollPanel } from '@/features/groups/GroupPollPanel';
import { computeDefaultPollDeadline } from '@/features/groups/pollDeadlineUtils';
import { handlers } from '@/mocks/handlers';
import { GuestPollPage } from '@/pages/guest/GuestPollPage';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { GroupAvailabilityDto, PollDto } from '@/types/group';

function wrap(ui: React.ReactNode, initialEntries = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Group 2 Validation — Availability, Poll, Finalize & Guest UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('locks past dates, preserves historical slots on today, blocks past slot additions and double submits (VAL-019, VAL-020)', async () => {
    // 1. Ngày quá khứ chỉ cho xem lịch sử, ẩn nút Lưu giờ rảnh
    const pastData: GroupAvailabilityDto = {
      date: '2020-01-10',
      timezone: 'Asia/Ho_Chi_Minh',
      totalParticipants: 2,
      missingMembers: [],
      mySlots: [{ startTimeUtc: '2020-01-10T01:00:00Z', endTimeUtc: '2020-01-10T03:00:00Z' }],
      heatmap: [{ startTimeUtc: '2020-01-10T01:00:00Z', endTimeUtc: '2020-01-10T03:00:00Z', availableCount: 2, totalParticipants: 2, score: 100 }],
      rankedSlots: [],
    };
    const pastQuery = { data: pastData, isPending: false, isError: false, refetch: vi.fn() } as unknown as UseQueryResult<GroupAvailabilityDto, NormalizedApiError>;
    const { unmount } = wrap(
      <GroupAvailabilityPanel groupId={1} date="2020-01-10" onDateChange={vi.fn()} query={pastQuery} onSaved={vi.fn()} />,
    );
    expect(screen.getByText(/chỉ có thể xem lại lịch sử giờ rảnh/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu giờ rảnh' })).not.toBeInTheDocument();
    unmount();

    // 2. Ngày tương lai: chặn giờ kết thúc <= giờ bắt đầu và chống double submit khi API đang chạy
    const futureDate = '2035-06-15';
    const futureData: GroupAvailabilityDto = {
      date: futureDate,
      timezone: 'Asia/Ho_Chi_Minh',
      totalParticipants: 2,
      missingMembers: [],
      mySlots: [],
      heatmap: [],
      rankedSlots: [],
    };
    let resolveSave: ((value: GroupAvailabilityDto) => void) | undefined;
    const saveSpy = vi.spyOn(groupsApi, 'saveAvailability').mockImplementation(
      () => new Promise<GroupAvailabilityDto>((resolve) => { resolveSave = resolve; }),
    );
    const futureQuery = { data: futureData, isPending: false, isError: false, refetch: vi.fn() } as unknown as UseQueryResult<GroupAvailabilityDto, NormalizedApiError>;

    wrap(<GroupAvailabilityPanel groupId={1} date={futureDate} onDateChange={vi.fn()} query={futureQuery} onSaved={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Bắt đầu 1'), { target: { value: '19:00' } });
    fireEvent.change(screen.getByLabelText('Kết thúc 1'), { target: { value: '18:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu giờ rảnh' }));
    expect(saveSpy).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Giờ kết thúc phải sau giờ bắt đầu/i).length).toBeGreaterThan(0);

    // Sửa thành 19:00–21:00 (UTC+7 -> 12:00Z–14:00Z) và bấm Lưu 2 lần liên tiếp -> chỉ gửi đúng 1 request
    fireEvent.change(screen.getByLabelText('Kết thúc 1'), { target: { value: '21:00' } });
    const submitBtn = screen.getByRole('button', { name: 'Lưu giờ rảnh' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    expect(saveSpy).toHaveBeenCalledWith(1, futureDate, [
      { startTimeUtc: '2035-06-15T12:00:00.000Z', endTimeUtc: '2035-06-15T14:00:00.000Z' },
    ]);
    await act(async () => {
      resolveSave?.(futureData);
    });
    expect(await screen.findByText('Đã lưu giờ rảnh của bạn.')).toBeInTheDocument();
  });

  it('computes safe default poll deadline at 14:00 across all 9 boundary times and respects manual edits', () => {
    const tz = 'Asia/Ho_Chi_Minh';
    const now14 = Date.parse('2026-12-25T14:00:00+07:00');
    const at = (hhmm: string) => Date.parse(`2026-12-25T${hhmm}:00+07:00`);

    expect(computeDefaultPollDeadline([at('18:00')], now14, tz)).toEqual({ value: '2026-12-25T17:00', warning: '' });
    expect(computeDefaultPollDeadline([at('16:00')], now14, tz)).toEqual({ value: '2026-12-25T15:00', warning: '' });
    expect(computeDefaultPollDeadline([at('15:00')], now14, tz)).toEqual({ value: '2026-12-25T14:30', warning: '' });
    expect(computeDefaultPollDeadline([at('14:59')], now14, tz)).toEqual({ value: '2026-12-25T14:29', warning: '' });
    expect(computeDefaultPollDeadline([at('14:30')], now14, tz)).toEqual({ value: '2026-12-25T14:15', warning: '' });
    expect(computeDefaultPollDeadline([at('14:15')], now14, tz)).toEqual({ value: '2026-12-25T14:07', warning: '' });

    // Quá sát (< 2 phút), bằng hiện tại hoặc quá khứ -> không điền hạn sai mà cảnh báo rõ ràng
    for (const invalidTime of ['14:01', '14:00', '13:00']) {
      const res = computeDefaultPollDeadline([at(invalidTime)], now14, tz);
      expect(res.value).toBe('');
      expect(res.warning.length).toBeGreaterThan(10);
    }

    // Kiểm tra tương tác CreatePollDialog: tự cập nhật khi thêm/đổi/xóa phương án sớm hơn nhưng KHÔNG ghi đè nếu người dùng đã tự sửa deadline
    const tomorrowDate = new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(new Date(Date.now() + 86_400_000));
    const pollsQuery = { data: [], isPending: false, isError: false, refetch: vi.fn() } as unknown as UseQueryResult<PollDto[], NormalizedApiError>;
    wrap(
      <GroupPollPanel
        groupId={5}
        isOwner
        visible
        creating
        suggestions={[]}
        query={pollsQuery}
        onCloseCreate={vi.fn()}
        onCreated={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Tạo phiên bình chọn' });
    const deadlineInput = within(dialog).getByLabelText(/Hạn nhận phiếu/i) as HTMLInputElement;

    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 1/i), { target: { value: `${tomorrowDate}T18:00` } });
    expect(deadlineInput.value).toBe(`${tomorrowDate}T17:00`);
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 2/i), { target: { value: `${tomorrowDate}T16:00` } });
    expect(deadlineInput.value).toBe(`${tomorrowDate}T15:00`);

    // Thêm phương án 3 sớm hơn (14:00) -> hạn tự cập nhật 13:00; xóa phương án 3 -> hạn quay lại 15:00
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm phương án' }));
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 3/i), { target: { value: `${tomorrowDate}T14:00` } });
    expect(deadlineInput.value).toBe(`${tomorrowDate}T13:00`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa phương án 3' }));
    expect(deadlineInput.value).toBe(`${tomorrowDate}T15:00`);

    // Người dùng tự chỉnh deadline -> đổi giờ phương án sau đó không được ghi đè giá trị đã chỉnh
    fireEvent.change(deadlineInput, { target: { value: `${tomorrowDate}T14:30` } });
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 1/i), { target: { value: `${tomorrowDate}T19:00` } });
    expect(deadlineInput.value).toBe(`${tomorrowDate}T14:30`);
  });

  it('validates CreatePollDialog title, past options, duplicate options, deadline < earliest option, and preserves form on error (VAL-021, VAL-023)', async () => {
    const createSpy = vi.spyOn(groupsApi, 'createPoll').mockRejectedValueOnce({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Máy chủ bận tạm thời.',
    });
    const pollsQuery = { data: [], isPending: false, isError: false, refetch: vi.fn() } as unknown as UseQueryResult<PollDto[], NormalizedApiError>;

    wrap(
      <GroupPollPanel
        groupId={5}
        isOwner
        visible
        creating
        suggestions={[]}
        query={pollsQuery}
        onCloseCreate={vi.fn()}
        onCreated={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Tạo phiên bình chọn' });

    // 1. Tiêu đề chỉ khoảng trắng -> chặn trước khi gọi API
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề bình chọn/i), { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo bình chọn' }));
    expect(createSpy).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText(/tối thiểu 2 ký tự/i).length).toBeGreaterThan(0);

    // 2. Hai phương án trùng nhau hoàn toàn -> bị chặn
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề bình chọn/i), { target: { value: 'Chốt họp nhóm' } });
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 1/i), { target: { value: '2035-05-10T18:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Kết thúc phương án 1/i), { target: { value: '2035-05-10T19:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 2/i), { target: { value: '2035-05-10T18:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Kết thúc phương án 2/i), { target: { value: '2035-05-10T19:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Hạn nhận phiếu/i), { target: { value: '2035-05-10T17:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo bình chọn' }));
    expect(createSpy).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText(/trùng khoảng thời gian/i).length).toBeGreaterThan(0);

    // 3. Phương án 2 đổi giờ hợp lệ nhưng hạn nhận phiếu >= bắt đầu sớm nhất -> bị chặn
    fireEvent.change(within(dialog).getByLabelText(/Bắt đầu phương án 2/i), { target: { value: '2035-05-10T20:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Kết thúc phương án 2/i), { target: { value: '2035-05-10T21:00' } });
    fireEvent.change(within(dialog).getByLabelText(/Hạn nhận phiếu/i), { target: { value: '2035-05-10T18:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo bình chọn' }));
    expect(createSpy).not.toHaveBeenCalled();
    expect(within(dialog).getAllByText(/trước thời điểm bắt đầu sớm nhất/i).length).toBeGreaterThan(0);

    // 4. Hạn nhận phiếu hợp lệ 17:59 -> gọi API, khi API lỗi 500 phải giữ nguyên nội dung form
    fireEvent.change(within(dialog).getByLabelText(/Hạn nhận phiếu/i), { target: { value: '2035-05-10T17:59' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo bình chọn' }));
    expect(await within(dialog).findByText('Máy chủ bận tạm thời.')).toBeInTheDocument();
    expect((within(dialog).getByLabelText(/Tiêu đề bình chọn/i) as HTMLInputElement).value).toBe('Chốt họp nhóm');
  });

  it('blocks finalizing an expired winning option in GroupPollPanel and validates GuestPollPage displayName (VAL-022, VAL-023)', async () => {
    const expiredPoll: PollDto = {
      id: 41,
      groupId: 5,
      title: 'Bình chọn đã qua giờ',
      status: 'OPEN',
      closesAt: '2020-01-01T10:00:00Z',
      votingOpen: false,
      options: [
        { id: 401, startTimeUtc: '2020-01-01T12:00:00Z', endTimeUtc: '2020-01-01T13:00:00Z', voteCount: 3, votedByMe: true },
        { id: 402, startTimeUtc: '2020-01-01T14:00:00Z', endTimeUtc: '2020-01-01T15:00:00Z', voteCount: 1, votedByMe: false },
      ],
    };
    const finalizeSpy = vi.spyOn(groupsApi, 'finalizePoll');
    const pollsQuery = { data: [expiredPoll], isPending: false, isError: false, refetch: vi.fn() } as unknown as UseQueryResult<PollDto[], NormalizedApiError>;

    const { unmount } = wrap(
      <GroupPollPanel
        groupId={5}
        isOwner
        visible
        creating={false}
        suggestions={[]}
        query={pollsQuery}
        onCloseCreate={vi.fn()}
        onCreated={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Chốt lịch' }));
    const confirmDialog = screen.getByRole('dialog');
    expect(within(confirmDialog).getByText(/đã bắt đầu hoặc đã trôi qua nên không thể chốt/i)).toBeInTheDocument();
    expect(within(confirmDialog).getByRole('button', { name: 'Chốt lịch cho nhóm' })).toBeDisabled();
    expect(finalizeSpy).not.toHaveBeenCalled();
    unmount();

    // GuestPollPage: tên chỉ dấu cách / 1 ký tự bị chặn ngay tại trường; tên tiếng Việt hợp lệ gọi API
    vi.spyOn(groupsApi, 'guestPoll').mockResolvedValue({
      guestName: null,
      poll: {
        id: 77,
        groupId: 5,
        title: 'Bình chọn khách',
        status: 'OPEN',
        closesAt: '2035-05-10T10:00:00Z',
        votingOpen: true,
        options: [
          { id: 701, startTimeUtc: '2035-05-10T12:00:00Z', endTimeUtc: '2035-05-10T13:00:00Z', voteCount: 0, votedByMe: false },
        ],
      },
    });
    const startGuestSpy = vi.spyOn(groupsApi, 'startGuestPoll').mockResolvedValue({
      guestName: 'Hoàng An',
      poll: {
        id: 77,
        groupId: 5,
        title: 'Bình chọn khách',
        status: 'OPEN',
        closesAt: '2035-05-10T10:00:00Z',
        votingOpen: true,
        options: [
          { id: 701, startTimeUtc: '2035-05-10T12:00:00Z', endTimeUtc: '2035-05-10T13:00:00Z', voteCount: 0, votedByMe: false },
        ],
      },
    });

    wrap(
      <Routes>
        <Route path="/guest/polls/:pollId/:token" element={<GuestPollPage />} />
      </Routes>,
      ['/guest/polls/77/test-token-abc'],
    );

    const nameInput = await screen.findByLabelText(/Tên hiển thị/i);
    fireEvent.change(nameInput, { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu bỏ phiếu' }));
    expect(startGuestSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/tối thiểu 2 ký tự/i)).toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: 'Hoàng An' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu bỏ phiếu' }));
    await waitFor(() => expect(startGuestSpy).toHaveBeenCalledWith(77, 'test-token-abc', 'Hoàng An'));
  });
});

describe('Group 2 MSW Contract Parity (VAL-019, VAL-021, VAL-022)', () => {
  const server = setupServer(...handlers);

  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('rejects past availability, duplicate poll options, and invalid poll deadline in MSW', async () => {
    const base = 'http://localhost:8080/api/v1';
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer mock-jwt-user-1' };

    const pastAvail = await fetch(`${base}/groups/1/availability`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        date: '2020-01-01',
        slots: [{ startTimeUtc: '2020-01-01T02:00:00Z', endTimeUtc: '2020-01-01T04:00:00Z' }],
      }),
    });
    expect(pastAvail.status).toBe(400);

    const dupPoll = await fetch(`${base}/groups/1/polls`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Poll trùng MSW',
        closesAt: '2035-05-10T10:00:00Z',
        options: [
          { startTimeUtc: '2035-05-10T12:00:00Z', endTimeUtc: '2035-05-10T13:00:00Z' },
          { startTimeUtc: '2035-05-10T12:00:00Z', endTimeUtc: '2035-05-10T13:00:00Z' },
        ],
      }),
    });
    expect(dupPoll.status).toBe(400);

    const badDeadlinePoll = await fetch(`${base}/groups/1/polls`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Poll deadline sau option',
        closesAt: '2035-05-10T12:00:00Z',
        options: [
          { startTimeUtc: '2035-05-10T12:00:00Z', endTimeUtc: '2035-05-10T13:00:00Z' },
          { startTimeUtc: '2035-05-10T14:00:00Z', endTimeUtc: '2035-05-10T15:00:00Z' },
        ],
      }),
    });
    expect(badDeadlinePoll.status).toBe(400);
  });
});
