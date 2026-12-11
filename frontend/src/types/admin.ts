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
  userEmail?: string;
  category: 'BUG' | 'UX' | 'FEATURE' | 'PERFORMANCE' | 'OTHER';
  rating?: number;
  message: string;
  pagePath?: string;
  status: 'NEW' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';
  adminNote?: string;
  createdAt: string;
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

export interface AdminAiUsageDto {
  quotaLimitDaily: number;
  usedToday: number;
  avgLatencyMs: number;
  successRate: number;
  byProvider: Array<{ provider: 'GEMINI' | 'MOCK' | 'FALLBACK'; count: number }>;
  dailySeries: Array<{ date: string; gemini: number; fallback: number; latencyMs: number }>;
  recentLogs: Array<{
    id: number;
    featureType: 'RECOMMENDATION' | 'ITINERARY_GENERATE' | 'ITINERARY_REGENERATE';
    provider: 'GEMINI' | 'MOCK' | 'FALLBACK';
    modelName: string;
    httpStatus: number;
    latencyMs: number;
    estimatedTokens: number;
    createdAt: string;
  }>;
}

export interface AdminServiceHealthDto {
  name: string;
  status: 'UP' | 'DEGRADED' | 'DOWN';
  latencyMs: number;
  uptimePercent: number;
  detail: string;
  checkedAt: string;
}
