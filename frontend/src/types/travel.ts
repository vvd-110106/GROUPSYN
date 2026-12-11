export type EventFormat = 'IN_PERSON' | 'ONLINE' | 'NO_LOCATION';

export type TransportMode =
  | 'MOTORBIKE'
  | 'CAR'
  | 'PUBLIC_TRANSIT'
  | 'BICYCLE'
  | 'WALKING'
  | 'OTHER';

export type OriginType =
  | 'HOME'
  | 'WORK'
  | 'SCHOOL'
  | 'PREVIOUS_EVENT'
  | 'CURRENT_LOCATION'
  | 'CUSTOM';

export type TravelDataSource = 'OPENROUTESERVICE' | 'ESTIMATED' | 'MANUAL' | 'UNSUPPORTED';

export interface TravelPlanDto {
  enabled: boolean;
  originType: OriginType;
  originLabel: string;
  destinationLabel: string;
  distanceKm: number | null;
  transportMode: TransportMode;
  durationMinutes: number | null;
  bufferMinutes: number;
  departureTimeUtc: string | null;
  arrivalTimeUtc: string | null;
  prepReminderMinutes: number | null;
  prepReminderTimeUtc: string | null;
  dataSource: TravelDataSource;
  manualOverride?: boolean;
}

export type SavedPlaceCategory = 'HOME' | 'SCHOOL' | 'WORK' | 'FAVORITE';

export interface SavedPlaceDto {
  id: number;
  label: string;
  category: SavedPlaceCategory;
  address: string;
  defaultTransportMode: TransportMode;
  defaultBufferMinutes: number;
}

export interface TravelEstimateResponse {
  distanceKm: number | null;
  durationMinutes: number | null;
  dataSource: TravelDataSource;
  message?: string;
}

export interface ItineraryTravelLegDto {
  fromItemId: number;
  toItemId: number;
  fromPlace: string;
  toPlace: string;
  distanceKm: number;
  transportMode: TransportMode;
  durationMinutes: number;
  departureTimeUtc: string;
  arrivalTimeUtc: string;
  availableGapMinutes: number;
  feasible: boolean;
  shortageMinutes: number;
  dataSource: TravelDataSource;
}
