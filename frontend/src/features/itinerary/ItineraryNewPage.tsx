import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AiStatePanel, AiStatusBadge, SyncyMascot } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA, resolvePlaceMedia } from '@/components/media/mediaCatalog';
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Input,
  Select,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import { formatVnd } from '@/utils/format';
import { itineraryInstant } from '@/utils/itineraryTime';

const WORKSPACE_TZ = 'Asia/Ho_Chi_Minh';
const INTEREST_TAGS = ['Cà phê', 'Ẩm thực', 'Nghệ thuật', 'Workshop', 'Ngoài trời', 'Chụp ảnh'];
const TIME_SLOTS = {
  day: { label: 'Cả ngày (08:30 – 17:30)', windowStart: '08:30', windowEnd: '17:30' },
  morning: { label: 'Buổi sáng (08:00 – 12:00)', windowStart: '08:00', windowEnd: '12:00' },
  afternoon: { label: 'Buổi chiều (13:30 – 18:00)', windowStart: '13:30', windowEnd: '18:00' },
  evening: { label: 'Buổi tối (18:00 – 22:00)', windowStart: '18:00', windowEnd: '22:00' },
} as const;

function vnDateStr(ms: number) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: WORKSPACE_TZ }).format(new Date(ms));
}

function defaultPlanSchedule(nowMs = Date.now()): { date: string; slot: keyof typeof TIME_SLOTS } {
  const today = vnDateStr(nowMs);
  for (const key of ['day', 'afternoon', 'evening'] as const) {
    if (Date.parse(itineraryInstant(today, TIME_SLOTS[key].windowStart)) > nowMs) {
      return { date: today, slot: key };
    }
  }
  return { date: vnDateStr(nowMs + 86_400_000), slot: 'day' };
}

const BUDGET_PRESETS = ['500000', '1000000', '1500000', '2000000'];

const CONTEXT_PRESETS = [
  {
    label: 'Cuối tuần thư giãn dưới 1 triệu',
    title: 'Cuối tuần thư giãn tại Hà Nội',
    budget: '1000000',
    tags: ['Cà phê', 'Nghệ thuật'],
    imageUrl: HERO_MEDIA.mainGroup,
  },
  {
    label: 'Team bonding sáng tạo nửa ngày',
    title: 'Team bonding & Workshop nhóm',
    budget: '1500000',
    tags: ['Workshop', 'Ẩm thực'],
    imageUrl: resolvePlaceMedia({ category: 'Giải trí' }).url,
  },
  {
    label: 'Học nhóm & cà phê yên tĩnh',
    title: 'Buổi học nhóm tập trung',
    budget: '500000',
    tags: ['Cà phê'],
    imageUrl: resolvePlaceMedia({ category: 'Cà phê' }).url,
  },
];

export function ItineraryNewPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const initialSchedule = useRef(defaultPlanSchedule());
  const [title, setTitle] = useState('');
  const [memberCount, setMemberCount] = useState('4');
  const [destination, setDestination] = useState('Hà Nội');
  const [planDate, setPlanDate] = useState(() => initialSchedule.current.date);
  const [timeSlot, setTimeSlot] = useState<keyof typeof TIME_SLOTS>(() => initialSchedule.current.slot);
  const slotTouched = useRef(false);
  const [groupId, setGroupId] = useState('');
  const [budgetLimit, setBudgetLimit] = useState('1200000');
  const [selectedTags, setSelectedTags] = useState<string[]>(['Cà phê', 'Ẩm thực']);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pendingPreset, setPendingPreset] = useState<(typeof CONTEXT_PRESETS)[number] | null>(null);
  const formValues = JSON.stringify([title, memberCount, destination, planDate, timeSlot, groupId, budgetLimit, selectedTags]);
  const initialFormValues = useRef(formValues);
  const generating = useRef(false);
  const presetFields = JSON.stringify([title, budgetLimit, selectedTags]);
  const initialPresetFields = useRef(presetFields);

  const { data: groups = [], isError: groupError } = useQuery({
    queryKey: ['groups'],
    queryFn: () => groupsApi.list(),
  });

  const generateMutation = useMutation({
    mutationFn: itinerariesApi.generate,
    onSuccess: ({ plan, message }) => {
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      toast.success(message === 'OK' ? 'Đã tạo bản nháp lịch trình.' : message);
      navigate(`/app/itineraries/${plan.id}`);
    },
    onError: (error) => {
      generating.current = false;
      setError(error.message);
    },
  });

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function applyPreset(preset: (typeof CONTEXT_PRESETS)[number]) {
    setTitle(preset.title);
    setBudgetLimit(preset.budget);
    setSelectedTags(preset.tags);
  }

  function choosePreset(preset: (typeof CONTEXT_PRESETS)[number]) {
    if (presetFields === JSON.stringify([preset.title, preset.budget, preset.tags])) return;
    if (presetFields === initialPresetFields.current) applyPreset(preset);
    else setPendingPreset(preset);
  }

  function clearFieldError(field: string) {
    setError('');
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (generating.current || generateMutation.isPending) return;

    const nowMs = Date.now();
    const todayInVn = vnDateStr(nowMs);
    const nextErrors: Record<string, string> = {};
    const focusOrder: Array<[string, string]> = [];
    const addErr = (key: string, id: string, msg: string) => {
      if (!nextErrors[key]) {
        nextErrors[key] = msg;
        focusOrder.push([key, id]);
      }
    };

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      addErr('title', 'itinerary-title', 'Vui lòng nhập tên kế hoạch tối thiểu 3 ký tự.');
    } else if (trimmedTitle.length > 200) {
      addErr('title', 'itinerary-title', 'Tên kế hoạch tối đa 200 ký tự.');
    }

    const trimmedMembers = memberCount.trim();
    if (!/^\d+$/.test(trimmedMembers) || Number(trimmedMembers) < 1 || Number(trimmedMembers) > 32767) {
      addErr('memberCount', 'itinerary-members', 'Số lượng thành viên phải là số nguyên từ 1 đến 32.767.');
    }

    const trimmedDest = destination.trim();
    if (!trimmedDest) {
      addErr('destination', 'itinerary-destination', 'Vui lòng nhập điểm đến hoặc khu vực.');
    } else if (trimmedDest.length > 200) {
      addErr('destination', 'itinerary-destination', 'Điểm đến tối đa 200 ký tự.');
    }

    const { windowStart, windowEnd } = TIME_SLOTS[timeSlot];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(planDate) || Number.isNaN(Date.parse(itineraryInstant(planDate, '00:00')))) {
      addErr('planDate', 'itinerary-date', 'Vui lòng chọn ngày thực hiện hợp lệ.');
    } else if (planDate < todayInVn) {
      addErr('planDate', 'itinerary-date', 'Không thể tạo lịch trình cho ngày trong quá khứ.');
    } else {
      const windowStartMs = Date.parse(itineraryInstant(planDate, windowStart));
      if (windowStartMs <= nowMs) {
        addErr('timeSlot', 'itinerary-window',
          'Khung giờ bắt đầu đã trôi qua hoặc trùng hiện tại. Vui lòng chọn khung giờ muộn hơn hoặc chọn ngày khác.');
      }
    }

    const trimmedBudget = budgetLimit.trim();
    if (trimmedBudget !== '' && (!/^\d+$/.test(trimmedBudget) || !Number.isSafeInteger(Number(trimmedBudget)))) {
      addErr('budgetLimit', 'itinerary-budget', 'Ngân sách phải là số nguyên từ 0 đến 9.007.199.254.740.991 đồng.');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      const first = focusOrder[0];
      setError(first ? nextErrors[first[0]] : 'Vui lòng kiểm tra lại thông tin kế hoạch.');
      if (first) document.getElementById(first[1])?.focus();
      return;
    }

    setFieldErrors({});
    setError('');
    generating.current = true;
    generateMutation.mutate({
      title: trimmedTitle,
      destination: trimmedDest,
      planDate,
      groupId: groupId ? Number(groupId) : undefined,
      budgetLimit: trimmedBudget === '' ? undefined : Number(trimmedBudget),
      participantCount: Number(trimmedMembers),
      windowStart,
      windowEnd,
      interests: selectedTags,
    });
  }

  function cancelPlan() {
    if (generateMutation.isPending) return;
    if (formValues === initialFormValues.current) navigate(ROUTES.ITINERARIES);
    else setCancelOpen(true);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumb
        items={[
          { label: 'Lịch trình AI', to: ROUTES.ITINERARIES },
          { label: 'Tạo kế hoạch mới' },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <SyncyMascot size="sm" mood="waving" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="gs-page-title">Tạo kế hoạch bằng AI</h1>
              <AiStatusBadge phase="MVP_ACTIVE" />
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Cung cấp số thành viên, điểm đến, ngày đi, khung giờ, ngân sách và sở thích — hệ thống
              sẽ đề xuất lịch trình tối ưu kèm dự toán chi phí.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          Gợi ý ngữ cảnh nhanh
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {CONTEXT_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => choosePreset(p)}
              className="group overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-left shadow-xs transition hover:border-[var(--color-ai-accent)]/50 hover:shadow-[var(--shadow-sm)]"
            >
              <SmartImage src={p.imageUrl} alt={p.label} aspect="16/9" zoomOnHover />
              <div className="space-y-1 p-3">
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-ai-accent)]">
                  <Sparkles className="h-3 w-3" />
                  Áp dụng mẫu
                </div>
                <div className="text-xs font-semibold text-[var(--color-text-primary)]">
                  {p.label}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <Card>
        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          {groupError && <Alert tone="danger">Không thể tải nhóm. Vui lòng tải lại trang trước khi tạo kế hoạch nhóm.</Alert>}
          {error && <Alert tone="danger">{error}</Alert>}

          {generateMutation.isError && (
            <AiStatePanel
              state="error"
              title="Không thể sinh lịch trình AI lúc này"
              description="Dịch vụ AI gặp sự cố tạm thời hoặc vượt hạn mức. Vui lòng thử lại."
              onRetry={() => generateMutation.reset()}
            />
          )}

          {generateMutation.isPending && (
            <AiStatePanel
              state="loading"
              title="Syncy AI đang tạo lịch trình cho bạn..."
              description="Đang chọn hoạt động, kiểm tra khung giờ và cân đối chi phí dự kiến…"
            />
          )}

          <FormField label="Tên kế hoạch" htmlFor="itinerary-title" required error={fieldErrors.title}>
            <Input
              id="itinerary-title"
              maxLength={200}
              value={title}
              onChange={(e) => { setTitle(e.target.value); clearFieldError('title'); }}
              placeholder="Ví dụ: Dạo phố & cà phê cuối tuần cùng nhóm"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Gắn với nhóm" htmlFor="itinerary-group">
              <Select
                id="itinerary-group"
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                options={[
                  { value: '', label: 'Kế hoạch cá nhân' },
                  ...groups.map((g) => ({ value: String(g.id), label: g.name })),
                ]}
              />
            </FormField>
            <FormField label="Số lượng thành viên" htmlFor="itinerary-members" required error={fieldErrors.memberCount}>
              <Input
                id="itinerary-members"
                inputMode="numeric"
                value={memberCount}
                onChange={(e) => { setMemberCount(e.target.value); clearFieldError('memberCount'); }}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Điểm đến / Khu vực" htmlFor="itinerary-destination" required error={fieldErrors.destination}>
              <Input
                id="itinerary-destination"
                maxLength={200}
                value={destination}
                onChange={(e) => { setDestination(e.target.value); clearFieldError('destination'); }}
                placeholder="Hà Nội, Đà Nẵng..."
              />
            </FormField>
            <FormField label="Ngày thực hiện" htmlFor="itinerary-date" required error={fieldErrors.planDate}>
              <Input
                id="itinerary-date"
                type="date"
                min={vnDateStr(Date.now())}
                required
                value={planDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setPlanDate(nextDate);
                  clearFieldError('planDate');
                  clearFieldError('timeSlot');
                  if (!slotTouched.current && nextDate) {
                    const today = vnDateStr(Date.now());
                    if (nextDate > today) {
                      setTimeSlot('day');
                    } else if (nextDate === today) {
                      const nextSlot = defaultPlanSchedule().slot;
                      setTimeSlot(nextSlot);
                    }
                  }
                }}
              />
            </FormField>
            <FormField label="Khung thời gian" htmlFor="itinerary-window" error={fieldErrors.timeSlot}>
              <Select
                id="itinerary-window"
                value={timeSlot}
                onChange={(e) => {
                  slotTouched.current = true;
                  setTimeSlot(e.target.value as keyof typeof TIME_SLOTS);
                  clearFieldError('timeSlot');
                }}
                options={Object.entries(TIME_SLOTS).map(([value, slot]) => ({ value, label: slot.label }))}
              />
            </FormField>
          </div>

          <FormField label="Ngân sách tối đa (VND)" htmlFor="itinerary-budget" error={fieldErrors.budgetLimit}>
            <div className="space-y-2">
              <Input
                id="itinerary-budget"
                inputMode="numeric"
                value={budgetLimit}
                onChange={(e) => { setBudgetLimit(e.target.value); clearFieldError('budgetLimit'); }}
              />
              <div className="flex flex-wrap gap-1.5">
                {BUDGET_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setBudgetLimit(val)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums transition ${
                      budgetLimit === val
                        ? 'bg-[var(--color-brand-action)] text-white'
                        : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)]'
                    }`}
                  >
                    {formatVnd(Number(val))}
                  </button>
                ))}
              </div>
            </div>
          </FormField>

          <FormField label="Sở thích ưu tiên">
            <div className="flex flex-wrap gap-2">
              {INTEREST_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-[var(--color-ai-action)] text-white'
                        : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </FormField>

          <p className="text-xs text-[var(--color-text-muted)]">
            Tùy chọn phương tiện di chuyển và ước tính chặng đi sẽ được bổ sung ở tính năng Di
            chuyển thông minh (F35). Các trường hiện tại gửi đúng dữ liệu tới API tạo lịch trình và
            không gửi ghi chú tự do chứa thông tin cá nhân ra dịch vụ AI.
          </p>

          <div className="flex justify-end gap-2 pt-3">
            <Button type="button" variant="secondary" onClick={cancelPlan} disabled={generateMutation.isPending}>
              Hủy
            </Button>
            <Button type="submit" variant="ai" loading={generateMutation.isPending}>
              <Sparkles className="h-4 w-4" />
              Sinh lịch trình AI
            </Button>
          </div>
        </form>
      </Card>
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Bỏ thay đổi chưa lưu?"
        description="Các thông tin đã nhập cho kế hoạch mới sẽ mất khi rời biểu mẫu."
        cancelLabel="Tiếp tục chỉnh sửa"
        confirmLabel="Bỏ thay đổi"
        onConfirm={async () => navigate(ROUTES.ITINERARIES)}
      />
      <ConfirmDialog
        open={Boolean(pendingPreset)}
        onClose={() => setPendingPreset(null)}
        title={`Áp dụng mẫu “${pendingPreset?.label ?? ''}”?`}
        description="Mẫu sẽ thay thế tên kế hoạch, ngân sách và các sở thích đang chọn trong biểu mẫu."
        cancelLabel="Giữ nội dung đã nhập"
        confirmLabel="Áp dụng mẫu"
        variant="primary"
        onConfirm={async () => { if (pendingPreset) applyPreset(pendingPreset); }}
      />
    </div>
  );
}
