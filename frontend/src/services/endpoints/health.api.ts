import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';

export interface HealthStatus {
  service: string;
  status: string;
  timezone: string;
  serverTimeUtc: string;
}

export async function fetchHealthStatus(): Promise<HealthStatus> {
  const res = await apiClient.get<ApiResponse<HealthStatus>>('/health');
  return res.data.data;
}
