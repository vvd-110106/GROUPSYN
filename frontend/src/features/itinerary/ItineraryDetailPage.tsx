import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Cloud,
  CloudRain,
  GripVertical,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Wind,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip as ReTooltip } from 'recharts';
import { AiInsightCard, SmartReplanningModal, type ReplanScenario } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveItineraryCover, resolvePlaceMedia } from '@/components/media/mediaCatalog';
import { env } from '@/app/env';
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  ModalCancelButton,
  PaginatedList,
  Select,
  Skeleton,
  Tabs,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import type { BudgetCategory, BudgetItemDto, BudgetSummaryDto, ItineraryItemDto, RsvpResponse } from '@/types/itinerary';
import { formatVnd } from '@/utils/format';
import { itineraryClock, itineraryInstant } from '@/utils/itineraryTime';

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

function amountError(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    return 'Nhập số nguyên từ 0 đến 9.007.199.254.740.991 đồng.';
  }
}

export function ItineraryDetailPage() {
  const { itineraryId } = useParams();
  const id = Number(itineraryId);
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('timeline');
  const [dragId, setDragId] = useState<number | null>(null);

  const [editItem, setEditItem] = useState<ItineraryItemDto | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPlace, setEditPlace] = useState('');
  const [editStart, setEditStart] = useState('09:00');
  const [editEnd, setEditEnd] = useState('10:30');
  const [editCost, setEditCost] = useState('0');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const editSubmitting = useRef(false);

  const [budgetItemOpen, setBudgetItemOpen] = useState(false);
  const [budgetSettingsOpen, setBudgetSettingsOpen] = useState(false);
  const [bEditId, setBEditId] = useState<number | null>(null);
  const [bTitle, setBTitle] = useState('');
  const [bCategory, setBCategory] = useState<BudgetCategory>('FOOD');
  const [bAmount, setBAmount] = useState('');
  const [bActual, setBActual] = useState('');
  const [bLimit, setBLimit] = useState('');
  const [bCount, setBCount] = useState('1');
  const budgetSubmitting = useRef(false);
  const [validateBudget, setValidateBudget] = useState(false);
  const titleError = !bTitle.trim() ? 'Vui lòng nhập tên hạng mục.' : undefined;
  const estimateError = bAmount === '' ? undefined : amountError(bAmount);
  const actualError = bActual === '' ? undefined : amountError(bActual);
  const limitError = amountError(bLimit);
  const countError = /^\d+$/.test(bCount) && Number(bCount) >= 1 && Number(bCount) <= 32767
    ? undefined : 'Nhập số người là số nguyên từ 1 đến 32.767.';

  const [newTask, setNewTask] = useState('');
  const [newAssignee, setNewAssignee] = useState('');

  const [rsvpStatus, setRsvpStatus] = useState<RsvpResponse>('GOING');
  const [rsvpNote, setRsvpNote] = useState('');
  const [replanOpen, setReplanOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removeActivity, setRemoveActivity] = useState<ItineraryItemDto | null>(null);
  const [removeExpense, setRemoveExpense] = useState<{ id: number; title: string } | null>(null);

  const { data: itinerary, isPending, error: planError } = useQuery({
    queryKey: ['itinerary', id],
    queryFn: () => itinerariesApi.detail(id),
    retry: false,
  });
  const realPlan = typeof itinerary?.canConfirm === 'boolean';
  const demoExtras = env.apiMode === 'mock' && !!itinerary && !realPlan;
  const { data: budget, error: budgetError, isPending: budgetLoading, refetch: reloadBudget } = useQuery({
    queryKey: ['itinerary-budget', id],
    queryFn: () => itinerariesApi.budget(id),
    enabled: !!itinerary,
    retry: false,
  });
  const { data: checklist = [] } = useQuery({
    queryKey: ['itinerary-checklist', id],
    queryFn: () => itinerariesApi.checklist(id),
    enabled: demoExtras,
  });
  const { data: rsvps = [] } = useQuery({
    queryKey: ['itinerary-rsvps', id],
    queryFn: () => itinerariesApi.rsvps(id),
    enabled: demoExtras,
  });
  const { data: weather } = useQuery({
    queryKey: ['itinerary-weather', id],
    queryFn: () => itinerariesApi.weather(id),
    enabled: demoExtras,
  });

  const budgetBreakdown = useMemo(() => {
    if (!budget) return [];
    const grouped: Record<string, number> = {};
    for (const item of budget.items) {
      if (item.estimatedAmount != null && item.estimatedAmount > 0) {
        grouped[item.category] = (grouped[item.category] || 0) + item.estimatedAmount;
      }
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

  const lockMutation = useMutation({
    mutationFn: ({ itemId, locked }: { itemId: number; locked: boolean }) =>
      itinerariesApi.toggleLock(id, itemId, locked),
    onSuccess: async (saved, vars) => {
      await queryClient.cancelQueries({ queryKey: ['itinerary', id] });
      queryClient.setQueryData(['itinerary', id], saved);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.info(vars.locked ? 'Đã khóa hoạt động này.' : 'Đã mở khóa hoạt động.');
    },
    onError: (error) => toast.error(error.message),
  });

  const reorderMutation = useMutation({
    mutationFn: (itemIds: number[]) => itinerariesApi.reorderItems(id, itemIds),
    onSuccess: (saved) => {
      queryClient.setQueryData(['itinerary', id], saved);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.success('Đã cập nhật thứ tự hoạt động.');
    },
    onError: (error) => toast.error(error.message),
  });

  const updateItemMutation = useMutation({
    mutationFn: ({ itemId, patch }: { itemId: number; patch: Partial<ItineraryItemDto> }) =>
      itinerariesApi.updateItem(id, itemId, patch),
    onSuccess: (saved) => {
      queryClient.setQueryData(['itinerary', id], saved);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.success('Đã cập nhật hoạt động.');
      setEditItem(null);
    },
    onSettled: () => { editSubmitting.current = false; },
  });

  const confirmPlan = useMutation({
    mutationFn: () => itinerariesApi.confirm(id),
    onSuccess: (saved) => {
      queryClient.setQueryData(['itinerary', id], saved);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.success('Đã xác nhận lịch trình.');
    },
  });

  const regenMutation = useMutation({
    mutationFn: () => itinerariesApi.regenerateUnlocked(id),
    onSuccess: async ({ plan, message }) => {
      await queryClient.cancelQueries({ queryKey: ['itinerary', id] });
      queryClient.setQueryData(['itinerary', id], plan);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.success(message === 'OK' ? 'Đã tạo lại phần chưa khóa.' : message);
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ['itinerary', id] });
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (itemId: number) => itinerariesApi.removeItem(id, itemId),
    onSuccess: (saved) => {
      queryClient.setQueryData(['itinerary', id], saved);
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.info('Đã xóa hoạt động khỏi lịch trình.');
    },
  });
  const timelineBusy = lockMutation.isPending || regenMutation.isPending || reorderMutation.isPending
    || updateItemMutation.isPending || removeItemMutation.isPending || confirmPlan.isPending;
  const timelineReadOnly = itinerary?.status === 'COMPLETED' || itinerary?.status === 'CANCELLED';
  const budgetReadOnly = itinerary?.status === 'CANCELLED';
  const unlockedCount = itinerary?.items.filter((item) => !item.locked).length ?? 0;

  async function displayBudget(updated: BudgetSummaryDto) {
    await queryClient.cancelQueries({ queryKey: ['itinerary-budget', id] });
    queryClient.setQueryData(['itinerary-budget', id], updated);
  }

  const saveBudgetItem = useMutation({
    mutationFn: () =>
      itinerariesApi.saveBudgetItem(id, bEditId, {
        title: bTitle.trim(),
        category: bCategory,
        estimatedAmount: bAmount === '' ? null : Number(bAmount),
        actualAmount: bActual === '' ? null : Number(bActual),
      }),
    onSuccess: async (updated) => {
      await displayBudget(updated);
      toast.success(bEditId == null ? 'Đã thêm khoản chi.' : 'Đã cập nhật khoản chi.');
      setBudgetItemOpen(false);
    },
    onSettled: () => { budgetSubmitting.current = false; },
  });

  const deleteBudgetMutation = useMutation({
    mutationFn: (itemId: number) => itinerariesApi.removeBudgetItem(id, itemId),
    onSuccess: async (updated) => {
      await displayBudget(updated);
      toast.info('Đã xóa khoản chi.');
    },
  });

  const updateBudgetSettings = useMutation({
    mutationFn: () => itinerariesApi.updateBudgetConfig(id, { budgetLimit: Number(bLimit), participantCount: Number(bCount) }),
    onSuccess: async (updated) => {
      await displayBudget(updated);
      toast.success('Đã cập nhật ngân sách.');
      setBudgetSettingsOpen(false);
    },
    onSettled: () => { budgetSubmitting.current = false; },
  });

  function openBudgetItem(item?: BudgetItemDto) {
    setValidateBudget(false);
    saveBudgetItem.reset();
    setBEditId(item?.id ?? null);
    setBTitle(item?.title ?? '');
    setBCategory(item?.category ?? 'FOOD');
    setBAmount(item?.estimatedAmount == null ? '' : String(item.estimatedAmount));
    setBActual(item?.actualAmount == null ? '' : String(item.actualAmount));
    setBudgetItemOpen(true);
  }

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
    if (!itinerary || timelineBusy) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= itinerary.items.length) return;
    const arr = [...itinerary.items];
    const [moved] = arr.splice(index, 1);
    arr.splice(nextIdx, 0, moved);
    reorderMutation.mutate(arr.map((i) => i.id));
  }

  function handleDrop(targetId: number) {
    if (!itinerary || timelineBusy || dragId === null || dragId === targetId) return;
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
    updateItemMutation.reset();
    setEditErrors({});
    setEditItem(item);
    setEditTitle(item.title);
    setEditPlace(item.placeName || '');
    setEditStart(itineraryClock(item.startTimeUtc));
    setEditEnd(itineraryClock(item.endTimeUtc));
    setEditCost(String(item.estimatedCost));
  }

  const budgetPct = budget?.usagePercent ?? 0;
  const checklistDoneCount = checklist.filter((c) => c.done).length;
  const checklistPct = checklist.length
    ? Math.round((checklistDoneCount / checklist.length) * 100)
    : 0;
  const replanScenario = useMemo<ReplanScenario | null>(() => {
    if (!itinerary) return null;
    const lockedCount = itinerary.items.filter((i) => i.locked).length;
    const unlockedCount = itinerary.items.length - lockedCount;
    const rainHigh = Boolean(weather && weather.rainProbability >= 50);

    let triggerLabel = 'Điều chỉnh lịch trình';
    let reason = 'Xem lại các hoạt động chưa khóa.';
    if (budget?.overBudget) {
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
  }, [itinerary, weather, budget]);

  if (isPending) return <p role="status">Đang tải lịch trình…</p>;
  if (planError) return <Alert tone="danger">{planError.message}</Alert>;

  return (
    <div className="min-w-0 space-y-5">
      <Breadcrumb
        items={[
          { label: 'Lịch trình AI', to: ROUTES.ITINERARIES },
          { label: itinerary?.title || `Lịch trình #${id}` },
        ]}
      />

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
                <h1 className="gs-page-title">
                  {itinerary?.title || 'Chi tiết lịch trình'}
                </h1>
                {realPlan && (
                  <Badge tone={
                    itinerary?.status === 'CONFIRMED' ? 'success'
                      : itinerary?.status === 'COMPLETED' ? 'primary'
                        : itinerary?.status === 'CANCELLED' ? 'neutral' : 'warning'
                  }>
                    {itinerary?.status === 'CONFIRMED' ? 'Đã xác nhận'
                      : itinerary?.status === 'COMPLETED' ? 'Đã hoàn thành'
                        : itinerary?.status === 'CANCELLED' ? 'Đã hủy' : 'Bản nháp'}
                  </Badge>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-200 sm:text-sm">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-indigo-300" />
                  {itinerary?.destination || 'Chưa có điểm đến'}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar className="h-3.5 w-3.5 text-indigo-300" />
                  Ngày {itinerary?.planDate}
                </span>
                <span>{itinerary?.items.length || 0} hoạt động</span>
              </div>
            </div>

            {realPlan && itinerary?.canConfirm && itinerary.status === 'DRAFT' && (
              <Button variant="ai" size="sm" disabled={timelineBusy} onClick={() => setConfirmOpen(true)}>Xác nhận lịch trình</Button>
            )}
            {demoExtras && <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setReplanOpen(true)}>
                <Sparkles className="h-4 w-4 text-[var(--color-ai-accent)]" />
                Đề xuất điều chỉnh
              </Button>
              <Button
                variant="ai"
                size="sm"
                loading={regenMutation.isPending}
                disabled={timelineBusy || unlockedCount === 0}
                onClick={() => setReplanOpen(true)}
              >
                <RefreshCw className="h-4 w-4" />
                Tạo lại phần chưa khóa (AI)
              </Button>
            </div>}
          </div>
        </div>
      </Card>

      {itinerary && <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'timeline', label: 'Lịch trình' },
          { key: 'budget', label: 'Ngân sách' },
          ...(demoExtras ? [
            { key: 'checklist', label: `Checklist (${checklist.length})` },
            { key: 'rsvp', label: `RSVP (${rsvps.length})` },
            { key: 'weather', label: 'Thời tiết' },
          ] : []),
        ]}
      />}

      {tab === 'timeline' && itinerary && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--color-text-secondary)]">
                Giờ Việt Nam. Khoảng trống giữa hai hoạt động chưa tính thời gian di chuyển.
              </p>
              {realPlan && !timelineReadOnly && (
                <Button variant="ai" size="sm" loading={regenMutation.isPending}
                  disabled={timelineBusy || unlockedCount === 0} onClick={() => setReplanOpen(true)}>
                  <RefreshCw className="h-4 w-4" />
                  Tạo lại phần chưa khóa
                </Button>
              )}
            </div>
            {timelineReadOnly && (
              <Alert tone="info">
                {itinerary.status === 'COMPLETED'
                  ? 'Lịch trình đã hoàn thành nên không thể thay đổi danh sách hoạt động. Bạn vẫn có thể ghi nhận chi tiêu thực tế ở tab Ngân sách.'
                  : 'Lịch trình đã hủy nên hoạt động và ngân sách được giữ lại ở chế độ chỉ xem.'}
              </Alert>
            )}

            {demoExtras && (budget?.overBudget || (weather && weather.rainProbability >= 50)) && (
              <AiInsightCard
                withMascot
                phase="MVP_ACTIVE"
                title="AI Smart Replanning · Phát hiện điểm cần tối ưu"
                summary={
                  budget?.overBudget
                      ? 'Chi phí dự kiến đang vượt hạn mức ngân sách đã đặt.'
                      : 'Thời tiết có khả năng mưa — nên cân nhắc hoạt động trong nhà.'
                }
                actions={
                  <Button size="sm" variant="ai" disabled={timelineBusy || unlockedCount === 0} onClick={() => setReplanOpen(true)}>
                    <Sparkles className="h-3.5 w-3.5" />
                    So sánh phương án thay thế
                  </Button>
                }
              />
            )}

            <PaginatedList key={id} items={itinerary.items} pageSize={5} label="Phân trang hoạt động lịch trình">
              {(visibleItems, firstIndex) => (
                <div className="space-y-4" aria-busy={regenMutation.isPending}>
                  {visibleItems.map((item, index) => {
                    if (regenMutation.isPending && !item.locked) {
                      return (
                        <div key={item.id} className="space-y-3 rounded-2xl border border-[var(--color-border)] p-4"
                          aria-label={`Đang tạo lại ${item.title}`}>
                          <Skeleton className="h-6 w-2/3" />
                          <Skeleton className="h-4 w-1/2" />
                        </div>
                      );
                    }
                    const idx = firstIndex + index;
                    const next = itinerary.items[idx + 1];
                    const gap = next && Math.floor((Date.parse(next.startTimeUtc) - Date.parse(item.endTimeUtc)) / 60_000);
                    const itemMedia = resolvePlaceMedia({
                      name: item.placeName || item.title,
                      category: item.category,
                      imageUrl: item.thumbnailUrl,
                      imageSource: item.imageSource,
                    });

                    return (
                      <div key={item.id} className="space-y-2">
                        <div
                          role="region"
                          aria-label={item.title}
                          draggable={!timelineBusy && !timelineReadOnly}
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
                                    {itineraryClock(item.startTimeUtc)} – {itineraryClock(item.endTimeUtc)}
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
                                {realPlan && item.dataSource && <p className="mt-1 text-xs">Nguồn: {item.dataSource}</p>}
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
                                  disabled={timelineBusy || timelineReadOnly || item.locked}
                                  onClick={() => { setEditErrors({}); openEditActivity(item); }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)] disabled:opacity-30"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Lên trên"
                                  disabled={timelineBusy || timelineReadOnly || idx === 0}
                                  onClick={() => moveItem(idx, -1)}
                                  className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)] disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Xuống dưới"
                                  disabled={timelineBusy || timelineReadOnly || idx === itinerary.items.length - 1}
                                  onClick={() => moveItem(idx, 1)}
                                  className="rounded-lg p-1.5 hover:bg-[var(--color-bg-elevated)] disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={item.locked ? 'Mở khóa' : 'Khóa hoạt động'}
                                  disabled={timelineBusy || timelineReadOnly}
                                  onClick={() => lockMutation.mutate({ itemId: item.id, locked: !item.locked })}
                                  className={`min-h-9 min-w-9 rounded-lg p-2.5 transition disabled:opacity-30 ${
                                    item.locked
                                      ? 'bg-[var(--color-brand-action)] text-white'
                                      : 'hover:bg-[var(--color-bg-elevated)]'
                                  }`}
                                >
                                  {item.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  aria-label="Xóa hoạt động"
                                  disabled={timelineBusy || timelineReadOnly || item.locked}
                                  onClick={() => setRemoveActivity(item)}
                                  className="rounded-lg p-1.5 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] disabled:opacity-30"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>

                        {next && Number.isFinite(gap) && (
                          <p className="ml-4 mt-2 rounded-xl border border-dashed border-[var(--color-border)] p-3 text-xs">
                            {gap >= 0 ? `Trống ${gap} phút` : `Chồng lịch ${-gap} phút`} trước hoạt động tiếp theo. Chưa có dữ liệu định tuyến.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </PaginatedList>
          </div>

          {realPlan ? (
            <Card className="h-fit space-y-2 lg:col-span-4">
              <h2 className="text-base font-semibold">Tổng quan kế hoạch</h2>
              <p className="text-sm">{itinerary.items.length} hoạt động</p>
              <p className="text-sm">Ước tính từ hoạt động {formatVnd(itinerary.items.reduce((sum, item) => sum + item.estimatedCost, 0))}</p>
              {budget && <p className="text-sm">Dự kiến từ khoản chi đã nhập {formatVnd(budget.totalEstimated)}</p>}
              {budgetError && <p role="alert">Không thể tải ngân sách.</p>}
              <p className="text-xs">Phân công, xác nhận tham gia và dự báo thời tiết chưa khả dụng.</p>
            </Card>
          ) : <Card className="h-fit space-y-4 lg:col-span-4">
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
              </div>
            {weather && (
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/60 p-3 text-xs">
                <div className="font-semibold">
                  Thời tiết dự kiến ({weather.tempMinC}°–{weather.tempMaxC}°C)
                </div>
                <p className="mt-1 text-[var(--color-text-secondary)]">{weather.summary}</p>
              </div>
            )}
          </Card>}
        </div>
      )}

      {tab === 'budget' && budgetLoading && <p role="status">Đang tải ngân sách…</p>}
      {tab === 'budget' && budgetError && (
        <Alert tone="danger">
          {budgetError.message}
          <Button size="sm" variant="secondary" className="ml-2" onClick={() => void reloadBudget()}>Thử lại</Button>
        </Alert>
      )}
      {tab === 'budget' && !budgetError && budget && (
        <div className="min-w-0 space-y-5 wrap-anywhere">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Ngân sách kế hoạch</h2>
            {!budgetReadOnly && (
              <Button variant="secondary" size="sm" onClick={() => {
                updateBudgetSettings.reset();
                setValidateBudget(false);
                setBLimit(String(budget.budgetLimit));
                setBCount(String(budget.participantCount));
                setBudgetSettingsOpen(true);
              }}>Thiết lập ngân sách</Button>
            )}
          </div>
          {budgetReadOnly && (
            <Alert tone="info">Lịch trình đã hủy nên ngân sách và các khoản chi đã phát sinh được giữ ở chế độ chỉ xem.</Alert>
          )}
          {budget.overBudget && (
            <Alert variant="warning">
              Tổng dự kiến đang vượt hạn mức ngân sách {formatVnd(budget.excessVnd ?? 0)}.
            </Alert>
          )}
          {budget.actualOverBudget && (
            <Alert tone="danger">
              Tổng chi tiêu thực tế đã vượt hạn mức ngân sách {formatVnd(budget.actualExcessVnd ?? Math.max(0, budget.totalActual - budget.budgetLimit))}.
            </Alert>
          )}
          {(budget.missingEstimateCount ?? 0) > 0 && (
            <Alert tone="info">Có {budget.missingEstimateCount} khoản chưa có giá dự kiến. Tổng dự kiến chỉ tính các khoản đã nhập giá.</Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Tổng dự kiến / Hạn mức</p>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {formatVnd(budget.totalEstimated)} / {formatVnd(budget.budgetLimit)}
              </p>
              {budget.usagePercent == null ? (
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Hạn mức bằng 0, chưa thể tính tỷ lệ.</p>
              ) : (
                <>
                  <p className="mt-2 text-xs">Dự kiến dùng {budgetPct.toLocaleString('vi-VN')}% hạn mức</p>
                  <div
                    role="progressbar"
                    aria-label="Mức sử dụng ngân sách"
                    aria-valuenow={Math.min(100, budgetPct)}
                    aria-valuetext={`${budgetPct.toLocaleString('vi-VN')}% hạn mức`}
                    className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]"
                  >
                    <div
                      className={`h-full rounded-full transition-all ${
                        budget.overBudget ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'
                      }`}
                      style={{ width: `${Math.min(100, budgetPct)}%` }}
                    />
                  </div>
                </>
              )}
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Chia bình quân ({budget.participantCount} người)
              </p>
              <p className="mt-1 text-xl font-bold text-[var(--color-primary)] tabular-nums">
                {formatVnd(budget.perPersonEstimated)}
              </p>
              {!!budget.remainderVnd && (
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  Dư {formatVnd(budget.remainderVnd)}. {budget.remainderVnd} người góp {formatVnd(budget.perPersonEstimated + 1)},
                  {' '}{budget.participantCount - budget.remainderVnd} người góp {formatVnd(budget.perPersonEstimated)}.
                </p>
              )}
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">{budget.overBudget ? 'Vượt hạn mức' : 'Ngân sách còn lại'}</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  budget.overBudget
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-info)]'
                }`}
              >
                {formatVnd((budget.overBudget ? budget.excessVnd : budget.remainingVnd) ?? 0)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Đã thực chi</p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${
                budget.actualOverBudget ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'
              }`}>
                {formatVnd(budget.totalActual)}
              </p>
              {budget.actualOverBudget ? (
                <p className="mt-1 text-xs text-[var(--color-danger)] tabular-nums">
                  Vượt thực chi {formatVnd(budget.actualExcessVnd ?? Math.max(0, budget.totalActual - budget.budgetLimit))}
                </p>
              ) : budget.budgetLimit > 0 && (
                <p className="mt-1 text-xs text-[var(--color-text-secondary)] tabular-nums">
                  Còn lại theo thực chi: {formatVnd(budget.actualRemainingVnd ?? Math.max(0, budget.budgetLimit - budget.totalActual))}
                </p>
              )}
            </Card>
          </div>

          {demoExtras && <AiInsightCard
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
                    [...budget.items].sort((a, b) => (b.estimatedAmount ?? 0) - (a.estimatedAmount ?? 0))[0].title
                  }" (${formatVnd(
                    [...budget.items].sort((a, b) => (b.estimatedAmount ?? 0) - (a.estimatedAmount ?? 0))[0]
                      .estimatedAmount ?? 0,
                  )}).`
                : 'Chưa có hạng mục chi phí nào được thêm.',
            ]}
            actions={
              <Button size="sm" variant="ai" onClick={() => setReplanOpen(true)}>
                <Sparkles className="h-3.5 w-3.5" />
                Đề xuất phương án tiết kiệm
              </Button>
            }
          />}

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="space-y-4 lg:col-span-5">
              <h2 className="text-base font-semibold">Cơ cấu chi phí theo nhóm</h2>
              {budgetBreakdown.length === 0 && <p className="text-sm">Chưa có chi phí dự kiến để phân nhóm.</p>}
              {budgetBreakdown.length > 0 && <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={budgetBreakdown}
                      isAnimationActive={false}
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
              </div>}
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Khoản chi</h2>
                {!budgetReadOnly && (
                  <Button size="sm" onClick={() => openBudgetItem()}>
                    <Plus className="h-4 w-4" />
                    Thêm khoản chi
                  </Button>
                )}
              </div>
              {budget.items.length === 0 ? <p className="text-sm">Chưa có khoản chi.</p> : (
                <PaginatedList key={id} items={budget.items} pageSize={8} label="Phân trang khoản chi">
                  {(visibleItems) => (
                      <div className="divide-y divide-[var(--color-border)]">
                        {visibleItems.map((item) => {
                          const catMeta =
                            BUDGET_CATEGORY_META[item.category] || BUDGET_CATEGORY_META.OTHER;
                          return (
                            <div
                              key={item.id}
                              role="region"
                              aria-label={item.title}
                              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="text-sm font-medium">{item.title}</div>
                                <Badge tone="neutral">{catMeta.label}</Badge>
                              </div>
                              <div className="flex min-w-0 flex-col gap-1 sm:items-end sm:text-right">
                                <span className="text-sm font-semibold tabular-nums">
                                  {item.estimatedAmount == null ? 'Chưa có giá' : `Dự kiến ${formatVnd(item.estimatedAmount)}`}
                                </span>
                                {item.actualAmount != null && <span className="text-sm tabular-nums">Thực chi {formatVnd(item.actualAmount)}</span>}
                              </div>
                              {!budgetReadOnly && (
                                <div className="col-start-2 row-span-2 row-start-1 flex items-center gap-1 sm:col-start-3 sm:row-span-1">
                                  <button type="button" aria-label="Sửa khoản chi" onClick={() => openBudgetItem(item)}
                                    className="rounded-lg p-3 hover:bg-[var(--color-bg-elevated)]">
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Xóa khoản chi"
                                    onClick={() => setRemoveExpense(item)}
                                    className="rounded-lg p-3 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                  )}
                </PaginatedList>
              )}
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
            <Input
              value={newAssignee}
              onChange={(event) => setNewAssignee(event.target.value)}
              placeholder="Người phụ trách (minh họa)"
              className="sm:w-44"
            />
            <Button type="submit" size="sm" loading={addCheckMutation.isPending}>
              Thêm việc
            </Button>
          </form>

          <PaginatedList key={id} items={checklist} pageSize={8} label="Phân trang việc cần làm">
            {(visibleItems) => (
              <div className="divide-y divide-[var(--color-border)]">
                {visibleItems.map((item) => (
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
            )}
          </PaginatedList>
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
        formValues={[editTitle, editPlace, editStart, editEnd, editCost]}
        preventClose={updateItemMutation.isPending}
        title="Chỉnh sửa hoạt động"
        size="sm"
      >
        {editItem && itinerary && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (editSubmitting.current || updateItemMutation.isPending) return;
              const nextErrors: Record<string, string> = {};
              let firstFocus = '';
              const trimmedTitle = editTitle.trim();
              if (!trimmedTitle || trimmedTitle.length > 200) {
                nextErrors.title = 'Vui lòng nhập tên hoạt động từ 1 đến 200 ký tự.';
                firstFocus = firstFocus || 'edit-activity-title';
              }
              const trimmedCost = editCost.trim();
              const costErr = amountError(trimmedCost);
              if (costErr) {
                nextErrors.cost = costErr;
                firstFocus = firstFocus || 'edit-activity-cost';
              }
              const start = itineraryInstant(itinerary.planDate, editStart);
              const end = editEnd === '00:00'
                ? new Date(Date.parse(itineraryInstant(itinerary.planDate, '00:00')) + 86_400_000).toISOString()
                : itineraryInstant(itinerary.planDate, editEnd);
              const startMs = Date.parse(start);
              const endMs = Date.parse(end);
              if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
                nextErrors.time = 'Giờ kết thúc phải sau giờ bắt đầu.';
                firstFocus = firstFocus || 'edit-activity-end';
              } else {
                const nowMs = Date.now();
                const oldStartMs = Date.parse(editItem.startTimeUtc);
                const oldEndMs = Date.parse(editItem.endTimeUtc);
                const timeChanged = startMs !== oldStartMs || endMs !== oldEndMs;
                if (timeChanged && oldStartMs <= nowMs) {
                  nextErrors.time = 'Không thể thay đổi thời gian của hoạt động đã bắt đầu hoặc đã diễn ra.';
                  firstFocus = firstFocus || 'edit-activity-start';
                } else if (timeChanged && startMs <= nowMs) {
                  nextErrors.time = 'Không thể dời hoạt động tương lai về thời điểm quá khứ hoặc hiện tại.';
                  firstFocus = firstFocus || 'edit-activity-start';
                }
              }
              if (Object.keys(nextErrors).length > 0) {
                setEditErrors(nextErrors);
                if (firstFocus) document.getElementById(firstFocus)?.focus();
                return;
              }
              setEditErrors({});
              editSubmitting.current = true;
              updateItemMutation.mutate({
                itemId: editItem.id,
                patch: {
                  title: trimmedTitle,
                  placeName: editPlace.trim(),
                  startTimeUtc: start,
                  endTimeUtc: end,
                  estimatedCost: Number(trimmedCost),
                },
              });
            }}
            className="space-y-3"
          >
            {updateItemMutation.error && <Alert tone="danger">{updateItemMutation.error.message}</Alert>}
            {editErrors.time && <Alert tone="danger">{editErrors.time}</Alert>}
            <FormField label="Tên hoạt động" htmlFor="edit-activity-title" required error={editErrors.title}>
              <Input id="edit-activity-title" maxLength={200} required value={editTitle}
                onChange={(e) => { setEditTitle(e.target.value); setEditErrors((p) => ({ ...p, title: '' })); }} />
            </FormField>
            <FormField label="Địa điểm" htmlFor="edit-activity-place">
              <Input id="edit-activity-place" maxLength={200} value={editPlace} onChange={(e) => setEditPlace(e.target.value)} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Bắt đầu (giờ Việt Nam)" htmlFor="edit-activity-start" required>
                <Input id="edit-activity-start" type="time" required value={editStart}
                  onChange={(e) => { setEditStart(e.target.value); setEditErrors((p) => ({ ...p, time: '' })); }} />
              </FormField>
              <FormField label="Kết thúc (giờ Việt Nam)" htmlFor="edit-activity-end" required>
                <Input id="edit-activity-end" type="time" required value={editEnd}
                  onChange={(e) => { setEditEnd(e.target.value); setEditErrors((p) => ({ ...p, time: '' })); }} />
              </FormField>
            </div>
            <FormField label="Chi phí dự kiến (VND)" htmlFor="edit-activity-cost" required error={editErrors.cost}>
              <Input id="edit-activity-cost" inputMode="numeric" required value={editCost}
                onChange={(e) => { setEditCost(e.target.value); setEditErrors((p) => ({ ...p, cost: '' })); }} />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <ModalCancelButton />
              <Button type="submit" loading={updateItemMutation.isPending}>
                Lưu hoạt động
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={budgetItemOpen}
        onClose={() => setBudgetItemOpen(false)}
        formValues={[bTitle, bCategory, bAmount, bActual]}
        preventClose={saveBudgetItem.isPending}
        title={bEditId == null ? 'Thêm khoản chi mới' : 'Sửa khoản chi'}
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setValidateBudget(true);
            if (budgetSubmitting.current || titleError || estimateError || actualError) return;
            budgetSubmitting.current = true;
            saveBudgetItem.mutate();
          }}
          noValidate
          className="space-y-4"
        >
          {saveBudgetItem.error && <Alert tone="danger">{saveBudgetItem.error.message}</Alert>}
          <FormField label="Tên hạng mục" htmlFor="budget-expense-title" required error={validateBudget ? titleError : undefined}>
            <Input
              id="budget-expense-title"
              maxLength={200}
              required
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
          <FormField label="Chi phí dự kiến (VND)" htmlFor="budget-estimated" error={validateBudget ? estimateError : undefined}>
            <Input
              id="budget-estimated"
              inputMode="numeric"
              value={bAmount}
              onChange={(e) => setBAmount(e.target.value)}
            />
          </FormField>
          <p className="text-xs text-[var(--color-text-secondary)]">Để trống nếu chưa biết giá. Nhập 0 nếu khoản này miễn phí.</p>
          <FormField label="Thực chi (VND)" htmlFor="budget-actual" error={validateBudget ? actualError : undefined}>
            <Input id="budget-actual" inputMode="numeric"
              value={bActual} onChange={(e) => setBActual(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ModalCancelButton />
            <Button type="submit" loading={saveBudgetItem.isPending}>
              {bEditId == null ? 'Thêm khoản chi' : 'Lưu khoản chi'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={budgetSettingsOpen} onClose={() => setBudgetSettingsOpen(false)} title="Thiết lập ngân sách"
        formValues={[bLimit, bCount]} preventClose={updateBudgetSettings.isPending} size="sm">
        <form className="space-y-4" noValidate onSubmit={(e) => {
          e.preventDefault();
          setValidateBudget(true);
          if (budgetSubmitting.current || limitError || countError) return;
          budgetSubmitting.current = true;
          updateBudgetSettings.mutate();
        }}>
          {updateBudgetSettings.error && <Alert tone="danger">{updateBudgetSettings.error.message}</Alert>}
          <FormField label="Hạn mức (VND)" htmlFor="budget-limit" required error={validateBudget ? limitError : undefined}>
            <Input id="budget-limit" inputMode="numeric"
              required value={bLimit} onChange={(e) => setBLimit(e.target.value)} />
          </FormField>
          <FormField label="Số người chia" htmlFor="budget-participants" required error={validateBudget ? countError : undefined}>
            <Input id="budget-participants" inputMode="numeric"
              required value={bCount} onChange={(e) => setBCount(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ModalCancelButton />
            <Button type="submit" loading={updateBudgetSettings.isPending}>Lưu thiết lập</Button>
          </div>
        </form>
      </Modal>

      {realPlan ? <ConfirmDialog
        open={replanOpen}
        onClose={() => setReplanOpen(false)}
        title="Tạo lại hoạt động?"
        description={`AI sẽ đề xuất nội dung mới trong khung giờ của ${unlockedCount} hoạt động chưa khóa. Các hoạt động đã khóa được giữ nguyên.`}
        variant="ai"
        confirmLabel="Tạo lại phần chưa khóa"
        cancelLabel="Giữ lịch trình hiện tại"
        confirmDisabled={timelineBusy || unlockedCount === 0}
        onConfirm={() => regenMutation.mutateAsync()}
      /> : <SmartReplanningModal
        open={replanOpen}
        onClose={() => setReplanOpen(false)}
        scenario={replanScenario}
        itineraryName={itinerary?.title ?? 'lịch trình này'}
        onConfirm={() => regenMutation.mutateAsync()}
      />}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Xác nhận lịch trình"
        description="Kiểm tra các hoạt động và giờ thực hiện trước khi xác nhận kế hoạch."
        confirmLabel="Xác nhận"
        variant="primary"
        onConfirm={() => confirmPlan.mutateAsync()}
      />
      <ConfirmDialog
        open={Boolean(removeActivity)}
        onClose={() => setRemoveActivity(null)}
        title={`Xóa hoạt động “${removeActivity?.title ?? ''}”?`}
        description="Hoạt động sẽ bị xóa khỏi lịch trình."
        confirmLabel="Xóa hoạt động"
        onConfirm={async () => { if (removeActivity) await removeItemMutation.mutateAsync(removeActivity.id); }}
      />
      <ConfirmDialog
        open={Boolean(removeExpense)}
        onClose={() => setRemoveExpense(null)}
        title={`Xóa khoản chi “${removeExpense?.title ?? ''}”?`}
        description="Khoản chi sẽ bị xóa và tổng ngân sách sẽ được tính lại."
        confirmLabel="Xóa khoản chi"
        onConfirm={async () => { if (removeExpense) await deleteBudgetMutation.mutateAsync(removeExpense.id); }}
      />
    </div>
  );
}
