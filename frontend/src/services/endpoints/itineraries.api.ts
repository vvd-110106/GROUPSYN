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
  }): Promise<PlaceRecommendationDto[]> {
    const res = await apiClient.post<ApiResponse<PlaceRecommendationDto[]>>(
      '/recommendations/search',
      payload,
    );
    return res.data.data;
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
    interests?: string[];
  }): Promise<ItineraryDto> {
    const res = await apiClient.post<ApiResponse<ItineraryDto>>('/itineraries/generate', payload);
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
  async regenerateUnlocked(id: number): Promise<ItineraryDto> {
    const res = await apiClient.post<ApiResponse<ItineraryDto>>(`/itineraries/${id}/regenerate`);
    return res.data.data;
  },
  async budget(id: number): Promise<BudgetSummaryDto> {
    const res = await apiClient.get<ApiResponse<BudgetSummaryDto>>(`/itineraries/${id}/budget`);
    return res.data.data;
  },
  async updateBudgetConfig(
    id: number,
    payload: { budgetLimit?: number; participantCount?: number },
  ): Promise<BudgetSummaryDto> {
    const res = await apiClient.patch<ApiResponse<BudgetSummaryDto>>(
      `/itineraries/${id}/budget`,
      payload,
    );
    return res.data.data;
  },
  async addBudgetItem(
    id: number,
    payload: { title: string; category: BudgetCategory; estimatedAmount: number; actualAmount?: number },
  ): Promise<BudgetSummaryDto> {
    const res = await apiClient.post<ApiResponse<BudgetSummaryDto>>(
      `/itineraries/${id}/budget/items`,
      payload,
    );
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
