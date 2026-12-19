import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AiStatePanel, AiStatusBadge, SyncyMascot } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA, resolvePlaceMedia } from '@/components/media/mediaCatalog';
import { TRANSPORT_OPTIONS } from '@/components/travel/travelUtils';
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import { formatVnd } from '@/utils/format';

const INTEREST_TAGS = ['Cà phê', 'Ẩm thực', 'Nghệ thuật', 'Workshop', 'Ngoài trời', 'Chụp ảnh'];
const TIME_SLOTS = {
  day: { label: 'Cả ngày (08:30 – 17:30)', windowStart: '08:30', windowEnd: '17:30' },
  morning: { label: 'Buổi sáng (08:00 – 12:00)', windowStart: '08:00', windowEnd: '12:00' },
  afternoon: { label: 'Buổi chiều (13:30 – 18:00)', windowStart: '13:30', windowEnd: '18:00' },
  evening: { label: 'Buổi tối (18:00 – 22:00)', windowStart: '18:00', windowEnd: '22:00' },
} as const;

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

  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('Cuối tuần thư giãn');
  const [memberCount, setMemberCount] = useState('4');
  const [destination, setDestination] = useState('Hà Nội');
  const [planDate, setPlanDate] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  const [timeSlot, setTimeSlot] = useState<keyof typeof TIME_SLOTS>('day');
  const [groupId, setGroupId] = useState('');
  const [budgetLimit, setBudgetLimit] = useState('1200000');
  const [transportMode, setTransportMode] = useState('MOTORBIKE');
  const [extraNotes, setExtraNotes] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>(['Cà phê', 'Ẩm thực']);
  const [error, setError] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pendingPreset, setPendingPreset] = useState<(typeof CONTEXT_PRESETS)[number] | null>(null);
  const formValues = JSON.stringify([title, purpose, memberCount, destination, planDate, timeSlot, groupId, budgetLimit, transportMode, extraNotes, selectedTags]);
  const initialFormValues = useRef(formValues);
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
    onError: (error) => setError(error.message),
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 3) {
      setError('Vui lòng nhập tên kế hoạch tối thiểu 3 ký tự.');
      return;
    }
    if (budgetLimit && (!/^\d+$/.test(budgetLimit) || !Number.isSafeInteger(Number(budgetLimit)))) {
      setError('Ngân sách phải là số nguyên từ 0 đến 9.007.199.254.740.991 đồng.');
      return;
    }
    setError('');
    const { windowStart, windowEnd } = TIME_SLOTS[timeSlot];
    generateMutation.mutate({
      title: title.trim(),
      destination: destination.trim(),
      planDate,
      groupId: groupId ? Number(groupId) : undefined,
      budgetLimit: budgetLimit === '' ? undefined : Number(budgetLimit),
      participantCount: Number(memberCount),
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
              Cung cấp mục đích, số thành viên, ngày đi, ngân sách và sở thích — AI sẽ đề xuất
              lịch trình tối ưu kèm chặng di chuyển và dự toán chi phí.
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
        <form onSubmit={handleSubmit} className="space-y-4">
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

          <FormField label="Tên kế hoạch" required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Dạo phố & cà phê cuối tuần cùng nhóm"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Mục đích chuyến đi">
              <Select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                options={[
                  { value: 'Cuối tuần thư giãn', label: 'Cuối tuần thư giãn' },
                  { value: 'Tụ tập bạn bè', label: 'Tụ tập bạn bè / Ẩm thực' },
                  { value: 'Team bonding', label: 'Team bonding / Workshop' },
                  { value: 'Học nhóm', label: 'Học nhóm / Làm việc chung' },
                  { value: 'Gia đình', label: 'Dã ngoại cùng gia đình' },
                ]}
              />
            </FormField>
            <FormField label="Số lượng thành viên">
              <Input
                type="number"
                min={1}
                max={30}
                value={memberCount}
                onChange={(e) => setMemberCount(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Điểm đến / Khu vực" required>
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Hà Nội, Đà Nẵng..."
              />
            </FormField>
            <FormField label="Ngày thực hiện" required>
              <Input type="date" required value={planDate} onChange={(e) => setPlanDate(e.target.value)} />
            </FormField>
            <FormField label="Khung thời gian" htmlFor="itinerary-window">
              <Select
                id="itinerary-window"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value as keyof typeof TIME_SLOTS)}
                options={Object.entries(TIME_SLOTS).map(([value, slot]) => ({ value, label: slot.label }))}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Gắn với nhóm">
              <Select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                options={[
                  { value: '', label: 'Kế hoạch cá nhân' },
                  ...groups.map((g) => ({ value: String(g.id), label: g.name })),
                ]}
              />
            </FormField>
            <FormField label="Phương tiện di chuyển ưu tiên">
              <Select
                value={transportMode}
                onChange={(e) => setTransportMode(e.target.value)}
                options={TRANSPORT_OPTIONS}
              />
            </FormField>
          </div>

          <FormField label="Ngân sách tối đa (VND)">
            <div className="space-y-2">
              <Input
                inputMode="numeric"
                value={budgetLimit}
                onChange={(e) => setBudgetLimit(e.target.value)}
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

          <FormField label="Yêu cầu bổ sung (tùy chọn)">
            <Textarea
              rows={2}
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              placeholder="Ví dụ: Ưu tiên địa điểm có chỗ gửi xe ô tô, tránh đi bộ xa buổi trưa..."
            />
          </FormField>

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
