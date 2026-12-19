import { useMutation, type UseQueryResult } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, FormField, Input, Skeleton, useToast } from '@/components/ui';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { CommonSlotDto, GroupAvailabilityDto } from '@/types/group';

interface TimeRange {
  start: string;
  end: string;
}

interface GroupAvailabilityPanelProps {
  groupId: number;
  date: string;
  onDateChange: (date: string) => void;
  query: UseQueryResult<GroupAvailabilityDto, NormalizedApiError>;
  onSaved: (data: GroupAvailabilityDto) => void;
  onCreatePoll?: () => void;
}

const workspaceTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function localTime(utc: string) {
  return workspaceTime.format(new Date(utc));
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

export function GroupAvailabilityPanel({
  groupId, date, onDateChange, query, onSaved, onCreatePoll,
}: GroupAvailabilityPanelProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<TimeRange[] | null>(null);
  const data = query.data;
  const missing = data?.missingMembers ?? [];
  const hasCommonTime = data?.rankedSlots.some((slot) => slot.availableCount === slot.totalParticipants);
  const savedRanges = data?.mySlots.map((slot) => ({
    start: localTime(slot.startTimeUtc), end: localTime(slot.endTimeUtc),
  })) ?? [];
  const ranges = draft ?? (savedRanges.length ? savedRanges : [{ start: '', end: '' }]);

  const save = useMutation<GroupAvailabilityDto, NormalizedApiError, TimeRange[]>({
    mutationFn: (edited) => {
      const dayStart = new Date(`${date}T00:00:00+07:00`).getTime();
      return groupsApi.saveAvailability(groupId, date, edited.map(({ start, end }) => ({
        startTimeUtc: new Date(`${date}T${start}:00+07:00`).toISOString(),
        endTimeUtc: end === '00:00'
          ? new Date(dayStart + 86_400_000).toISOString()
          : new Date(`${date}T${end}:00+07:00`).toISOString(),
      })));
    },
    onSuccess: (result) => {
      onSaved(result);
      setDraft(null);
      toast.success('Đã lưu giờ rảnh của bạn.');
    },
  });

  function changeRange(index: number, field: keyof TimeRange, value: string) {
    setDraft(ranges.map((range, position) => position === index ? { ...range, [field]: value } : range));
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="min-w-0 space-y-4 lg:col-span-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Bản đồ giờ rảnh chung (Heatmap)</h2>
            <p className="text-xs text-[var(--color-text-secondary)]">Múi giờ Việt Nam (UTC+07:00)</p>
          </div>
          <FormField label="Ngày xem giờ rảnh" htmlFor="availability-date">
            <Input id="availability-date" type="date" value={date} disabled={save.isPending}
              onChange={(event) => { if (event.target.value) onDateChange(event.target.value); }} />
          </FormField>
        </div>

        {query.isPending ? <Skeleton className="h-24 w-full" /> : query.isError ? (
          <Alert tone="danger">
            <p>{query.error.message}</p>
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Thử lại</Button>
          </Alert>
        ) : (
          <>
            <form aria-label="Giờ rảnh của tôi" className="space-y-3 rounded-xl border p-3 sm:p-4"
              onSubmit={(event) => { event.preventDefault(); save.mutate(ranges); }}>
              <h3 className="text-sm font-semibold">Giờ rảnh của tôi</h3>
              <p className="text-xs text-[var(--color-text-secondary)]">Chọn 00:00 làm giờ kết thúc nếu bạn rảnh đến hết ngày.</p>
              {save.error && <Alert tone="danger">{save.error.message}</Alert>}
              {ranges.map((range, index) => (
                <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                  <FormField label={`Bắt đầu ${index + 1}`} htmlFor={`availability-start-${index}`}>
                    <Input id={`availability-start-${index}`} type="time" value={range.start} required
                      disabled={save.isPending} onChange={(event) => changeRange(index, 'start', event.target.value)} />
                  </FormField>
                  <FormField label={`Kết thúc ${index + 1}`} htmlFor={`availability-end-${index}`}>
                    <Input id={`availability-end-${index}`} type="time" value={range.end} required
                      disabled={save.isPending} onChange={(event) => changeRange(index, 'end', event.target.value)} />
                  </FormField>
                  <Button variant="ghost" type="button" aria-label={`Xóa khoảng giờ ${index + 1}`}
                    disabled={save.isPending} onClick={() => setDraft(ranges.filter((_, position) => position !== index))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" disabled={save.isPending}
                  onClick={() => setDraft([...ranges, { start: '', end: '' }])}>
                  <Plus className="h-4 w-4" /> Thêm khoảng giờ
                </Button>
                <Button type="submit" size="sm" loading={save.isPending}>Lưu giờ rảnh</Button>
              </div>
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
                {missing.length ? 'Chưa đủ dữ liệu để xác định giờ rảnh của cả nhóm.' : 'Không có khung giờ tất cả thành viên cùng rảnh.'}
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
