import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck,
  Check,
  Clock,
  Copy,
  Link2,
  MapPin,
  Plus,
  Trash2,
  UserPlus,
  Vote,
} from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { AiInsightCard } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveGroupCover } from '@/components/media/mediaCatalog';
import {
  Avatar,
  AvatarGroup,
  Badge,
  Breadcrumb,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Modal,
  Select,
  Tabs,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
import type { GroupInviteDto, PollDto } from '@/types/group';
import { formatDateTime } from '@/utils/format';

const HEATMAP_DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HEATMAP_SLOTS = ['08:00–10:00', '10:00–12:00', '14:00–16:00', '19:00–21:00'];

const INITIAL_HEATMAP: Record<string, number> = {
  'T2-0': 2, 'T2-1': 1, 'T2-2': 3, 'T2-3': 3,
  'T3-0': 3, 'T3-1': 2, 'T3-2': 4, 'T3-3': 2,
  'T4-0': 3, 'T4-1': 3, 'T4-2': 2, 'T4-3': 4,
  'T5-0': 1, 'T5-1': 2, 'T5-2': 3, 'T5-3': 3,
  'T6-0': 2, 'T6-1': 3, 'T6-2': 2, 'T6-3': 4,
  'T7-0': 4, 'T7-1': 4, 'T7-2': 3, 'T7-3': 2,
  'CN-0': 3, 'CN-1': 3, 'CN-2': 2, 'CN-3': 1,
};

export function GroupDetailPage() {
  const { groupId } = useParams();
  const id = Number(groupId || 1);
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('overview');
  const [mySlots, setMySlots] = useState<string[]>(['T3-2', 'T7-0', 'T7-1']);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteType, setInviteType] = useState<'GUEST_ACCESS' | 'MEMBER_JOIN'>('GUEST_ACCESS');
  const [revokeTarget, setRevokeTarget] = useState<GroupInviteDto | null>(null);

  const [pollOpen, setPollOpen] = useState(false);
  const [pollTitle, setPollTitle] = useState('');
  const [pollDesc, setPollDesc] = useState('');
  const [finalizePoll, setFinalizePoll] = useState<PollDto | null>(null);
  const [winningOptionId, setWinningOptionId] = useState<number>(0);

  const { data: group } = useQuery({
    queryKey: ['group', id],
    queryFn: () => groupsApi.detail(id),
  });
  const { data: commonSlots = [] } = useQuery({
    queryKey: ['group-common-slots', id],
    queryFn: () => groupsApi.commonSlots(id),
  });
  const { data: polls = [] } = useQuery({
    queryKey: ['group-polls', id],
    queryFn: () => groupsApi.listPolls(id),
  });
  const { data: invites = [] } = useQuery({
    queryKey: ['group-invites', id],
    queryFn: () => groupsApi.listInvites(id),
  });

  const voteMutation = useMutation({
    mutationFn: ({ pollId, optionIds }: { pollId: number; optionIds: number[] }) =>
      groupsApi.vote(pollId, optionIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-polls', id] });
      toast.success('Đã cập nhật phiếu bình chọn của bạn!');
    },
  });

  const finalizeMutation = useMutation({
    mutationFn: ({ pollId, optionId }: { pollId: number; optionId: number }) =>
      groupsApi.finalizePoll(pollId, optionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-polls', id] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.success('Đã chốt lịch và đồng bộ vào lịch cá nhân!');
      setFinalizePoll(null);
    },
  });

  const createPollMutation = useMutation({
    mutationFn: () =>
      groupsApi.createPoll(id, {
        title: pollTitle.trim(),
        description: pollDesc.trim() || undefined,
        options: commonSlots.slice(0, 2).map((s, idx) => ({
          startTimeUtc: s.startTimeUtc,
          endTimeUtc: s.endTimeUtc,
          locationHint: idx === 0 ? 'Online Meet' : 'Phòng họp nhóm',
        })),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-polls', id] });
      toast.success('Đã tạo phiên bình chọn mới!');
      setPollTitle('');
      setPollDesc('');
      setPollOpen(false);
      setTab('polls');
    },
  });

  const createInviteMutation = useMutation({
    mutationFn: () => groupsApi.createInvite(id, { inviteType, maxUses: 10 }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-invites', id] });
      toast.success('Đã tạo liên kết mời mới!');
      setInviteOpen(false);
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: groupsApi.revokeInvite,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-invites', id] });
      toast.info('Đã thu hồi liên kết mời.');
      setRevokeTarget(null);
    },
  });

  function toggleHeatmapCell(key: string) {
    setMySlots((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  const bestSlot = commonSlots[0];
  const memberList = group?.members || [];

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Nhóm của tôi', to: ROUTES.GROUPS },
          { label: group?.name || `Nhóm #${id}` },
        ]}
      />

      {/* Group Hero Banner */}
      <Card padding="none" className="overflow-hidden">
        <div className="relative h-36 w-full sm:h-44">
          <SmartImage
            src={resolveGroupCover(group || {})}
            alt={group?.name || 'Không gian nhóm'}
            aspect="21/9"
            className="h-full w-full"
            loading="eager"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-slate-950/15" />
          </SmartImage>
          <div className="absolute inset-x-4 bottom-4 flex flex-col justify-between gap-3 sm:inset-x-6 sm:flex-row sm:items-end">
            <div className="text-white">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                  {group?.name || 'Không gian nhóm'}
                </h1>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm">
                  {group?.memberCount || 4} thành viên
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                {group?.description || 'Phối hợp giờ rảnh chung và bình chọn lịch nhóm.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
                <UserPlus className="h-4 w-4" />
                Mời / Link khách
              </Button>
              <Button size="sm" onClick={() => setPollOpen(true)}>
                <Vote className="h-4 w-4" />
                Tạo bình chọn
              </Button>
            </div>
          </div>
        </div>
        {memberList.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-3">
              <AvatarGroup members={memberList.map((m) => ({ name: m.fullName }))} max={5} size="xs" />
              <span className="text-xs text-[var(--color-text-secondary)]">
                {memberList.length}/{group?.memberCount || memberList.length} thành viên đã đồng bộ lịch
              </span>
            </div>
            <Badge tone="success" dot>
              Sẵn sàng chốt lịch
            </Badge>
          </div>
        )}
      </Card>

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Tổng quan' },
          { key: 'heatmap', label: 'Giờ rảnh & Heatmap' },
          { key: 'polls', label: `Bình chọn (${polls.length})` },
          { key: 'members', label: 'Thành viên & Lời mời' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {bestSlot && (
              <AiInsightCard
                phase="RULE_BASED"
                title="Khung giờ phù hợp nhất của nhóm"
                summary={`Đề xuất ${formatDateTime(bestSlot.startTimeUtc)} vì có ${bestSlot.availableCount}/${bestSlot.totalParticipants} thành viên rảnh (${bestSlot.score}% phù hợp trên Heatmap).`}
                bullets={commonSlots.slice(0, 3).map(
                  (slot, idx) =>
                    `${idx === 0 ? 'Phương án #1' : `Phương án thay thế #${idx + 1}`}: ${formatDateTime(
                      slot.startTimeUtc,
                    )} (${slot.availableCount}/${slot.totalParticipants} người · ${slot.score}%)`,
                )}
                actions={
                  <>
                    <Button size="sm" variant="ai" onClick={() => setPollOpen(true)}>
                      <Vote className="h-3.5 w-3.5" />
                      Xác nhận &amp; Mở bình chọn
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setTab('heatmap')}>
                      So sánh trên Heatmap
                    </Button>
                  </>
                }
              />
            )}

            <Card className="space-y-4">
              <h2 className="text-base font-semibold">Thành viên &amp; Trạng thái phản hồi</h2>
              <div className="divide-y divide-[var(--color-divider)]">
                {memberList.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={m.fullName} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{m.fullName}</div>
                        <div className="truncate text-xs text-[var(--color-text-secondary)]">
                          {m.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={m.role === 'OWNER' ? 'primary' : 'neutral'}>
                        {m.role === 'OWNER' ? 'Trưởng nhóm' : 'Thành viên'}
                      </Badge>
                      <Badge tone="success" dot>
                        Đã đồng bộ
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="h-fit space-y-4 lg:col-span-5">
            <h2 className="text-base font-semibold">Hoạt động gần đây</h2>
            <ul className="space-y-3.5 text-xs text-[var(--color-text-secondary)]">
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                  <Clock className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong className="text-[var(--color-text-primary)]">Minh Nguyễn</strong> đã mở
                  bình chọn khung giờ Sprint Planning Tuần 2.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-success-soft)] text-[var(--color-success)]">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong className="text-[var(--color-text-primary)]">Nguyễn Thu Hà</strong> đã
                  bình chọn 2 khung giờ rảnh trên bảng Heatmap.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-info-soft)] text-[var(--color-info)]">
                  <Link2 className="h-3.5 w-3.5" />
                </span>
                <span>
                  Đã tạo liên kết khách mời có hiệu lực 7 ngày cho khách ngoài nhóm.
                </span>
              </li>
            </ul>
          </Card>
        </div>
      )}

      {tab === 'heatmap' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">Bản đồ giờ rảnh chung (Heatmap)</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Nhấn vào từng ô để đánh dấu khung giờ rảnh của bạn. Màu càng đậm càng nhiều thành viên rảnh.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => toast.success(`Đã lưu ${mySlots.length} khung giờ rảnh của bạn!`)}
              >
                Lưu giờ rảnh ({mySlots.length})
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-separate border-spacing-1.5 text-center text-xs">
                <thead>
                  <tr>
                    <th className="w-24 text-left text-[var(--color-text-secondary)]">Khung giờ</th>
                    {HEATMAP_DAYS.map((d) => (
                      <th key={d} className="font-semibold text-[var(--color-text-secondary)]">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {HEATMAP_SLOTS.map((slot, sIdx) => (
                    <tr key={slot}>
                      <td className="text-left font-medium text-[var(--color-text-secondary)] tabular-nums">
                        {slot}
                      </td>
                      {HEATMAP_DAYS.map((day) => {
                        const key = `${day}-${sIdx}`;
                        const base = INITIAL_HEATMAP[key] || 1;
                        const mine = mySlots.includes(key);
                        const count = Math.min(4, base + (mine ? 1 : 0));
                        const tone =
                          count >= 4
                            ? 'bg-[var(--color-primary)] text-white shadow-xs'
                            : count === 3
                              ? 'bg-[var(--color-primary)]/65 text-white'
                              : count === 2
                                ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                                : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-muted)]';
                        return (
                          <td key={key}>
                            <button
                              type="button"
                              aria-pressed={mine}
                              aria-label={`${day} ${slot}: ${count}/4 thành viên rảnh${mine ? ' (bạn đã chọn)' : ''}`}
                              onClick={() => toggleHeatmapCell(key)}
                              className={`h-10 w-full rounded-xl font-semibold tabular-nums transition-all duration-150 hover:scale-[1.03] ${tone} ${
                                mine ? 'ring-2 ring-[var(--color-ai-accent)] ring-offset-1' : ''
                              }`}
                            >
                              {count}/4
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-text-secondary)]">
              <span>Chú thích:</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded bg-[var(--color-bg-elevated)]" /> 1/4 rảnh
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded bg-[var(--color-primary-soft)]" /> 2/4 rảnh
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded bg-[var(--color-primary)]/65" /> 3/4 rảnh
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded bg-[var(--color-primary)]" /> Tất cả rảnh
              </span>
            </div>
          </Card>

          <Card className="space-y-4 lg:col-span-4">
            <h2 className="text-base font-semibold">Top khung giờ rảnh chung</h2>
            <div className="space-y-2.5">
              {commonSlots.map((slot, idx) => (
                <div
                  key={idx}
                  className={`space-y-2 rounded-xl border p-3 ${
                    idx === 0
                      ? 'border-[var(--color-primary)]/40 bg-[var(--color-primary-soft)]/35'
                      : 'border-[var(--color-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Badge tone={idx === 0 ? 'success' : 'primary'}>
                      {slot.availableCount}/{slot.totalParticipants} người rảnh
                    </Badge>
                    <span className="text-xs font-semibold tabular-nums">{slot.score}%</span>
                  </div>
                  <div className="text-sm font-medium tabular-nums">
                    {formatDateTime(slot.startTimeUtc)}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                    <div
                      className="h-full rounded-full bg-[var(--color-primary)]"
                      style={{ width: `${slot.score}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <Button className="w-full" size="sm" onClick={() => setPollOpen(true)}>
              Tạo bình chọn từ Top khung giờ
            </Button>
          </Card>
        </div>
      )}

      {tab === 'polls' && (
        <div className="space-y-4">
          {polls.length === 0 ? (
            <EmptyState
              title="Chưa có phiên bình chọn nào"
              description="Tạo phiên bình chọn từ các khung giờ rảnh chung để cả nhóm cùng chọn."
            />
          ) : (
            polls.map((poll) => {
              const maxVotes = Math.max(1, ...poll.options.map((o) => o.voteCount));
              return (
                <Card key={poll.id} className="space-y-4">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold">{poll.title}</h3>
                        <Badge tone={poll.status === 'OPEN' ? 'success' : 'primary'} dot>
                          {poll.status === 'OPEN' ? 'Đang mở' : 'Đã chốt lịch'}
                        </Badge>
                      </div>
                      {poll.description && (
                        <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                          {poll.description}
                        </p>
                      )}
                    </div>

                    {poll.status === 'OPEN' && group?.myRole === 'OWNER' && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setFinalizePoll(poll);
                          setWinningOptionId(poll.options[0]?.id || 0);
                        }}
                      >
                        <CalendarCheck className="h-4 w-4" />
                        Chốt lịch &amp; Đồng bộ
                      </Button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {poll.options.map((opt) => {
                      const pct = Math.round((opt.voteCount / maxVotes) * 100);
                      const isWinner = poll.winningOptionId === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={`rounded-xl border p-3.5 transition ${
                            isWinner
                              ? 'border-[var(--color-success)] bg-[var(--color-success-soft)]/50'
                              : opt.votedByMe
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/45'
                                : 'border-[var(--color-border)]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2 text-sm font-medium">
                                <Clock className="h-4 w-4 text-[var(--color-primary)]" />
                                <span className="tabular-nums">{formatDateTime(opt.startTimeUtc)}</span>
                                {isWinner && <Badge tone="success">Đã chọn</Badge>}
                              </div>
                              {opt.locationHint && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                                  <MapPin className="h-3.5 w-3.5" />
                                  {opt.locationHint}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-3">
                              <span className="text-xs font-semibold tabular-nums">
                                {opt.voteCount} phiếu
                              </span>
                              {poll.status === 'OPEN' && (
                                <Button
                                  size="sm"
                                  variant={opt.votedByMe ? 'primary' : 'secondary'}
                                  onClick={() => {
                                    const current = poll.options
                                      .filter((o) => o.votedByMe)
                                      .map((o) => o.id);
                                    const next = opt.votedByMe
                                      ? current.filter((x) => x !== opt.id)
                                      : [...current, opt.id];
                                    voteMutation.mutate({ pollId: poll.id, optionIds: next });
                                  }}
                                >
                                  {opt.votedByMe ? 'Đã chọn' : 'Bình chọn'}
                                </Button>
                              )}
                            </div>
                          </div>

                          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                            <div
                              className="h-full rounded-full bg-[var(--color-primary)] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'members' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="text-base font-semibold">Danh sách thành viên</h2>
            <div className="divide-y divide-[var(--color-divider)]">
              {memberList.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar name={m.fullName} size="sm" />
                    <div>
                      <div className="text-sm font-medium">{m.fullName}</div>
                      <div className="text-xs text-[var(--color-text-secondary)]">{m.email}</div>
                    </div>
                  </div>
                  <Badge tone={m.role === 'OWNER' ? 'primary' : 'neutral'}>
                    {m.role === 'OWNER' ? 'Trưởng nhóm' : 'Thành viên'}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Liên kết mời &amp; Khách mời</h2>
              <Button size="sm" variant="secondary" onClick={() => setInviteOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Tạo link
              </Button>
            </div>
            <div className="space-y-2.5">
              {invites.map((inv) => {
                const usagePct = inv.maxUses
                  ? Math.min(100, Math.round((inv.usedCount / inv.maxUses) * 100))
                  : 0;
                return (
                  <div
                    key={inv.id}
                    className="space-y-2 rounded-xl border border-[var(--color-border)] p-3"
                  >
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge tone={inv.inviteType === 'GUEST_ACCESS' ? 'ai' : 'primary'}>
                            {inv.inviteType === 'GUEST_ACCESS' ? 'Link Khách mời' : 'Mời thành viên'}
                          </Badge>
                          <span className="text-xs text-[var(--color-text-secondary)] tabular-nums">
                            Đã dùng {inv.usedCount}/{inv.maxUses || '∞'}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-medium">{inv.inviteUrl}</p>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            navigator.clipboard?.writeText(inv.inviteUrl);
                            toast.success('Đã sao chép liên kết mời!');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => setRevokeTarget(inv)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {inv.maxUses && (
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                        <div
                          className="h-full rounded-full bg-[var(--color-primary)]"
                          style={{ width: `${usagePct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      <Modal open={pollOpen} onClose={() => setPollOpen(false)} title="Tạo phiên bình chọn" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pollTitle.trim()) return;
            createPollMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Tiêu đề bình chọn" required>
            <Input
              value={pollTitle}
              onChange={(e) => setPollTitle(e.target.value)}
              placeholder="Ví dụ: Chốt lịch họp tuần tới"
            />
          </FormField>
          <FormField label="Mô tả thêm">
            <Textarea
              rows={2}
              value={pollDesc}
              onChange={(e) => setPollDesc(e.target.value)}
              placeholder="Tự động đính kèm 2 khung giờ rảnh chung tốt nhất."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPollOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={createPollMutation.isPending}>
              Tạo bình chọn
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(finalizePoll)}
        onClose={() => setFinalizePoll(null)}
        title="Chốt lịch & Đồng bộ lịch cá nhân"
        size="sm"
      >
        {finalizePoll && (
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-secondary)]">
              Chọn khung giờ cuối cùng cho <strong>{finalizePoll.title}</strong> (trường hợp đồng
              phiếu, Trưởng nhóm quyết định phương án chốt):
            </p>
            <div className="space-y-2">
              {finalizePoll.options.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 text-sm ${
                    winningOptionId === opt.id
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                      : 'border-[var(--color-border)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="winner"
                      checked={winningOptionId === opt.id}
                      onChange={() => setWinningOptionId(opt.id)}
                    />
                    <span className="tabular-nums">{formatDateTime(opt.startTimeUtc)}</span>
                  </span>
                  <Badge tone="neutral">{opt.voteCount} phiếu</Badge>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setFinalizePoll(null)}>
                Hủy
              </Button>
              <Button
                loading={finalizeMutation.isPending}
                onClick={() =>
                  finalizeMutation.mutate({ pollId: finalizePoll.id, optionId: winningOptionId })
                }
              >
                Xác nhận chốt lịch
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Tạo liên kết mời" size="sm">
        <div className="space-y-4">
          <FormField label="Loại liên kết">
            <Select
              value={inviteType}
              onChange={(e) => setInviteType(e.target.value as 'GUEST_ACCESS' | 'MEMBER_JOIN')}
              options={[
                { value: 'GUEST_ACCESS', label: 'Link Khách mời (không cần tài khoản)' },
                { value: 'MEMBER_JOIN', label: 'Link mời Thành viên chính thức' },
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Hủy
            </Button>
            <Button loading={createInviteMutation.isPending} onClick={() => createInviteMutation.mutate()}>
              Tạo liên kết
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Thu hồi liên kết mời"
        description="Liên kết này sẽ hết hiệu lực ngay lập tức. Bạn có chắc muốn thu hồi?"
        confirmLabel="Thu hồi"
        danger
        loading={revokeInviteMutation.isPending}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revokeInviteMutation.mutate(revokeTarget.id)}
      />
    </div>
  );
}
