import { Bike, Bus, Car, Footprints, Navigation, Route } from 'lucide-react';
import type {
  EventFormat,
  OriginType,
  SavedPlaceCategory,
  TransportMode,
  TravelDataSource,
  TravelPlanDto,
} from '@/types/travel';

export const EVENT_FORMAT_OPTIONS: Array<{ value: EventFormat; label: string }> = [
  { value: 'IN_PERSON', label: 'Trực tiếp' },
  { value: 'ONLINE', label: 'Trực tuyến' },
  { value: 'NO_LOCATION', label: 'Không cần địa điểm' },
];

export const TRANSPORT_OPTIONS: Array<{ value: TransportMode; label: string }> = [
  { value: 'MOTORBIKE', label: 'Xe máy' },
  { value: 'CAR', label: 'Ô tô' },
  { value: 'PUBLIC_TRANSIT', label: 'Xe buýt / Công cộng' },
  { value: 'BICYCLE', label: 'Xe đạp' },
  { value: 'WALKING', label: 'Đi bộ' },
  { value: 'OTHER', label: 'Phương tiện khác' },
];

export const ORIGIN_OPTIONS: Array<{ value: OriginType; label: string }> = [
  { value: 'HOME', label: 'Nhà riêng' },
  { value: 'WORK', label: 'Nơi làm việc' },
  { value: 'SCHOOL', label: 'Trường học' },
  { value: 'PREVIOUS_EVENT', label: 'Địa điểm sự kiện trước đó' },
  { value: 'CURRENT_LOCATION', label: 'Vị trí hiện tại (nếu cấp quyền)' },
  { value: 'CUSTOM', label: 'Địa điểm tùy chỉnh' },
];

export const PLACE_CATEGORY_LABELS: Record<SavedPlaceCategory, string> = {
  HOME: 'Nhà riêng',
  SCHOOL: 'Trường học',
  WORK: 'Nơi làm việc',
  FAVORITE: 'Yêu thích',
};

export const POPULAR_PLACE_SUGGESTIONS = [
  '144 Xuân Thủy, Cầu Giấy, Hà Nội',
  'Tòa nhà Keangnam, Phạm Hùng, Nam Từ Liêm, Hà Nội',
  '184 Quán Thánh, Ba Đình, Hà Nội',
  '66 Nguyễn Thái Học, Ba Đình, Hà Nội',
  '13 Lò Đúc, Hai Bà Trưng, Hà Nội',
  'Quận Hà Đông, Hà Nội',
  'Công viên Thống Nhất, Hai Bà Trưng, Hà Nội',
  'Tổ hợp Complex 01, Tây Sơn, Đống Đa, Hà Nội',
];

export function getTransportLabel(mode: TransportMode): string {
  return TRANSPORT_OPTIONS.find((o) => o.value === mode)?.label ?? 'Khác';
}

export function getTransportIcon(mode: TransportMode) {
  switch (mode) {
    case 'MOTORBIKE':
      return Navigation;
    case 'CAR':
      return Car;
    case 'PUBLIC_TRANSIT':
      return Bus;
    case 'BICYCLE':
      return Bike;
    case 'WALKING':
      return Footprints;
    default:
      return Route;
  }
}

export function getDataSourceLabel(source: TravelDataSource): string {
  switch (source) {
    case 'OPENROUTESERVICE':
      return 'OpenRouteService';
    case 'ESTIMATED':
      return 'Ước tính tuyến đường';
    case 'MANUAL':
      return 'Nhập thủ công';
    case 'UNSUPPORTED':
      return 'Chưa hỗ trợ tự động';
  }
}

export function computeTravelPlan(params: {
  enabled: boolean;
  eventStartIso: string;
  originType: OriginType;
  originLabel: string;
  destinationLabel: string;
  distanceKm: number | null;
  transportMode: TransportMode;
  durationMinutes: number | null;
  bufferMinutes: number;
  prepReminderMinutes: number | null;
  dataSource: TravelDataSource;
  manualOverride?: boolean;
}): TravelPlanDto {
  const startMs = new Date(params.eventStartIso).getTime();
  if (!params.enabled || params.durationMinutes === null || Number.isNaN(startMs)) {
    return {
      ...params,
      departureTimeUtc: null,
      arrivalTimeUtc: null,
      prepReminderTimeUtc: null,
    };
  }

  const totalLeadMs = (params.durationMinutes + Math.max(0, params.bufferMinutes)) * 60_000;
  const departureMs = startMs - totalLeadMs;
  const arrivalMs = departureMs + params.durationMinutes * 60_000;
  const prepMs =
    params.prepReminderMinutes !== null && params.prepReminderMinutes > 0
      ? departureMs - params.prepReminderMinutes * 60_000
      : null;

  return {
    ...params,
    departureTimeUtc: new Date(departureMs).toISOString(),
    arrivalTimeUtc: new Date(arrivalMs).toISOString(),
    prepReminderTimeUtc: prepMs ? new Date(prepMs).toISOString() : null,
  };
}

export function buildMapsDirectionsUrl(origin: string, destination: string): string {
  const o = encodeURIComponent(origin || 'Hanoi');
  const d = encodeURIComponent(destination || 'Hanoi');
  return `https://www.google.com/maps/dir/?api=1&origin=${o}&destination=${d}`;
}
