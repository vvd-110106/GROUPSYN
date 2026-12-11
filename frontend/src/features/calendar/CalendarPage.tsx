import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDays,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { vi } from 'date-fns/locale';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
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
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AiInsightCard, AiSuggestionCard, SyncyMascot } from '@/components/ai';
import { SmartTravelCard } from '@/components/travel/SmartTravelCard';
import {
  buildMapsDirectionsUrl,
  computeTravelPlan,
  EVENT_FORMAT_OPTIONS,
  getTransportIcon,
  getTransportLabel,
  ORIGIN_OPTIONS,
  POPULAR_PLACE_SUGGESTIONS,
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
  SearchInput,
  Select,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { eventsApi } from '@/services/endpoints/events.api';
import { travelApi } from '@/services/endpoints/travel.api';
import type { CalendarEventDto, ConflictCheckResponse, EventCategory } from '@/types/calendar';
import type { EventFormat, OriginType, TransportMode, TravelDataSource } from '@/types/travel';
import { formatDateTime } from '@/utils/format';

type ViewMode = 'MONTH' | 'WEEK' | 'DAY';

const CATEGORIES: Array<{
  value: EventCategory | 'ALL';
  label: string;
  badge: 'primary' | 'ai' | 'info' | 'success' | 'warning' | 'neutral';
}> = [
  { value: 'ALL', label: 'Tất cả', badge: 'neutral' },
  { value: 'WORK', label: 'Công việc', badge: 'primary' },
  { value: 'STUDY', label: 'Học tập', badge: 'ai' },
  { value: 'GROUP', label: 'Nhóm', badge: 'info' },
  { value: 'PERSONAL', label: 'Cá nhân', badge: 'success' },
  { value: 'HEALTH', label: 'Sức khỏe', badge: 'warning' },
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
  WORK: 'border-l-[3px] border-l-indigo-500 bg-indigo-50/70 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200',
  STUDY: 'border-l-[3px] border-l-violet-500 bg-violet-50/70 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200',
  GROUP: 'border-l-[3px] border-l-sky-500 bg-sky-50/70 text-sky-700 dark:bg-sky-950/50 dark:text-sky-200',
  PERSONAL: 'border-l-[3px] border-l-emerald-500 bg-emerald-50/70 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200',
  HEALTH: 'border-l-[3px] border-l-amber-500 bg-amber-50/70 text-amber-700 dark:bg-amber-950/50 dark:text-amber-200',
  OTHER: 'border-l-[3px] border-l-slate-400 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};

const CATEGORY_BORDER_LEFT: Record<EventCategory, string> = {
  WORK: 'border-l-4 border-l-indigo-500',
  STUDY: 'border-l-4 border-l-violet-500',
  GROUP: 'border-l-4 border-l-sky-500',
  PERSONAL: 'border-l-4 border-l-emerald-500',
  HEALTH: 'border-l-4 border-l-amber-500',
  OTHER: 'border-l-4 border-l-slate-400',
};

function getCategoryBadge(cat: EventCategory) {
  return CATEGORIES.find((c) => c.value === cat)?.badge || 'neutral';
}

function getCategoryLabel(cat: EventCategory) {
  return CATEGORIES.find((c) => c.value === cat)?.label || cat;
}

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
  const toast = useToast();
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState<ViewMode>('MONTH');
  const [anchorDate, setAnchorDate] = useState(new Date());
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'ALL'>('ALL');
  const [search, setSearch] = useState('');

  const [selectedEvent, setSelectedEvent] = useState<CalendarEventDto | null>(null);
  const [travelLegDetail, setTravelLegDetail] = useState<CalendarEventDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEventDto | null>(null);
  const [aiAssistOpen, setAiAssistOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [title, setTitle] = useState('');
  const [formatType, setFormatType] = useState<EventFormat>('IN_PERSON');
  const [location, setLocation] = useState('');
  const [showPlaceSuggestions, setShowPlaceSuggestions] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EventCategory>('WORK');
  const [eventDate, setEventDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');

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
  const [manualDuration, setManualDuration] = useState('25');
  const [estimatedDistance, setEstimatedDistance] = useState<number | null>(6.4);
  const [estimatedDuration, setEstimatedDuration] = useState<number | null>(25);
  const [estimatedSource, setEstimatedSource] = useState<TravelDataSource>('OPENROUTESERVICE');
  const [estimatingTravel, setEstimatingTravel] = useState(false);
  const [travelTimeoutError, setTravelTimeoutError] = useState<string | null>(null);
  const [simulateTimeout, setSimulateTimeout] = useState(false);

  const [conflictResult, setConflictResult] = useState<ConflictCheckResponse | null>(null);
  const [formError, setFormError] = useState('');

  const { data: events = [] } = useQuery({
    queryKey: ['events'],
    queryFn: () => eventsApi.list(),
  });

  const { data: savedPlaces = [] } = useQuery({
    queryKey: ['saved-places'],
    queryFn: travelApi.listPlaces,
  });

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      const matchCat = categoryFilter === 'ALL' || e.category === categoryFilter;
      const matchSearch =
        !search.trim() ||
        e.title.toLowerCase().includes(search.toLowerCase()) ||
        (e.location || '').toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [events, categoryFilter, search]);

  const aiCalendarAnalysis = useMemo(() => {
    const dayEvents = events
      .filter((e) => isSameDay(new Date(e.startTimeUtc), anchorDate))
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
      } else if (next.travelPlan?.enabled && gapMins < (next.travelPlan.durationMinutes || 20)) {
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
      const evStart = Math.max(dayStartMs, new Date(ev.startTimeUtc).getTime());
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
      ...POPULAR_PLACE_SUGGESTIONS,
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
      const prev = [...events]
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
    const startIso = new Date(`${eventDate}T${startTime}:00`).toISOString();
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

  async function runTravelEstimate(forceTimeout = simulateTimeout) {
    if (!travelEnabled || formatType !== 'IN_PERSON' || manualTravelMode) return;
    setEstimatingTravel(true);
    setTravelTimeoutError(null);
    try {
      const res = await travelApi.estimate({
        origin: resolvedOriginLabel,
        destination: location.trim() || '144 Xuân Thủy, Cầu Giấy',
        transportMode,
        simulateTimeout: forceTimeout,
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

  useEffect(() => {
    if (modalOpen && travelEnabled && formatType === 'IN_PERSON' && !manualTravelMode) {
      void runTravelEstimate(simulateTimeout);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen, travelEnabled, formatType, transportMode, originType, simulateTimeout, manualTravelMode]);

  const saveMutation = useMutation({
    mutationFn: (payload: Omit<CalendarEventDto, 'id'>) =>
      editingId ? eventsApi.update(editingId, payload) : eventsApi.create(payload),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.success(editingId ? 'Đã cập nhật sự kiện!' : 'Đã tạo sự kiện mới thành công!');
      if (selectedEvent && selectedEvent.id === saved.id) setSelectedEvent(saved);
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
      toast.success('Đã cập nhật thông tin di chuyển & nhắc nhở.');
    },
  });

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setFormatType('IN_PERSON');
    setLocation('');
    setDescription('');
    setCategory('WORK');
    setEventDate(format(new Date(), 'yyyy-MM-dd'));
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
    setManualDuration('25');
    setSimulateTimeout(false);
    setTravelTimeoutError(null);
    setConflictResult(null);
    setFormError('');
  }

  function openCreateModal() {
    resetForm();
    setModalOpen(true);
  }

  function openEditModal(ev: CalendarEventDto) {
    setEditingId(ev.id);
    setTitle(ev.title);
    setFormatType(ev.format || 'IN_PERSON');
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setCategory(ev.category);
    const startD = new Date(ev.startTimeUtc);
    const endD = new Date(ev.endTimeUtc);
    setEventDate(format(startD, 'yyyy-MM-dd'));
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
      setManualDuration(String(ev.travelPlan.durationMinutes ?? 25));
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

  function buildIso(dateStr: string, timeStr: string) {
    return new Date(`${dateStr}T${timeStr}:00`).toISOString();
  }

  async function handleSubmitEvent(e: React.FormEvent, ignoreConflict = false) {
    e.preventDefault();
    if (title.trim().length < 2) {
      setFormError('Vui lòng nhập tiêu đề sự kiện tối thiểu 2 ký tự.');
      return;
    }
    const startIso = buildIso(eventDate, startTime);
    const endIso = buildIso(eventDate, endTime);
    if (new Date(endIso) <= new Date(startIso)) {
      setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
    if (formatType === 'IN_PERSON' && travelEnabled && liveTravelPlan.durationMinutes === null) {
      setFormError('Vui lòng nhập thời gian di chuyển thủ công hoặc tắt tính năng di chuyển.');
      return;
    }
    setFormError('');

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
    const depRem =
      formatType === 'IN_PERSON' && travelEnabled
        ? resolveReminderValue(depReminderPreset, depReminderCustom)
        : null;

    saveMutation.mutate({
      title: title.trim(),
      description: description.trim() || undefined,
      format: formatType,
      location:
        formatType === 'NO_LOCATION'
          ? undefined
          : formatType === 'ONLINE'
            ? location.trim() || 'Online Meet'
            : location.trim() || undefined,
      category,
      startTimeUtc: startIso,
      endTimeUtc: endIso,
      timezone: 'Asia/Ho_Chi_Minh',
      allDay: false,
      status: 'SCHEDULED',
      reminderMinutes: startRem,
      departureReminderMinutes: depRem,
      travelPlan: formatType === 'IN_PERSON' && travelEnabled ? liveTravelPlan : undefined,
      recurrenceRule: isRecurring
        ? { frequency, intervalValue: 1, maxOccurrences: Number(maxOccurrences) || 6 }
        : undefined,
    });
  }

  function movePeriod(dir: -1 | 1) {
    if (viewMode === 'MONTH') {
      setAnchorDate(new Date(anchorDate.getFullYear(), anchorDate.getMonth() + dir, 1));
    } else if (viewMode === 'WEEK') {
      setAnchorDate(addDays(anchorDate, dir * 7));
    } else {
      setAnchorDate(addDays(anchorDate, dir));
    }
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Lịch cá nhân</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Quản lý lịch trình theo Tháng, Tuần, Ngày, thời gian di chuyển thông minh và nhắc giờ xuất phát.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{events.length} sự kiện</Badge>
          <Badge tone="info">
            {events.filter((e) => e.travelPlan?.enabled).length} lộ trình di chuyển
          </Badge>
          <Link to={ROUTES.CALENDAR_SHARE}>
            <Button variant="secondary" size="sm">
              Chia sẻ lịch
            </Button>
          </Link>
          <Button variant="ai" size="sm" onClick={() => setAiAssistOpen(true)}>
            <Sparkles className="h-4 w-4" />
            AI hỗ trợ sắp xếp
          </Button>
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Tạo sự kiện
          </Button>
        </div>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setAnchorDate(new Date())}>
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
                  onClick={() => setViewMode(v.id)}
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
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {viewMode !== 'DAY' ? (
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-7 border-b border-[var(--color-border)] pb-2 text-center text-xs font-semibold text-[var(--color-text-secondary)]">
                {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[var(--color-border)] border-b border-l border-r border-[var(--color-border)]">
                {calendarDays.map((day) => {
                  const dayEvents = filteredEvents
                    .filter((e) => isSameDay(new Date(e.startTimeUtc), day))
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
                              ? 'bg-[var(--color-primary)] text-white'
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
                                  className="flex w-full items-center gap-1 truncate rounded border border-dashed border-[var(--color-info)]/60 bg-[var(--color-info-soft)]/70 px-1.5 py-0.5 text-left text-[10px] font-medium text-[var(--color-info)] hover:opacity-85"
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
              .filter((e) => isSameDay(new Date(e.startTimeUtc), anchorDate))
              .sort((a, b) => new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime())
              .map((ev, idx) => {
                const tp = ev.travelPlan;
                const TIcon = tp ? getTransportIcon(tp.transportMode) : null;
                return (
                  <div key={ev.id} className="space-y-1.5">
                    {tp?.enabled && tp.departureTimeUtc && (
                      <div className="ml-2 flex flex-wrap items-center gap-2 border-l-2 border-dashed border-[var(--color-info)] pl-3 py-1">
                        {tp.prepReminderTimeUtc && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-ai-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-ai-accent)] tabular-nums">
                            <Bell className="h-3 w-3" />
                            {format(new Date(tp.prepReminderTimeUtc), 'HH:mm')}: Nhắc chuẩn bị
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setTravelLegDetail(ev)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[var(--color-info)] bg-[var(--color-info-soft)]/70 px-3 py-1.5 text-xs font-medium text-[var(--color-info)] transition hover:opacity-85 tabular-nums"
                        >
                          {TIcon && <TIcon className="h-3.5 w-3.5" />}
                          <span>
                            {format(new Date(tp.departureTimeUtc), 'HH:mm')} –{' '}
                            {tp.arrivalTimeUtc ? format(new Date(tp.arrivalTimeUtc), 'HH:mm') : ''}:
                            Di chuyển ({tp.durationMinutes}p · {getTransportLabel(tp.transportMode)})
                          </span>
                        </button>
                        {tp.bufferMinutes > 0 && tp.arrivalTimeUtc && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-bg-elevated)] px-2 py-1 text-[11px] text-[var(--color-text-secondary)] tabular-nums">
                            <ShieldCheck className="h-3 w-3 text-[var(--color-success)]" />
                            {format(new Date(tp.arrivalTimeUtc), 'HH:mm')} –{' '}
                            {format(new Date(ev.startTimeUtc), 'HH:mm')}: Dự phòng ({tp.bufferMinutes}p)
                          </span>
                        )}
                      </div>
                    )}

                    <div
                      onClick={() => setSelectedEvent(ev)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && setSelectedEvent(ev)}
                      className={`flex cursor-pointer flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 transition hover:border-[var(--color-primary)] sm:flex-row sm:items-center ${CATEGORY_BORDER_LEFT[ev.category]}`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[var(--color-primary)] tabular-nums">
                            {format(new Date(ev.startTimeUtc), 'HH:mm')} –{' '}
                            {format(new Date(ev.endTimeUtc), 'HH:mm')}
                          </span>
                          <span className="text-sm font-semibold">{ev.title}</span>
                          {idx === 0 && ev.status !== 'COMPLETED' && (
                            <Badge tone="primary" dot>
                              Sự kiện tiếp theo
                            </Badge>
                          )}
                          {ev.groupId && <Badge tone="info">Nhóm</Badge>}
                          <Badge tone={getCategoryBadge(ev.category)}>
                            {getCategoryLabel(ev.category)}
                          </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--color-text-secondary)]">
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
            {filteredEvents.filter((e) => isSameDay(new Date(e.startTimeUtc), anchorDate)).length ===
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
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Chỉnh sửa sự kiện & thời gian di chuyển' : 'Tạo sự kiện mới'}
        size="lg"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button
              type="submit"
              form="event-smart-form"
              loading={saveMutation.isPending}
            >
              {editingId ? 'Cập nhật sự kiện' : 'Lưu sự kiện'}
            </Button>
          </>
        }
      >
        <form
          id="event-smart-form"
          onSubmit={(e) => handleSubmitEvent(e, false)}
          className="space-y-4"
        >
          {formError && <Alert tone="danger">{formError}</Alert>}

          {conflictResult?.hasConflict && (
            <div className="space-y-3 rounded-xl border border-[var(--color-warning)] bg-[var(--color-warning-soft)]/70 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[var(--color-warning)]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {conflictResult.conflicts.length > 0
                    ? `Phát hiện trùng giờ với ${conflictResult.conflicts.length} sự kiện`
                    : 'Cảnh báo: Không đủ thời gian di chuyển từ sự kiện trước đó!'}
                </span>
              </div>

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

              <div className="flex flex-wrap gap-2">
                {conflictResult.suggestedSlots.slice(0, 2).map((slot, idx) => (
                  <Button
                    key={idx}
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEventDate(format(new Date(slot.startTimeUtc), 'yyyy-MM-dd'));
                      setStartTime(format(new Date(slot.startTimeUtc), 'HH:mm'));
                      setEndTime(format(new Date(slot.endTimeUtc), 'HH:mm'));
                      setConflictResult(null);
                    }}
                  >
                    Dời sang {format(new Date(slot.startTimeUtc), 'HH:mm dd/MM')}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setFormatType('ONLINE');
                    setTravelEnabled(false);
                    setConflictResult(null);
                  }}
                >
                  Chuyển sang trực tuyến
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setTransportMode('MOTORBIKE');
                    setBufferMinutes(0);
                    setConflictResult(null);
                  }}
                >
                  Đổi xe máy &amp; giảm dự phòng 0p
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={(e) => handleSubmitEvent(e, true)}
                >
                  Vẫn lưu sau khi xác nhận
                </Button>
              </div>
            </div>
          )}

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
                {EVENT_FORMAT_OPTIONS.map((opt) => (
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

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Ngày" required>
              <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </FormField>
            <FormField label="Bắt đầu" required>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </FormField>
            <FormField label="Kết thúc" required>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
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

          {formatType === 'IN_PERSON' && (
            <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Switch
                  checked={travelEnabled}
                  onChange={setTravelEnabled}
                  label="Tính thời gian di chuyển"
                />
                {travelEnabled && (
                  <button
                    type="button"
                    onClick={() => setSimulateTimeout((v) => !v)}
                    className="text-[11px] font-medium text-[var(--color-text-secondary)] underline hover:text-[var(--color-primary)]"
                  >
                    {simulateTimeout ? 'Tắt mô phỏng timeout bản đồ' : 'Mô phỏng timeout bản đồ'}
                  </button>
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
                              ? 'bg-[var(--color-primary)] text-white'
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
                            ? 'bg-[var(--color-primary)] text-white'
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
                      setSimulateTimeout(false);
                      void runTravelEstimate(false);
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

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/40 p-3">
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
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.title || 'Chi tiết sự kiện'}
        size="md"
      >
        {selectedEvent && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={getCategoryBadge(selectedEvent.category)}>
                {getCategoryLabel(selectedEvent.category)}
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
                <span>
                  {formatDateTime(selectedEvent.startTimeUtc)} –{' '}
                  {format(new Date(selectedEvent.endTimeUtc), 'HH:mm')}
                </span>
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
        title="Syncy AI · Hỗ trợ sắp xếp lịch cá nhân"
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
                Kết hợp kiểm tra xung đột thời gian, dữ liệu di chuyển từ dịch vụ định tuyến và
                các khoảng trống thực tế để bạn chọn khung giờ tối ưu.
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
                Ngày này đã kín lịch trong khung 08:00–21:00. Bạn có thể chuyển sang ngày kế tiếp.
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
                  impactBadge="Khả thi"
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
        title="Xác nhận xóa sự kiện"
        description={`Bạn có chắc chắn muốn xóa sự kiện "${deleteTarget?.title}" khỏi lịch cá nhân?`}
        confirmLabel="Xóa sự kiện"
        danger
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  );
}
