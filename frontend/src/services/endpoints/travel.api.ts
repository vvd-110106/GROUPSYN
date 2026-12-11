import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type { SavedPlaceDto, TransportMode, TravelEstimateResponse } from '@/types/travel';

export const travelApi = {
  async estimate(payload: {
    origin: string;
    destination: string;
    transportMode: TransportMode;
    simulateTimeout?: boolean;
  }): Promise<TravelEstimateResponse> {
    const res = await apiClient.post<ApiResponse<TravelEstimateResponse>>('/travel/estimate', payload);
    return res.data.data;
  },
  async listPlaces(): Promise<SavedPlaceDto[]> {
    const res = await apiClient.get<ApiResponse<SavedPlaceDto[]>>('/users/me/places');
    return res.data.data;
  },
  async createPlace(payload: Omit<SavedPlaceDto, 'id'>): Promise<SavedPlaceDto> {
    const res = await apiClient.post<ApiResponse<SavedPlaceDto>>('/users/me/places', payload);
    return res.data.data;
  },
  async updatePlace(id: number, payload: Partial<SavedPlaceDto>): Promise<SavedPlaceDto> {
    const res = await apiClient.put<ApiResponse<SavedPlaceDto>>(`/users/me/places/${id}`, payload);
    return res.data.data;
  },
  async removePlace(id: number): Promise<void> {
    await apiClient.delete(`/users/me/places/${id}`);
  },
};
