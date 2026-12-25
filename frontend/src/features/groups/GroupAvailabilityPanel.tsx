import { useMutation, type UseQueryResult } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Badge, Button, Card, FormField, Input, Skeleton, useToast } from '@/components/ui';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { AvailabilitySlotDto, CommonSlotDto, GroupAvailabilityDto } from '@/types/group';
import {
  formatDatePartInTimeZone,
  formatTimePartInTimeZone,
  localDateToUtcRange,
  zonedDateTimeToUtcIso,
} from '@/utils/format';

interface TimeRange {
  start: string;
  end: string;
  lockedHistorical?: boolean;
  originalStartUtc?: string;
  originalEndUtc?: string;
}

interface GroupAvailabilityPanelProps {
  groupId: number;
  date: string;
  onDateChange: (date: string) => void;
  query: UseQueryResult<GroupAvailabilityDto, NormalizedApiError>;
  onSaved: (data: GroupAvailabilityDto) => void;
  onCreatePoll?: () => void;
}

const WORKSPACE_TZ = 'Asia/Ho_Chi_Minh';

function localTime(utc: string) {
  return formatTimePartInTimeZone(utc, WORKSPACE_TZ);
}

function displayRange(slot: CommonSlotDto) {
  const end = localTime(slot.endTimeUtc);
  return `${localTime(slot.startTimeUtc)}–${end === '00:00' ? '24:00' : end}`;
}

function heatmapTone(slot: CommonSlotDto) {
  if (slot.availableCount === 0) return 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)]';
  if (slot.availableCount === slot.totalParticipants) return 'bg-[var(--color-brand-action)] text-white';
  return 'bg-[var(--color-heatmap-mid)] text-[var(--color-on-heatmap-mid)]';
}

function slotToUtcIso(date: string, range: TimeRange): { startTimeUtc: string; endTimeUtc: string } | null {
  if (range.lockedHistorical && range.originalStartUtc && range.originalEndUtc) {
    return { startTimeUtc: range.originalStartUtc, endTimeUtc: range.originalEndUtc };
  }
  const startRes = zonedDateTimeToUtcIso(date, range.start, WORKSPACE_TZ);
  if (!startRes.iso) return null;
  if (range.end === '00:00') {
    const endOfDay = localDateToUtcRange(date, 'end', WORKSPACE_TZ);
    const endMs = Date.parse(endOfDay);
    if (Number.isNaN(endMs)) return null;
    // 24:00 của ngày địa phương tương ứng 00:00 ngày kế tiếp (+1 ms sau 23:59:59.999).
    return { startTimeUtc: startRes.iso, endTimeUtc: new Date(endMs + 1).toISOString() };
  }
  const endRes = zonedDateTimeToUtcIso(date, range.end, WORKSPACE_TZ);
  if (!endRes.iso) return null;
  return { startTimeUtc: startRes.iso, endTimeUtc: endRes.iso };
}

export function GroupAvailabilityPanel({
  groupId, date, onDateChange, query, onSaved, onCreatePoll,
}: GroupAvailabilityPanelProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<TimeRange[] | null>(null);
  const [validationError, setValidationError] = useState('');
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const inFlightRef = useRef(false);
  const latestDateRef = useRef(date);
  latestDateRef.current = date;

  const data = query.data;
  const missing = data?.missingMembers ?? [];
  const hasCommonTime = data?.rankedSlots.some((slot) => slot.availableCount === slot.totalParticipants);
  const todayInVn = formatDatePartInTimeZone(new Date().toISOString(), WORKSPACE_TZ);
  const isPastDate = Boolean(date && todayInVn && date < todayInVn);
  const nowMs = Date.now();

  const savedRanges: TimeRange[] = (data?.mySlots ?? []).map((slot) => ({
    start: localTime(slot.startTimeUtc),
    end: localTime(slot.endTimeUtc),
    lockedHistorical: Date.parse(slot.startTimeUtc) <= nowMs,
    originalStartUtc: slot.startTimeUtc,
    originalEndUtc: slot.endTimeUtc,
  }));
  const ranges = draft ?? (savedRanges.length ? savedRanges : (isPastDate ? [] : [{ start: '', end: '' }]));

  const save = useMutation<GroupAvailabilityDto, NormalizedApiError, { targetDate: string; slots: AvailabilitySlotDto[] }>({
    mutationFn: ({ targetDate, slots }) => groupsApi.saveAvailability(groupId, targetDate, slots),
    onSuccess: (result, variables) => {
      // Bỏ qua phản hồi trễ nếu người dùng đã chuyển sang ngày khác.
      if (variables.targetDate === latestDateRef.current) {
        onSaved(result);
        setDraft(null);
        setValidationError('');
        setRowErrors({});
        toast.success('Đã lưu giờ rảnh của bạn.');
      }
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  function changeRange(index: number, field: 'start' | 'end', value: string) {
    setValidationError('');
    setRowErrors((prev) => {
      if (!prev[index]) return prev;
      const next = { ...prev };
      delete next[index];
      return next;
    });
    setDraft(ranges.map((range, position) => position === index ? { ...range, [field]: value } : range));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || save.isPending) return;

    const currentNowMs = Date.now();
    const currentTodayInVn = formatDatePartInTimeZone(new Date(currentNowMs).toISOString(), WORKSPACE_TZ);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setValidationError('Ngày xem giờ rảnh không hợp lệ.');
      document.getElementById('availability-date')?.focus();
      return;
    }
    if (date < currentTodayInVn) {
      setValidationError('Không thể đăng ký hoặc thay đổi giờ rảnh cho ngày trong quá khứ.');
      return;
    }

    const nextRowErrors: Record<number, string> = {};
    let firstFocusId = '';
    const payloadSlots: AvailabilitySlotDto[] = [];

    ranges.forEach((range, index) => {
      if (range.lockedHistorical && range.originalStartUtc && range.originalEndUtc) {
        payloadSlots.push({ startTimeUtc: range.originalStartUtc, endTimeUtc: range.originalEndUtc });
        return;
      }
      if (!range.start || !range.end) {
        nextRowErrors[index] = 'Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc.';
        if (!firstFocusId) firstFocusId = range.start ? `availability-end-${index}` : `availability-start-${index}`;
        return;
      }
      const converted = slotToUtcIso(date, range);
      if (!converted) {
        nextRowErrors[index] = 'Khung giờ không hợp lệ.';
        if (!firstFocusId) firstFocusId = `availability-start-${index}`;
        return;
      }
      const startMs = Date.parse(converted.startTimeUtc);
      const endMs = Date.parse(converted.endTimeUtc);
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
        nextRowErrors[index] = 'Giờ kết thúc phải sau giờ bắt đầu (chọn 00:00 nếu rảnh đến hết ngày).';
        if (!firstFocusId) firstFocusId = `availability-end-${index}`;
        return;
      }
      if (startMs <= currentNowMs) {
        nextRowErrors[index] = 'Không thể đăng ký khung giờ đã bắt đầu hoặc đã trôi qua.';
        if (!firstFocusId) firstFocusId = `availability-start-${index}`;
        return;
      }
      payloadSlots.push(converted);
    });

    if (Object.keys(nextRowErrors).length > 0) {
      setRowErrors(nextRowErrors);
      setValidationError(Object.values(nextRowErrors)[0]);
      if (firstFocusId) document.getElementById(firstFocusId)?.focus();
      return;
    }

    setRowErrors({});
    setValidationError('');
    inFlightRef.current = true;
    save.mutate({ targetDate: date, slots: payloadSlots });
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="min-w-0 space-y-4 lg:col-span-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Bản đồ giờ rảnh chung (Heatmap)</h2>
            <p className="text-xs text-[var(--color-text-secondary)]">Múi giờ Việt Nam (Asia/Ho_Chi_Minh · UTC+07:00)</p>
          </div>
          <FormField label="Ngày xem giờ rảnh" htmlFor="availability-date">
            <Input id="availability-date" type="date" value={date} disabled={save.isPending}
              onChange={(event) => {
                if (event.target.value) {
                  setDraft(null);
                  setValidationError('');
                  setRowErrors({});
                  save.reset();
                  onDateChange(event.target.value);
                }
              }} />
          </FormField>
        </div>

        {query.isPending ? <Skeleton className="h-24 w-full" /> : query.isError ? (
          <Alert tone="danger">
            <p>{query.error.message}</p>
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Thử lại</Button>
          </Alert>
        ) : (
          <>
            <form aria-label="Giờ rảnh của tôi" noValidate className="space-y-3 rounded-xl border border-[var(--color-border)] p-3 sm:p-4"
              onSubmit={handleSubmit}>
              <h3 className="text-sm font-semibold">Giờ rảnh của tôi</h3>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Chọn 00:00 làm giờ kết thúc nếu bạn rảnh đến hết ngày (theo giờ Việt Nam).
              </p>
              {isPastDate && (
                <Alert tone="info">
                  Ngày này đã qua nên bạn chỉ có thể xem lại lịch sử giờ rảnh, không thể chỉnh sửa.
                </Alert>
              )}
              {validationError && <Alert tone="danger">{validationError}</Alert>}
              {!validationError && save.error && <Alert tone="danger">{save.error.message}</Alert>}
              {ranges.map((range, index) => {
                const locked = Boolean(range.lockedHistorical) || isPastDate;
                return (
                  <div key={index} className="space-y-1">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                      <FormField label={`Bắt đầu ${index + 1}`} htmlFor={`availability-start-${index}`}>
                        <Input id={`availability-start-${index}`} type="time" value={range.start}
                          disabled={save.isPending || locked}
                          aria-invalid={Boolean(rowErrors[index])}
                          onChange={(event) => changeRange(index, 'start', event.target.value)} />
                      </FormField>
                      <FormField label={`Kết thúc ${index + 1}`} htmlFor={`availability-end-${index}`}>
                        <Input id={`availability-end-${index}`} type="time" value={range.end}
                          disabled={save.isPending || locked}
                          aria-invalid={Boolean(rowErrors[index])}
                          onChange={(event) => changeRange(index, 'end', event.target.value)} />
                      </FormField>
                      {locked ? (
                        <Badge tone="neutral">Lịch sử</Badge>
                      ) : (
                        <Button variant="ghost" type="button" aria-label={`Xóa khoảng giờ ${index + 1}`}
                          disabled={save.isPending}
                          onClick={() => {
                            setValidationError('');
                            setRowErrors({});
                            setDraft(ranges.filter((_, position) => position !== index));
                          }}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {rowErrors[index] && (
                      <p role="alert" className="text-xs text-[var(--color-danger)]">{rowErrors[index]}</p>
                    )}
                  </div>
                );
              })}
              {!isPastDate && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" size="sm" disabled={save.isPending}
                    onClick={() => {
                      setValidationError('');
                      setDraft([...ranges, { start: '', end: '' }]);
                    }}>
                    <Plus className="h-4 w-4" /> Thêm khoảng giờ
                  </Button>
                  <Button type="submit" size="sm" loading={save.isPending}>Lưu giờ rảnh</Button>
                </div>
              )}
            </form>

            {missing.length > 0 && (
              <Alert tone="info">Còn thiếu giờ rảnh của {missing.map((member) => member.fullName).join(', ')}.</Alert>
            )}

            <ul aria-label="Heatmap theo khung giờ" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {data?.heatmap.map((slot) => (
                <li key={slot.startTimeUtc} className={`min-w-0 space-y-0.5 rounded-lg p-2 tabular-nums ${heatmapTone(slot)}`}>
                  <div className="text-xs font-semibold">{displayRange(slot)}</div>
                  <div className="text-xs">{slot.availableCount}/{slot.totalParticipants} người rảnh</div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card className="min-w-0 space-y-4 lg:col-span-4">
        <h2 className="text-base font-semibold">Khung giờ phù hợp nhất</h2>
        {data && !query.isError && (
          <>
            {!hasCommonTime && (
              <p className="text-sm text-[var(--color-text-secondary)]">
                {isPastDate
                  ? 'Ngày này đã qua nên không có khung giờ tương lai để đề xuất.'
                  : missing.length
                    ? 'Chưa đủ dữ liệu để xác định giờ rảnh của cả nhóm.'
                    : 'Không có khung giờ tương lai tất cả thành viên cùng rảnh.'}
              </p>
            )}
            <ol aria-label="Xếp hạng giờ rảnh" className="space-y-2.5">
              {data.rankedSlots.map((slot) => {
                const everyone = slot.availableCount === slot.totalParticipants;
                return (
                  <li key={slot.startTimeUtc} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Badge tone={everyone ? 'success' : 'primary'}>
                        {everyone ? 'Tất cả thành viên cùng rảnh' : 'Chỉ một số thành viên rảnh'}
                      </Badge>
                      <span className="text-xs tabular-nums">{slot.availableCount}/{slot.totalParticipants} người rảnh</span>
                    </div>
                    <div className="text-sm font-semibold tabular-nums">{displayRange(slot)}</div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                      <div className="h-full rounded-full bg-[var(--color-brand-action)]" style={{ width: `${slot.score}%` }} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
        {onCreatePoll && <Button className="w-full" size="sm" onClick={onCreatePoll}>Tạo bình chọn từ giờ rảnh chung</Button>}
      </Card>
    </div>
  );
}
