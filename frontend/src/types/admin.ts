import type { UserRole } from '@/types/auth';

export interface AdminUserDto {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'ACTIVE' | 'LOCKED';
  lockReason?: string;
  createdAt: string;
}

export interface AdminGroupMetadataDto {
  id: number;
  name: string;
  ownerEmail: string;
  memberCount: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
}

export interface AuditLogDto {
  id: number;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: number;
  reason?: string;
  createdAt: string;
}

export interface PilotFeedbackDto {
  id: number;
  userEmail?: string | null;
  category: 'BUG' | 'UX' | 'FEATURE' | 'PERFORMANCE' | 'OTHER';
  rating?: number | null;
  message: string;
  pagePath?: string | null;
  status: 'NEW' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';
  adminNote?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminDashboardDto {
  totalUsers: number;
  activeUsers: number;
  lockedUsers: number;
  totalGroups: number;
  aiCallsToday: number;
  newFeedbackCount: number;
  dailyTrend?: Array<{ date: string; newUsers: number; aiCalls: number }>;
}

export type AiProviderType = 'GEMINI' | 'MOCK' | 'FALLBACK';
export type AiFeatureType = 'RECOMMENDATION' | 'ITINERARY_GENERATE' | 'ITINERARY_REGENERATE';

export interface AdminAiUsageDto {
  quotaLimitDaily: number;
  userDailyLimit: number;
  minuteLimit: number;
  usedToday: number;
  minuteUsedCurrent: number;
  configuredMode: string;
  externalCallsAllowed: boolean;
  emergencyStopActive: boolean;
  quotaStoreStatus: 'UP' | 'UNAVAILABLE';
  totalCalls: number;
  totalCallsToday: number;
  avgLatencyMs: number;
  successRate: number;
  errorCount: number;
  rateLimitErrorCount: number;
  fallbackCount: number;
  fallbackRate: number;
  totalEstimatedTokens: number;
  windowDays: number;
  timezone: string;
  byProvider: Array<{ provider: AiProviderType; count: number }>;
  dailySeries: Array<{
    date: string;
    gemini: number;
    mock: number;
    fallback: number;
    errorCount: number;
    latencyMs: number;
  }>;
  recentLogs: Array<{
    id: number;
    featureType: AiFeatureType;
    provider: AiProviderType;
    modelName: string;
    promptVersion: string;
    httpStatus: number;
    latencyMs: number;
    estimatedTokens: number;
    errorCode?: string | null;
    createdAt: string;
  }>;
}

export interface AdminServiceHealthDto {
  code: string;
  name: string;
  status: 'UP' | 'DEGRADED' | 'DOWN';
  latencyMs: number | null;
  uptimePercent: number | null;
  liveProbe: boolean;
  detail: string;
  checkedAt: string;
}
