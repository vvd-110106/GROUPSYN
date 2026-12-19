import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, FormField, Input, Modal, ModalCancelButton, Textarea, useToast,
} from '@/components/ui';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { CommonSlotDto, PollDraftDto, PollDto } from '@/types/group';
import { formatDateTime, formatEventTimeRange } from '@/utils/format';
import { PollBallot } from './PollBallot';

interface GroupPollPanelProps {
  groupId: number;
  isOwner: boolean;
  visible: boolean;
  creating: boolean;
  suggestions: CommonSlotDto[];
  query: UseQueryResult<PollDto[], NormalizedApiError>;
  onCloseCreate: () => void;
  onCreated: () => void;
}

function localInputDate(value: string | number) {
  return new Date(value).toLocaleString('sv-SE').replace(' ', 'T').slice(0, 16);
}

function isVotingOpen(poll: PollDto) {
  return poll.status === 'OPEN' && (poll.votingOpen ?? (!poll.closesAt || Date.parse(poll.closesAt) > Date.now()));
}

export function GroupPollPanel({ groupId, isOwner, visible, creating, suggestions, query, onCloseCreate, onCreated }: GroupPollPanelProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [finalizing, setFinalizing] = useState<PollDto | null>(null);
  const [winningId, setWinningId] = useState(0);
  const [canceling, setCanceling] = useState<PollDto | null>(null);
  const [inviting, setInviting] = useState<PollDto | null>(null);

  const vote = useMutation<PollDto, NormalizedApiError, { pollId: number; optionIds: number[] }>({
    mutationFn: ({ pollId, optionIds }) => groupsApi.vote(pollId, optionIds),
    onSuccess: async () => { await query.refetch(); toast.success('Đã lưu phiếu của bạn.'); },
    onError: (error) => { toast.error(error.message); void query.refetch(); },
  });
  const finish = useMutation<PollDto, NormalizedApiError, { pollId: number; winner: number }>({
    mutationFn: ({ pollId, winner }) => groupsApi.finalizePoll(pollId, winner),
    onSuccess: async () => {
      await Promise.all([query.refetch(), queryClient.invalidateQueries({ queryKey: ['events'] })]);
      setFinalizing(null);
      toast.success('Đã chốt lịch và đồng bộ vào lịch cá nhân của thành viên.');
    },
    onError: (error) => { toast.error(error.message); void query.refetch(); },
  });
  const cancel = useMutation<PollDto, NormalizedApiError, number>({
    mutationFn: groupsApi.cancelPoll,
    onSuccess: async () => { await query.refetch(); setCanceling(null); toast.success('Đã hủy phiên bình chọn.'); },
    onError: (error) => { toast.error(error.message); void query.refetch(); },
  });
  const leading = finalizing?.options.filter((option) => option.voteCount > 0 &&
    option.voteCount === Math.max(...finalizing.options.map((choice) => choice.voteCount))) ?? [];

  return (
    <>
      {visible && <div className="space-y-4">
        {query.isError ? (
          <Alert tone="danger">{query.error.message} <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Thử lại</Button></Alert>
        ) : query.isPending ? (
          <p role="status">Đang tải phiên bình chọn…</p>
        ) : !query.data?.length ? (
          <EmptyState title="Chưa có phiên bình chọn nào" description="Chủ nhóm có thể tạo phiên từ giờ rảnh chung hoặc nhập phương án mới." />
        ) : query.data.map((poll) => {
          const receiving = isVotingOpen(poll);
          const high = Math.max(0, ...poll.options.map((option) => option.voteCount));
          const leaders = poll.options.filter((option) => high > 0 && option.voteCount === high);
          return (
            <section key={poll.id} aria-label={`Phiên bình chọn ${poll.title}`}>
              <Card className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold">{poll.title}</h3>
                    <Badge tone={receiving ? 'success' : 'neutral'}>
                      {poll.status === 'FINALIZED' ? 'Đã chốt lịch' : poll.status === 'CANCELLED' ? 'Đã hủy'
                        : receiving ? 'Đang nhận phiếu' : 'Đã hết hạn bình chọn · Chờ chủ nhóm chốt'}
                    </Badge>
                    {poll.description && <p className="text-sm text-[var(--color-text-secondary)]">{poll.description}</p>}
                    {poll.closesAt && <p className="text-xs text-[var(--color-text-secondary)]">Hạn nhận phiếu {formatDateTime(poll.closesAt)}</p>}
                  </div>
                  {isOwner && poll.status === 'OPEN' && <div className="flex flex-wrap gap-2">
                    {receiving && <Button size="sm" variant="secondary" onClick={() => setInviting(poll)}>Mời khách bỏ phiếu</Button>}
                    {high > 0 && <Button size="sm" onClick={() => {
                      setWinningId(leaders.length === 1 ? leaders[0].id : 0);
                      setFinalizing(poll);
                    }}>Chốt lịch</Button>}
                    <Button size="sm" variant="danger" onClick={() => setCanceling(poll)}>Hủy bình chọn</Button>
                  </div>}
                </div>
                {poll.status === 'OPEN' && leaders.length > 1 && (
                  <p className="text-sm">{leaders.length} khung giờ cùng dẫn đầu với {high} phiếu.</p>
                )}
                <PollBallot poll={poll} saving={vote.isPending}
                  onVote={receiving ? async (optionIds) => { await vote.mutateAsync({ pollId: poll.id, optionIds }); } : undefined} />
              </Card>
            </section>
          );
        })}
      </div>}

      {creating && isOwner && <CreatePollDialog groupId={groupId} suggestions={suggestions} onCancel={onCloseCreate}
        onCreated={async () => { await query.refetch(); onCreated(); }} />}

      <ConfirmDialog open={Boolean(finalizing)} onClose={() => setFinalizing(null)}
        title={`Chốt lịch “${finalizing?.title ?? ''}”?`} description="Giờ đã chốt sẽ xuất hiện trong lịch cá nhân của các thành viên nhóm."
        confirmLabel="Chốt lịch cho nhóm" variant="primary" confirmDisabled={!winningId}
        onConfirm={async () => { if (finalizing) await finish.mutateAsync({ pollId: finalizing.id, winner: winningId }); }}>
        <div className="space-y-2">
          {leading.map((option) => (
            <label key={option.id} className="flex items-center gap-2 rounded-xl border p-3 text-sm">
              <input type="radio" name="poll-winner" checked={winningId === option.id} onChange={() => setWinningId(option.id)} />
              {formatEventTimeRange(option.startTimeUtc, option.endTimeUtc)} · {option.voteCount} phiếu
            </label>
          ))}
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={Boolean(canceling)} onCancel={() => setCanceling(null)} title="Hủy phiên bình chọn?"
        description="Nhóm sẽ ngừng nhận phiếu và phiên này không tạo sự kiện trong lịch cá nhân."
        confirmLabel="Hủy phiên" danger onConfirm={async () => { if (canceling) await cancel.mutateAsync(canceling.id); }} />
      {inviting && <PollInviteDialog groupId={groupId} pollId={inviting.id} onClose={() => setInviting(null)} />}
    </>
  );
}

function CreatePollDialog({ groupId, suggestions, onCancel, onCreated }: {
  groupId: number; suggestions: CommonSlotDto[]; onCancel: () => void; onCreated: () => Promise<void>;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [closes, setCloses] = useState(() => localInputDate(Date.now() + 3 * 86_400_000));
  const [choices, setChoices] = useState(() => Array.from({ length: 2 }, (_, index) => {
    const suggestion = suggestions[index];
    return suggestion ? { start: localInputDate(suggestion.startTimeUtc), end: localInputDate(suggestion.endTimeUtc) }
      : { start: '', end: '' };
  }));
  const mutation = useMutation<PollDto, NormalizedApiError, PollDraftDto>({
    mutationFn: (payload) => groupsApi.createPoll(groupId, payload),
    onSuccess: async () => { toast.success('Đã tạo phiên bình chọn.'); await onCreated(); },
  });

  function changeChoice(index: number, field: 'start' | 'end', value: string) {
    setChoices((current) => current.map((choice, i) => i === index ? { ...choice, [field]: value } : choice));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate({ title: title.trim(), description: description.trim(), closesAt: new Date(closes).toISOString(),
      options: choices.map(({ start, end }) => ({ startTimeUtc: new Date(start).toISOString(), endTimeUtc: new Date(end).toISOString() })) });
  }

  return (
    <Modal open onClose={onCancel} title="Tạo phiên bình chọn" preventClose={mutation.isPending}>
      <form onSubmit={submit} className="space-y-4">
        {mutation.error && <Alert tone="danger">{mutation.error.message}</Alert>}
        <FormField label="Tiêu đề bình chọn" htmlFor="poll-title" required>
          <Input id="poll-title" value={title} maxLength={200} required onChange={(event) => setTitle(event.target.value)} />
        </FormField>
        <FormField label="Mô tả thêm" htmlFor="poll-description">
          <Textarea id="poll-description" rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
        </FormField>
        <FormField label="Hạn nhận phiếu" htmlFor="poll-deadline" required>
          <Input id="poll-deadline" type="datetime-local" required value={closes} onChange={(event) => setCloses(event.target.value)} />
        </FormField>
        {choices.map((choice, index) => (
          <fieldset key={index} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-semibold">Phương án {index + 1}</legend>
            <FormField label={`Bắt đầu phương án ${index + 1}`} htmlFor={`poll-start-${index}`} required>
              <Input id={`poll-start-${index}`} type="datetime-local" required value={choice.start}
                onChange={(event) => changeChoice(index, 'start', event.target.value)} />
            </FormField>
            <FormField label={`Kết thúc phương án ${index + 1}`} htmlFor={`poll-end-${index}`} required>
              <Input id={`poll-end-${index}`} type="datetime-local" required value={choice.end}
                onChange={(event) => changeChoice(index, 'end', event.target.value)} />
            </FormField>
            {choices.length > 2 && <Button type="button" size="sm" variant="ghost"
              onClick={() => setChoices((current) => current.filter((_, i) => i !== index))}>Xóa phương án {index + 1}</Button>}
          </fieldset>
        ))}
        <Button type="button" variant="secondary" onClick={() => setChoices((current) => [...current, { start: '', end: '' }])}>
          Thêm phương án
        </Button>
        <div className="flex justify-end gap-2"><ModalCancelButton /><Button type="submit" loading={mutation.isPending}>Tạo bình chọn</Button></div>
      </form>
    </Modal>
  );
}

function PollInviteDialog({ groupId, pollId, onClose }: { groupId: number; pollId: number; onClose: () => void }) {
  const toast = useToast();
  const [expires, setExpires] = useState(() => localInputDate(Date.now() + 7 * 86_400_000));
  const [activeId, setActiveId] = useState<number>();
  const query = useQuery({ queryKey: ['poll-invites', pollId], queryFn: () => groupsApi.listPollInvites(pollId), staleTime: 0 });
  const create = useMutation({ mutationFn: () => groupsApi.createPollInvite(pollId, new Date(expires).toISOString()),
    onSuccess: async (invite) => { setActiveId(invite.id); await query.refetch(); },
  });
  const revoke = useMutation({ mutationFn: (id: number) => groupsApi.revokeInvite(groupId, id),
    onSuccess: async () => { await query.refetch(); toast.success('Đã thu hồi liên kết bình chọn.'); },
    onError: () => toast.error('Không thể thu hồi liên kết bình chọn.'),
  });
  const active = query.data?.find((invite) => invite.id === activeId) ?? query.data?.[0];
  const url = active ? new URL(active.inviteUrl, window.location.origin).href : '';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    const target = canvas.current;
    if (!url || !target) return;
    let cancelled = false;
    void import('qrcode').then(({ toCanvas }) => {
      if (!cancelled) return toCanvas(target, url, { width: 192, margin: 4 });
    }).catch(() => { if (!cancelled) setQrFailed(true); });
    return () => { cancelled = true; };
  }, [url]);

  async function copy() {
    try { await navigator.clipboard.writeText(url); toast.success('Đã sao chép liên kết bình chọn.'); }
    catch { toast.error('Hãy sao chép liên kết trong ô bên dưới.'); }
  }

  return (
    <Modal open onClose={onClose} title="Mời khách bỏ phiếu" preventClose={create.isPending || revoke.isPending}>
      <div className="space-y-4">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <FormField label="Hạn liên kết" htmlFor="poll-invite-expiry" required>
            <Input id="poll-invite-expiry" type="datetime-local" value={expires} required onChange={(event) => setExpires(event.target.value)} />
          </FormField>
          <Button type="submit" loading={create.isPending}>Tạo liên kết bình chọn</Button>
        </form>
        {(query.isError || create.isError) && <Alert tone="danger">Không tải hoặc tạo được liên kết bình chọn.</Alert>}
        {active && <div className="space-y-3">
          <FormField label="Liên kết bỏ phiếu" htmlFor="poll-invite-url">
            <Input id="poll-invite-url" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copy()}>Sao chép liên kết</Button>
            <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(active.id)}>Thu hồi liên kết</Button>
          </div>
          <canvas ref={canvas} role="img" aria-label="Mã QR bỏ phiếu" />
          {qrFailed && <Alert tone="warning">Không tạo được mã QR. Bạn vẫn có thể dùng liên kết.</Alert>}
        </div>}
        {(query.data?.length ?? 0) > 1 && <div className="flex flex-wrap gap-2">
          {query.data?.map((invite) => <Button key={invite.id} size="sm" variant="secondary"
            onClick={() => { setQrFailed(false); setActiveId(invite.id); }}>Liên kết #{invite.id}</Button>)}
        </div>}
      </div>
    </Modal>
  );
}
