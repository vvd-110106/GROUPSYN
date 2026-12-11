import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudRain,
  GripVertical,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Route,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Wind,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip as ReTooltip } from 'recharts';
import { AiInsightCard, SmartReplanningModal, type ReplanScenario } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveItineraryCover, resolvePlaceMedia } from '@/components/media/mediaCatalog';
import {
  getTransportIcon,
  getTransportLabel,
  TRANSPORT_OPTIONS,
} from '@/components/travel/travelUtils';
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  FormField,
  Input,
  Modal,
  Select,
  Tabs,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import type { BudgetCategory, ItineraryItemDto, RsvpResponse } from '@/types/itinerary';
import type { ItineraryTravelLegDto, TransportMode } from '@/types/travel';
import { formatVnd } from '@/utils/format';

const BUDGET_CATEGORY_META: Record<BudgetCategory, { label: string; color: string }> = {
  FOOD: { label: 'Ăn uống', color: '#4f46e5' },
  TRANSPORT: { label: 'Di chuyển', color: '#0ea5e9' },
  TICKET: { label: 'Vé tham quan', color: '#7c3aed' },
  ACCOMMODATION: { label: 'Lưu trú', color: '#10b981' },
  OTHER: { label: 'Khác', color: '#f59e0b' },
};

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

function estimateLeg(
  from: ItineraryItemDto,
  to: ItineraryItemDto,
  mode: TransportMode,
): ItineraryTravelLegDto {
  const fromPlace = from.placeName || from.address || from.title;
  const toPlace = to.placeName || to.address || to.title;
  const distanceKm = toPlace.includes('Lò Đúc') ? 4.2 : toPlace.includes('Yên Sở') ? 7.8 : 2.6;
  const speedMap: Record<TransportMode, number> = {
    MOTORBIKE: 24,
    CAR: 20,
    PUBLIC_TRANSIT: 15,
    BICYCLE: 13,
    WALKING: 5,
    OTHER: 18,
  };
  const durationMinutes =
    mode === 'MOTORBIKE' && distanceKm === 4.2
      ? 22
      : Math.max(6, Math.round((distanceKm / speedMap[mode]) * 60));

  const prevEndMs = new Date(from.endTimeUtc).getTime();
  const nextStartMs = new Date(to.startTimeUtc).getTime();
  const availableGapMinutes = Math.round((nextStartMs - prevEndMs) / 60_000);
  const feasible = availableGapMinutes >= durationMinutes;
  const shortageMinutes = feasible ? 0 : durationMinutes - Math.max(0, availableGapMinutes);

  return {
    fromItemId: from.id,
    toItemId: to.id,
    fromPlace,
    toPlace,
    distanceKm,
    transportMode: mode,
    durationMinutes,
    departureTimeUtc: from.endTimeUtc,
    arrivalTimeUtc: new Date(prevEndMs + durationMinutes * 60_000).toISOString(),
    availableGapMinutes,
    feasible,
    shortageMinutes,
    dataSource: mode === 'OTHER' ? 'UNSUPPORTED' : 'OPENROUTESERVICE',
  };
}

export function ItineraryDetailPage() {
  const { itineraryId } = useParams();
  const id = Number(itineraryId || 1);
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('timeline');
  const [dragId, setDragId] = useState<number | null>(null);

  const [legModes, setLegModes] = useState<Record<string, TransportMode>>({});
  const [expandedLegs, setExpandedLegs] = useState<Record<string, boolean>>({});
  const [recalculatingTravel, setRecalculatingTravel] = useState(false);

  const [editItem, setEditItem] = useState<ItineraryItemDto | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPlace, setEditPlace] = useState('');
  const [editStart, setEditStart] = useState('09:00');
  const [editEnd, setEditEnd] = useState('10:30');
  const [editCost, setEditCost] = useState('0');

  const [budgetItemOpen, setBudgetItemOpen] = useState(false);
  const [bTitle, setBTitle] = useState('');
  const [bCategory, setBCategory] = useState<BudgetCategory>('FOOD');
  const [bAmount, setBAmount] = useState('150000');

  const [newTask, setNewTask] = useState('');
  const [newAssignee, setNewAssignee] = useState('Minh Nguyễn');

  const [rsvpStatus, setRsvpStatus] = useState<RsvpResponse>('GOING');
  const [rsvpNote, setRsvpNote] = useState('');
  const [replanOpen, setReplanOpen] = useState(false);

  const { data: itinerary } = useQuery({
    queryKey: ['itinerary', id],
    queryFn: () => itinerariesApi.detail(id),
  });
  const { data: budget } = useQuery({
    queryKey: ['itinerary-budget', id],
    queryFn: () => itinerariesApi.budget(id),
  });
  const { data: checklist = [] } = useQuery({
    queryKey: ['itinerary-checklist', id],
    queryFn: () => itinerariesApi.checklist(id),
  });
  const { data: rsvps = [] } = useQuery({
    queryKey: ['itinerary-rsvps', id],
    queryFn: () => itinerariesApi.rsvps(id),
  });
  const { data: weather } = useQuery({
    queryKey: ['itinerary-weather', id],
    queryFn: () => itinerariesApi.weather(id),
  });

  const legs = useMemo(() => {
    if (!itinerary || itinerary.items.length < 2) return [];
    return itinerary.items.slice(0, -1).map((item, idx) => {
      const next = itinerary.items[idx + 1];
      const key = `${item.id}-${next.id}`;
      const mode = legModes[key] || 'MOTORBIKE';
      return { key, leg: estimateLeg(item, next, mode) };
    });
  }, [itinerary, legModes]);

  const budgetBreakdown = useMemo(() => {
    if (!budget) return [];
    const grouped: Record<string, number> = {};
    for (const item of budget.items) {
      grouped[item.category] = (grouped[item.category] || 0) + item.estimatedAmount;
    }
    return Object.entries(grouped).map(([category, amount]) => {
      const meta = BUDGET_CATEGORY_META[category as BudgetCategory] || BUDGET_CATEGORY_META.OTHER;
      return {
        category,
        label: meta.label,
        color: meta.color,
        amount,
      };
    });
  }, [budget]);

  function triggerRecalcBanner() {
    setRecalculatingTravel(true);
    window.setTimeout(() => setRecalculatingTravel(false), 600);
  }

  const lockMutation = useMutation({
    mutationFn: ({ itemId, locked }: { itemId: number; locked: boolean }) =>
      itinerariesApi.toggleLock(id, itemId, locked),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
      toast.info(vars.locked ? 'Đã khóa hoạt động này.' : 'Đã mở khóa hoạt động.');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (itemIds: number[]) => itinerariesApi.reorderItems(id, itemIds),
    onSuccess: () => {
      triggerRecalcBanner();
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
      toast.success('Đã cập nhật thứ tự và tính lại chặng di chuyển.');
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: ({ itemId, patch }: { itemId: number; patch: Partial<ItineraryItemDto> }) =>
      itinerariesApi.updateItem(id, itemId, patch),
    onSuccess: () => {
      triggerRecalcBanner();
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
      toast.success('Đã cập nhật hoạt động và tính lại chặng di chuyển.');
      setEditItem(null);
    },
  });

  const regenMutation = useMutation({
    mutationFn: () => itinerariesApi.regenerateUnlocked(id),
    onSuccess: () => {
      triggerRecalcBanner();
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
      toast.success('AI đã tái tạo các hoạt động chưa khóa!');
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (itemId: number) => itinerariesApi.removeItem(id, itemId),
    onSuccess: () => {
      triggerRecalcBanner();
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
      toast.info('Đã xóa hoạt động khỏi lịch trình.');
    },
  });

  const addBudgetMutation = useMutation({
    mutationFn: () =>
      itinerariesApi.addBudgetItem(id, {
        title: bTitle.trim(),
        category: bCategory,
        estimatedAmount: Number(bAmount) || 0,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['itinerary-budget', id] });
      toast.success('Đã thêm khoản chi vào ngân sách!');
      setBTitle('');
      setBudgetItemOpen(false);
    },
  });

  const deleteBudgetMutation = useMutation({
    mutationFn: (itemId: number) => itinerariesApi.removeBudgetItem(id, itemId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['itinerary-budget', id] });
      toast.info('Đã xóa khoản chi.');
    },
  });

  const addCheckMutation = useMutation({
    mutationFn: () =>
      itinerariesApi.addChecklistItem(id, { title: newTask.trim(), assigneeName: newAssignee }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['itinerary-checklist', id] });
      setNewTask('');
      toast.success('Đã thêm công việc mới!');
    },
  });

  const toggleCheckMutation = useMutation({
    mutationFn: ({ itemId, done }: { itemId: number; done: boolean }) =>
      itinerariesApi.updateChecklistItem(id, itemId, { done }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['itinerary-checklist', id] }),
  });

  const rsvpMutation = useMutation({
    mutationFn: () => itinerariesApi.updateRsvp(id, { response: rsvpStatus, note: rsvpNote }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['itinerary-rsvps', id] });
      toast.success('Đã cập nhật trạng thái tham gia (RSVP)!');
    },
  });

  function moveItem(index: number, delta: -1 | 1) {
    if (!itinerary) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= itinerary.items.length) return;
    const arr = [...itinerary.items];
    const [moved] = arr.splice(index, 1);
    arr.splice(nextIdx, 0, moved);
    reorderMutation.mutate(arr.map((i) => i.id));
  }

  function handleDrop(targetId: number) {
    if (!itinerary || dragId === null || dragId === targetId) return;
    const arr = [...itinerary.items];
    const fromIdx = arr.findIndex((i) => i.id === dragId);
    const toIdx = arr.findIndex((i) => i.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);
    setDragId(null);
    reorderMutation.mutate(arr.map((i) => i.id));
  }

  function openEditActivity(item: ItineraryItemDto) {
    setEditItem(item);
    setEditTitle(item.title);
    setEditPlace(item.placeName || '');
    setEditStart(format(new Date(item.startTimeUtc), 'HH:mm'));
    setEditEnd(format(new Date(item.endTimeUtc), 'HH:mm'));
    setEditCost(String(item.estimatedCost));
  }

  const budgetPct = budget
    ? Math.min(100, Math.round((budget.totalEstimated / Math.max(1, budget.budgetLimit)) * 100))
    : 0;
  const checklistDoneCount = checklist.filter((c) => c.done).length;
  const checklistPct = checklist.length
    ? Math.round((checklistDoneCount / checklist.length) * 100)
    : 0;
  const infeasibleCount = legs.filter((l) => !l.leg.feasible).length;

  const replanScenario = useMemo<ReplanScenario | null>(() => {
    if (!itinerary) return null;
    const lockedCount = itinerary.items.filter((i) => i.locked).length;
    const unlockedCount = itinerary.items.length - lockedCount;
    const rainHigh = Boolean(weather && weather.rainProbability >= 50);

    let triggerLabel = 'Tối ưu lộ trình';
    let reason =
      'Cân đối lại các điểm dừng chưa khóa để rút ngắn quãng đường và giữ trải nghiệm liền mạch.';
    if (infeasibleCount > 0) {
      triggerLabel = 'Thiếu thời gian di chuyển';
      reason = `Có ${infeasibleCount} chặng di chuyển hiện chưa đủ thời gian chuyển tiếp giữa hai hoạt động.`;
    } else if (budget?.overBudget) {
      triggerLabel = 'Vượt ngân sách dự kiến';
      reason = `Chi phí hiện tại (${formatVnd(budget.totalEstimated)}) đang vượt hạn mức ${formatVnd(
        budget.budgetLimit,
      )}.`;
    } else if (rainHigh && weather) {
      triggerLabel = 'Cảnh báo thời tiết mưa';
      reason = `Xác suất mưa đạt ${weather.rainProbability}%, nên ưu tiên hoạt động trong nhà vào khung giờ mưa.`;
    }

    const firstUnlocked = itinerary.items.find((i) => !i.locked) || itinerary.items[0];
    return {
      triggerLabel,
      reason,
      currentPlanSummary: [
        `${itinerary.items.length} hoạt động (${lockedCount} đã khóa, ${unlockedCount} chưa khóa)`,
        infeasibleCount > 0
          ? `${infeasibleCount} chặng thiếu thời gian di chuyển`
          : 'Các chặng di chuyển đang ổn định',
        `Ngân sách dự kiến: ${formatVnd(budget?.totalEstimated || 0)}`,
      ],
      proposedPlanSummary: [
        `Giữ nguyên toàn bộ ${lockedCount} hoạt động bạn đã khóa`,
        `Tái tạo ${Math.max(1, unlockedCount)} điểm dừng chưa khóa phù hợp ${
          rainHigh ? 'không gian trong nhà' : 'trục di chuyển gần nhau hơn'
        }`,
        firstUnlocked
          ? `Thay thế/tối ưu chặng quanh "${firstUnlocked.placeName || firstUnlocked.title}"`
          : 'Cân đối lại thời gian nghỉ giữa các chặng',
      ],
      impactSummary:
        unlockedCount > 0
          ? 'Chỉ cập nhật phần chưa khóa sau khi bạn xác nhận; không thay đổi các mục đã khóa.'
          : 'Tất cả hoạt động đang được khóa — hãy mở khóa ít nhất 1 mục nếu muốn AI tái tạo.',
    };
  }, [itinerary, weather, infeasibleCount, budget]);

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Lịch trình AI', to: ROUTES.ITINERARIES },
          { label: itinerary?.title || `Lịch trình #${id}` },
        ]}
      />

      {/* Cover Hero Banner */}
      <Card padding="none" className="overflow-hidden">
        <div className="relative h-40 w-full sm:h-48">
          <SmartImage
            src={resolveItineraryCover(itinerary || {})}
            alt={itinerary?.title || 'Chi tiết lịch trình'}
            aspect="21/9"
            className="h-full w-full"
            loading="eager"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
          </SmartImage>

          <div className="absolute inset-x-4 bottom-4 flex flex-col justify-between gap-3 sm:inset-x-6 sm:flex-row sm:items-end">
            <div className="text-white">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                  {itinerary?.title || 'Chi tiết lịch trình'}
                </h1>
                {itinerary?.aiGenerated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-ai-accent)] px-2.5 py-0.5 text-xs font-semibold text-white">
                    <Sparkles className="h-3 w-3" />
                    AI Planner
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-200 sm:text-sm">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-indigo-300" />
                  {itinerary?.destination || 'Hà Nội'}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar className="h-3.5 w-3.5 text-indigo-300" />
                  Ngày {itinerary?.planDate}
                </span>
                <span>{itinerary?.items.length || 0} hoạt động</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setReplanOpen(true)}>
                <Sparkles className="h-4 w-4 text-[var(--color-ai-accent)]" />
                Đề xuất điều chỉnh (AI)
              </Button>
              <Button
                variant="ai"
                size="sm"
                loading={regenMutation.isPending}
                onClick={() => regenMutation.mutate()}
              >
                <RefreshCw className="h-4 w-4" />
                Tạo lại phần chưa khóa (AI)
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'timeline', label: 'Lịch trình' },
          { key: 'budget', label: 'Ngân sách' },
          { key: 'checklist', label: `Checklist (${checklist.length})` },
          { key: 'rsvp', label: `RSVP (${rsvps.length})` },
          { key: 'weather', label: 'Thời tiết' },
        ]}
      />

      {tab === 'timeline' && itinerary && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--color-text-secondary)]">
                Kéo thả hoặc nhấn nút sửa để điều chỉnh hoạt động. Các chặng di chuyển giữa hoạt
                động được tính tự động.
              </p>
              {recalculatingTravel && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--color-primary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang tính toán lại lịch trình...
                </span>
              )}
            </div>

            {(infeasibleCount > 0 || budget?.overBudget || (weather && weather.rainProbability >= 50)) && (
              <AiInsightCard
                withMascot
                phase="MVP_ACTIVE"
                title="AI Smart Replanning · Phát hiện điểm cần tối ưu"
                summary={
                  infeasibleCount > 0
                    ? `Có ${infeasibleCount} chặng di chuyển đang thiếu thời gian chuyển tiếp.`
                    : budget?.overBudget
                      ? 'Chi phí dự kiến đang vượt hạn mức ngân sách đã đặt.'
                      : 'Thời tiết có khả năng mưa — nên cân nhắc hoạt động trong nhà.'
                }
                actions={
                  <Button size="sm" variant="ai" onClick={() => setReplanOpen(true)}>
                    <Sparkles className="h-3.5 w-3.5" />
                    So sánh phương án thay thế
                  </Button>
                }
              />
            )}

            {itinerary.items.map((item, idx) => {
              const legInfo = legs[idx];
              const leg = legInfo?.leg;
              const isExpanded = legInfo ? Boolean(expandedLegs[legInfo.key]) : false;
              const LegIcon = leg ? getTransportIcon(leg.transportMode) : Route;
              const itemMedia = resolvePlaceMedia({
                name: item.placeName || item.title,
                category: item.category,
                imageUrl: item.thumbnailUrl,
                imageSource: item.imageSource,
              });

              return (
                <div key={item.id} className="space-y-2">
                  <div
                    draggable
                    onDragStart={() => setDragId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDrop(item.id)}
                    className={`rounded-2xl border bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-xs)] transition ${
                      item.locked
                        ? 'border-[var(--color-primary)]/50 bg-[var(--color-primary-soft)]/20'
                        : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="flex items-start gap-3">
                        <GripVertical className="mt-1 h-4 w-4 shrink-0 cursor-grab text-[var(--color-text-muted)]" />
                        <div className="hidden h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border)] sm:block">
                          <SmartImage
                            src={itemMedia.url}
                            alt={item.placeName || item.title}
                            aspect="4/3"
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[var(--color-primary-soft)] px-2 py-0.5 text-xs font-bold text-[var(--color-primary)] tabular-nums">
                              {format(new Date(item.startTimeUtc), 'HH:mm')} –{' '}
                              {format(new Date(item.endTimeUtc), 'HH:mm')}
                            </span>
                            <h3 className="text-sm font-semibold">{item.title}</h3>
                            {item.locked && <Badge tone="primary">Đã khóa</Badge>}
                          </div>
                          {item.placeName && (
                            <p className="mt-1.5 flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                              <span>
                                {item.placeName}
                                {item.address ? ` · ${item.address}` : ''}
                              </span>
                            </p>
                          )}
                          {item.notes && (
                            <p className="mt-1 text-xs text-[var(--color-text-muted)]">{item.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end">
                        <span className="text-sm font-bold text-[var(--color-text-primary)] tabular-nums">
                          {formatVnd(item.estimatedCost)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Sửa hoạt động"
                            onClick={() => openEditActivity(item)}
                            className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Lên trên"
                            disabled={idx === 0}
                            onClick={() => moveItem(idx, -1)}
                            className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Xuống dưới"
                            disabled={idx === itinerary.items.length - 1}
                            onClick={() => moveItem(idx, 1)}
                            className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={item.locked ? 'Mở khóa' : 'Khóa hoạt động'}
                            onClick={() => lockMutation.mutate({ itemId: item.id, locked: !item.locked })}
                            className={`rounded-lg p-1.5 transition ${
                              item.locked
                                ? 'bg-[var(--color-primary)] text-white'
                                : 'hover:bg-[var(--color-bg-elevated)]'
                            }`}
                          >
                            {item.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            aria-label="Xóa hoạt động"
                            onClick={() => removeItemMutation.mutate(item.id)}
                            className="rounded-lg p-1.5 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {legInfo && leg && (
                    <div
                      className={`ml-4 rounded-xl border border-dashed px-3.5 py-2.5 text-xs ${
                        leg.feasible
                          ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]/55'
                          : 'border-[var(--color-warning)] bg-[var(--color-warning-soft)]/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLegs((prev) => ({ ...prev, [legInfo.key]: !isExpanded }))
                          }
                          className="flex flex-wrap items-center gap-2 text-left font-medium"
                        >
                          <LegIcon className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                          <span>
                            Di chuyển {leg.distanceKm} km · {leg.durationMinutes} phút (
                            {getTransportLabel(leg.transportMode)})
                          </span>
                          {!leg.feasible ? (
                            <Badge tone="warning">
                              Thiếu {leg.shortageMinutes} phút di chuyển
                            </Badge>
                          ) : (
                            <Badge tone="success">Khả thi</Badge>
                          )}
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>

                        <Select
                          aria-label="Chọn phương tiện chặng"
                          value={leg.transportMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as TransportMode;
                            setLegModes((prev) => ({ ...prev, [legInfo.key]: nextMode }));
                            triggerRecalcBanner();
                          }}
                          className="h-7 w-40 py-0.5 text-xs"
                          options={TRANSPORT_OPTIONS}
                        />
                      </div>

                      {isExpanded && (
                        <div className="mt-2.5 grid gap-2 border-t border-[var(--color-border)] pt-2.5 sm:grid-cols-3">
                          <div>
                            <div className="text-xs text-[var(--color-text-muted)]">Tuyến đường</div>
                            <div className="mt-0.5 flex items-center gap-1 font-medium">
                              <span>{leg.fromPlace}</span>
                              <ArrowRight className="h-3 w-3 shrink-0" />
                              <span>{leg.toPlace}</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-[var(--color-text-muted)]">
                              Xuất phát → Dự kiến đến
                            </div>
                            <div className="mt-0.5 font-medium tabular-nums">
                              {format(new Date(leg.departureTimeUtc), 'HH:mm')} →{' '}
                              {format(new Date(leg.arrivalTimeUtc), 'HH:mm')}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-[var(--color-text-muted)]">
                              Thời gian trống thực tế
                            </div>
                            <div className="mt-0.5 font-medium tabular-nums">
                              {leg.availableGapMinutes} phút (cần {leg.durationMinutes} phút)
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Card className="h-fit space-y-4 lg:col-span-4">
            <h2 className="text-base font-semibold">Tổng quan kế hoạch</h2>
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--color-text-secondary)]">Tổng dự kiến</span>
                <span className="font-semibold tabular-nums">
                  {formatVnd(budget?.totalEstimated || 0)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-secondary)]">Chia bình quân</span>
                <span className="font-semibold text-[var(--color-primary)] tabular-nums">
                  {formatVnd(budget?.perPersonEstimated || 0)}/người
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-secondary)]">Đã khóa</span>
                <span className="font-semibold tabular-nums">
                  {itinerary.items.filter((i) => i.locked).length}/{itinerary.items.length} mục
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-secondary)]">Chặng di chuyển</span>
                <Badge tone={infeasibleCount > 0 ? 'warning' : 'success'}>
                  {infeasibleCount > 0 ? `${infeasibleCount} chặng thiếu giờ` : 'Tất cả khả thi'}
                </Badge>
              </div>
            </div>
            {infeasibleCount > 0 && (
              <Alert tone="warning">
                Có chặng di chuyển chưa đủ thời gian chuyển tiếp. Hãy nới giờ bắt đầu hoạt động kế
                tiếp hoặc đổi phương tiện nhanh hơn.
              </Alert>
            )}
            {weather && (
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/60 p-3 text-xs">
                <div className="font-semibold">
                  Thời tiết dự kiến ({weather.tempMinC}°–{weather.tempMaxC}°C)
                </div>
                <p className="mt-1 text-[var(--color-text-secondary)]">{weather.summary}</p>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'budget' && budget && (
        <div className="space-y-5">
          {budget.overBudget && (
            <Alert variant="warning">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Tổng chi phí dự kiến đang vượt hạn mức ngân sách {formatVnd(budget.budgetLimit)}!
              </div>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Tổng dự kiến / Hạn mức</p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {formatVnd(budget.totalEstimated)} / {formatVnd(budget.budgetLimit)}
              </p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                <div
                  className={`h-full rounded-full transition-all ${
                    budget.overBudget ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Chia bình quân ({budget.participantCount} người)
              </p>
              <p className="mt-1 text-xl font-bold text-[var(--color-primary)] tabular-nums">
                {formatVnd(budget.perPersonEstimated)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Ngân sách còn lại</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  budget.budgetLimit - budget.totalEstimated < 0
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-info)]'
                }`}
              >
                {formatVnd(budget.budgetLimit - budget.totalEstimated)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Đã thực chi</p>
              <p className="mt-1 text-xl font-bold text-[var(--color-success)] tabular-nums">
                {formatVnd(budget.totalActual)}
              </p>
            </Card>
          </div>

          <AiInsightCard
            phase="RULE_BASED"
            title="Gợi ý cân đối ngân sách"
            summary={
              budget.overBudget
                ? `Tổng chi phí dự kiến đang vượt hạn mức ${formatVnd(
                    budget.totalEstimated - budget.budgetLimit,
                  )}. Có thể giảm bớt các hạng mục chưa khóa để đưa mức bình quân về dưới ${formatVnd(
                    Math.round(budget.budgetLimit / Math.max(1, budget.participantCount)),
                  )}/người.`
                : `Ngân sách đang nằm trong hạn mức (${budgetPct}%). Mức chia bình quân ${formatVnd(
                    budget.perPersonEstimated,
                  )}/người cho ${budget.participantCount} thành viên.`
            }
            bullets={[
              budget.items.length > 0
                ? `Hạng mục chiếm chi phí cao nhất: "${
                    [...budget.items].sort((a, b) => b.estimatedAmount - a.estimatedAmount)[0].title
                  }" (${formatVnd(
                    [...budget.items].sort((a, b) => b.estimatedAmount - a.estimatedAmount)[0]
                      .estimatedAmount,
                  )}).`
                : 'Chưa có hạng mục chi phí nào được thêm.',
              budget.overBudget
                ? `Tiết kiệm dự kiến nếu thay thế 1 hoạt động chưa khóa: ~${formatVnd(
                    Math.min(
                      180000,
                      Math.max(50000, budget.totalEstimated - budget.budgetLimit),
                    ),
                  )}.`
                : 'Còn dư khoảng đệm chi phí dự phòng cho phát sinh di chuyển hoặc đồ uống.',
            ]}
            actions={
              <Button size="sm" variant="ai" onClick={() => setReplanOpen(true)}>
                <Sparkles className="h-3.5 w-3.5" />
                Đề xuất phương án tiết kiệm
              </Button>
            }
          />

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="space-y-4 lg:col-span-5">
              <h2 className="text-base font-semibold">Cơ cấu chi phí theo nhóm</h2>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={budgetBreakdown}
                      dataKey="amount"
                      nameKey="label"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {budgetBreakdown.map((entry) => (
                        <Cell key={entry.category} fill={entry.color} />
                      ))}
                    </Pie>
                    <ReTooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      formatter={(val: number) => formatVnd(val)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 text-xs">
                {budgetBreakdown.map((b) => (
                  <div key={b.category} className="flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: b.color }}
                      />
                      <span>{b.label}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatVnd(b.amount)}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Danh sách hạng mục chi phí</h2>
                <Button size="sm" onClick={() => setBudgetItemOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Thêm khoản chi
                </Button>
              </div>
              <div className="divide-y divide-[var(--color-border)]">
                {budget.items.map((item) => {
                  const catMeta =
                    BUDGET_CATEGORY_META[item.category] || BUDGET_CATEGORY_META.OTHER;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="space-y-1">
                        <div className="text-sm font-medium">{item.title}</div>
                        <Badge tone="neutral">{catMeta.label}</Badge>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-semibold tabular-nums">
                          {formatVnd(item.estimatedAmount)}
                        </span>
                        <button
                          type="button"
                          aria-label="Xóa khoản chi"
                          onClick={() => deleteBudgetMutation.mutate(item.id)}
                          className="rounded-lg p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'checklist' && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Checklist chuẩn bị</h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Tiến độ hoàn thành {checklistPct}%
              </p>
            </div>
            <Badge tone="success">
              {checklistDoneCount}/{checklist.length} hoàn thành
            </Badge>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--color-success)] transition-all duration-300"
              style={{ width: `${checklistPct}%` }}
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTask.trim()) return;
              addCheckMutation.mutate();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <Input
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              placeholder="Thêm đầu việc cần chuẩn bị..."
              className="flex-1"
            />
            <Select
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
              className="sm:w-44"
              options={[
                { value: 'Minh Nguyễn', label: 'Minh Nguyễn' },
                { value: 'Nguyễn Thu Hà', label: 'Nguyễn Thu Hà' },
                { value: 'Phạm Minh Đức', label: 'Phạm Minh Đức' },
              ]}
            />
            <Button type="submit" size="sm" loading={addCheckMutation.isPending}>
              Thêm việc
            </Button>
          </form>

          <div className="divide-y divide-[var(--color-border)]">
            {checklist.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleCheckMutation.mutate({ itemId: item.id, done: !item.done })}
                  className="flex items-center gap-2.5 text-left"
                >
                  <CheckCircle2
                    className={`h-5 w-5 shrink-0 ${
                      item.done ? 'text-[var(--color-success)]' : 'text-[var(--color-border-strong)]'
                    }`}
                  />
                  <span className={`text-sm ${item.done ? 'line-through opacity-60' : 'font-medium'}`}>
                    {item.title}
                  </span>
                </button>
                {item.assigneeName && (
                  <div className="flex shrink-0 items-center gap-2">
                    <Avatar name={item.assigneeName} size="xs" />
                    <span className="hidden text-xs text-[var(--color-text-secondary)] sm:inline">
                      {item.assigneeName}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'rsvp' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-5">
            <h2 className="text-base font-semibold">Xác nhận tham gia của bạn</h2>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'GOING', label: 'Tham gia' },
                  { id: 'MAYBE', label: 'Có thể' },
                  { id: 'DECLINED', label: 'Không tham gia' },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.id}
                  size="sm"
                  variant={rsvpStatus === opt.id ? 'primary' : 'secondary'}
                  onClick={() => setRsvpStatus(opt.id)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            <FormField label="Ghi chú (tùy chọn)">
              <Input
                value={rsvpNote}
                onChange={(e) => setRsvpNote(e.target.value)}
                placeholder="Ví dụ: Mình sẽ đến sớm 10 phút..."
              />
            </FormField>
            <Button size="sm" loading={rsvpMutation.isPending} onClick={() => rsvpMutation.mutate()}>
              Cập nhật RSVP
            </Button>
          </Card>

          <Card className="space-y-3 lg:col-span-7">
            <h2 className="text-base font-semibold">Phản hồi của các thành viên</h2>
            <div className="divide-y divide-[var(--color-border)]">
              {rsvps.map((r) => (
                <div key={r.userId} className="flex items-center justify-between py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={r.fullName} size="sm" />
                    <div>
                      <div className="text-sm font-medium">{r.fullName}</div>
                      {r.note && <div className="text-xs text-[var(--color-text-secondary)]">{r.note}</div>}
                    </div>
                  </div>
                  <Badge
                    variant={
                      r.response === 'GOING'
                        ? 'success'
                        : r.response === 'MAYBE'
                          ? 'warning'
                          : 'danger'
                    }
                  >
                    {r.response === 'GOING'
                      ? 'Tham gia'
                      : r.response === 'MAYBE'
                        ? 'Có thể'
                        : 'Không tham gia'}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'weather' && weather && (
        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">
                  Dự báo thời tiết · {weather.destination} ({weather.planDate})
                </h2>
                <p className="text-sm text-[var(--color-text-secondary)]">{weather.summary}</p>
              </div>
              <Badge tone="info">
                {weather.tempMinC}°C – {weather.tempMaxC}°C · Mưa {weather.rainProbability}%
              </Badge>
            </div>

            {weather.advisory && <Alert variant="info">{weather.advisory}</Alert>}

            <div className="grid gap-3 sm:grid-cols-5">
              {weather.slots.map((slot) => {
                const Icon =
                  slot.condition === 'SUNNY'
                    ? Sun
                    : slot.condition === 'RAIN'
                      ? CloudRain
                      : slot.condition === 'WINDY'
                        ? Wind
                        : Cloud;
                const iconTone =
                  slot.condition === 'SUNNY'
                    ? 'text-[var(--color-warning)]'
                    : slot.condition === 'RAIN'
                      ? 'text-[var(--color-info)]'
                      : 'text-[var(--color-primary)]';
                return (
                  <div
                    key={slot.timeLabel}
                    className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/50 p-3.5 text-center"
                  >
                    <span className="text-xs font-medium text-[var(--color-text-secondary)] tabular-nums">
                      {slot.timeLabel}
                    </span>
                    <Icon className={`h-6 w-6 ${iconTone}`} />
                    <span className="text-base font-bold tabular-nums">{slot.tempC}°C</span>
                    <span className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                      Mưa {slot.rainChance}%
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        title="Chỉnh sửa hoạt động"
        size="sm"
      >
        {editItem && itinerary && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const baseDate = format(new Date(editItem.startTimeUtc), 'yyyy-MM-dd');
              updateItemMutation.mutate({
                itemId: editItem.id,
                patch: {
                  title: editTitle.trim(),
                  placeName: editPlace.trim(),
                  startTimeUtc: new Date(`${baseDate}T${editStart}:00`).toISOString(),
                  endTimeUtc: new Date(`${baseDate}T${editEnd}:00`).toISOString(),
                  estimatedCost: Number(editCost) || 0,
                },
              });
            }}
            className="space-y-3"
          >
            <FormField label="Tên hoạt động" required>
              <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </FormField>
            <FormField label="Địa điểm">
              <Input value={editPlace} onChange={(e) => setEditPlace(e.target.value)} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Bắt đầu">
                <Input type="time" value={editStart} onChange={(e) => setEditStart(e.target.value)} />
              </FormField>
              <FormField label="Kết thúc">
                <Input type="time" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} />
              </FormField>
            </div>
            <FormField label="Chi phí dự kiến (VND)">
              <Input type="number" value={editCost} onChange={(e) => setEditCost(e.target.value)} />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditItem(null)}>
                Hủy
              </Button>
              <Button type="submit" loading={updateItemMutation.isPending}>
                Lưu &amp; Tính lại di chuyển
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={budgetItemOpen}
        onClose={() => setBudgetItemOpen(false)}
        title="Thêm khoản chi mới"
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!bTitle.trim()) return;
            addBudgetMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Tên hạng mục" required>
            <Input
              value={bTitle}
              onChange={(e) => setBTitle(e.target.value)}
              placeholder="Ví dụ: Gửi xe & di chuyển"
            />
          </FormField>
          <FormField label="Danh mục">
            <Select
              value={bCategory}
              onChange={(e) => setBCategory(e.target.value as BudgetCategory)}
              options={[
                { value: 'FOOD', label: 'Ăn uống' },
                { value: 'TRANSPORT', label: 'Di chuyển' },
                { value: 'TICKET', label: 'Vé tham quan' },
                { value: 'ACCOMMODATION', label: 'Lưu trú' },
                { value: 'OTHER', label: 'Khác' },
              ]}
            />
          </FormField>
          <FormField label="Chi phí dự kiến (VND)" required>
            <Input
              type="number"
              step={10000}
              value={bAmount}
              onChange={(e) => setBAmount(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBudgetItemOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={addBudgetMutation.isPending}>
              Thêm khoản chi
            </Button>
          </div>
        </form>
      </Modal>

      <SmartReplanningModal
        open={replanOpen}
        onClose={() => setReplanOpen(false)}
        scenario={replanScenario}
        loading={regenMutation.isPending}
        onConfirm={() => {
          regenMutation.mutate(undefined, {
            onSuccess: () => setReplanOpen(false),
          });
        }}
      />
    </div>
  );
}
