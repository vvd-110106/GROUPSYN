export type ItineraryStatus = 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
export type BudgetCategory = 'FOOD' | 'TRANSPORT' | 'TICKET' | 'ACCOMMODATION' | 'OTHER';
export type RsvpResponse = 'GOING' | 'MAYBE' | 'DECLINED' | 'PENDING';
export type ImageSourceType = 'CATEGORY_ILLUSTRATION' | 'GOOGLE_PLACES' | 'USER_UPLOAD' | 'NONE';

export interface ItineraryItemDto {
  id: number;
  sortOrder: number;
  title: string;
  placeName?: string;
  address?: string;
  startTimeUtc: string;
  endTimeUtc: string;
  estimatedCost: number;
  costIsEstimated: boolean;
  dataSource?: string;
  locked: boolean;
  notes?: string;
  category?: string;
  thumbnailUrl?: string;
  imageSource?: ImageSourceType;
}

export interface ItineraryDto {
  id: number;
  groupId?: number;
  title: string;
  destination?: string;
  planDate: string;
  status: ItineraryStatus;
  aiGenerated: boolean;
  promptVersion?: string;
  canConfirm?: boolean;
  coverImageUrl?: string;
  imageSource?: ImageSourceType;
  items: ItineraryItemDto[];
}

export interface BudgetItemDto {
  id: number;
  title: string;
  category: BudgetCategory;
  estimatedAmount: number | null;
  actualAmount?: number | null;
  estimated: boolean;
}

export interface BudgetSummaryDto {
  itineraryId: number;
  currency: string;
  budgetLimit: number;
  participantCount: number;
  totalEstimated: number;
  totalActual: number;
  perPersonEstimated: number;
  remainderVnd?: number;
  missingEstimateCount?: number;
  remainingVnd?: number;
  excessVnd?: number;
  usagePercent?: number | null;
  overBudget: boolean;
  actualOverBudget?: boolean;
  actualRemainingVnd?: number;
  actualExcessVnd?: number;
  actualUsagePercent?: number | null;
  items: BudgetItemDto[];
}

export interface ChecklistItemDto {
  id: number;
  title: string;
  assigneeUserId?: number;
  assigneeName?: string;
  done: boolean;
  dueAtUtc?: string;
}

export interface ActivityRsvpDto {
  userId: number;
  fullName: string;
  response: RsvpResponse;
  note?: string;
  respondedAt: string;
}

export interface PlaceRecommendationDto {
  id: string;
  name: string;
  category: string;
  categories?: string[];
  address: string;
  distanceKm: number | null;
  travelMinutesEstimate?: number;
  estimatedCostVnd: number | null;
  costIsEstimated: boolean;
  score: number;
  dataSource: string;
  description?: string;
  openHours?: string;
  indoor?: boolean;
  tags?: string[];
  imageUrl?: string;
  galleryUrls?: string[];
  imageSource: ImageSourceType;
  imageCaption?: string;
  aiReason?: string;
  aiSource?: 'GEMINI' | 'MOCK' | 'FALLBACK';
  recommendedTransport?: string;
  isFavorite?: boolean;
  rating?: number | null;
  reviewCount?: number | null;
}

export interface WeatherForecastDto {
  destination: string;
  planDate: string;
  summary: string;
  tempMinC: number;
  tempMaxC: number;
  rainProbability: number;
  advisory?: string;
  slots: Array<{
    timeLabel: string;
    condition: 'SUNNY' | 'CLOUDY' | 'RAIN' | 'WINDY';
    tempC: number;
    rainChance: number;
  }>;
}
