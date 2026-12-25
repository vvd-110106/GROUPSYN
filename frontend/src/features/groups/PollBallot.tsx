import { Clock, MapPin } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge, Button } from '@/components/ui';
import type { PollDto } from '@/types/group';
import { formatEventTimeRange } from '@/utils/format';

interface PollBallotProps {
  poll: PollDto;
  onVote?: (ids: number[]) => Promise<void>;
  saving?: boolean;
  label?: string;
}

export function PollBallot({ poll, onVote, saving, label = 'Lưu phiếu' }: PollBallotProps) {
  const [draft, setDraft] = useState<number[] | null>(null);
  const submittingRef = useRef(false);
  const nowMs = Date.now();
  const selected = draft ?? poll.options.filter((option) => option.votedByMe).map((option) => option.id);

  async function submit() {
    if (!onVote || saving || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await onVote(selected);
      setDraft(null);
    } catch {
      // Màn hình giữ nguyên tập lựa chọn để gửi lại sau khi hiện lỗi từ máy chủ.
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <div className="space-y-3">
      {poll.options.map((option, index) => {
        const checked = selected.includes(option.id);
        const winning = option.id === poll.winningOptionId;
        const expired = poll.status === 'OPEN' && Date.parse(option.startTimeUtc) <= nowMs;
        return (
          <div key={option.id} className={`rounded-xl border p-3 ${winning
            ? 'border-[var(--color-success)] bg-[var(--color-success-soft)]/50'
            : checked ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/45' : 'border-[var(--color-border)]'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium tabular-nums">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  {formatEventTimeRange(option.startTimeUtc, option.endTimeUtc)}
                  {winning && <Badge tone="success">Giờ đã chốt</Badge>}
                  {expired && <Badge tone="neutral">Đã qua giờ</Badge>}
                </div>
                {option.locationHint && <div className="flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" /> {option.locationHint}
                </div>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold tabular-nums">{option.voteCount} phiếu</span>
                {onVote ? (
                  <label className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={checked} disabled={saving || expired}
                      onChange={() => setDraft(checked ? selected.filter((id) => id !== option.id) : [...selected, option.id])} />
                    Chọn phương án {index + 1}
                  </label>
                ) : option.votedByMe && <Badge tone="primary">Phiếu của bạn</Badge>}
              </div>
            </div>
          </div>
        );
      })}
      {onVote && <Button loading={saving} onClick={() => void submit()}>{label}</Button>}
    </div>
  );
}
