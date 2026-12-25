import FullCalendar, { type CalendarRef, type DatesSetInfo } from '@fullcalendar/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDays,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { vi } from 'date-fns/locale';
import {
  ArrowRight,
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Route,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AiInsightCard, AiSuggestionCard, SyncyMascot } from '@/components/ai';
import { EventTiming, SmartTravelCard } from '@/components/travel/SmartTravelCard';
import {
  buildMapsDirectionsUrl,
  computeTravelPlan,
  EVENT_FORMAT_OPTIONS,
  getTransportIcon,
  getTransportLabel,
  ORIGIN_OPTIONS,
  TRANSPORT_OPTIONS,
} from '@/components/travel/travelUtils';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  ModalCancelButton,
  SearchInput,
  Select,
  Skeleton,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { eventsApi } from '@/services/endpoints/events.api';
import { env } from '@/app/env';
import {
  addDaysToDateString,
  buildUntilDateUtc,
  formatRecurrenceSummary,
  formatShortDateVi,
  getDayCodeFromDateString,
  MAX_EVENT_DURATION_HOURS,
  MAX_EVENT_DURATION_MS,
  previewRecurrenceDates,
  RECURRENCE_MAX_INTERVAL,
  RECURRENCE_MAX_OCCURRENCES,
  RECURRENCE_MAX_SPAN_DAYS,
  RECURRENCE_MIN_OCCURRENCES,
  type RecurrenceEndMode,
  sortWeekdayCodes,
  WEEKDAY_OPTIONS,
} from '@/features/calendar/recurrenceUtils';
import { travelApi } from '@/services/endpoints/travel.api';
import type {
  CalendarEventDto,
  ConflictCheckResponse,
  EventCategory,
  EventStatus,
  RecurrenceDayCode,
  RecurrenceRuleDto,
  RecurrenceScope,
} from '@/types/calendar';
import type { EventFormat, OriginType, TransportMode, TravelDataSource } from '@/types/travel';
import {
  EVENT_CATEGORY_LABELS,
  EVENT_STATUS_LABELS,
  formatDatePartInTimeZone,
  formatDateTime,
  formatEventTimeRange,
  formatTimePartInTimeZone,
  getDefaultFutureEventSlot,
  resolveDisplayTimeZone,
  zonedDateTimeToUtcIso,
} from '@/utils/format';

type ViewMode = 'MONTH' | 'WEEK' | 'DAY';
type SuggestedSlot = ConflictCheckResponse['suggestedSlots'][number];

const VIEW_DURATIONS = {
  MONTH: { months: 1 },
  WEEK: { weeks: 1 },
  DAY: { days: 1 },
};

function eventOverlapsDay(event: CalendarEventDto, day: Date) {
  const start = startOfDay(day);
  return new Date(event.startTimeUtc) < addDays(start, 1) && new Date(event.endTimeUtc) > start;
}

const CATEGORIES: Array<{
  value: EventCategory | 'ALL';
  label: string;
}> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'WORK', label: EVENT_CATEGORY_LABELS.WORK },
  { value: 'STUDY', label: EVENT_CATEGORY_LABELS.STUDY },
  { value: 'GROUP', label: EVENT_CATEGORY_LABELS.GROUP },
  { value: 'PERSONAL', label: EVENT_CATEGORY_LABELS.PERSONAL },
  { value: 'HEALTH', label: EVENT_CATEGORY_LABELS.HEALTH },
];

const MAX_REMINDER_MINUTES = 10_080;

const REMINDER_PRESETS = [
  { value: 'NONE', label: 'Không nhắc nhở' },
  { value: '0', label: 'Đúng giờ bắt đầu' },
  { value: '5', label: 'Trước 5 phút' },
  { value: '10', label: 'Trước 10 phút' },
  { value: '15', label: 'Trước 15 phút' },
  { value: '30', label: 'Trước 30 phút' },
  { value: '60', label: 'Trước 1 giờ' },
  { value: '1440', label: 'Trước 1 ngày' },
  { value: 'CUSTOM', label: 'Thời gian tùy chỉnh' },
];

const BUFFER_PRESETS = [0, 5, 10, 15, 30];

const CATEGORY_ACCENT: Record<EventCategory, string> = {
  WORK: 'border-l-[3px] border-l-[var(--color-primary)] bg-[var(--color-primary-soft)]',
  STUDY: 'border-l-[3px] border-l-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]',
  GROUP: 'border-l-[3px] border-l-[var(--color-info)] bg-[var(--color-info-soft)]',
  PERSONAL: 'border-l-[3px] border-l-[var(--color-success)] bg-[var(--color-success-soft)]',
  HEALTH: 'border-l-[3px] border-l-[var(--color-warning)] bg-[var(--color-warning-soft)]',
  OTHER: 'border-l-[3px] border-l-[var(--color-border-strong)] bg-[var(--color-bg-subtle)]',
};

function reminderToPreset(minutes: number | null | undefined): { preset: string; custom: string } {
  if (minutes === null || minutes === undefined) return { preset: 'NONE', custom: '20' };
  const str = String(minutes);
  if (['0', '5', '10', '15', '30', '60', '1440'].includes(str)) return { preset: str, custom: str };
  return { preset: 'CUSTOM', custom: str };
}

function resolveReminderInput(
  preset: string,
  custom: string,
): { value: number | null; error: string | null } {
  if (preset === 'NONE') return { value: null, error: null };
  if (preset === 'CUSTOM') {
    const trimmed = custom.trim();
    if (!trimmed) {
      return { value: null, error: 'Vui lòng nhập số phút nhắc (0 đến 10080 phút).' };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_REMINDER_MINUTES) {
      return {
        value: null,
        error: `Số phút nhắc phải là số nguyên từ 0 đến ${MAX_REMINDER_MINUTES} phút.`,
      };
    }
    return { value: num, error: null };
  }
  const num = Number(preset);
  if (!Number.isInteger(num) || num < 0 || num > MAX_REMINDER_MINUTES) {
    return { value: null, error: 'Giá trị nhắc nhở không hợp lệ.' };
  }
  return { value: num, error: null };
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatReminderText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Không nhắc';
  if (minutes === 0) return 'Đúng giờ bắt đầu';
  if (minutes === 60) return 'Trước 1 giờ';
  if (minutes === 1440) return 'Trước 1 ngày';
  return `Trước ${minutes} phút`;
}

export function CalendarPage() {
  const preview = env.apiMode === 'mock' && !env.mockPassthrough.includes('calendar');
  const toast = useToast();
  const queryClient = useQueryClient();
  const calendar = useRef<CalendarRef>(null);

  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    window.matchMedia('(width < 640px)').matches ? 'DAY' : 'MONTH',
  );
  const [anchorDate, setAnchorDate] = useState(new Date());
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'ALL'>('ALL');
  const [search, setSearch] = useState('');

  const [selectedEvent, setSelectedEvent] = useState<CalendarEventDto | null>(null);
  const [params, setParams] = useSearchParams();
  const eventId = Number(params.get('eventId'));
  const [eventError, setEventError] = useState('');

  useEffect(() => {
    if (!Number.isSafeInteger(eventId) || eventId <= 0) return;
    const controller = new AbortController();
    void eventsApi.get(eventId, controller.signal).then((event) => {
      if (controller.signal.aborted) return;
      setEventError('');
      calendar.current?.getApi().gotoDate(event.startTimeUtc);
      setSelectedEvent(event);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setSelectedEvent(null);
      setEventError(error.status === 403 || error.status === 404
        ? 'Sự kiện không còn tồn tại hoặc bạn không còn quyền truy cập.'
        : 'Chưa tải được sự kiện. Hãy mở lại thông báo để thử lại.');
    }).finally(() => {
      if (controller.signal.aborted) return;
      const next = new URLSearchParams(params);
      next.delete('eventId');
      setParams(next, { replace: true });
    });
    return () => controller.abort();
  }, [eventId, params, setParams]);
  const [travelLegDetail, setTravelLegDetail] = useState<CalendarEventDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEventDto | null>(null);
  const [aiAssistOpen, setAiAssistOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const editingId = editingEvent?.id ?? null;

  const [title, setTitle] = useState('');
  const [formatType, setFormatType] = useState<EventFormat>('IN_PERSON');
  const [location, setLocation] = useState('');
  const [showPlaceSuggestions, setShowPlaceSuggestions] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EventCategory>('WORK');
  const [eventStatus, setEventStatus] = useState<EventStatus>('SCHEDULED');
  const [eventTimezone, setEventTimezone] = useState<string>(() => resolveDisplayTimeZone());
  const initialDefaultSlot = useMemo(
    () => getDefaultFutureEventSlot(new Date(), resolveDisplayTimeZone()),
    [],
  );
  const [eventDate, setEventDate] = useState(initialDefaultSlot.startDate);
  const [endDate, setEndDate] = useState(initialDefaultSlot.endDate);
  const [endDateTouched, setEndDateTouched] = useState(false);
  const [startTime, setStartTime] = useState(initialDefaultSlot.startTime);
  const [endTime, setEndTime] = useState(initialDefaultSlot.endTime);
  const [suggestedSlot, setSuggestedSlot] = useState<SuggestedSlot | null>(null);

  const [startReminderPreset, setStartReminderPreset] = useState('15');
  const [startReminderCustom, setStartReminderCustom] = useState('20');
  const [depReminderPreset, setDepReminderPreset] = useState('15');
  const [depReminderCustom, setDepReminderCustom] = useState('20');

  const [isRecurring, setIsRecurring] = useState(false);
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY'>('WEEKLY');
  const [intervalValue, setIntervalValue] = useState('1');
  const [daysOfWeek, setDaysOfWeek] = useState<RecurrenceDayCode[]>(() => [
    getDayCodeFromDateString(initialDefaultSlot.startDate),
  ]);
  const [daysOfWeekTouched, setDaysOfWeekTouched] = useState(false);
  const [recurrenceEndMode, setRecurrenceEndMode] = useState<RecurrenceEndMode>('COUNT');
  const [maxOccurrences, setMaxOccurrences] = useState('4');
  const [untilDate, setUntilDate] = useState(() =>
    addDaysToDateString(initialDefaultSlot.startDate, 14),
  );
  const [editScope, setEditScope] = useState<RecurrenceScope>('SINGLE');
  const [deleteScope, setDeleteScope] = useState<RecurrenceScope>('SINGLE');

  const [travelEnabled, setTravelEnabled] = useState(false);
  const [originType, setOriginType] = useState<OriginType>('HOME');
  const [customOrigin, setCustomOrigin] = useState('');
  const [geoWarning, setGeoWarning] = useState('');
  const [transportMode, setTransportMode] = useState<TransportMode>('MOTORBIKE');
  const [bufferMinutes, setBufferMinutes] = useState(10);
  const [customBufferMode, setCustomBufferMode] = useState(false);
  const [manualTravelMode, setManualTravelMode] = useState(false);
  const [manualDuration, setManualDuration] = useState('');
  const [estimatedDistance, setEstimatedDistance] = useState<number | null>(null);
  const [estimatedDuration, setEstimatedDuration] = useState<number | null>(null);
  const [estimatedSource, setEstimatedSource] = useState<TravelDataSource>('UNSUPPORTED');
  const [estimatingTravel, setEstimatingTravel] = useState(false);
  const [travelTimeoutError, setTravelTimeoutError] = useState<string | null>(null);

  const [conflictResult, setConflictResult] = useState<ConflictCheckResponse | null>(null);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [overdueReminderHint, setOverdueReminderHint] = useState<string | null>(null);
  const [regenerateConfirmPending, setRegenerateConfirmPending] = useState<{
    payload: Omit<CalendarEventDto, 'id'>;
    scope: RecurrenceScope;
  } | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);
  const eventRequestInFlight = useRef(false);
  const pendingCreateIdempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const rangeStart = viewMode === 'DAY'
    ? startOfDay(anchorDate)
    : startOfWeek(viewMode === 'MONTH' ? startOfMonth(anchorDate) : anchorDate, { weekStartsOn: 1 });
  const rangeEnd = viewMode === 'MONTH'
    ? addDays(startOfWeek(endOfMonth(anchorDate), { weekStartsOn: 1 }), 7)
    : addDays(rangeStart, viewMode === 'WEEK' ? 7 : 1);
  const range = { from: rangeStart.toISOString(), to: rangeEnd.toISOString() };
  const eventsQuery = useQuery({
    queryKey: ['events', range],
    queryFn: () => eventsApi.list(range),
  });
  const events = eventsQuery.data;

  const { data: savedPlaces = [] } = useQuery({
    queryKey: ['saved-places'],
    queryFn: travelApi.listPlaces,
    enabled: preview,
  });

  const filteredEvents = useMemo(() => {
    return (events ?? []).filter((e) => {
      const matchCat = categoryFilter === 'ALL' || e.category === categoryFilter;
      const matchSearch =
        !search.trim() ||
        e.title.toLowerCase().includes(search.toLowerCase()) ||
        (e.location || '').toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [events, categoryFilter, search]);

  const aiCalendarAnalysis = useMemo(() => {
    const dayEvents = (events ?? [])
      .filter((e) => e.status !== 'CANCELLED' && eventOverlapsDay(e, anchorDate))
      .sort((a, b) => new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime());

    const overlaps: string[] = [];
    const tightTransitions: string[] = [];

    for (let i = 0; i < dayEvents.length - 1; i += 1) {
      const cur = dayEvents[i];
      const next = dayEvents[i + 1];
      const curEnd = new Date(cur.endTimeUtc).getTime();
      const nextStart = new Date(next.startTimeUtc).getTime();
      const gapMins = Math.round((nextStart - curEnd) / 60_000);
      if (gapMins < 0) {
        overlaps.push(`"${cur.title}" và "${next.title}" bị trùng ${Math.abs(gapMins)} phút.`);
      } else if (next.travelPlan?.enabled && gapMins < Number(next.travelPlan.durationMinutes)) {
        tightTransitions.push(
          `Giữa "${cur.title}" và "${next.title}" chỉ trống ${gapMins} phút, chưa đủ ${next.travelPlan.durationMinutes} phút di chuyển.`,
        );
      }
    }

    const departureHints = dayEvents
      .filter((e) => e.travelPlan?.enabled && e.travelPlan.departureTimeUtc)
      .map((e) => ({
        title: e.title,
        departure: format(new Date(e.travelPlan!.departureTimeUtc!), 'HH:mm'),
        source: e.travelPlan!.dataSource,
      }));

    // Tìm khoảng trống tối thiểu 60 phút trong khung 08:00–21:00 của ngày đang chọn (bỏ qua khung giờ đã qua)
    const freeSlots: Array<{ start: string; end: string }> = [];
    const baseStr = format(anchorDate, 'yyyy-MM-dd');
    const dayStartMs = new Date(`${baseStr}T08:00:00`).getTime();
    const dayEndMs = new Date(`${baseStr}T21:00:00`).getTime();
    const minFutureMs = Math.ceil((Date.now() + 20 * 60_000) / (30 * 60_000)) * (30 * 60_000);
    let cursor = Math.max(dayStartMs, minFutureMs);
    for (const ev of dayEvents) {
      const evStart = Math.min(dayEndMs, Math.max(cursor, Date.parse(ev.startTimeUtc)));
      const evEnd = Math.min(dayEndMs, new Date(ev.endTimeUtc).getTime());
      if (evStart - cursor >= 60 * 60_000) {
        freeSlots.push({
          start: format(new Date(cursor), 'HH:mm'),
          end: format(new Date(Math.min(evStart, cursor + 90 * 60_000)), 'HH:mm'),
        });
      }
      cursor = Math.max(cursor, evEnd);
    }
    if (dayEndMs - cursor >= 60 * 60_000) {
      freeSlots.push({
        start: format(new Date(cursor), 'HH:mm'),
        end: format(new Date(Math.min(dayEndMs, cursor + 90 * 60_000)), 'HH:mm'),
      });
    }

    return {
      dayEventsCount: dayEvents.length,
      overlaps,
      tightTransitions,
      departureHints,
      freeSlots: freeSlots.slice(0, 3),
    };
  }, [events, anchorDate]);

  const placeSuggestions = useMemo(() => {
    const all = [
      ...savedPlaces.map((p) => `${p.label} — ${p.address}`),
    ];
    const q = location.trim().toLowerCase();
    return all.filter((s) => !q || s.toLowerCase().includes(q)).slice(0, 6);
  }, [savedPlaces, location]);

  const resolvedOriginLabel = useMemo(() => {
    if (originType === 'HOME') {
      return savedPlaces.find((p) => p.category === 'HOME')?.address || 'Nhà riêng';
    }
    if (originType === 'WORK') {
      return savedPlaces.find((p) => p.category === 'WORK')?.address || 'Nơi làm việc';
    }
    if (originType === 'SCHOOL') {
      return savedPlaces.find((p) => p.category === 'SCHOOL')?.address || 'Trường học';
    }
    if (originType === 'PREVIOUS_EVENT') {
      const targetStart = new Date(`${eventDate}T${startTime}:00`).getTime();
      const prev = [...(events ?? [])]
        .filter(
          (e) =>
            e.id !== editingId &&
            e.format !== 'ONLINE' &&
            e.format !== 'NO_LOCATION' &&
            new Date(e.endTimeUtc).getTime() <= targetStart,
        )
        .sort((a, b) => new Date(b.endTimeUtc).getTime() - new Date(a.endTimeUtc).getTime())[0];
      return prev?.location || 'Chưa có sự kiện trước đó trong ngày';
    }
    if (originType === 'CURRENT_LOCATION') {
      return geoWarning ? 'Chưa có vị trí hiện tại' : 'Vị trí GPS hiện tại';
    }
    return customOrigin.trim() || 'Địa điểm tùy chỉnh';
  }, [originType, savedPlaces, events, eventDate, startTime, editingId, customOrigin, geoWarning]);

  const liveTravelPlan = useMemo(() => {
    const startIso = buildIso(eventDate, startTime, eventTimezone).iso ?? '';
    const prepMinutes = resolveReminderInput(depReminderPreset, depReminderCustom).value;
    const activeDuration =
      manualTravelMode || transportMode === 'OTHER'
        ? Number(manualDuration) > 0
          ? Number(manualDuration)
          : null
        : estimatedDuration;
    const activeSource: TravelDataSource = manualTravelMode
      ? 'MANUAL'
      : transportMode === 'OTHER'
        ? 'UNSUPPORTED'
        : estimatedSource;

    return computeTravelPlan({
      enabled: formatType === 'IN_PERSON' && travelEnabled,
      eventStartIso: startIso,
      originType,
      originLabel: resolvedOriginLabel,
      destinationLabel: location.trim() || 'Chưa nhập địa điểm đến',
      distanceKm: estimatedDistance,
      transportMode,
      durationMinutes: activeDuration,
      bufferMinutes,
      prepReminderMinutes: prepMinutes,
      dataSource: activeSource,
      manualOverride: manualTravelMode,
    });
  }, [
    eventDate,
    startTime,
    eventTimezone,
    depReminderPreset,
    depReminderCustom,
    manualTravelMode,
    transportMode,
    manualDuration,
    estimatedDuration,
    estimatedSource,
    formatType,
    travelEnabled,
    originType,
    resolvedOriginLabel,
    location,
    estimatedDistance,
    bufferMinutes,
  ]);

  async function runTravelEstimate() {
    if (!preview || !travelEnabled || formatType !== 'IN_PERSON' || manualTravelMode) return;
    setEstimatedDistance(null);
    setEstimatedDuration(null);
    setEstimatedSource('UNSUPPORTED');
    if (!location.trim()) {
      setTravelTimeoutError('Nhập địa điểm đến trước khi tính thời gian.');
      return;
    }
    setEstimatingTravel(true);
    setTravelTimeoutError(null);
    try {
      const res = await travelApi.estimate({
        origin: resolvedOriginLabel,
        destination: location.trim(),
        transportMode,
      });
      setEstimatedDistance(res.distanceKm);
      setEstimatedDuration(res.durationMinutes);
      setEstimatedSource(res.dataSource);
    } catch (err: unknown) {
      const msg =
        (err as { message?: string })?.message ||
        'Dịch vụ bản đồ phản hồi quá thời gian. Vui lòng thử lại hoặc nhập thủ công.';
      setTravelTimeoutError(msg);
      setEstimatedDuration(null);
    } finally {
      setEstimatingTravel(false);
    }
  }

  const canEditRecurrenceConfig = !editingEvent?.recurrenceRuleId || editScope === 'SERIES';
  const editingAlreadyStarted = Boolean(
    editingEvent && Date.parse(editingEvent.startTimeUtc) <= Date.now(),
  );

  const recurrencePreview = useMemo(() => {
    if (!isRecurring || !canEditRecurrenceConfig) return null;
    return previewRecurrenceDates({
      startDate: eventDate,
      frequency,
      intervalValue: Number(intervalValue),
      daysOfWeek,
      endMode: recurrenceEndMode,
      maxOccurrences: Number(maxOccurrences),
      untilDate,
      startTime,
      endDate: endDate || eventDate,
      endTime,
      timeZone: eventTimezone,
    });
  }, [
    isRecurring,
    canEditRecurrenceConfig,
    eventDate,
    frequency,
    intervalValue,
    daysOfWeek,
    recurrenceEndMode,
    maxOccurrences,
    untilDate,
    startTime,
    endDate,
    endTime,
    eventTimezone,
  ]);

  const saveMutation = useMutation({
    mutationFn: ({
      payload,
      scope,
      confirmRegenerate,
      idempotencyKey,
    }: {
      payload: Omit<CalendarEventDto, 'id'>;
      scope: RecurrenceScope;
      confirmRegenerate?: boolean;
      idempotencyKey?: string;
    }) =>
      editingId
        ? eventsApi.update(editingId, payload, scope, { confirmRegenerate })
        : eventsApi.create(payload, { idempotencyKey }),
    onSuccess: (saved, variables) => {
      pendingCreateIdempotencyRef.current = null;
      setRegenerateConfirmPending(null);
      queryClient.invalidateQueries({ queryKey: ['events'] });
      if (editingId) {
        toast.success(
          variables.scope === 'SERIES'
            ? 'Đã cập nhật các buổi tương lai của chuỗi sự kiện!'
            : 'Đã cập nhật sự kiện!',
        );
      } else if (saved.seriesCount && saved.seriesCount > 1) {
        toast.success(`Đã tạo chuỗi ${saved.seriesCount} sự kiện lặp thành công!`);
      } else {
        toast.success('Đã tạo sự kiện mới thành công!');
      }
      if (selectedEvent && selectedEvent.id === saved.id) setSelectedEvent(saved);
      if (!eventOverlapsDay(saved, anchorDate)) calendar.current?.getApi().gotoDate(saved.startTimeUtc);
      setModalOpen(false);
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, scope }: { id: number; scope: RecurrenceScope }) => eventsApi.remove(id, scope),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.info(
        result.deletedCount && result.deletedCount > 1
          ? `Đã xóa ${result.deletedCount} sự kiện tương lai trong chuỗi.`
          : 'Đã xóa sự kiện khỏi lịch.',
      );
      setDeleteError('');
      setDeleteTarget(null);
      setDeleteScope('SINGLE');
      setSelectedEvent(null);
    },
  });

  const quickUpdateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Partial<CalendarEventDto> }) =>
      eventsApi.update(id, patch),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      setSelectedEvent(updated);
      toast.success('Đã cập nhật sự kiện.');
    },
  });

  function resetForm() {
    const tz = resolveDisplayTimeZone();
    const slot = getDefaultFutureEventSlot(anchorDate, tz);
    setEditingEvent(null);
    setSuggestedSlot(null);
    setTitle('');
    setFormatType('IN_PERSON');
    setLocation('');
    setDescription('');
    setCategory('WORK');
    setEventStatus('SCHEDULED');
    setEventTimezone(tz);
    setEventDate(slot.startDate);
    setEndDate(slot.endDate);
    setEndDateTouched(false);
    setStartTime(slot.startTime);
    setEndTime(slot.endTime);
    setStartReminderPreset('15');
    setStartReminderCustom('20');
    setDepReminderPreset('15');
    setDepReminderCustom('20');
    setIsRecurring(false);
    setFrequency('WEEKLY');
    setIntervalValue('1');
    setDaysOfWeek([getDayCodeFromDateString(slot.startDate)]);
    setDaysOfWeekTouched(false);
    setRecurrenceEndMode('COUNT');
    setMaxOccurrences('4');
    setUntilDate(addDaysToDateString(slot.startDate, 14));
    setEditScope('SINGLE');
    setTravelEnabled(false);
    setOriginType('HOME');
    setCustomOrigin('');
    setGeoWarning('');
    setTransportMode('MOTORBIKE');
    setBufferMinutes(10);
    setCustomBufferMode(false);
    setManualTravelMode(false);
    setManualDuration('');
    setEstimatedDistance(null);
    setEstimatedDuration(null);
    setEstimatedSource('UNSUPPORTED');
    setTravelTimeoutError(null);
    setConflictResult(null);
    setFormError('');
    setFieldErrors({});
    setOverdueReminderHint(null);
    setRegenerateConfirmPending(null);
    pendingCreateIdempotencyRef.current = null;
  }

  function openCreateModal() {
    resetForm();
    setModalOpen(true);
  }

  function openEditModal(ev: CalendarEventDto) {
    const tz = resolveDisplayTimeZone(ev.timezone);
    setEditingEvent(ev);
    setEditScope('SINGLE');
    setSuggestedSlot(null);
    setTitle(ev.title);
    setFormatType(ev.format || 'IN_PERSON');
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setCategory(ev.category);
    setEventStatus(ev.status);
    setEventTimezone(tz);

    // Hiển thị đúng ngày giờ theo múi giờ gốc của sự kiện (không lệ thuộc múi giờ trình duyệt).
    const formattedStart = formatDatePartInTimeZone(ev.startTimeUtc, tz);
    const formattedEnd = formatDatePartInTimeZone(ev.endTimeUtc, tz);
    setEventDate(formattedStart);
    setEndDate(formattedStart === formattedEnd ? '' : formattedEnd);
    setEndDateTouched(formattedStart !== formattedEnd);
    setStartTime(formatTimePartInTimeZone(ev.startTimeUtc, tz));
    setEndTime(formatTimePartInTimeZone(ev.endTimeUtc, tz));

    const sr = reminderToPreset(ev.reminderMinutes);
    setStartReminderPreset(sr.preset);
    setStartReminderCustom(sr.custom);

    const dr = reminderToPreset(ev.departureReminderMinutes);
    setDepReminderPreset(dr.preset);
    setDepReminderCustom(dr.custom);

    setIsRecurring(Boolean(ev.recurrenceRule));
    if (ev.recurrenceRule) {
      setFrequency(ev.recurrenceRule.frequency);
      setIntervalValue(String(ev.recurrenceRule.intervalValue || 1));
      const storedDays = ev.recurrenceRule.daysOfWeek?.length
        ? sortWeekdayCodes(ev.recurrenceRule.daysOfWeek)
        : [getDayCodeFromDateString(formattedStart)];
      setDaysOfWeek(storedDays);
      setDaysOfWeekTouched(Boolean(ev.recurrenceRule.daysOfWeek?.length));
      if (ev.recurrenceRule.untilDateUtc && !ev.recurrenceRule.maxOccurrences) {
        setRecurrenceEndMode('UNTIL');
        setUntilDate(formatDatePartInTimeZone(ev.recurrenceRule.untilDateUtc, tz));
        setMaxOccurrences('4');
      } else {
        setRecurrenceEndMode('COUNT');
        setMaxOccurrences(String(ev.recurrenceRule.maxOccurrences || 4));
        setUntilDate(
          ev.recurrenceRule.untilDateUtc
            ? formatDatePartInTimeZone(ev.recurrenceRule.untilDateUtc, tz)
            : addDaysToDateString(formattedStart, 14),
        );
      }
    } else {
      setFrequency('WEEKLY');
      setIntervalValue('1');
      setDaysOfWeek([getDayCodeFromDateString(formattedStart)]);
      setDaysOfWeekTouched(false);
      setRecurrenceEndMode('COUNT');
      setMaxOccurrences('4');
      setUntilDate(addDaysToDateString(formattedStart, 14));
    }

    if (ev.travelPlan?.enabled) {
      setTravelEnabled(true);
      setOriginType(ev.travelPlan.originType);
      if (ev.travelPlan.originType === 'CUSTOM') setCustomOrigin(ev.travelPlan.originLabel);
      setTransportMode(ev.travelPlan.transportMode);
      setBufferMinutes(ev.travelPlan.bufferMinutes);
      setCustomBufferMode(!BUFFER_PRESETS.includes(ev.travelPlan.bufferMinutes));
      setManualTravelMode(ev.travelPlan.dataSource === 'MANUAL');
      setManualDuration(String(ev.travelPlan.durationMinutes ?? ''));
      setEstimatedDistance(ev.travelPlan.distanceKm);
      setEstimatedDuration(ev.travelPlan.durationMinutes);
      setEstimatedSource(ev.travelPlan.dataSource);
    } else {
      setTravelEnabled(false);
    }

    setConflictResult(null);
    setFormError('');
    setFieldErrors({});
    setOverdueReminderHint(null);
    setRegenerateConfirmPending(null);
    setSelectedEvent(null);
    setModalOpen(true);
  }

  function handleOriginChange(next: OriginType) {
    setOriginType(next);
    setGeoWarning('');
    if (next === 'CURRENT_LOCATION') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGeoWarning('Trình duyệt không hỗ trợ định vị. Bạn vẫn có thể chọn điểm xuất phát khác.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        () => setGeoWarning(''),
        () =>
          setGeoWarning(
            'Chưa được cấp quyền vị trí (không bắt buộc). Vui lòng chọn Nhà riêng hoặc nhập địa điểm tùy chỉnh.',
          ),
        { timeout: 3000 },
      );
    }
  }

  function buildIso(dateStr: string, timeStr: string, tz: string, original?: string) {
    if (
      original &&
      formatDatePartInTimeZone(original, tz) === dateStr &&
      formatTimePartInTimeZone(original, tz) === timeStr
    ) {
      return { iso: original };
    }
    return zonedDateTimeToUtcIso(dateStr, timeStr, tz);
  }

  function closeConflictDialog() {
    setConflictResult(null);
    setFormError('');
  }

  function applySuggestedSlot(slot: SuggestedSlot) {
    const startDatePart = formatDatePartInTimeZone(slot.startTimeUtc, eventTimezone);
    const endDatePart = formatDatePartInTimeZone(slot.endTimeUtc, eventTimezone);
    setSuggestedSlot(slot);
    setEventDate(startDatePart);
    setEndDate(startDatePart === endDatePart ? '' : endDatePart);
    setStartTime(formatTimePartInTimeZone(slot.startTimeUtc, eventTimezone));
    setEndTime(formatTimePartInTimeZone(slot.endTimeUtc, eventTimezone));
    closeConflictDialog();
  }

  function formatApiErrorMessage(error: unknown, fallback: string): string {
    const err = error as { status?: number; code?: string; message?: string };
    if (err?.message && typeof err.message === 'string') return err.message;
    if (err?.status === 0 || err?.code === 'NETWORK_ERROR') {
      return 'Không thể kết nối tới máy chủ hoặc hết thời gian chờ. Vui lòng thử lại.';
    }
    if (err?.status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
    if (err?.status === 404) return 'Sự kiện không còn tồn tại hoặc đã bị xóa.';
    if (err?.status === 409) return 'Dữ liệu sự kiện vừa bị thay đổi. Vui lòng tải lại và thử lại.';
    if (err?.status && err.status >= 500) return 'Hệ thống đang gặp lỗi tạm thời. Vui lòng thử lại sau.';
    return fallback;
  }

  async function submitEvent(ignoreConflict = false, confirmRegenerate = false) {
    if (eventRequestInFlight.current || (!ignoreConflict && !confirmRegenerate && conflictResult)) return;

    const nextFieldErrors: Record<string, string> = {};
    const focusOrder: Array<[string, string]> = [];
    const addError = (field: string, elementId: string, msg: string) => {
      if (!nextFieldErrors[field]) {
        nextFieldErrors[field] = msg;
        focusOrder.push([field, elementId]);
      }
    };

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      addError('title', 'event-title', 'Vui lòng nhập tiêu đề sự kiện tối thiểu 2 ký tự.');
    } else if (trimmedTitle.length > 200) {
      addError('title', 'event-title', 'Tiêu đề sự kiện tối đa 200 ký tự.');
    }

    const trimmedLocation = location.trim();
    if (formatType !== 'NO_LOCATION' && trimmedLocation.length > 255) {
      addError('location', 'event-location', 'Địa điểm tối đa 255 ký tự.');
    }

    const trimmedDesc = description.trim();
    if (new TextEncoder().encode(trimmedDesc).length > 65_535) {
      addError('description', 'event-description', 'Ghi chú sự kiện quá dài (tối đa 65.535 byte).');
    }

    if (!eventDate) addError('startDate', 'event-start-date', 'Vui lòng chọn ngày bắt đầu.');
    if (!startTime) addError('startTime', 'event-start-time', 'Vui lòng chọn giờ bắt đầu.');
    if (!endTime) addError('endTime', 'event-end-time', 'Vui lòng chọn giờ kết thúc.');

    const resolvedTimezone = resolveDisplayTimeZone(eventTimezone);
    const startRes =
      eventDate && startTime
        ? buildIso(eventDate, startTime, resolvedTimezone, suggestedSlot?.startTimeUtc ?? editingEvent?.startTimeUtc)
        : { iso: null };
    const endRes =
      (endDate || eventDate) && endTime
        ? buildIso(endDate || eventDate, endTime, resolvedTimezone, suggestedSlot?.endTimeUtc ?? editingEvent?.endTimeUtc)
        : { iso: null };

    if (eventDate && startTime && !startRes.iso) {
      addError(
        'startTime',
        'event-start-time',
        startRes.reason === 'NON_EXISTENT_DST'
          ? `Giờ bắt đầu không tồn tại trong múi giờ ${resolvedTimezone} do đổi giờ DST.`
          : 'Ngày hoặc giờ bắt đầu không hợp lệ.',
      );
    }
    if ((endDate || eventDate) && endTime && !endRes.iso) {
      addError(
        'endTime',
        'event-end-time',
        endRes.reason === 'NON_EXISTENT_DST'
          ? `Giờ kết thúc không tồn tại trong múi giờ ${resolvedTimezone} do đổi giờ DST.`
          : 'Ngày hoặc giờ kết thúc không hợp lệ.',
      );
    }

    const startIso = startRes.iso;
    const endIso = endRes.iso;
    const nowMs = Date.now();
    const editingStartedNow = Boolean(editingEvent && Date.parse(editingEvent.startTimeUtc) <= nowMs);
    const timeChangedOnEdit = Boolean(
      editingEvent &&
        startIso &&
        endIso &&
        (startIso !== editingEvent.startTimeUtc || endIso !== editingEvent.endTimeUtc),
    );

    if (startIso && endIso) {
      const startMs = Date.parse(startIso);
      const endMs = Date.parse(endIso);
      if (endMs <= startMs) {
        addError('endTime', 'event-end-time', 'Thời gian kết thúc phải sau thời gian bắt đầu.');
      } else if (endMs - startMs > MAX_EVENT_DURATION_MS) {
        addError(
          'endTime',
          'event-end-time',
          `Thời lượng một sự kiện không được vượt quá 30 ngày (${MAX_EVENT_DURATION_HOURS} giờ).`,
        );
      }
      if (!editingEvent && startMs <= nowMs) {
        addError(
          'startTime',
          'event-start-time',
          'Không thể tạo sự kiện với thời gian bắt đầu ở quá khứ hoặc hiện tại.',
        );
      } else if (editingStartedNow && timeChangedOnEdit) {
        addError(
          'startTime',
          'event-start-time',
          'Sự kiện đã bắt đầu nên không thể thay đổi thời gian; bạn vẫn có thể cập nhật ghi chú hoặc trạng thái.',
        );
      } else if (editingEvent && !editingStartedNow && timeChangedOnEdit && startMs <= nowMs) {
        addError(
          'startTime',
          'event-start-time',
          'Không thể dời sự kiện tương lai về thời điểm quá khứ hoặc hiện tại.',
        );
      }
    }

    const reminderParsed = resolveReminderInput(startReminderPreset, startReminderCustom);
    const reminderChangedOnEdit = !editingEvent
      || reminderParsed.value !== (editingEvent.reminderMinutes ?? null);
    setOverdueReminderHint(null);
    if (reminderParsed.error) {
      addError('reminder', 'event-reminder-custom', reminderParsed.error);
    } else if (
      reminderParsed.value !== null &&
      startIso &&
      !editingStartedNow &&
      (editingEvent ? eventStatus : 'SCHEDULED') === 'SCHEDULED' &&
      (!editingEvent || timeChangedOnEdit || reminderChangedOnEdit)
    ) {
      const startMs = Date.parse(startIso);
      const remindAtMs = startMs - reminderParsed.value * 60_000;
      if (startMs > nowMs && remindAtMs <= nowMs) {
        const msg = `Thời điểm nhắc nhở (trước ${reminderParsed.value} phút) đã trôi qua. Hãy chọn nhắc đúng giờ, giảm số phút hoặc chọn Không nhắc nhở.`;
        addError('reminder', 'event-reminder-select', msg);
        setOverdueReminderHint(msg);
      }
    }

    if (formatType === 'IN_PERSON' && travelEnabled && liveTravelPlan.durationMinutes === null) {
      addError('travel', 'event-location', 'Vui lòng nhập thời gian di chuyển thủ công hoặc tắt tính năng di chuyển.');
    }

    const effectiveScope: RecurrenceScope =
      editingEvent?.recurrenceRuleId ? editScope : 'SINGLE';
    const shouldIncludeRule = !editingEvent?.recurrenceRuleId || effectiveScope === 'SERIES';
    let recurrenceRulePayload: RecurrenceRuleDto | null | undefined;

    if (shouldIncludeRule) {
      if (isRecurring) {
        const parsedInterval = Number(intervalValue.trim());
        const parsedCount = Number(maxOccurrences.trim());
        if (!intervalValue.trim() || !Number.isInteger(parsedInterval) || parsedInterval < 1 || parsedInterval > RECURRENCE_MAX_INTERVAL) {
          addError('recurrenceInterval', 'event-recurrence-interval', `Khoảng cách lặp phải là số nguyên từ 1 đến ${RECURRENCE_MAX_INTERVAL}.`);
        }
        if (recurrenceEndMode === 'COUNT' && (!maxOccurrences.trim() || !Number.isInteger(parsedCount) || parsedCount < RECURRENCE_MIN_OCCURRENCES || parsedCount > RECURRENCE_MAX_OCCURRENCES)) {
          addError('recurrenceCount', 'event-recurrence-count', `Số lần lặp phải là số nguyên từ ${RECURRENCE_MIN_OCCURRENCES} đến ${RECURRENCE_MAX_OCCURRENCES} lần.`);
        }
        const previewCheck = previewRecurrenceDates({
          startDate: eventDate,
          frequency,
          intervalValue: parsedInterval,
          daysOfWeek,
          endMode: recurrenceEndMode,
          maxOccurrences: parsedCount,
          untilDate,
          startTime,
          endDate: endDate || eventDate,
          endTime,
          timeZone: resolvedTimezone,
        });
        if (previewCheck.error) {
          addError(
            recurrenceEndMode === 'UNTIL' ? 'recurrenceUntil' : 'recurrenceCount',
            recurrenceEndMode === 'UNTIL' ? 'event-recurrence-until' : 'event-recurrence-count',
            previewCheck.error,
          );
        } else {
          recurrenceRulePayload = {
            frequency,
            intervalValue: parsedInterval,
            daysOfWeek: frequency === 'WEEKLY' ? sortWeekdayCodes(daysOfWeek) : undefined,
            maxOccurrences: recurrenceEndMode === 'COUNT' ? parsedCount : null,
            untilDateUtc: recurrenceEndMode === 'UNTIL' ? buildUntilDateUtc(untilDate, resolvedTimezone) : null,
          };
        }
      } else if (editingEvent?.recurrenceRuleId && effectiveScope === 'SERIES') {
        recurrenceRulePayload = null;
      }
    }

    if (Object.keys(nextFieldErrors).length > 0 || !startIso || !endIso) {
      setFieldErrors(nextFieldErrors);
      const firstError = focusOrder[0];
      setFormError(firstError ? nextFieldErrors[firstError[0]] : 'Vui lòng kiểm tra lại các trường chưa hợp lệ.');
      if (firstError) {
        document.getElementById(firstError[1])?.focus();
      }
      return;
    }

    setFieldErrors({});
    setFormError('');
    eventRequestInFlight.current = true;
    setSavingEvent(true);

    const depRemParsed =
      formatType === 'IN_PERSON' && travelEnabled
        ? resolveReminderInput(depReminderPreset, depReminderCustom).value
        : null;

    const eventPayload: Omit<CalendarEventDto, 'id'> = {
      title: trimmedTitle,
      description: trimmedDesc,
      format: formatType,
      location:
        formatType === 'NO_LOCATION'
          ? ''
          : formatType === 'ONLINE'
            ? trimmedLocation || 'Online Meet'
            : trimmedLocation,
      category,
      startTimeUtc: startIso,
      endTimeUtc: endIso,
      timezone: resolvedTimezone,
      allDay: editingEvent?.allDay ?? false,
      status: editingEvent ? eventStatus : 'SCHEDULED',
      reminderMinutes: reminderParsed.value,
      departureReminderMinutes: depRemParsed,
      travelPlan: formatType === 'IN_PERSON' && travelEnabled ? liveTravelPlan : undefined,
      ...(recurrenceRulePayload !== undefined ? { recurrenceRule: recurrenceRulePayload } : {}),
    };

    try {
      if (!ignoreConflict && !confirmRegenerate && (!editingStartedNow || timeChangedOnEdit)) {
        const check = await eventsApi.checkConflicts(startIso, endIso, {
          location: formatType === 'IN_PERSON' ? trimmedLocation : undefined,
          travelDurationMinutes:
            formatType === 'IN_PERSON' && travelEnabled ? (liveTravelPlan.durationMinutes ?? 0) : 0,
          bufferMinutes: formatType === 'IN_PERSON' && travelEnabled ? bufferMinutes : 0,
          excludeEventId: effectiveScope === 'SINGLE' ? (editingId ?? undefined) : undefined,
          excludeRecurrenceRuleId:
            effectiveScope === 'SERIES' ? (editingEvent?.recurrenceRuleId ?? undefined) : undefined,
          timezone: resolvedTimezone,
          recurrenceRule: recurrenceRulePayload ?? undefined,
        });
        if (check.hasConflict) {
          setConflictResult(check);
          return;
        }
      }

      let idempotencyKey: string | undefined;
      if (!editingId) {
        const signature = JSON.stringify(eventPayload);
        if (pendingCreateIdempotencyRef.current?.signature === signature) {
          idempotencyKey = pendingCreateIdempotencyRef.current.key;
        } else {
          idempotencyKey = generateIdempotencyKey();
          pendingCreateIdempotencyRef.current = { signature, key: idempotencyKey };
        }
      }

      await saveMutation.mutateAsync({
        scope: effectiveScope,
        confirmRegenerate,
        idempotencyKey,
        payload: eventPayload,
      });
    } catch (error) {
      const apiErr = error as { code?: string };
      if (apiErr?.code === 'RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED' && !confirmRegenerate) {
        setConflictResult(null);
        setRegenerateConfirmPending({ payload: eventPayload, scope: effectiveScope });
        return;
      }
      setFormError(formatApiErrorMessage(error, 'Không thể lưu sự kiện. Vui lòng thử lại.'));
    } finally {
      eventRequestInFlight.current = false;
      setSavingEvent(false);
    }
  }

  async function confirmRegenerateUpdate() {
    if (!regenerateConfirmPending || eventRequestInFlight.current) return;
    const pending = regenerateConfirmPending;
    eventRequestInFlight.current = true;
    setSavingEvent(true);
    setFormError('');
    try {
      await saveMutation.mutateAsync({
        scope: pending.scope,
        confirmRegenerate: true,
        payload: pending.payload,
      });
    } catch (error) {
      setRegenerateConfirmPending(null);
      setFormError(formatApiErrorMessage(error, 'Không thể cập nhật chuỗi sự kiện. Vui lòng thử lại.'));
    } finally {
      eventRequestInFlight.current = false;
      setSavingEvent(false);
    }
  }

  function movePeriod(dir: -1 | 1) {
    const api = calendar.current?.getApi();
    if (dir === -1) api?.prev();
    else api?.next();
  }

  function syncCalendarDate({ view }: DatesSetInfo) {
    const date = view.calendar.getDate();
    setAnchorDate((previous) => isSameDay(previous, date) ? previous : date);
  }

  const calendarDays = useMemo(() => {
    if (viewMode === 'DAY') return [anchorDate];
    if (viewMode === 'WEEK') {
      const start = startOfWeek(anchorDate, { weekStartsOn: 1 });
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const start = startOfWeek(startOfMonth(anchorDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(anchorDate), { weekStartsOn: 1 });
    const days: Date[] = [];
    let cur = start;
    while (cur <= end) {
      days.push(cur);
      cur = addDays(cur, 1);
    }
    return days;
  }, [anchorDate, viewMode]);

  const renderCalendarView = () => (
    <>
    {eventsQuery.isError ? (
      <Alert tone="danger">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Không thể tải lịch cá nhân.</span>
          <Button size="sm" variant="secondary" loading={eventsQuery.isFetching}
            onClick={() => void eventsQuery.refetch()}>
            Thử lại
          </Button>
        </div>
      </Alert>
    ) : eventsQuery.isPending ? (
      <div role="status" aria-label="Đang tải lịch cá nhân" className="space-y-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    ) : viewMode !== 'DAY' ? (
      <div className="overflow-x-auto" role="region" tabIndex={0} aria-label="Lịch có thể cuộn ngang">
        <div className="min-w-[680px]">
          <div className="grid grid-cols-7 border-b border-[var(--color-border)] pb-2 text-center text-xs font-semibold text-[var(--color-text-secondary)]">
            {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[var(--color-border)] border-b border-l border-r border-[var(--color-border)]">
            {calendarDays.map((day) => {
              const dayEvents = filteredEvents
                .filter((e) => eventOverlapsDay(e, day))
                .sort(
                  (a, b) =>
                    new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime(),
                );
              const isToday = isSameDay(day, new Date());
              const inMonth = viewMode === 'WEEK' || isSameMonth(day, anchorDate);
              return (
                <div
                  key={day.toISOString()}
                  className={`min-h-[112px] p-1.5 ${
                    inMonth
                      ? 'bg-[var(--color-bg-surface)]'
                      : 'bg-[var(--color-bg-elevated)]/40 opacity-60'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${
                        isToday
                          ? 'bg-[var(--color-brand-action)] text-white'
                          : 'text-[var(--color-text-secondary)]'
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dayEvents.map((ev) => {
                      const tp = ev.travelPlan;
                      const TIcon = tp ? getTransportIcon(tp.transportMode) : null;
                      return (
                        <div key={ev.id} className="space-y-0.5">
                          {viewMode === 'WEEK' && tp?.enabled && tp.departureTimeUtc && (
                            <button
                              type="button"
                              onClick={() => setTravelLegDetail(ev)}
                              className="flex w-full items-center gap-1 truncate rounded border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-1.5 py-0.5 text-left text-[10px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)]"
                            >
                              {TIcon && <TIcon className="h-3 w-3 shrink-0" />}
                              <span className="truncate tabular-nums">
                                {format(new Date(tp.departureTimeUtc), 'HH:mm')} Di chuyển
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className={`flex w-full items-center gap-1 truncate rounded px-1.5 py-1 text-left text-[11px] font-medium transition hover:opacity-85 ${CATEGORY_ACCENT[ev.category]}`}
                          >
                            {viewMode === 'MONTH' && tp?.enabled && TIcon && (
                              <TIcon className="h-3 w-3 shrink-0" />
                            )}
                            {ev.groupId && <Users className="h-3 w-3 shrink-0 opacity-80" />}
                            {(ev.recurrenceRuleId || ev.recurrenceRule) && (
                              <Repeat className="h-3 w-3 shrink-0 opacity-75" aria-label="Sự kiện lặp" />
                            )}
                            <span className="truncate tabular-nums">
                              {format(new Date(ev.startTimeUtc), 'HH:mm')} {ev.title}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    ) : (
      <div className="space-y-3">
        {isSameDay(anchorDate, new Date()) && (
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-primary)]">
            <span className="h-2 w-2 rounded-full bg-[var(--color-primary)]" />
            <span className="tabular-nums">Hiện tại · {format(new Date(), 'HH:mm')}</span>
            <span className="h-px flex-1 bg-[var(--color-primary)]/30" />
          </div>
        )}
        {filteredEvents
          .filter((e) => eventOverlapsDay(e, anchorDate))
          .sort((a, b) => new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime())
          .map((ev, idx) => {
            const tp = ev.travelPlan;
            const TIcon = tp ? getTransportIcon(tp.transportMode) : null;
            return (
              <div key={ev.id} className="space-y-1.5">
                {tp?.enabled && tp.departureTimeUtc && (
                  <div className="space-y-2">
                    <EventTiming
                      prepTime={tp.prepReminderTimeUtc}
                      departureTime={tp.departureTimeUtc}
                      startTime={ev.startTimeUtc}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTravelLegDetail(ev)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-bg-elevated)] tabular-nums"
                      >
                        {TIcon && <TIcon className="h-3.5 w-3.5" />}
                        <span>
                          {format(new Date(tp.departureTimeUtc), 'HH:mm')} –{' '}
                          {tp.arrivalTimeUtc
                            ? format(new Date(tp.arrivalTimeUtc), 'HH:mm')
                            : ''}
                          : Di chuyển ({tp.durationMinutes}p ·{' '}
                          {getTransportLabel(tp.transportMode)})
                        </span>
                      </button>
                      {tp.bufferMinutes > 0 && tp.arrivalTimeUtc && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-bg-elevated)] px-2 py-1 text-[11px] text-[var(--color-text-secondary)] tabular-nums">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {format(new Date(tp.arrivalTimeUtc), 'HH:mm')} –{' '}
                          {format(new Date(ev.startTimeUtc), 'HH:mm')}: Dự phòng (
                          {tp.bufferMinutes}p)
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div
                  onClick={() => setSelectedEvent(ev)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEvent(ev);
                    }
                  }}
                  className="flex cursor-pointer flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3 transition hover:border-[var(--color-border-strong)] sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="wrap-anywhere text-sm font-semibold">{ev.title}</span>
                      {idx === 0 && ev.status === 'SCHEDULED' && (
                        <Badge tone="primary" dot>
                          Sự kiện tiếp theo
                        </Badge>
                      )}
                      {ev.groupId && ev.category !== 'GROUP' && (
                        <Badge tone="neutral">Nhóm</Badge>
                      )}
                      <Badge tone="neutral">{EVENT_CATEGORY_LABELS[ev.category]}</Badge>
                      {ev.recurrenceRule && (
                        <Badge tone="neutral">
                          <Repeat className="mr-1 h-3 w-3" />
                          {ev.recurrenceRule.frequency === 'WEEKLY' ? 'Lặp tuần' : 'Lặp ngày'}
                        </Badge>
                      )}
                      {ev.status !== 'SCHEDULED' && (
                        <Badge tone={ev.status === 'COMPLETED' ? 'success' : 'neutral'}>
                          {EVENT_STATUS_LABELS[ev.status]}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--color-text-secondary)]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {formatEventTimeRange(ev.startTimeUtc, ev.endTimeUtc)}
                      </span>
                      {ev.location && (
                        <span className="inline-flex items-center gap-1">
                          {ev.format === 'ONLINE' ? (
                            <Globe className="h-3.5 w-3.5 text-[var(--color-info)]" />
                          ) : (
                            <MapPin className="h-3.5 w-3.5" />
                          )}
                          {ev.location}
                        </span>
                      )}
                      {ev.reminderMinutes !== null && ev.reminderMinutes !== undefined && (
                        <span className="inline-flex items-center gap-1">
                          <Bell className="h-3.5 w-3.5" />
                          Nhắc {formatReminderText(ev.reminderMinutes)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        {filteredEvents.filter((e) => eventOverlapsDay(e, anchorDate)).length ===
          0 && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--color-border-strong)] py-10 text-center">
            <CalendarIcon className="h-8 w-8 text-[var(--color-text-muted)]" />
            <p className="mt-2 text-sm font-medium text-[var(--color-text-primary)]">
              Không có sự kiện nào trong ngày này
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
              Bạn đang hoàn toàn rảnh. Hãy thêm sự kiện mới hoặc tạo kế hoạch AI.
            </p>
            <Button size="sm" className="mt-3" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              Tạo sự kiện
            </Button>
          </div>
        )}
      </div>
    )}
    </>
  );

  return (
    <div className="space-y-5">
      {eventError && <Alert tone="warning">{eventError}</Alert>}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="gs-page-title">Lịch cá nhân</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Xem lịch theo tháng, tuần, ngày và đặt lời nhắc trong ứng dụng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
            {eventsQuery.isSuccess && <Badge tone="neutral">{eventsQuery.data.length} sự kiện</Badge>}
          <Link to={ROUTES.CALENDAR_SHARE}>
            <Button variant="secondary" size="sm">
              Chia sẻ lịch
            </Button>
          </Link>
          <Button disabled={!eventsQuery.isSuccess} variant="secondary" size="sm" onClick={() => setAiAssistOpen(true)}>
            <Sparkles className="h-4 w-4" />
            Tìm giờ trống
          </Button>
          <Button size="sm" onClick={openCreateModal} className="order-first lg:order-none">
            <Plus className="h-4 w-4" />
            Tạo sự kiện
          </Button>
        </div>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => calendar.current?.getApi().today()}>
              Hôm nay
            </Button>
            <div className="inline-flex rounded-lg border border-[var(--color-border)]">
              <button
                type="button"
                aria-label="Khoảng thời gian trước"
                onClick={() => movePeriod(-1)}
                className="p-1.5 hover:bg-[var(--color-bg-elevated)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Khoảng thời gian sau"
                onClick={() => movePeriod(1)}
                className="border-l border-[var(--color-border)] p-1.5 hover:bg-[var(--color-bg-elevated)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <h2 className="ml-1 text-base font-semibold capitalize">
              {format(anchorDate, viewMode === 'DAY' ? 'EEEE, dd/MM/yyyy' : 'MMMM yyyy', {
                locale: vi,
              })}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm sự kiện..."
              className="w-44 sm:w-52"
            />
            <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-0.5 text-xs font-medium">
              {(
                [
                  { id: 'MONTH', label: 'Tháng' },
                  { id: 'WEEK', label: 'Tuần' },
                  { id: 'DAY', label: 'Ngày' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    calendar.current?.getApi().changeView(v.id);
                    setViewMode(v.id);
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    viewMode === v.id
                      ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setCategoryFilter(c.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                categoryFilter === c.value
                  ? 'bg-[var(--color-brand-action)] text-white'
                  : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <FullCalendar
          ref={calendar}
          headerToolbar={false}
          initialView={viewMode}
          firstDay={1}
          datesSet={syncCalendarDate}
          views={{
            MONTH: { duration: VIEW_DURATIONS.MONTH, content: renderCalendarView },
            WEEK: { duration: VIEW_DURATIONS.WEEK, content: renderCalendarView },
            DAY: { duration: VIEW_DURATIONS.DAY, content: renderCalendarView },
          }}
        />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        preventClose={savingEvent}
        formValues={[
          title, formatType, location, description, category, eventDate, endDate, startTime, endTime,
          startReminderPreset, startReminderPreset === 'CUSTOM' ? startReminderCustom : '',
          editScope, isRecurring, isRecurring ? frequency : '', isRecurring ? intervalValue : '',
          isRecurring && frequency === 'WEEKLY' ? daysOfWeek.join(',') : '',
          isRecurring ? recurrenceEndMode : '',
          isRecurring && recurrenceEndMode === 'COUNT' ? maxOccurrences : '',
          isRecurring && recurrenceEndMode === 'UNTIL' ? untilDate : '',
          travelEnabled, travelEnabled ? originType : '', travelEnabled && originType === 'CUSTOM' ? customOrigin : '',
          travelEnabled ? transportMode : '', travelEnabled ? bufferMinutes : 0,
          travelEnabled && manualTravelMode, travelEnabled && manualTravelMode ? manualDuration : '',
          travelEnabled ? depReminderPreset : '', travelEnabled && depReminderPreset === 'CUSTOM' ? depReminderCustom : '',
        ]}
        title={editingId ? 'Chỉnh sửa sự kiện & thời gian di chuyển' : 'Tạo sự kiện mới'}
        size="lg"
        footer={
          <>
            <ModalCancelButton />
            <Button
              type="submit"
              form="event-smart-form"
              loading={savingEvent}
            >
              {editingId ? 'Cập nhật sự kiện' : 'Lưu sự kiện'}
            </Button>
          </>
        }
      >
        <form
          id="event-smart-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submitEvent();
          }}
          className="space-y-4"
        >
          {!conflictResult && formError && <Alert tone="danger">{formError}</Alert>}

          <FormField label="Tiêu đề sự kiện" htmlFor="event-title" required error={fieldErrors.title}>
            <Input
              id="event-title"
              maxLength={200}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                clearFieldError('title');
              }}
              placeholder="Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông"
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Hình thức sự kiện">
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-1">
                {EVENT_FORMAT_OPTIONS.filter((opt) => preview || opt.value !== 'ONLINE').map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setFormatType(opt.value);
                      if (opt.value !== 'IN_PERSON') setTravelEnabled(false);
                    }}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition ${
                      formatType === opt.value
                        ? 'bg-[var(--color-bg-surface)] text-[var(--color-primary)] shadow-xs'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </FormField>

            <FormField label="Danh mục">
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                options={CATEGORIES.filter((c) => c.value !== 'ALL').map((c) => ({
                  value: c.value,
                  label: c.label,
                }))}
              />
            </FormField>
          </div>

          {editingEvent && (!editingEvent.recurrenceRuleId || editScope === 'SINGLE') && (
            <FormField label="Trạng thái sự kiện" htmlFor="event-status">
              <Select
                id="event-status"
                value={eventStatus}
                onChange={(e) => setEventStatus(e.target.value as EventStatus)}
                options={[
                  { value: 'SCHEDULED', label: EVENT_STATUS_LABELS.SCHEDULED },
                  { value: 'COMPLETED', label: EVENT_STATUS_LABELS.COMPLETED },
                  { value: 'CANCELLED', label: EVENT_STATUS_LABELS.CANCELLED },
                ]}
              />
            </FormField>
          )}

          {editingAlreadyStarted && (
            <Alert tone="info">
              Sự kiện này đã bắt đầu nên không thể đổi ngày giờ; bạn vẫn có thể cập nhật tiêu đề, ghi chú hoặc trạng thái.
            </Alert>
          )}

          {eventTimezone !== resolveDisplayTimeZone() && (
            <p className="text-xs text-[var(--color-text-secondary)]">
              Múi giờ sự kiện đang dùng: <strong>{eventTimezone}</strong> (ngày giờ bên dưới tính theo múi giờ này).
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Ngày bắt đầu" htmlFor="event-start-date" required error={fieldErrors.startDate}>
              <Input
                id="event-start-date"
                type="date"
                disabled={editingAlreadyStarted}
                value={eventDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setEventDate(nextDate);
                  clearFieldError('startDate');
                  clearFieldError('startTime');
                  clearFieldError('endDate');
                  clearFieldError('endTime');
                  clearFieldError('reminder');
                  setOverdueReminderHint(null);
                  if (nextDate && endDate) {
                    if (!endDateTouched || endDate < nextDate) {
                      setEndDate(
                        startTime && endTime && endTime <= startTime
                          ? addDaysToDateString(nextDate, 1)
                          : '',
                      );
                    }
                  }
                  if (!daysOfWeekTouched && nextDate) {
                    setDaysOfWeek([getDayCodeFromDateString(nextDate)]);
                  }
                  if (untilDate && nextDate && untilDate < nextDate) {
                    setUntilDate(addDaysToDateString(nextDate, 14));
                  }
                }}
              />
            </FormField>
            <FormField label="Giờ bắt đầu" htmlFor="event-start-time" required error={fieldErrors.startTime}>
              <Input
                id="event-start-time"
                type="time"
                disabled={editingAlreadyStarted}
                value={startTime}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  setStartTime(nextStart);
                  if (!endDateTouched && endDate && nextStart && endTime && endTime > nextStart) {
                    setEndDate('');
                  }
                  clearFieldError('startTime');
                  clearFieldError('endTime');
                  clearFieldError('reminder');
                  setOverdueReminderHint(null);
                }}
              />
            </FormField>
            <FormField label="Ngày kết thúc" htmlFor="event-end-date" error={fieldErrors.endDate}>
              <Input
                id="event-end-date"
                type="date"
                disabled={editingAlreadyStarted}
                min={eventDate}
                value={endDate || eventDate}
                onChange={(e) => {
                  setEndDateTouched(true);
                  setEndDate(e.target.value === eventDate ? '' : e.target.value);
                  clearFieldError('endDate');
                  clearFieldError('endTime');
                }}
              />
            </FormField>
            <FormField label="Giờ kết thúc" htmlFor="event-end-time" required error={fieldErrors.endTime}>
              <Input
                id="event-end-time"
                type="time"
                disabled={editingAlreadyStarted}
                value={endTime}
                onChange={(e) => {
                  const nextEnd = e.target.value;
                  setEndTime(nextEnd);
                  if (!endDateTouched && endDate && startTime && nextEnd && nextEnd > startTime) {
                    setEndDate('');
                  }
                  clearFieldError('endTime');
                }}
              />
            </FormField>
          </div>

          {formatType !== 'NO_LOCATION' && (
            <div className="relative">
              <FormField
                label={formatType === 'ONLINE' ? 'Liên kết / Nền tảng trực tuyến' : 'Địa điểm diễn ra sự kiện'}
                htmlFor="event-location"
                error={fieldErrors.location}
              >
                <Input
                  id="event-location"
                  maxLength={255}
                  value={location}
                  onFocus={() => formatType === 'IN_PERSON' && setShowPlaceSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowPlaceSuggestions(false), 150)}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    clearFieldError('location');
                  }}
                  placeholder={
                    formatType === 'ONLINE'
                      ? 'Google Meet / Zoom...'
                      : 'Nhập hoặc chọn địa điểm gợi ý (VD: Cầu Giấy, Hà Đông...)'
                  }
                />
              </FormField>
              {formatType === 'IN_PERSON' && showPlaceSuggestions && placeSuggestions.length > 0 && (
                <div className="absolute z-30 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-1 shadow-[var(--shadow-md)]">
                  {placeSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onMouseDown={() => {
                        setLocation(s.includes(' — ') ? s.split(' — ')[1] : s);
                        setShowPlaceSuggestions(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--color-bg-elevated)]"
                    >
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                      <span className="truncate">{s}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {preview && formatType === 'IN_PERSON' && (
            <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Switch
                  checked={travelEnabled}
                  onChange={setTravelEnabled}
                  label="Tính thời gian di chuyển"
                />
                {travelEnabled && !manualTravelMode && (
                  <Button type="button" variant="secondary" size="sm" loading={estimatingTravel} onClick={runTravelEstimate}>
                    Ước tính minh họa
                  </Button>
                )}
              </div>

              {travelEnabled && (
                <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Địa điểm xuất phát">
                      <Select
                        value={originType}
                        onChange={(e) => handleOriginChange(e.target.value as OriginType)}
                        options={ORIGIN_OPTIONS}
                      />
                    </FormField>

                    <FormField label="Phương tiện di chuyển">
                      <Select
                        value={transportMode}
                        onChange={(e) => {
                          const mode = e.target.value as TransportMode;
                          setTransportMode(mode);
                          if (mode === 'OTHER') setManualTravelMode(true);
                        }}
                        options={TRANSPORT_OPTIONS}
                      />
                    </FormField>
                  </div>

                  {originType === 'CUSTOM' && (
                    <FormField label="Nhập địa điểm xuất phát tùy chỉnh">
                      <Input
                        value={customOrigin}
                        onChange={(e) => setCustomOrigin(e.target.value)}
                        placeholder="Ví dụ: Bến xe Mỹ Đình, Nam Từ Liêm..."
                      />
                    </FormField>
                  )}

                  {geoWarning && <Alert tone="warning">{geoWarning}</Alert>}

                  <div className="space-y-1.5">
                    <div className="text-xs font-medium">Thời gian dự phòng</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {BUFFER_PRESETS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setBufferMinutes(m);
                            setCustomBufferMode(false);
                          }}
                          className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                            !customBufferMode && bufferMinutes === m
                              ? 'bg-[var(--color-brand-action)] text-white'
                              : 'bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)]'
                          }`}
                        >
                          {m} phút
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setCustomBufferMode(true)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                          customBufferMode
                            ? 'bg-[var(--color-brand-action)] text-white'
                            : 'bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)]'
                        }`}
                      >
                        Tùy chỉnh
                      </button>
                      {customBufferMode && (
                        <Input
                          type="number"
                          min={0}
                          max={120}
                          value={bufferMinutes}
                          onChange={(e) => setBufferMinutes(Math.max(0, Number(e.target.value)))}
                          className="h-7 w-24 text-xs"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Switch
                      checked={manualTravelMode}
                      onChange={(checked) => setManualTravelMode(checked)}
                      label="Nhập thời gian di chuyển thủ công"
                    />
                    {manualTravelMode && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={300}
                          value={manualDuration}
                          onChange={(e) => setManualDuration(e.target.value)}
                          className="h-8 w-24 text-xs"
                        />
                        <span className="text-xs text-[var(--color-text-secondary)]">phút</span>
                      </div>
                    )}
                  </div>

                  <SmartTravelCard
                    plan={liveTravelPlan}
                    eventTitle={title.trim() || undefined}
                    eventStartIso={buildIso(eventDate, startTime, eventTimezone).iso ?? undefined}
                    loading={estimatingTravel}
                    timeoutError={travelTimeoutError}
                    onRetry={() => {
                      void runTravelEstimate();
                    }}
                    onSwitchManual={() => {
                      setManualTravelMode(true);
                      setTravelTimeoutError(null);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-[var(--color-border)] p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Bell className="h-4 w-4 text-[var(--color-primary)]" />
              <span>Thiết lập nhắc nhở thông minh</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <FormField label="Nhắc trước giờ bắt đầu sự kiện" htmlFor="event-reminder-select" error={fieldErrors.reminder}>
                  <Select
                    id="event-reminder-select"
                    value={startReminderPreset}
                    onChange={(e) => {
                      setStartReminderPreset(e.target.value);
                      clearFieldError('reminder');
                      setOverdueReminderHint(null);
                    }}
                    options={REMINDER_PRESETS}
                  />
                </FormField>
                {startReminderPreset === 'CUSTOM' && (
                  <Input
                    id="event-reminder-custom"
                    type="number"
                    min={0}
                    max={MAX_REMINDER_MINUTES}
                    step={1}
                    value={startReminderCustom}
                    onChange={(e) => {
                      setStartReminderCustom(e.target.value);
                      clearFieldError('reminder');
                      setOverdueReminderHint(null);
                    }}
                    placeholder="Số phút trước sự kiện (0 = đúng giờ)"
                  />
                )}
                {overdueReminderHint && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setStartReminderPreset('0');
                        clearFieldError('reminder');
                        setOverdueReminderHint(null);
                        setFormError('');
                      }}
                    >
                      Đổi sang Nhắc đúng giờ
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setStartReminderPreset('NONE');
                        clearFieldError('reminder');
                        setOverdueReminderHint(null);
                        setFormError('');
                      }}
                    >
                      Chọn Không nhắc
                    </Button>
                  </div>
                )}
              </div>

              {formatType === 'IN_PERSON' && travelEnabled && (
                <div className="space-y-2">
                  <FormField label="Nhắc trước giờ nên xuất phát">
                    <Select
                      value={depReminderPreset}
                      onChange={(e) => setDepReminderPreset(e.target.value)}
                      options={REMINDER_PRESETS}
                    />
                  </FormField>
                  {depReminderPreset === 'CUSTOM' && (
                    <Input
                      type="number"
                      min={0}
                      max={1440}
                      step={1}
                      value={depReminderCustom}
                      onChange={(e) => setDepReminderCustom(e.target.value)}
                      placeholder="Số phút trước giờ xuất phát"
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          <FormField label="Ghi chú" htmlFor="event-description" error={fieldErrors.description}>
            <Textarea
              id="event-description"
              rows={2}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                clearFieldError('description');
              }}
              placeholder="Nội dung cần chuẩn bị..."
            />
          </FormField>

          {editingEvent?.recurrenceRuleId && (
            <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3">
              <div className="text-xs font-semibold text-[var(--color-text-primary)]">
                Phạm vi áp dụng thay đổi
              </div>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Phạm vi cập nhật sự kiện lặp">
                <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs transition ${
                  editScope === 'SINGLE'
                    ? 'border-[var(--color-primary)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]'
                    : 'border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)]'
                }`}>
                  <input
                    type="radio"
                    name="edit-recurrence-scope"
                    checked={editScope === 'SINGLE'}
                    onChange={() => setEditScope('SINGLE')}
                    className="mt-0.5 accent-[var(--color-primary)]"
                  />
                  <span>
                    <strong className="block font-medium text-[var(--color-text-primary)]">Chỉ sự kiện này</strong>
                    Không làm thay đổi các buổi khác trong chuỗi.
                  </span>
                </label>
                <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs transition ${
                  editScope === 'SERIES'
                    ? 'border-[var(--color-primary)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]'
                    : 'border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)]'
                }`}>
                  <input
                    type="radio"
                    name="edit-recurrence-scope"
                    checked={editScope === 'SERIES'}
                    onChange={() => setEditScope('SERIES')}
                    className="mt-0.5 accent-[var(--color-primary)]"
                  />
                  <span>
                    <strong className="block font-medium text-[var(--color-text-primary)]">
                      Toàn bộ chuỗi{editingEvent.seriesCount ? ` (${editingEvent.seriesCount} buổi)` : ''}
                    </strong>
                    Chỉ cập nhật các buổi tương lai đang lên lịch; buổi đã diễn ra, hoàn thành hoặc đã hủy được giữ nguyên.
                  </span>
                </label>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3">
            {!canEditRecurrenceConfig ? (
              <div className="flex items-start gap-2 text-xs text-[var(--color-text-secondary)]">
                <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                <span>
                  {editingEvent?.recurrenceRule
                    ? `Thuộc chuỗi: ${formatRecurrenceSummary(editingEvent.recurrenceRule, editingEvent.seriesCount, editingEvent.timezone)}. Chọn "Toàn bộ chuỗi" phía trên để đổi quy tắc lặp hoặc ngừng lặp.`
                    : 'Chọn "Toàn bộ chuỗi" phía trên để thay đổi quy tắc lặp.'}
                </span>
              </div>
            ) : (
              <>
                <Switch
                  checked={isRecurring}
                  onChange={(checked) => {
                    setIsRecurring(checked);
                    if (checked && !daysOfWeekTouched && eventDate) {
                      setDaysOfWeek([getDayCodeFromDateString(eventDate)]);
                    }
                  }}
                  label="Lặp lại sự kiện định kỳ"
                />
                {isRecurring && (
                  <div className="mt-3 space-y-3 border-t border-[var(--color-border)] pt-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Tần suất" htmlFor="event-recurrence-frequency">
                        <Select
                          id="event-recurrence-frequency"
                          value={frequency}
                          onChange={(e) => setFrequency(e.target.value as 'DAILY' | 'WEEKLY')}
                          options={[
                            { value: 'DAILY', label: 'Hằng ngày' },
                            { value: 'WEEKLY', label: 'Hằng tuần' },
                          ]}
                        />
                      </FormField>
                      <FormField
                        label={frequency === 'WEEKLY' ? 'Lặp mỗi (tuần)' : 'Lặp mỗi (ngày)'}
                        htmlFor="event-recurrence-interval"
                      >
                        <Input
                          id="event-recurrence-interval"
                          type="number"
                          min={1}
                          max={RECURRENCE_MAX_INTERVAL}
                          value={intervalValue}
                          onChange={(e) => setIntervalValue(e.target.value)}
                        />
                      </FormField>
                    </div>

                    {frequency === 'WEEKLY' && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-[var(--color-text-primary)]">
                          Chọn thứ trong tuần
                        </div>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chọn thứ trong tuần">
                          {WEEKDAY_OPTIONS.map((day) => {
                            const active = daysOfWeek.includes(day.code);
                            return (
                              <button
                                key={day.code}
                                type="button"
                                aria-pressed={active}
                                aria-label={day.label}
                                onClick={() => {
                                  setDaysOfWeekTouched(true);
                                  setDaysOfWeek((prev) =>
                                    prev.includes(day.code)
                                      ? prev.filter((item) => item !== day.code)
                                      : sortWeekdayCodes([...prev, day.code]),
                                  );
                                }}
                                className={`min-w-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                  active
                                    ? 'border-[var(--color-brand-action)] bg-[var(--color-brand-action)] text-white'
                                    : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                                }`}
                              >
                                {day.short}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Giới hạn kết thúc">
                        <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-1">
                          <button
                            type="button"
                            onClick={() => setRecurrenceEndMode('COUNT')}
                            className={`rounded-md px-2 py-1.5 text-xs font-medium transition ${
                              recurrenceEndMode === 'COUNT'
                                ? 'bg-[var(--color-brand-action)] text-white'
                                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                          >
                            Theo số lần
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecurrenceEndMode('UNTIL')}
                            className={`rounded-md px-2 py-1.5 text-xs font-medium transition ${
                              recurrenceEndMode === 'UNTIL'
                                ? 'bg-[var(--color-brand-action)] text-white'
                                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                          >
                            Theo ngày
                          </button>
                        </div>
                      </FormField>

                      {recurrenceEndMode === 'COUNT' ? (
                        <FormField
                          label={`Số lần lặp (${RECURRENCE_MIN_OCCURRENCES}–${RECURRENCE_MAX_OCCURRENCES})`}
                          htmlFor="event-recurrence-count"
                        >
                          <Input
                            id="event-recurrence-count"
                            type="number"
                            min={RECURRENCE_MIN_OCCURRENCES}
                            max={RECURRENCE_MAX_OCCURRENCES}
                            value={maxOccurrences}
                            onChange={(e) => setMaxOccurrences(e.target.value)}
                          />
                        </FormField>
                      ) : (
                        <FormField
                          label={`Đến hết ngày (tối đa ${RECURRENCE_MAX_SPAN_DAYS} ngày)`}
                          htmlFor="event-recurrence-until"
                        >
                          <Input
                            id="event-recurrence-until"
                            type="date"
                            min={eventDate}
                            max={addDaysToDateString(eventDate, RECURRENCE_MAX_SPAN_DAYS)}
                            value={untilDate}
                            onChange={(e) => setUntilDate(e.target.value)}
                          />
                        </FormField>
                      )}
                    </div>

                    {recurrencePreview?.error ? (
                      <Alert tone="danger">{recurrencePreview.error}</Alert>
                    ) : recurrencePreview && recurrencePreview.dates.length > 0 ? (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                        <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                        <span>
                          Dự kiến tạo{' '}
                          <strong className="text-[var(--color-text-primary)]">
                            {recurrencePreview.dates.length} buổi
                          </strong>{' '}
                          ({formatShortDateVi(recurrencePreview.dates[0])}
                          {recurrencePreview.dates.length > 1
                            ? ` – ${formatShortDateVi(recurrencePreview.dates[recurrencePreview.dates.length - 1])}`
                            : ''})
                          , tối đa {RECURRENCE_MAX_OCCURRENCES} buổi.
                        </span>
                      </div>
                    ) : null}
                  </div>
                )}
              </>
            )}
          </div>
          {!preview && (
            <p className="text-xs text-[var(--color-text-secondary)]">
              Định tuyến di chuyển và nhắc giờ xuất phát chưa khả dụng.
            </p>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(conflictResult)}
        onClose={closeConflictDialog}
        preventClose={savingEvent}
        closeOnBackdrop={false}
        title={conflictResult?.conflicts.length ? 'Sự kiện bị trùng giờ' : 'Không đủ thời gian di chuyển'}
        footer={
          <>
            {formError && (
              <div className="w-full">
                <Alert tone="danger">{formError}</Alert>
              </div>
            )}
            <ModalCancelButton>Quay lại chỉnh sửa</ModalCancelButton>
            <Button variant="danger" onClick={() => void submitEvent(true)} loading={savingEvent}>
              Vẫn lưu sự kiện
            </Button>
          </>
        }
      >
        {conflictResult && (
          <div className="space-y-4 text-sm">
            {isRecurring && conflictResult.conflictingOccurrenceCount && conflictResult.conflictingOccurrenceCount > 0 && (
              <p className="text-xs font-medium text-[var(--color-text-secondary)]">
                Có {conflictResult.conflictingOccurrenceCount} buổi trong chuỗi lịch lặp trùng với các sự kiện sau:
              </p>
            )}
            {conflictResult.conflicts.length > 0 && (
              <ul className="list-disc pl-5 text-[var(--color-text-primary)]">
                {conflictResult.conflicts.map((c) => (
                  <li key={c.id}>
                    {c.title} ({formatDateTime(c.startTimeUtc)})
                  </li>
                ))}
              </ul>
            )}

            {conflictResult.travelConflicts && conflictResult.travelConflicts.length > 0 && (
              <div className="space-y-1.5 rounded-lg bg-[var(--color-bg-surface)] p-3 text-[var(--color-text-primary)]">
                {conflictResult.travelConflicts.map((tc) => (
                  <div key={tc.previousEventId} className="space-y-1">
                    <div className="font-semibold">
                      Sự kiện trước: {tc.previousEventTitle} (kết thúc{' '}
                      {format(new Date(tc.previousEndTimeUtc), 'HH:mm')} tại {tc.previousLocation})
                    </div>
                    <div className="flex flex-wrap gap-3 text-[var(--color-text-secondary)]">
                      <span>Thời gian trống: <strong>{tc.availableGapMinutes} phút</strong></span>
                      <span>Di chuyển + dự phòng cần: <strong>{tc.requiredTravelMinutes} phút</strong></span>
                      <span className="font-semibold text-[var(--color-danger)]">
                        Thiếu ít nhất {tc.shortageMinutes} phút
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {conflictResult.conflicts.length > 0 && conflictResult.suggestedSlots.length === 0 && (
              <p>Không tìm thấy khung giờ trống đủ thời lượng trong 24 giờ tới.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {conflictResult.suggestedSlots.slice(0, 2).map((slot) => (
                <Button
                  key={slot.startTimeUtc}
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={savingEvent}
                  onClick={() => applySuggestedSlot(slot)}
                >
                  Dời sang {formatEventTimeRange(slot.startTimeUtc, slot.endTimeUtc)}
                </Button>
              ))}
              {preview && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={savingEvent}
                    onClick={() => {
                      setFormatType('ONLINE');
                      setTravelEnabled(false);
                      closeConflictDialog();
                    }}
                  >
                    Chuyển sang trực tuyến
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={savingEvent}
                    onClick={() => {
                      setTransportMode('MOTORBIKE');
                      setBufferMinutes(0);
                      closeConflictDialog();
                    }}
                  >
                    Đổi sang xe máy và đặt dự phòng về 0 phút
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => { setSelectedEvent(null); quickUpdateMutation.reset(); }}
        preventClose={quickUpdateMutation.isPending}
        title={selectedEvent?.title || 'Chi tiết sự kiện'}
        size="md"
      >
        {selectedEvent && (
          <div className="space-y-4">
            {quickUpdateMutation.error && <Alert tone="danger">{quickUpdateMutation.error.message}</Alert>}
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{EVENT_CATEGORY_LABELS[selectedEvent.category]}</Badge>
              <Badge tone={selectedEvent.status === 'COMPLETED' ? 'success' : 'neutral'}>
                {EVENT_STATUS_LABELS[selectedEvent.status]}
              </Badge>
              <Badge tone="neutral">
                {selectedEvent.format === 'ONLINE'
                  ? 'Trực tuyến'
                  : selectedEvent.format === 'NO_LOCATION'
                    ? 'Không cần địa điểm'
                    : 'Trực tiếp'}
              </Badge>
              {selectedEvent.recurrenceRule && (
                <Badge tone="neutral">
                  <Repeat className="mr-1 h-3 w-3" />
                  {formatRecurrenceSummary(selectedEvent.recurrenceRule, selectedEvent.seriesCount, selectedEvent.timezone)}
                </Badge>
              )}
            </div>

            <div className="space-y-2 text-sm text-[var(--color-text-secondary)]">
              <div className="flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 shrink-0" />
                <span className="tabular-nums">{formatEventTimeRange(selectedEvent.startTimeUtc, selectedEvent.endTimeUtc)}</span>
              </div>
              {selectedEvent.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0" />
                  <span>{selectedEvent.location}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Bell className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>
                  Nhắc sự kiện: <strong>{formatReminderText(selectedEvent.reminderMinutes)}</strong>
                  {selectedEvent.travelPlan?.enabled && (
                    <>
                      {' · '}Nhắc xuất phát:{' '}
                      <strong>{formatReminderText(selectedEvent.departureReminderMinutes)}</strong>
                    </>
                  )}
                </span>
              </div>
              {selectedEvent.description && (
                <p className="rounded-lg bg-[var(--color-bg-elevated)] p-3 text-xs leading-relaxed text-[var(--color-text-primary)]">
                  {selectedEvent.description}
                </p>
              )}
            </div>

            {selectedEvent.travelPlan?.enabled && (
              <div className="space-y-3">
                <SmartTravelCard
                  plan={selectedEvent.travelPlan}
                  eventStartIso={selectedEvent.startTimeUtc}
                />

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <FormField label="Đổi nhanh phương tiện">
                    <Select
                      value={selectedEvent.travelPlan.transportMode}
                      onChange={async (e) => {
                        const nextMode = e.target.value as TransportMode;
                        const tp = selectedEvent.travelPlan!;
                        const est = await travelApi.estimate({
                          origin: tp.originLabel,
                          destination: tp.destinationLabel,
                          transportMode: nextMode,
                        });
                        const nextPlan = computeTravelPlan({
                          enabled: true,
                          eventStartIso: selectedEvent.startTimeUtc,
                          originType: tp.originType,
                          originLabel: tp.originLabel,
                          destinationLabel: tp.destinationLabel,
                          distanceKm: est.distanceKm,
                          transportMode: nextMode,
                          durationMinutes: est.durationMinutes,
                          bufferMinutes: tp.bufferMinutes,
                          prepReminderMinutes: selectedEvent.departureReminderMinutes ?? null,
                          dataSource: est.dataSource,
                        });
                        quickUpdateMutation.mutate({
                          id: selectedEvent.id,
                          patch: { travelPlan: nextPlan },
                        });
                      }}
                      options={TRANSPORT_OPTIONS}
                    />
                  </FormField>

                  <FormField label="Đổi nhanh nhắc nhở sự kiện">
                    <Select
                      value={
                        selectedEvent.reminderMinutes === null ||
                        selectedEvent.reminderMinutes === undefined
                          ? 'NONE'
                          : String(selectedEvent.reminderMinutes)
                      }
                      onChange={(e) => {
                        const val = e.target.value === 'NONE' ? null : Number(e.target.value);
                        quickUpdateMutation.mutate({
                          id: selectedEvent.id,
                          patch: { reminderMinutes: val },
                        });
                      }}
                      options={REMINDER_PRESETS.filter((r) => r.value !== 'CUSTOM')}
                    />
                  </FormField>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => openEditModal(selectedEvent)}>
                  <Pencil className="h-3.5 w-3.5" />
                  Chỉnh sửa
                </Button>
                {selectedEvent.travelPlan?.enabled && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const tp = selectedEvent.travelPlan!;
                        const est = await travelApi.estimate({
                          origin: tp.originLabel,
                          destination: tp.destinationLabel,
                          transportMode: tp.transportMode,
                        });
                        const nextPlan = computeTravelPlan({
                          enabled: true,
                          eventStartIso: selectedEvent.startTimeUtc,
                          originType: tp.originType,
                          originLabel: tp.originLabel,
                          destinationLabel: tp.destinationLabel,
                          distanceKm: est.distanceKm,
                          transportMode: tp.transportMode,
                          durationMinutes: est.durationMinutes,
                          bufferMinutes: tp.bufferMinutes,
                          prepReminderMinutes: selectedEvent.departureReminderMinutes ?? null,
                          dataSource: est.dataSource,
                        });
                        quickUpdateMutation.mutate({
                          id: selectedEvent.id,
                          patch: { travelPlan: nextPlan },
                        });
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Tính lại thời gian
                    </Button>
                    <a
                      href={buildMapsDirectionsUrl(
                        selectedEvent.travelPlan.originLabel,
                        selectedEvent.travelPlan.destinationLabel,
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button variant="secondary" size="sm">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Mở chỉ đường
                      </Button>
                    </a>
                  </>
                )}
              </div>

              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setDeleteError('');
                  setDeleteScope('SINGLE');
                  setDeleteTarget(selectedEvent);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(travelLegDetail)}
        onClose={() => setTravelLegDetail(null)}
        title={`Chặng đường tới: ${travelLegDetail?.title || ''}`}
        size="sm"
      >
        {travelLegDetail?.travelPlan && (
          <div className="space-y-4">
            <SmartTravelCard
              plan={travelLegDetail.travelPlan}
              eventStartIso={travelLegDetail.startTimeUtc}
            />
            <div className="flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-1">
                <Route className="h-3.5 w-3.5" />
                {travelLegDetail.travelPlan.originLabel} <ArrowRight className="h-3 w-3" />{' '}
                {travelLegDetail.travelPlan.destinationLabel}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <a
                href={buildMapsDirectionsUrl(
                  travelLegDetail.travelPlan.originLabel,
                  travelLegDetail.travelPlan.destinationLabel,
                )}
                target="_blank"
                rel="noreferrer"
              >
                <Button size="sm" variant="secondary">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở chỉ đường
                </Button>
              </a>
              <Button
                size="sm"
                onClick={() => {
                  const ev = travelLegDetail;
                  setTravelLegDetail(null);
                  openEditModal(ev);
                }}
              >
                Chỉnh sửa di chuyển
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={aiAssistOpen}
        onClose={() => setAiAssistOpen(false)}
        title="Tìm giờ trống trong lịch cá nhân"
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setAiAssistOpen(false)}>
            Đóng
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-soft)]/35 p-3.5">
            <SyncyMascot size="sm" mood="happy" />
            <div className="text-xs leading-relaxed">
              <div className="font-bold text-[var(--color-text-primary)]">
                Phân tích ngày {format(anchorDate, 'dd/MM/yyyy')} ({aiCalendarAnalysis.dayEventsCount} sự kiện)
              </div>
              <p className="mt-0.5 text-[var(--color-text-secondary)]">
                Tính theo các sự kiện trong lịch, chưa tính thời gian di chuyển.
              </p>
            </div>
          </div>

          {(aiCalendarAnalysis.overlaps.length > 0 ||
            aiCalendarAnalysis.tightTransitions.length > 0) && (
            <AiInsightCard
              phase="RULE_BASED"
              title="Cảnh báo trùng lịch & thời gian di chuyển"
              summary="Phát hiện lịch trình cần điều chỉnh để tránh trễ giờ:"
              bullets={[...aiCalendarAnalysis.overlaps, ...aiCalendarAnalysis.tightTransitions]}
            />
          )}

          {aiCalendarAnalysis.departureHints.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3.5 text-xs">
              <div className="font-semibold text-[var(--color-text-primary)]">
                Giờ xuất phát đề xuất (theo lộ trình đã lưu)
              </div>
              <ul className="space-y-1.5 text-[var(--color-text-secondary)]">
                {aiCalendarAnalysis.departureHints.map((d) => (
                  <li key={d.title} className="flex items-center justify-between gap-2">
                    <span className="truncate">{d.title}</span>
                    <Badge tone="info">Xuất phát {d.departure}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--color-text-primary)]">
              Đề xuất khung giờ trống phù hợp để thêm sự kiện mới
            </div>
            {aiCalendarAnalysis.freeSlots.length === 0 ? (
              <p className="rounded-xl border border-[var(--color-border)] p-3 text-xs text-[var(--color-text-secondary)]">
                Không có khoảng trống từ 60 phút trong khung 08:00–21:00.
              </p>
            ) : (
              aiCalendarAnalysis.freeSlots.map((slot) => (
                <AiSuggestionCard
                  key={`${slot.start}-${slot.end}`}
                  title={`Khung giờ trống ${slot.start} – ${slot.end}`}
                  reason={`Không trùng với ${aiCalendarAnalysis.dayEventsCount} sự kiện hiện có trong ngày ${format(
                    anchorDate,
                    'dd/MM',
                  )}.`}
                  impactBadge="Giờ trống"
                  actionLabel="Chọn khung giờ này"
                  onApply={() => {
                    setAiAssistOpen(false);
                    resetForm();
                    setEventDate(format(anchorDate, 'yyyy-MM-dd'));
                    setStartTime(slot.start);
                    setEndTime(slot.end);
                    setModalOpen(true);
                  }}
                />
              ))
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(regenerateConfirmPending)}
        onClose={() => {
          if (!savingEvent) setRegenerateConfirmPending(null);
        }}
        preventClose={savingEvent}
        closeOnBackdrop={false}
        title="Xác nhận cập nhật quy tắc lịch lặp"
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={savingEvent}
              onClick={() => setRegenerateConfirmPending(null)}
            >
              Quay lại
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={savingEvent}
              onClick={() => void confirmRegenerateUpdate()}
            >
              Xác nhận cập nhật
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-secondary)]">
          Bạn đã từng xóa một số buổi trong chuỗi này. Việc thay đổi quy tắc lặp có thể tạo lại các buổi đó. Bạn có muốn tiếp tục không?
        </p>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget) && !deleteTarget?.recurrenceRuleId}
        title={`Xóa sự kiện “${deleteTarget?.title ?? ''}”?`}
        description={
          deleteError
            ? deleteError
            : 'Sự kiện này sẽ bị xóa khỏi lịch cá nhân của bạn.'
        }
        confirmLabel="Xóa sự kiện"
        danger
        onCancel={() => {
          setDeleteError('');
          setDeleteTarget(null);
        }}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleteError('');
          try {
            await deleteMutation.mutateAsync({ id: deleteTarget.id, scope: 'SINGLE' });
          } catch (error) {
            const msg = formatApiErrorMessage(error, 'Không thể xóa sự kiện. Vui lòng thử lại.');
            setDeleteError(msg);
            toast.error(msg);
          }
        }}
      />

      <Modal
        open={Boolean(deleteTarget?.recurrenceRuleId)}
        onClose={() => {
          if (!deleteMutation.isPending) {
            setDeleteError('');
            setDeleteTarget(null);
            setDeleteScope('SINGLE');
          }
        }}
        preventClose={deleteMutation.isPending}
        title={`Xóa sự kiện lặp “${deleteTarget?.title ?? ''}”?`}
        size="sm"
        footer={
          <>
            <ModalCancelButton>Hủy</ModalCancelButton>
            <Button
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={async () => {
                if (!deleteTarget) return;
                setDeleteError('');
                try {
                  await deleteMutation.mutateAsync({ id: deleteTarget.id, scope: deleteScope });
                } catch (error) {
                  setDeleteError(formatApiErrorMessage(error, 'Không thể xóa sự kiện lặp. Vui lòng thử lại.'));
                }
              }}
            >
              {deleteScope === 'SERIES' ? 'Xóa toàn bộ chuỗi' : 'Xóa sự kiện này'}
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-3 text-sm">
            {deleteError && <Alert tone="danger">{deleteError}</Alert>}
            <p className="text-xs text-[var(--color-text-secondary)]">
              Chọn phạm vi xóa để tránh làm mất ngoài ý muốn các buổi khác trong chuỗi.
            </p>
            <div className="space-y-2" role="radiogroup" aria-label="Phạm vi xóa sự kiện lặp">
              <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${
                deleteScope === 'SINGLE'
                  ? 'border-[var(--color-primary)] bg-[var(--color-bg-elevated)]/60'
                  : 'border-[var(--color-border)]'
              }`}>
                <input
                  type="radio"
                  name="delete-recurrence-scope"
                  checked={deleteScope === 'SINGLE'}
                  onChange={() => {
                    setDeleteScope('SINGLE');
                    setDeleteError('');
                  }}
                  className="mt-0.5 accent-[var(--color-primary)]"
                />
                <span>
                  <strong className="block font-medium text-[var(--color-text-primary)]">Chỉ xóa sự kiện này</strong>
                  Các buổi còn lại trong chuỗi vẫn được giữ nguyên.
                </span>
              </label>
              <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${
                deleteScope === 'SERIES'
                  ? 'border-[var(--color-danger)] bg-[var(--color-danger-soft)]/40'
                  : 'border-[var(--color-border)]'
              }`}>
                <input
                  type="radio"
                  name="delete-recurrence-scope"
                  checked={deleteScope === 'SERIES'}
                  onChange={() => {
                    setDeleteScope('SERIES');
                    setDeleteError('');
                  }}
                  className="mt-0.5 accent-[var(--color-danger)]"
                />
                <span>
                  <strong className="block font-medium text-[var(--color-text-primary)]">
                    Xóa toàn bộ chuỗi{deleteTarget.seriesCount ? ` (${deleteTarget.seriesCount} buổi)` : ''}
                  </strong>
                  Chỉ xóa các buổi tương lai đang lên lịch; các buổi đã diễn ra, hoàn thành hoặc đã hủy được giữ nguyên.
                </span>
              </label>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
