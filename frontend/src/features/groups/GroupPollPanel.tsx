import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, FormField, Input, Modal, ModalCancelButton, Textarea, useToast,
} from '@/components/ui';
import { MAX_EVENT_DURATION_HOURS, MAX_EVENT_DURATION_MS } from '@/features/calendar/recurrenceUtils';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { CommonSlotDto, PollDraftDto, PollDto } from '@/types/group';
import {
  formatDateTime,
  formatEventTimeRange,
  resolveDisplayTimeZone,
} from '@/utils/format';
import { PollBallot } from './PollBallot';
import {
  computeDefaultPollDeadline,
  parseLocalDateTimeToIso,
  toLocalDateTimeInput,
  type DefaultDeadlineResult,
} from './pollDeadlineUtils';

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

function defaultPollDeadlineFromSuggestions(suggestions: CommonSlotDto[], tz = resolveDisplayTimeZone()): DefaultDeadlineResult {
  const nowMs = Date.now();
  const futureStarts = suggestions
    .slice(0, 2)
    .map((slot) => Date.parse(slot.startTimeUtc))
    .filter((ms) => !Number.isNaN(ms) && ms > nowMs);
  return computeDefaultPollDeadline(futureStarts, nowMs, tz);
}

function isVotingOpen(poll: PollDto) {
  return poll.status === 'OPEN' && (poll.votingOpen ?? (!poll.closesAt || Date.parse(poll.closesAt) > Date.now()));
}

export function GroupPollPanel({ groupId, isOwner, visible, creating, suggestions, query, onCloseCreate, onCreated }: GroupPollPanelProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [finalizing, setFinalizing] = useState<PollDto | null>(null);
  const [winningId, setWinningId] = useState(0);
  const [finalizeError, setFinalizeError] = useState('');
  const [canceling, setCanceling] = useState<PollDto | null>(null);
  const [cancelError, setCancelError] = useState('');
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
      setFinalizeError('');
      setFinalizing(null);
      toast.success('Đã chốt lịch và đồng bộ vào lịch cá nhân của thành viên.');
    },
    onError: (error) => {
      setFinalizeError(error.message);
      toast.error(error.message);
      void query.refetch();
    },
  });
  const cancel = useMutation<PollDto, NormalizedApiError, number>({
    mutationFn: groupsApi.cancelPoll,
    onSuccess: async () => {
      await query.refetch();
      setCancelError('');
      setCanceling(null);
      toast.success('Đã hủy phiên bình chọn.');
    },
    onError: (error) => {
      setCancelError(error.message);
      toast.error(error.message);
      void query.refetch();
    },
  });
  const leading = finalizing?.options.filter((option) => option.voteCount > 0 &&
    option.voteCount === Math.max(...finalizing.options.map((choice) => choice.voteCount))) ?? [];
  const selectedWinner = leading.find((option) => option.id === winningId);
  const selectedWinnerExpired = Boolean(selectedWinner && Date.parse(selectedWinner.startTimeUtc) <= Date.now());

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
                      setFinalizeError('');
                      setWinningId(leaders.length === 1 ? leaders[0].id : 0);
                      setFinalizing(poll);
                    }}>Chốt lịch</Button>}
                    <Button size="sm" variant="danger" onClick={() => { setCancelError(''); setCanceling(poll); }}>Hủy bình chọn</Button>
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

      <ConfirmDialog open={Boolean(finalizing)} onClose={() => { if (!finish.isPending) { setFinalizeError(''); setFinalizing(null); } }}
        title={`Chốt lịch “${finalizing?.title ?? ''}”?`}
        description="Giờ đã chốt sẽ tạo sự kiện nhóm và đồng bộ vào lịch cá nhân của các thành viên đang hoạt động."
        confirmLabel="Chốt lịch cho nhóm" variant="primary"
        confirmDisabled={!winningId || selectedWinnerExpired || finish.isPending}
        onConfirm={async () => {
          if (!finalizing || !winningId || selectedWinnerExpired) return;
          setFinalizeError('');
          try {
            await finish.mutateAsync({ pollId: finalizing.id, winner: winningId });
          } catch {
            // Lỗi đã hiển thị ngay trong dialog và toast, giữ dialog mở để chủ nhóm xử lý.
          }
        }}>
        <div className="space-y-2.5">
          {finalizeError && <Alert tone="danger">{finalizeError}</Alert>}
          {selectedWinnerExpired && (
            <Alert tone="warning">
              Khung giờ dẫn đầu đã bắt đầu hoặc đã trôi qua nên không thể chốt. Vui lòng hủy bình chọn hoặc tạo phiên mới.
            </Alert>
          )}
          {leading.map((option) => {
            const expired = Date.parse(option.startTimeUtc) <= Date.now();
            return (
              <label key={option.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3 text-sm">
                <span className="flex items-center gap-2">
                  <input type="radio" name="poll-winner" checked={winningId === option.id}
                    onChange={() => { setFinalizeError(''); setWinningId(option.id); }} />
                  <span className="tabular-nums">{formatEventTimeRange(option.startTimeUtc, option.endTimeUtc)} · {option.voteCount} phiếu</span>
                </span>
                {expired && <Badge tone="neutral">Đã qua giờ</Badge>}
              </label>
            );
          })}
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={Boolean(canceling)} onCancel={() => { if (!cancel.isPending) { setCancelError(''); setCanceling(null); } }}
        title="Hủy phiên bình chọn?"
        description={cancelError || 'Nhóm sẽ ngừng nhận phiếu và phiên này không tạo sự kiện trong lịch cá nhân.'}
        confirmLabel="Hủy phiên" danger
        onConfirm={async () => {
          if (!canceling) return;
          setCancelError('');
          try {
            await cancel.mutateAsync(canceling.id);
          } catch {
            // Giữ dialog mở với thông báo lỗi rõ ràng.
          }
        }} />
      {inviting && <PollInviteDialog groupId={groupId} pollId={inviting.id} onClose={() => setInviting(null)} />}
    </>
  );
}

function CreatePollDialog({ groupId, suggestions, onCancel, onCreated }: {
  groupId: number; suggestions: CommonSlotDto[]; onCancel: () => void; onCreated: () => Promise<void>;
}) {
  const toast = useToast();
  const displayTz = resolveDisplayTimeZone();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const initialDeadline = useRef<DefaultDeadlineResult | null>(null);
  if (initialDeadline.current === null) {
    initialDeadline.current = defaultPollDeadlineFromSuggestions(suggestions, displayTz);
  }
  const [closes, setCloses] = useState(() => initialDeadline.current!.value);
  const [deadlineWarning, setDeadlineWarning] = useState(() => initialDeadline.current!.warning);
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [choices, setChoices] = useState(() => Array.from({ length: 2 }, (_, index) => {
    const suggestion = suggestions[index];
    return suggestion && Date.parse(suggestion.startTimeUtc) > Date.now()
      ? { start: toLocalDateTimeInput(suggestion.startTimeUtc, displayTz), end: toLocalDateTimeInput(suggestion.endTimeUtc, displayTz) }
      : { start: '', end: '' };
  }));
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const inFlightRef = useRef(false);

  const mutation = useMutation<PollDto, NormalizedApiError, PollDraftDto>({
    mutationFn: (payload) => groupsApi.createPoll(groupId, payload),
    onSuccess: async () => { toast.success('Đã tạo phiên bình chọn.'); await onCreated(); },
    onError: (error) => { setFormError(error.message); },
    onSettled: () => { inFlightRef.current = false; },
  });

  function clearError(key: string) {
    setFormError('');
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function syncAutoDeadline(nextChoices: Array<{ start: string; end: string }>) {
    // Chỉ tự cập nhật hạn nhận phiếu khi người dùng chưa chủ động chỉnh sửa tay.
    if (deadlineTouched) return;
    const starts = nextChoices
      .map((item) => (item.start ? parseLocalDateTimeToIso(item.start, displayTz) : null))
      .filter((iso): iso is string => Boolean(iso))
      .map((iso) => Date.parse(iso))
      .filter((ms) => !Number.isNaN(ms));
    if (starts.length === 0) {
      setDeadlineWarning('');
      return;
    }
    const next = computeDefaultPollDeadline(starts, Date.now(), displayTz);
    setCloses(next.value);
    setDeadlineWarning(next.warning);
  }

  function changeChoice(index: number, field: 'start' | 'end', value: string) {
    clearError(`option-${index}`);
    clearError('closes');
    const nextChoices = choices.map((choice, i) => (i === index ? { ...choice, [field]: value } : choice));
    setChoices(nextChoices);
    if (field === 'start') {
      syncAutoDeadline(nextChoices);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || mutation.isPending) return;

    const nowMs = Date.now();
    const nextErrors: Record<string, string> = {};
    const focusOrder: Array<[string, string]> = [];
    const addErr = (key: string, elId: string, msg: string) => {
      if (!nextErrors[key]) {
        nextErrors[key] = msg;
        focusOrder.push([key, elId]);
      }
    };

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      addErr('title', 'poll-title', 'Vui lòng nhập tiêu đề bình chọn tối thiểu 2 ký tự.');
    } else if (trimmedTitle.length > 200) {
      addErr('title', 'poll-title', 'Tiêu đề bình chọn tối đa 200 ký tự.');
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length > 10_000) {
      addErr('description', 'poll-description', 'Mô tả tối đa 10.000 ký tự.');
    }

    if (choices.length < 2 || choices.length > 50) {
      addErr('options', 'poll-start-0', 'Phiên bình chọn cần từ 2 đến 50 phương án.');
    }

    const parsedOptions: Array<{ startTimeUtc: string; endTimeUtc: string }> = [];
    const seenRanges = new Set<string>();
    let earliestStartMs: number | null = null;

    choices.forEach((choice, index) => {
      const key = `option-${index}`;
      if (!choice.start || !choice.end) {
        addErr(key, choice.start ? `poll-end-${index}` : `poll-start-${index}`,
          `Vui lòng nhập đầy đủ giờ bắt đầu và kết thúc cho phương án ${index + 1}.`);
        return;
      }
      const startIso = parseLocalDateTimeToIso(choice.start, displayTz);
      const endIso = parseLocalDateTimeToIso(choice.end, displayTz);
      if (!startIso || !endIso) {
        addErr(key, !startIso ? `poll-start-${index}` : `poll-end-${index}`,
          `Thời gian phương án ${index + 1} không hợp lệ.`);
        return;
      }
      const startMs = Date.parse(startIso);
      const endMs = Date.parse(endIso);
      if (endMs <= startMs) {
        addErr(key, `poll-end-${index}`, `Giờ kết thúc phương án ${index + 1} phải sau giờ bắt đầu.`);
        return;
      }
      if (endMs - startMs > MAX_EVENT_DURATION_MS) {
        addErr(key, `poll-end-${index}`, `Thời lượng phương án ${index + 1} không vượt quá 30 ngày (${MAX_EVENT_DURATION_HOURS} giờ).`);
        return;
      }
      if (startMs <= nowMs) {
        addErr(key, `poll-start-${index}`, `Phương án ${index + 1} không thể bắt đầu ở quá khứ hoặc hiện tại.`);
        return;
      }
      const rangeKey = `${startIso}|${endIso}`;
      if (seenRanges.has(rangeKey)) {
        addErr(key, `poll-start-${index}`, `Phương án ${index + 1} bị trùng khoảng thời gian với một phương án khác.`);
        return;
      }
      seenRanges.add(rangeKey);
      if (earliestStartMs === null || startMs < earliestStartMs) earliestStartMs = startMs;
      parsedOptions.push({ startTimeUtc: startIso, endTimeUtc: endIso });
    });

    const closesIso = closes ? parseLocalDateTimeToIso(closes, displayTz) : null;
    if (!closesIso) {
      addErr('closes', 'poll-deadline', 'Vui lòng chọn hạn nhận phiếu hợp lệ.');
    } else {
      const closesMs = Date.parse(closesIso);
      if (closesMs <= nowMs) {
        addErr('closes', 'poll-deadline', 'Hạn nhận phiếu phải lớn hơn thời điểm hiện tại.');
      } else if (earliestStartMs !== null && closesMs >= earliestStartMs) {
        addErr('closes', 'poll-deadline', 'Hạn nhận phiếu phải kết thúc trước thời điểm bắt đầu sớm nhất trong các phương án.');
      }
    }

    if (Object.keys(nextErrors).length > 0 || !closesIso) {
      setFieldErrors(nextErrors);
      const first = focusOrder[0];
      setFormError(first ? nextErrors[first[0]] : 'Vui lòng kiểm tra lại thông tin phiên bình chọn.');
      if (first) document.getElementById(first[1])?.focus();
      return;
    }

    setFieldErrors({});
    setFormError('');
    inFlightRef.current = true;
    mutation.mutate({
      title: trimmedTitle,
      description: trimmedDesc,
      closesAt: closesIso,
      options: parsedOptions,
    });
  }

  return (
    <Modal open onClose={onCancel} title="Tạo phiên bình chọn" preventClose={mutation.isPending}>
      <form noValidate onSubmit={submit} className="space-y-4">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <FormField label="Tiêu đề bình chọn" htmlFor="poll-title" required error={fieldErrors.title}>
          <Input id="poll-title" value={title} maxLength={200}
            onChange={(event) => { setTitle(event.target.value); clearError('title'); }} />
        </FormField>
        <FormField label="Mô tả thêm" htmlFor="poll-description" error={fieldErrors.description}>
          <Textarea id="poll-description" rows={2} value={description}
            onChange={(event) => { setDescription(event.target.value); clearError('description'); }} />
        </FormField>
        <FormField label="Hạn nhận phiếu" htmlFor="poll-deadline" required error={fieldErrors.closes}>
          <Input id="poll-deadline" type="datetime-local" value={closes}
            onChange={(event) => {
              setDeadlineTouched(true);
              setDeadlineWarning('');
              setCloses(event.target.value);
              clearError('closes');
            }} />
        </FormField>
        {deadlineWarning && !fieldErrors.closes && <Alert tone="warning">{deadlineWarning}</Alert>}
        {choices.map((choice, index) => (
          <fieldset key={index} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
            <legend className="px-1 text-sm font-semibold">Phương án {index + 1}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <FormField label={`Bắt đầu phương án ${index + 1}`} htmlFor={`poll-start-${index}`} required>
                <Input id={`poll-start-${index}`} type="datetime-local" value={choice.start}
                  aria-invalid={Boolean(fieldErrors[`option-${index}`])}
                  onChange={(event) => changeChoice(index, 'start', event.target.value)} />
              </FormField>
              <FormField label={`Kết thúc phương án ${index + 1}`} htmlFor={`poll-end-${index}`} required>
                <Input id={`poll-end-${index}`} type="datetime-local" value={choice.end}
                  aria-invalid={Boolean(fieldErrors[`option-${index}`])}
                  onChange={(event) => changeChoice(index, 'end', event.target.value)} />
              </FormField>
            </div>
            {fieldErrors[`option-${index}`] && (
              <p role="alert" className="text-xs text-[var(--color-danger)]">{fieldErrors[`option-${index}`]}</p>
            )}
            {choices.length > 2 && <Button type="button" size="sm" variant="ghost"
              onClick={() => {
                setFieldErrors({});
                setFormError('');
                const nextChoices = choices.filter((_, i) => i !== index);
                setChoices(nextChoices);
                syncAutoDeadline(nextChoices);
              }}>Xóa phương án {index + 1}</Button>}
          </fieldset>
        ))}
        <Button type="button" variant="secondary" disabled={mutation.isPending || choices.length >= 50}
          onClick={() => setChoices((current) => [...current, { start: '', end: '' }])}>
          Thêm phương án
        </Button>
        <div className="flex justify-end gap-2"><ModalCancelButton /><Button type="submit" loading={mutation.isPending}>Tạo bình chọn</Button></div>
      </form>
    </Modal>
  );
}

function PollInviteDialog({ groupId, pollId, onClose }: { groupId: number; pollId: number; onClose: () => void }) {
  const toast = useToast();
  const displayTz = resolveDisplayTimeZone();
  const [expires, setExpires] = useState(() => toLocalDateTimeInput(Date.now() + 7 * 86_400_000, displayTz));
  const [expiryError, setExpiryError] = useState('');
  const [activeId, setActiveId] = useState<number>();
  const [revokeConfirmId, setRevokeConfirmId] = useState<number | null>(null);
  const inFlightRef = useRef(false);

  const query = useQuery({ queryKey: ['poll-invites', pollId], queryFn: () => groupsApi.listPollInvites(pollId), staleTime: 0 });
  const create = useMutation<Awaited<ReturnType<typeof groupsApi.createPollInvite>>, NormalizedApiError, string>({
    mutationFn: (expiresAtIso) => groupsApi.createPollInvite(pollId, expiresAtIso),
    onSuccess: async (invite) => { setActiveId(invite.id); setExpiryError(''); await query.refetch(); },
    onSettled: () => { inFlightRef.current = false; },
  });
  const revoke = useMutation({ mutationFn: (id: number) => groupsApi.revokeInvite(groupId, id),
    onSuccess: async () => {
      setRevokeConfirmId(null);
      await query.refetch();
      toast.success('Đã thu hồi liên kết bình chọn.');
    },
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

  function handleCreateInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || create.isPending) return;
    const expiresIso = parseLocalDateTimeToIso(expires, displayTz);
    if (!expiresIso || Date.parse(expiresIso) <= Date.now()) {
      setExpiryError('Hạn liên kết phải lớn hơn thời điểm hiện tại.');
      document.getElementById('poll-invite-expiry')?.focus();
      return;
    }
    setExpiryError('');
    inFlightRef.current = true;
    create.mutate(expiresIso);
  }

  return (
    <>
      <Modal open onClose={onClose} title="Mời khách bỏ phiếu" preventClose={create.isPending || revoke.isPending}>
        <div className="space-y-4">
          <form noValidate className="flex flex-wrap items-end gap-2" onSubmit={handleCreateInvite}>
            <FormField label="Hạn liên kết" htmlFor="poll-invite-expiry" required error={expiryError}>
              <Input id="poll-invite-expiry" type="datetime-local" value={expires}
                onChange={(event) => { setExpires(event.target.value); setExpiryError(''); }} />
            </FormField>
            <Button type="submit" loading={create.isPending}>Tạo liên kết bình chọn</Button>
          </form>
          {(query.isError || create.isError) && (
            <Alert tone="danger">{create.error?.message || query.error?.message || 'Không tải hoặc tạo được liên kết bình chọn.'}</Alert>
          )}
          {active && <div className="space-y-3">
            <FormField label="Liên kết bỏ phiếu" htmlFor="poll-invite-url">
              <Input id="poll-invite-url" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void copy()}>Sao chép liên kết</Button>
              <Button variant="danger" loading={revoke.isPending} onClick={() => setRevokeConfirmId(active.id)}>Thu hồi liên kết</Button>
            </div>
            <canvas ref={canvas} role="img" aria-label="Mã QR bỏ phiếu" className="rounded-lg bg-white p-1" />
            {qrFailed && <Alert tone="warning">Không tạo được mã QR. Bạn vẫn có thể dùng liên kết.</Alert>}
          </div>}
          {(query.data?.length ?? 0) > 1 && <div className="flex flex-wrap gap-2">
            {query.data?.map((invite) => <Button key={invite.id} size="sm" variant="secondary"
              onClick={() => { setQrFailed(false); setActiveId(invite.id); }}>Liên kết #{invite.id}</Button>)}
          </div>}
        </div>
      </Modal>

      <ConfirmDialog
        open={revokeConfirmId !== null}
        title="Thu hồi liên kết bình chọn?"
        description="Khách mời sẽ không thể tiếp tục truy cập hoặc bỏ phiếu qua liên kết này nữa."
        confirmLabel="Thu hồi liên kết"
        danger
        onCancel={() => { if (!revoke.isPending) setRevokeConfirmId(null); }}
        onConfirm={async () => {
          if (revokeConfirmId === null) return;
          try {
            await revoke.mutateAsync(revokeConfirmId);
          } catch {
            // Thông báo lỗi đã hiển thị qua toast.
          }
        }}
      />
    </>
  );
}
