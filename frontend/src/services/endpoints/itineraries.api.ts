import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type {
  ActivityRsvpDto,
  BudgetCategory,
  BudgetSummaryDto,
  ChecklistItemDto,
  ItineraryDto,
  ItineraryItemDto,
  PlaceRecommendationDto,
  RsvpResponse,
  WeatherForecastDto,
} from '@/types/itinerary';

export const itinerariesApi = {
  async searchRecommendations(payload: {
    interest?: string;
    maxDistanceKm?: number;
    maxBudgetVnd?: number;
  }, signal?: AbortSignal): Promise<{ places: PlaceRecommendationDto[]; notice?: string }> {
    const res = await apiClient.post<ApiResponse<PlaceRecommendationDto[]>>(
      '/recommendations/search',
      payload,
      { signal },
    );
    const places = res.data.data;
    return { places, notice: res.data.message === 'OK' ? undefined : res.data.message };
  },
  async list(): Promise<ItineraryDto[]> {
    const res = await apiClient.get<ApiResponse<ItineraryDto[]>>('/itineraries');
    return res.data.data;
  },
  async detail(id: number): Promise<ItineraryDto> {
    const res = await apiClient.get<ApiResponse<ItineraryDto>>(`/itineraries/${id}`);
    return res.data.data;
  },
  async generate(payload: {
    title: string;
    destination: string;
    planDate: string;
    groupId?: number;
    budgetLimit?: number;
    participantCount?: number;
    windowStart?: string;
    windowEnd?: string;
    interests?: string[];
  }): Promise<{ plan: ItineraryDto; message: string }> {
    // Chừa thời gian để backend nhận kết quả AI hoặc lưu bản dự phòng sau khi hết hạn.
    const res = await apiClient.post<ApiResponse<ItineraryDto>>('/itineraries/generate', payload, { timeout: 40_000 });
    return { plan: res.data.data, message: res.data.message };
  },
  async confirm(id: number): Promise<ItineraryDto> {
    const res = await apiClient.put<ApiResponse<ItineraryDto>>(`/itineraries/${id}`, { status: 'CONFIRMED' });
    return res.data.data;
  },
  async toggleLock(id: number, itemId: number, locked: boolean): Promise<ItineraryDto> {
    const res = await apiClient.patch<ApiResponse<ItineraryDto>>(
      `/itineraries/${id}/items/${itemId}/lock`,
      { locked },
    );
    return res.data.data;
  },
  async reorderItems(id: number, itemIds: number[]): Promise<ItineraryDto> {
    const res = await apiClient.put<ApiResponse<ItineraryDto>>(`/itineraries/${id}/items/reorder`, {
      itemIds,
    });
    return res.data.data;
  },
  async addItem(id: number, payload: Omit<ItineraryItemDto, 'id' | 'sortOrder'>): Promise<ItineraryDto> {
    const res = await apiClient.post<ApiResponse<ItineraryDto>>(`/itineraries/${id}/items`, payload);
    return res.data.data;
  },
  async updateItem(
    id: number,
    itemId: number,
    payload: Partial<ItineraryItemDto>,
  ): Promise<ItineraryDto> {
    const res = await apiClient.put<ApiResponse<ItineraryDto>>(
      `/itineraries/${id}/items/${itemId}`,
      payload,
    );
    return res.data.data;
  },
  async removeItem(id: number, itemId: number): Promise<ItineraryDto> {
    const res = await apiClient.delete<ApiResponse<ItineraryDto>>(
      `/itineraries/${id}/items/${itemId}`,
    );
    return res.data.data;
  },
  async regenerateUnlocked(id: number): Promise<{ plan: ItineraryDto; message: string }> {
    const res = await apiClient.post<ApiResponse<ItineraryDto>>(`/itineraries/${id}/regenerate`, undefined, { timeout: 40_000 });
    return { plan: res.data.data, message: res.data.message };
  },
  async budget(id: number): Promise<BudgetSummaryDto> {
    const res = await apiClient.get<ApiResponse<BudgetSummaryDto>>(`/itineraries/${id}/budget`);
    return res.data.data;
  },
  async updateBudgetConfig(
    id: number,
    payload: { budgetLimit?: number; participantCount?: number },
  ): Promise<BudgetSummaryDto> {
    const res = await apiClient.put<ApiResponse<BudgetSummaryDto>>(
      `/itineraries/${id}/budget`,
      payload,
    );
    return res.data.data;
  },
  async saveBudgetItem(
    id: number, itemId: number | null,
    payload: { title: string; category: BudgetCategory; estimatedAmount: number | null; actualAmount: number | null },
  ): Promise<BudgetSummaryDto> {
    const path = `/itineraries/${id}/budget/items`;
    const res = itemId == null ? await apiClient.post<ApiResponse<BudgetSummaryDto>>(path, payload)
      : await apiClient.put<ApiResponse<BudgetSummaryDto>>(`${path}/${itemId}`, payload);
    return res.data.data;
  },
  async removeBudgetItem(id: number, itemId: number): Promise<BudgetSummaryDto> {
    const res = await apiClient.delete<ApiResponse<BudgetSummaryDto>>(
      `/itineraries/${id}/budget/items/${itemId}`,
    );
    return res.data.data;
  },
  async checklist(id: number): Promise<ChecklistItemDto[]> {
    const res = await apiClient.get<ApiResponse<ChecklistItemDto[]>>(`/itineraries/${id}/checklist`);
    return res.data.data;
  },
  async addChecklistItem(
    id: number,
    payload: { title: string; assigneeName?: string },
  ): Promise<ChecklistItemDto> {
    const res = await apiClient.post<ApiResponse<ChecklistItemDto>>(
      `/itineraries/${id}/checklist`,
      payload,
    );
    return res.data.data;
  },
  async updateChecklistItem(
    id: number,
    itemId: number,
    payload: { done?: boolean; title?: string },
  ): Promise<ChecklistItemDto> {
    const res = await apiClient.patch<ApiResponse<ChecklistItemDto>>(
      `/itineraries/${id}/checklist/${itemId}`,
      payload,
    );
    return res.data.data;
  },
  async removeChecklistItem(id: number, itemId: number): Promise<void> {
    await apiClient.delete(`/itineraries/${id}/checklist/${itemId}`);
  },
  async rsvps(id: number): Promise<ActivityRsvpDto[]> {
    const res = await apiClient.get<ApiResponse<ActivityRsvpDto[]>>(`/itineraries/${id}/rsvp`);
    return res.data.data;
  },
  async updateRsvp(
    id: number,
    payload: { response: RsvpResponse; note?: string },
  ): Promise<ActivityRsvpDto[]> {
    const res = await apiClient.put<ApiResponse<ActivityRsvpDto[]>>(
      `/itineraries/${id}/rsvp`,
      payload,
    );
    return res.data.data;
  },
  async weather(id: number): Promise<WeatherForecastDto> {
    const res = await apiClient.get<ApiResponse<WeatherForecastDto>>(`/itineraries/${id}/weather`);
    return res.data.data;
  },
};
