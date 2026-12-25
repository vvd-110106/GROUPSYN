import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, FormField, Input, Skeleton } from '@/components/ui';
import { PollBallot } from '@/features/groups/PollBallot';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { NormalizedApiError } from '@/types/api';
import type { GuestPollDto, PollDto } from '@/types/group';
import { formatDateTime } from '@/utils/format';

export function GuestPollPage() {
  const { pollId, token = '' } = useParams();
  return <GuestPoll key={`${pollId}:${token}`} id={Number(pollId)} token={token} />;
}

function GuestPoll({ id, token }: { id: number; token: string }) {
  const client = useQueryClient();
  const [displayName, setDisplayName] = useState('');
  const [nameError, setNameError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const sessionInFlightRef = useRef(false);
  const key = ['guest-poll', id, token];
  const query = useQuery<GuestPollDto, NormalizedApiError>({
    queryKey: key,
    queryFn: () => groupsApi.guestPoll(id, token),
    enabled: Number.isSafeInteger(id) && id > 0 && Boolean(token),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const session = useMutation<GuestPollDto, NormalizedApiError, string>({
    mutationFn: (name) => groupsApi.startGuestPoll(id, token, name),
    onSuccess: (data) => {
      setNameError('');
      client.setQueryData(key, data);
    },
    onError: () => { void query.refetch(); },
    onSettled: () => { sessionInFlightRef.current = false; },
  });
  const vote = useMutation<PollDto, NormalizedApiError, number[]>({
    mutationFn: (ids) => groupsApi.vote(id, ids, token),
    onSuccess: (poll) => {
      client.setQueryData<GuestPollDto>(key, (current) => current && { ...current, poll });
      setConfirmed(true);
    },
    onError: () => { setConfirmed(false); void query.refetch(); },
  });

  if (!Number.isSafeInteger(id) || id < 1 || !token) return <Alert tone="danger">Liên kết bình chọn không hợp lệ.</Alert>;
  if (query.isPending) return <Skeleton className="h-48 w-full" />;
  if (query.isError) return <Alert tone="danger">{query.error.message}</Alert>;

  const { poll, guestName } = query.data;
  return (
    <Card className="mx-auto max-w-2xl space-y-4">
      <h1 className="gs-page-title">{poll.title}</h1>
      <Badge tone={poll.votingOpen ? 'success' : 'neutral'}>
        {poll.status === 'FINALIZED' ? 'Đã chốt lịch' : poll.status === 'CANCELLED' ? 'Đã hủy'
          : poll.votingOpen ? 'Đang nhận phiếu' : 'Đã hết hạn bình chọn · Chờ chủ nhóm chốt'}
      </Badge>
      {poll.description && <p className="text-sm text-[var(--color-text-secondary)]">{poll.description}</p>}
      {poll.closesAt && <p className="text-sm text-[var(--color-text-secondary)]">Hạn nhận phiếu {formatDateTime(poll.closesAt)}</p>}
      {session.error && <Alert tone="danger">{session.error.message}</Alert>}
      {vote.error && <Alert tone="danger">{vote.error.message}</Alert>}
      {poll.votingOpen && !guestName && <form noValidate className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        if (sessionInFlightRef.current || session.isPending) return;
        const name = displayName.trim();
        if (name.length < 2) {
          setNameError('Vui lòng nhập tên hiển thị tối thiểu 2 ký tự.');
          document.getElementById('poll-guest-name')?.focus();
          return;
        }
        if (name.length > 100) {
          setNameError('Tên hiển thị tối đa 100 ký tự.');
          document.getElementById('poll-guest-name')?.focus();
          return;
        }
        setNameError('');
        sessionInFlightRef.current = true;
        session.mutate(name);
      }}>
        <FormField label="Tên hiển thị" htmlFor="poll-guest-name" required error={nameError}>
          <Input id="poll-guest-name" maxLength={100} value={displayName}
            onChange={(event) => { setDisplayName(event.target.value); if (nameError) setNameError(''); }} />
        </FormField>
        <Button type="submit" loading={session.isPending}>Bắt đầu bỏ phiếu</Button>
      </form>}
      {guestName && <p className="text-sm font-medium">Đang xem với tên {guestName}</p>}
      {confirmed && <Alert tone="success">Đã lưu phiếu của bạn.</Alert>}
      <PollBallot poll={poll} saving={vote.isPending} label="Gửi bình chọn" onVote={poll.votingOpen && guestName
        ? async (ids) => { await vote.mutateAsync(ids); } : undefined} />
    </Card>
  );
}
