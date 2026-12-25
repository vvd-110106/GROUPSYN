import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '@/app/env';
import { ToastProvider } from '@/components/ui';
import { ItineraryDetailPage } from '@/features/itinerary/ItineraryDetailPage';
import { ItineraryNewPage } from '@/features/itinerary/ItineraryNewPage';
import { DiscoverPage } from '@/features/recommendations/DiscoverPage';
import { handlers } from '@/mocks/handlers';
import { groupsApi } from '@/services/endpoints/groups.api';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import type { BudgetSummaryDto, ItineraryDto, PlaceRecommendationDto } from '@/types/itinerary';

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

describe('Group 3 Validation — Discover, Itinerary Time/Status & DEC-08 Budget UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects whitespace-only manualCost on DiscoverPage instead of coercing to 0 (VAL-024)', async () => {
    const unknownCostPlace: PlaceRecommendationDto = {
      id: 'sample-learning',
      name: 'Thư viện Quốc gia Việt Nam',
      category: 'Học tập',
      address: 'Hoàn Kiếm, Hà Nội',
      distanceKm: 4.5,
      estimatedCostVnd: null,
      costIsEstimated: false,
      score: 70,
      dataSource: 'Danh mục mẫu GROUPSYNC',
      imageSource: 'CATEGORY_ILLUSTRATION',
      aiReason: 'Không gian yên tĩnh',
      aiSource: 'MOCK',
    };
    const draftPlan: ItineraryDto = {
      id: 10,
      title: 'Kế hoạch học nhóm',
      destination: 'Hà Nội',
      planDate: '2035-06-15',
      status: 'DRAFT',
      aiGenerated: false,
      canConfirm: true,
      items: [],
    };
    vi.spyOn(itinerariesApi, 'searchRecommendations').mockResolvedValue({ places: [unknownCostPlace] });
    vi.spyOn(itinerariesApi, 'list').mockResolvedValue([draftPlan]);
    const addSpy = vi.spyOn(itinerariesApi, 'addItem').mockResolvedValue(draftPlan);

    wrap(<DiscoverPage />, ['/app/discover']);
    const card = await screen.findByRole('region', { name: 'Thư viện Quốc gia Việt Nam' });
    fireEvent.click(within(card).getByRole('button', { name: 'Chi tiết' }));
    const drawer = await screen.findByRole('dialog', { name: 'Thư viện Quốc gia Việt Nam' });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Thêm vào lịch trình' }));

    const dialog = await screen.findByRole('dialog', { name: /Thêm “Thư viện Quốc gia Việt Nam”/i });
    const costInput = within(dialog).getByLabelText(/Chi phí dự kiến/i);
    // Chuỗi chỉ gồm khoảng trắng không được biến thành 0 đồng và hộp thoại vẫn giữ mở
    fireEvent.change(costInput, { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm vào lịch trình' }));
    expect(addSpy).not.toHaveBeenCalled();
    expect((await within(dialog).findAllByText(/chi phí dự kiến là số nguyên/i)).length).toBeGreaterThanOrEqual(1);
    expect(dialog).toBeInTheDocument();

    // Nhập 0 tường minh cho địa điểm miễn phí -> được gửi hợp lệ
    fireEvent.change(costInput, { target: { value: '0' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm vào lịch trình' }));
    await waitFor(() => expect(addSpy).toHaveBeenCalledTimes(1));
    expect(addSpy).toHaveBeenCalledWith(10, expect.objectContaining({ estimatedCost: 0 }));
  });

  it('validates past planDate, memberCount, destination and budget on ItineraryNewPage (VAL-025)', async () => {
    vi.spyOn(groupsApi, 'list').mockResolvedValue([]);
    const genSpy = vi.spyOn(itinerariesApi, 'generate');

    wrap(<ItineraryNewPage />, ['/app/itineraries/new']);
    fireEvent.change(screen.getByLabelText(/Tên kế hoạch/i), { target: { value: 'Đi chơi Hà Nội' } });
    fireEvent.change(screen.getByLabelText(/Ngày thực hiện/i), { target: { value: '2020-01-10' } });
    fireEvent.change(screen.getByLabelText(/Số lượng thành viên/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/Điểm đến/i), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText(/Ngân sách tối đa/i), { target: { value: '1000.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sinh lịch trình AI' }));

    expect(genSpy).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Không thể tạo lịch trình cho ngày trong quá khứ/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Số lượng thành viên phải là số nguyên/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Vui lòng nhập điểm đến/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ngân sách phải là số nguyên/i).length).toBeGreaterThan(0);
  });

  it('renders separate DEC-08 warnings and locks timeline on COMPLETED while keeping Budget editable (VAL-026, DEC-08)', async () => {
    const completedPlan: ItineraryDto = {
      id: 77,
      title: 'Chuyến đi đã hoàn thành',
      destination: 'Hà Nội',
      planDate: '2026-12-28',
      status: 'COMPLETED',
      aiGenerated: true,
      canConfirm: true,
      items: [
        {
          id: 101,
          sortOrder: 0,
          title: 'Cà phê sáng',
          startTimeUtc: '2026-12-28T02:00:00Z',
          endTimeUtc: '2026-12-28T03:00:00Z',
          estimatedCost: 50000,
          costIsEstimated: true,
          locked: false,
        },
      ],
    };
    const bothOverBudget: BudgetSummaryDto = {
      itineraryId: 77,
      currency: 'VND',
      budgetLimit: 1_000_000,
      participantCount: 2,
      totalEstimated: 1_200_000,
      totalActual: 1_300_000,
      perPersonEstimated: 600_000,
      remainderVnd: 0,
      missingEstimateCount: 0,
      overBudget: true,
      remainingVnd: 0,
      excessVnd: 200_000,
      usagePercent: 120,
      actualOverBudget: true,
      actualRemainingVnd: 0,
      actualExcessVnd: 300_000,
      actualUsagePercent: 130,
      items: [
        { id: 1, title: 'Ăn trưa', category: 'FOOD', estimatedAmount: 1_200_000, actualAmount: 1_300_000, estimated: true },
      ],
    };
    vi.spyOn(itinerariesApi, 'detail').mockResolvedValue(completedPlan);
    vi.spyOn(itinerariesApi, 'budget').mockResolvedValue(bothOverBudget);

    wrap(
      <Routes>
        <Route path="/app/itineraries/:itineraryId" element={<ItineraryDetailPage />} />
      </Routes>,
      ['/app/itineraries/77'],
    );

    expect(await screen.findByText('Đã hoàn thành')).toBeInTheDocument();
    expect(screen.getByText(/Lịch trình đã hoàn thành nên không thể thay đổi danh sách hoạt động/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo lại phần chưa khóa' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa hoạt động' })).toBeDisabled();

    // Chuyển sang tab Ngân sách: hiển thị đồng thời CẢ HAI cảnh báo vượt dự kiến (200k) và vượt thực tế (300k), vẫn cho thêm khoản chi thực tế!
    fireEvent.click(screen.getByRole('tab', { name: 'Ngân sách' }));
    expect(await screen.findByText(/Tổng dự kiến đang vượt hạn mức ngân sách 200\.000/i)).toBeInTheDocument();
    expect(screen.getByText(/Tổng chi tiêu thực tế đã vượt hạn mức ngân sách 300\.000/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm khoản chi' })).toBeEnabled();
  });

  describe('MSW Group 3 contract parity', () => {
    const server = setupServer(...handlers);
    beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
    afterEach(() => server.resetHandlers());
    afterAll(() => server.close());

    it('rejects maxDistanceKm=0, partial coordinates and past itinerary planDate in MSW', async () => {
      const badDist = await fetch(`${env.apiBaseUrl}/recommendations/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: 'Cà phê', maxDistanceKm: 0, maxBudgetVnd: 200000 }),
      });
      expect(badDist.status).toBe(400);

      const partialCoord = await fetch(`${env.apiBaseUrl}/recommendations/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: 'Cà phê', latitude: 21.02 }),
      });
      expect(partialCoord.status).toBe(400);

      const customCoord = await fetch(`${env.apiBaseUrl}/recommendations/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: 'Ngoài trời', latitude: 0, longitude: 0 }),
      });
      expect(customCoord.status).toBe(400);

      const pastPlan = await fetch(`${env.apiBaseUrl}/itineraries/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Quá khứ', destination: 'Hà Nội', planDate: '2020-01-10', windowStart: '09:00', windowEnd: '12:00' }),
      });
      expect(pastPlan.status).toBe(400);
    });
  });
});
