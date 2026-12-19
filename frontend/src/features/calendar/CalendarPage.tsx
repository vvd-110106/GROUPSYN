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
import { travelApi } from '@/services/endpoints/travel.api';
import type { CalendarEventDto, ConflictCheckResponse, EventCategory } from '@/types/calendar';
import type { EventFormat, OriginType, TransportMode, TravelDataSource } from '@/types/travel';
import { EVENT_CATEGORY_LABELS, EVENT_STATUS_LABELS, formatDateTime, formatEventTimeRange } from '@/utils/format';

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

const REMINDER_PRESETS = [
  { value: 'NONE', label: 'Không nhắc nhở' },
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
  if (['5', '10', '15', '30', '60', '1440'].includes(str)) return { preset: str, custom: str };
  return { preset: 'CUSTOM', custom: str };
}

function resolveReminderValue(preset: string, custom: string): number | null {
  if (preset === 'NONE') return null;
  if (preset === 'CUSTOM') {
    const num = Number(custom);
    return Number.isFinite(num) && num > 0 ? num : 10;
  }
  return Number(preset);
}

function formatReminderText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Không nhắc';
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
  const [eventDate, setEventDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [suggestedSlot, setSuggestedSlot] = useState<SuggestedSlot | null>(null);

  const [startReminderPreset, setStartReminderPreset] = useState('15');
  const [startReminderCustom, setStartReminderCustom] = useState('20');
  const [depReminderPreset, setDepReminderPreset] = useState('15');
  const [depReminderCustom, setDepReminderCustom] = useState('20');

  const [isRecurring, setIsRecurring] = useState(false);
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY'>('WEEKLY');
  const [maxOccurrences, setMaxOccurrences] = useState('6');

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
  const [savingEvent, setSavingEvent] = useState(false);
  const eventRequestInFlight = useRef(false);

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

    // Tìm khoảng trống tối thiểu 60 phút trong khung 08:00–21:00 của ngày đang chọn
    const freeSlots: Array<{ start: string; end: string }> = [];
    const baseStr = format(anchorDate, 'yyyy-MM-dd');
    const dayStartMs = new Date(`${baseStr}T08:00:00`).getTime();
    const dayEndMs = new Date(`${baseStr}T21:00:00`).getTime();
    let cursor = dayStartMs;
    for (const ev of dayEvents) {
      const evStart = Math.min(dayEndMs, Math.max(dayStartMs, Date.parse(ev.startTimeUtc)));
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
    const startIso = buildIso(eventDate, startTime) ?? '';
    const prepMinutes = resolveReminderValue(depReminderPreset, depReminderCustom);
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

  const saveMutation = useMutation({
    mutationFn: (payload: Omit<CalendarEventDto, 'id'>) =>
      editingId ? eventsApi.update(editingId, payload) : eventsApi.create(payload),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.success(editingId ? 'Đã cập nhật sự kiện!' : 'Đã tạo sự kiện mới thành công!');
      if (selectedEvent && selectedEvent.id === saved.id) setSelectedEvent(saved);
      if (!eventOverlapsDay(saved, anchorDate)) calendar.current?.getApi().gotoDate(saved.startTimeUtc);
      setModalOpen(false);
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: eventsApi.remove,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.info('Đã xóa sự kiện khỏi lịch.');
      setDeleteTarget(null);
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
    setEditingEvent(null);
    setSuggestedSlot(null);
    setTitle('');
    setFormatType('IN_PERSON');
    setLocation('');
    setDescription('');
    setCategory('WORK');
    setEventDate(format(anchorDate, 'yyyy-MM-dd'));
    setEndDate('');
    setStartTime('09:00');
    setEndTime('10:30');
    setStartReminderPreset('15');
    setDepReminderPreset('15');
    setIsRecurring(false);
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
  }

  function openCreateModal() {
    resetForm();
    setModalOpen(true);
  }

  function openEditModal(ev: CalendarEventDto) {
    setEditingEvent(ev);
    setSuggestedSlot(null);
    setTitle(ev.title);
    setFormatType(ev.format || 'IN_PERSON');
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setCategory(ev.category);
    const startD = new Date(ev.startTimeUtc);
    const endD = new Date(ev.endTimeUtc);
    setEventDate(format(startD, 'yyyy-MM-dd'));
    setEndDate(isSameDay(startD, endD) ? '' : format(endD, 'yyyy-MM-dd'));
    setStartTime(format(startD, 'HH:mm'));
    setEndTime(format(endD, 'HH:mm'));

    const sr = reminderToPreset(ev.reminderMinutes);
    setStartReminderPreset(sr.preset);
    setStartReminderCustom(sr.custom);

    const dr = reminderToPreset(ev.departureReminderMinutes);
    setDepReminderPreset(dr.preset);
    setDepReminderCustom(dr.custom);

    setIsRecurring(Boolean(ev.recurrenceRule));
    if (ev.recurrenceRule) {
      setFrequency(ev.recurrenceRule.frequency);
      setMaxOccurrences(String(ev.recurrenceRule.maxOccurrences || 6));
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

  function buildIso(dateStr: string, timeStr: string, original?: string) {
    if (original && format(new Date(original), "yyyy-MM-dd'T'HH:mm") === `${dateStr}T${timeStr}`) {
      return original;
    }
    const timestamp = new Date(`${dateStr}T${timeStr}:00`);
    if (Number.isNaN(timestamp.getTime()) || format(timestamp, "yyyy-MM-dd'T'HH:mm") !== `${dateStr}T${timeStr}`) {
      return undefined;
    }
    return timestamp.toISOString();
  }

  function closeConflictDialog() {
    setConflictResult(null);
    setFormError('');
  }

  function applySuggestedSlot(slot: SuggestedSlot) {
    const start = new Date(slot.startTimeUtc);
    const end = new Date(slot.endTimeUtc);
    setSuggestedSlot(slot);
    setEventDate(format(start, 'yyyy-MM-dd'));
    setEndDate(isSameDay(start, end) ? '' : format(end, 'yyyy-MM-dd'));
    setStartTime(format(start, 'HH:mm'));
    setEndTime(format(end, 'HH:mm'));
    closeConflictDialog();
  }

  async function submitEvent(ignoreConflict = false) {
    if (eventRequestInFlight.current || (!ignoreConflict && conflictResult)) return;
    if (title.trim().length < 2) {
      setFormError('Vui lòng nhập tiêu đề sự kiện tối thiểu 2 ký tự.');
      return;
    }
    if (!eventDate || !startTime || !endTime) {
      setFormError('Vui lòng nhập ngày, giờ bắt đầu và giờ kết thúc.');
      return;
    }
    const startIso = buildIso(eventDate, startTime, suggestedSlot?.startTimeUtc ?? editingEvent?.startTimeUtc);
    const endIso = buildIso(endDate || eventDate, endTime, suggestedSlot?.endTimeUtc ?? editingEvent?.endTimeUtc);
    if (!startIso || !endIso) {
      setFormError('Ngày hoặc giờ đã chọn không hợp lệ trong múi giờ hiện tại.');
      return;
    }
    if (new Date(endIso) <= new Date(startIso)) {
      setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
    if (formatType === 'IN_PERSON' && travelEnabled && liveTravelPlan.durationMinutes === null) {
      setFormError('Vui lòng nhập thời gian di chuyển thủ công hoặc tắt tính năng di chuyển.');
      return;
    }
    setFormError('');
    eventRequestInFlight.current = true;
    setSavingEvent(true);

    try {
      if (!ignoreConflict) {
        const check = await eventsApi.checkConflicts(startIso, endIso, {
          location: formatType === 'IN_PERSON' ? location.trim() : undefined,
          travelDurationMinutes:
            formatType === 'IN_PERSON' && travelEnabled ? (liveTravelPlan.durationMinutes ?? 0) : 0,
          bufferMinutes: formatType === 'IN_PERSON' && travelEnabled ? bufferMinutes : 0,
          excludeEventId: editingId ?? undefined,
        });
        if (check.hasConflict) {
          setConflictResult(check);
          return;
        }
      }

      const startRem = resolveReminderValue(startReminderPreset, startReminderCustom);
      const depRem = formatType === 'IN_PERSON' && travelEnabled
        ? resolveReminderValue(depReminderPreset, depReminderCustom)
        : null;

      await saveMutation.mutateAsync({
        title: title.trim(),
        description: description.trim(),
        format: formatType,
        location:
          formatType === 'NO_LOCATION'
            ? ''
            : formatType === 'ONLINE'
              ? location.trim() || 'Online Meet'
              : location.trim(),
        category,
        startTimeUtc: startIso,
        endTimeUtc: endIso,
        timezone: startIso === editingEvent?.startTimeUtc
          ? editingEvent.timezone
          : Intl.DateTimeFormat().resolvedOptions().timeZone,
        allDay: editingEvent?.allDay ?? false,
        status: editingEvent?.status ?? 'SCHEDULED',
        reminderMinutes: startRem,
        departureReminderMinutes: depRem,
        travelPlan: formatType === 'IN_PERSON' && travelEnabled ? liveTravelPlan : undefined,
        recurrenceRule: isRecurring
          ? { frequency, intervalValue: 1, maxOccurrences: Number(maxOccurrences) || 6 }
          : undefined,
      });
    } catch (error) {
      const message = typeof error === 'object' && error && 'message' in error ? error.message : '';
      setFormError(typeof message === 'string' && message ? message : 'Không thể lưu sự kiện. Vui lòng thử lại.');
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
          isRecurring, isRecurring ? frequency : '', isRecurring ? maxOccurrences : '',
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
          onSubmit={(event) => {
            event.preventDefault();
            void submitEvent();
          }}
          className="space-y-4"
        >
          {!conflictResult && formError && <Alert tone="danger">{formError}</Alert>}

          <FormField label="Tiêu đề sự kiện" required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Ngày bắt đầu" htmlFor="event-start-date" required>
              <Input id="event-start-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </FormField>
            <FormField label="Giờ bắt đầu" htmlFor="event-start-time" required>
              <Input id="event-start-time" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </FormField>
            <FormField label="Ngày kết thúc" htmlFor="event-end-date">
              <Input id="event-end-date" type="date" min={eventDate} value={endDate || eventDate}
                onChange={(e) => setEndDate(e.target.value === eventDate ? '' : e.target.value)} />
            </FormField>
            <FormField label="Giờ kết thúc" htmlFor="event-end-time" required>
              <Input id="event-end-time" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </FormField>
          </div>

          {formatType !== 'NO_LOCATION' && (
            <div className="relative">
              <FormField label={formatType === 'ONLINE' ? 'Liên kết / Nền tảng trực tuyến' : 'Địa điểm diễn ra sự kiện'}>
                <Input
                  value={location}
                  onFocus={() => formatType === 'IN_PERSON' && setShowPlaceSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowPlaceSuggestions(false), 150)}
                  onChange={(e) => setLocation(e.target.value)}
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
                    eventStartIso={buildIso(eventDate, startTime)}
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
                <FormField label="Nhắc trước giờ bắt đầu sự kiện">
                  <Select
                    value={startReminderPreset}
                    onChange={(e) => setStartReminderPreset(e.target.value)}
                    options={REMINDER_PRESETS}
                  />
                </FormField>
                {startReminderPreset === 'CUSTOM' && (
                  <Input
                    type="number"
                    min={1}
                    max={10080}
                    value={startReminderCustom}
                    onChange={(e) => setStartReminderCustom(e.target.value)}
                    placeholder="Số phút trước sự kiện"
                  />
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
                      min={1}
                      max={1440}
                      value={depReminderCustom}
                      onChange={(e) => setDepReminderCustom(e.target.value)}
                      placeholder="Số phút trước giờ xuất phát"
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          <FormField label="Ghi chú">
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Nội dung cần chuẩn bị..."
            />
          </FormField>

          {preview ? <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3">
            <Switch
              checked={isRecurring}
              onChange={setIsRecurring}
              label="Lặp lại sự kiện định kỳ (áp dụng cả nhắc nhở di chuyển)"
            />
            {isRecurring && (
              <div className="mt-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Tần suất">
                    <Select
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value as 'DAILY' | 'WEEKLY')}
                      options={[
                        { value: 'DAILY', label: 'Hàng ngày' },
                        { value: 'WEEKLY', label: 'Hàng tuần' },
                      ]}
                    />
                  </FormField>
                  <FormField label="Số lần lặp tối đa">
                    <Input
                      type="number"
                      min={2}
                      max={52}
                      value={maxOccurrences}
                      onChange={(e) => setMaxOccurrences(e.target.value)}
                    />
                  </FormField>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-[var(--color-bg-surface)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                  <Repeat className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span>
                    Xem trước: Sự kiện sẽ lặp{' '}
                    <strong className="text-[var(--color-text-primary)]">
                      {frequency === 'WEEKLY' ? 'hàng tuần' : 'hàng ngày'}
                    </strong>{' '}
                    ({maxOccurrences || 6} lần), giữ nguyên giờ xuất phát &amp; nhắc chuẩn bị.
                  </span>
                </div>
              </div>
            )}
          </div> : <p className="text-xs text-[var(--color-text-secondary)]">
            Lịch lặp, định tuyến và nhắc giờ xuất phát chưa khả dụng.
          </p>}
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
                  Lặp {selectedEvent.recurrenceRule.frequency === 'WEEKLY' ? 'hàng tuần' : 'hàng ngày'}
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

              <Button variant="danger" size="sm" onClick={() => setDeleteTarget(selectedEvent)}>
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Xóa sự kiện “${deleteTarget?.title ?? ''}”?`}
        description="Sự kiện này sẽ bị xóa khỏi lịch cá nhân của bạn."
        confirmLabel="Xóa sự kiện"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => { if (deleteTarget) await deleteMutation.mutateAsync(deleteTarget.id); }}
      />
    </div>
  );
}
