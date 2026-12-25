import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Plus,
  Trash2,
  UserPlus,
  Vote,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AiInsightCard } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveGroupCover } from '@/components/media/mediaCatalog';
import {
  Alert,
  Avatar,
  AvatarGroup,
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
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
import { useAuthStore } from '@/stores/authStore';
import type { NormalizedApiError } from '@/types/api';
import type { GroupAvailabilityDto, GroupInviteDto, GroupMemberDto, PollDto } from '@/types/group';
import { formatDateTime, formatEventTimeRange } from '@/utils/format';
import { GroupAvailabilityPanel } from './GroupAvailabilityPanel';
import { GroupPollPanel } from './GroupPollPanel';

const workspaceDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

export function GroupDetailPage() {
  const { groupId } = useParams();
  const id = Number(groupId);
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = useAuthStore((state) => state.user?.id);
  const dateParam = searchParams.get('availabilityDate');
  const availabilityDate = dateParam ?? workspaceDate.format(new Date());

  const [tab, setWorkspaceTab] = useState(dateParam ? 'heatmap' : searchParams.get('view') === 'polls' ? 'polls' : 'overview');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteType, setInviteType] = useState<GroupInviteDto['inviteType']>('MEMBER_JOIN');
  const [inviteDays, setInviteDays] = useState('7');
  const [inviteUrls, setInviteUrls] = useState<Record<number, string>>({});
  const [revokeTarget, setRevokeTarget] = useState<GroupInviteDto | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editError, setEditError] = useState('');
  const [confirmAction, setConfirmAction] = useState<'delete' | 'leave' | null>(null);
  const [actionError, setActionError] = useState('');
  const [removeTarget, setRemoveTarget] = useState<GroupMemberDto | null>(null);
  const [removeError, setRemoveError] = useState('');

  const [pollOpen, setPollOpen] = useState(false);

  const validId = Number.isSafeInteger(id) && id > 0;
  const groupQuery = useQuery<Awaited<ReturnType<typeof groupsApi.detail>>, NormalizedApiError>({
    queryKey: ['group', id],
    queryFn: () => groupsApi.detail(id),
    enabled: validId,
    retry: false,
  });
  const group = groupQuery.data;
  const isOwner = group?.myRole === 'OWNER';
  const availabilityKey = ['group-common-slots', id, userId, availabilityDate];
  const availabilityQuery = useQuery<GroupAvailabilityDto, NormalizedApiError>({
    queryKey: availabilityKey,
    queryFn: ({ signal }) => groupsApi.commonSlots(id, availabilityDate, signal),
    enabled: Boolean(group),
    staleTime: 0,
  });
  const commonSlots = availabilityQuery.data?.rankedSlots ?? [];
  const pollsQuery = useQuery<PollDto[], NormalizedApiError>({
    queryKey: ['group-polls', id, userId],
    queryFn: () => groupsApi.listPolls(id),
    enabled: Boolean(group),
    staleTime: 0,
  });
  const polls = pollsQuery.data ?? [];
  const { data: invites = [], isLoading: invitesLoading, error: invitesError, refetch: refetchInvites } = useQuery({
    queryKey: ['group-invites', id],
    queryFn: () => groupsApi.listInvites(id),
    enabled: isOwner && tab === 'members',
    retry: false,
  });

  async function refreshGroup() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['group', id] }),
      queryClient.invalidateQueries({ queryKey: ['groups'] }),
      queryClient.invalidateQueries({ queryKey: ['group-common-slots', id] }),
    ]);
  }

  const editMutation = useMutation({
    mutationFn: () => groupsApi.update(id, { name: name.trim(), description: description.trim() }),
    onSuccess: async (updatedGroup) => {
      queryClient.setQueryData(['group', id], updatedGroup);
      await refreshGroup();
      setEditOpen(false);
      toast.success('Đã cập nhật nhóm.');
    },
  });

  async function exitGroup(action: 'delete' | 'leave') {
    setActionError('');
    try {
      if (action === 'delete') await groupsApi.remove(id);
      else await groupsApi.leave(id);
      toast.success(action === 'delete' ? 'Đã giải tán nhóm.' : 'Đã rời nhóm.');
      setConfirmAction(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['events'] }),
      ]);
      navigate(ROUTES.GROUPS, { replace: true });
    } catch (error) {
      const msg = (error as NormalizedApiError)?.message || 'Không thể thực hiện thao tác này. Vui lòng thử lại.';
      setActionError(msg);
      toast.error(msg);
    }
  }

  const createInviteMutation = useMutation({
    mutationFn: () => groupsApi.createInvite(id, {
      inviteType,
      expiresAt: new Date(Date.now() + Number(inviteDays) * 86_400_000).toISOString(),
    }),
    onSuccess: (invite) => {
      if (invite.inviteUrl) {
        const url = invite.inviteUrl;
        setInviteUrls((current) => ({ ...current, [invite.id]: url }));
      }
      queryClient.invalidateQueries({ queryKey: ['group-invites', id] });
      toast.success('Đã tạo liên kết mời mới!');
      setInviteOpen(false);
      setTab('members');
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: number) => groupsApi.revokeInvite(id, inviteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-invites', id] });
      toast.info('Đã thu hồi liên kết mời.');
      setRevokeTarget(null);
    },
  });

  function changeAvailabilityDate(date: string) {
    const params = new URLSearchParams(searchParams);
    params.set('availabilityDate', date);
    setSearchParams(params, { replace: true });
  }

  function setTab(next: string) {
    setWorkspaceTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'heatmap') {
      params.set('availabilityDate', availabilityDate);
    } else {
      params.delete('availabilityDate');
    }
    if (next === 'polls') params.set('view', 'polls');
    else params.delete('view');
    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true });
    }
  }

  const bestSlot = commonSlots[0];
  const memberList = group?.members ?? [];

  if (validId && groupQuery.isLoading) return <Skeleton className="h-44 w-full" />;
  if (!validId || groupQuery.error || !group) {
    const error = groupQuery.error;
    return (
      <Alert tone="danger">
        <p>{error?.message ?? 'Không tìm thấy nhóm.'}</p>
        {validId && error && error.status !== 403 && error.status !== 404 && (
          <Button size="sm" variant="secondary" onClick={() => void groupQuery.refetch()}>Thử lại</Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => navigate(ROUTES.GROUPS)}>Về nhóm của tôi</Button>
      </Alert>
    );
  }

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Nhóm của tôi', to: ROUTES.GROUPS },
          { label: group.name },
        ]}
      />

      <Card padding="none" className="overflow-hidden">
        <div className="relative grid min-h-36 w-full items-end sm:min-h-44">
          <div className="absolute inset-0">
            <SmartImage
              src={resolveGroupCover(group)}
              alt={group.name}
              aspect="21/9"
              className="h-full w-full"
              loading="eager"
            >
              <div className="absolute inset-0 bg-slate-950/75" />
            </SmartImage>
          </div>
          <div className="relative flex flex-col justify-between gap-3 p-4 sm:px-6 lg:flex-row lg:items-end">
            <div className="min-w-0 text-white">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="gs-page-title wrap-anywhere">
                  {group.name}
                </h1>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm">
                  {group.memberCount} thành viên
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                {group.description || 'Phối hợp giờ rảnh chung và bình chọn lịch nhóm.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              {isOwner && (
                <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
                  <UserPlus className="h-4 w-4" />
                  Mời tham gia
                </Button>
              )}
              {isOwner && <Button size="sm" onClick={() => setPollOpen(true)}>
                <Vote className="h-4 w-4" />
                Tạo bình chọn
              </Button>}
            </div>
          </div>
        </div>
        {memberList.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-3">
              <AvatarGroup members={memberList.map((m) => ({ name: m.fullName }))} max={5} size="xs" />
              <span className="text-xs text-[var(--color-text-secondary)]">
                {group.memberCount} thành viên trong nhóm
              </span>
            </div>
          </div>
        )}
      </Card>

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Tổng quan' },
          { key: 'heatmap', label: 'Giờ rảnh chung' },
          { key: 'polls', label: pollsQuery.isSuccess ? `Bình chọn (${polls.length})` : 'Bình chọn' },
          { key: 'members', label: 'Thành viên & Lời mời' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {availabilityQuery.isError && <Alert tone="danger">Không thể tải giờ rảnh chung.</Alert>}
            {!availabilityQuery.isError && bestSlot && (
              <AiInsightCard
                phase="RULE_BASED"
                title="Khung giờ phù hợp nhất của nhóm"
                summary={`${formatEventTimeRange(bestSlot.startTimeUtc, bestSlot.endTimeUtc)} có ${bestSlot.availableCount}/${bestSlot.totalParticipants} thành viên rảnh.`}
                bullets={commonSlots.slice(0, 3).map(
                  (slot, idx) =>
                    `${idx === 0 ? 'Phương án #1' : `Phương án thay thế #${idx + 1}`}: ${formatDateTime(
                      slot.startTimeUtc,
                    )} (${slot.availableCount}/${slot.totalParticipants} người · ${slot.score}%)`,
                )}
                actions={
                  <>
                    {isOwner && <Button size="sm" onClick={() => setPollOpen(true)}>
                      <Vote className="h-3.5 w-3.5" />
                      Tạo bình chọn
                    </Button>}
                    <Button size="sm" variant="secondary" onClick={() => setTab('heatmap')}>
                      Xem giờ rảnh chung
                    </Button>
                  </>
                }
              />
            )}

            <Card className="space-y-4">
              <h2 className="text-base font-semibold">Thành viên nhóm</h2>
              <PaginatedList key={id} items={memberList} pageSize={8} label="Phân trang trạng thái thành viên">
                {(visibleItems) => (
                  <div className="divide-y divide-[var(--color-divider)]">
                    {visibleItems.map((m) => (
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
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </PaginatedList>
            </Card>
          </div>

          <Card className="h-fit space-y-4 lg:col-span-5">
            <h2 className="text-base font-semibold">Thành viên tham gia gần đây</h2>
            <ul className="space-y-3 text-sm">
              {memberList.filter((member) => member.joinedAt)
                .sort((a, b) => Date.parse(b.joinedAt) - Date.parse(a.joinedAt))
                .slice(0, 5).map((member) => (
                  <li key={member.userId} className="wrap-anywhere">
                    <strong>{member.fullName}</strong> · {formatDateTime(member.joinedAt)}
                  </li>
                ))}
            </ul>
            {!memberList.some((member) => member.joinedAt) && <p>Chưa có thông tin tham gia.</p>}
          </Card>
        </div>
      )}

      {tab === 'heatmap' && (
        <GroupAvailabilityPanel
          key={`${id}:${userId}:${availabilityDate}`}
          groupId={id}
          date={availabilityDate}
          onDateChange={changeAvailabilityDate}
          query={availabilityQuery}
          onSaved={(data) => queryClient.setQueryData(availabilityKey, data)}
          onCreatePoll={isOwner ? () => setPollOpen(true) : undefined}
        />
      )}

      <GroupPollPanel
        groupId={id}
        isOwner={isOwner}
        visible={tab === 'polls'}
        creating={pollOpen}
        suggestions={commonSlots}
        query={pollsQuery}
        onCloseCreate={() => setPollOpen(false)}
        onCreated={() => { setPollOpen(false); setTab('polls'); }}
      />

      {tab === 'members' && (
        <div className="grid grid-cols-1 gap-6 items-start lg:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Danh sách thành viên</h2>
              {isOwner ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => {
                    setName(group.name);
                    setDescription(group.description ?? '');
                    editMutation.reset();
                    setEditOpen(true);
                  }}>Sửa nhóm</Button>
                  <Button size="sm" variant="danger" onClick={() => setConfirmAction('delete')}>Giải tán nhóm</Button>
                </div>
              ) : (
                <Button size="sm" variant="danger" onClick={() => setConfirmAction('leave')}>Rời nhóm</Button>
              )}
            </div>
            <PaginatedList key={id} items={memberList} pageSize={8} label="Phân trang thành viên">
              {(visibleItems) => (
                <div className="divide-y divide-[var(--color-divider)]">
                  {visibleItems.map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={m.fullName} size="sm" />
                        <div className="min-w-0 wrap-anywhere">
                          <div className="text-sm font-medium">{m.fullName}</div>
                          <div className="text-xs text-[var(--color-text-secondary)]">{m.email}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Badge tone={m.role === 'OWNER' ? 'primary' : 'neutral'}>
                          {m.role === 'OWNER' ? 'Trưởng nhóm' : 'Thành viên'}
                        </Badge>
                        {isOwner && m.role !== 'OWNER' && (
                          <Button size="sm" variant="danger" aria-label={`Xóa thành viên ${m.fullName}`} onClick={() => setRemoveTarget(m)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </PaginatedList>
          </Card>

          {isOwner && <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Liên kết mời &amp; Khách mời</h2>
              <Button size="sm" variant="secondary" onClick={() => setInviteOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
              Tạo liên kết mời
              </Button>
            </div>
            {invitesLoading ? <Skeleton className="h-16 w-full" /> : invitesError ? (
              <Alert tone="danger">
                <p>{invitesError.message}</p>
                <Button size="sm" variant="secondary" onClick={() => void refetchInvites()}>Thử lại</Button>
              </Alert>
            ) : invites.length === 0 ? <p className="text-sm">Chưa có lời mời đang hoạt động.</p> : (
            <PaginatedList key={id} items={invites} pageSize={5} label="Phân trang liên kết mời">
              {(visibleItems) => (
                <div className="space-y-2.5">
                  {visibleItems.map((inv) => {
                    const inviteUrl = inviteUrls[inv.id] ?? inv.inviteUrl;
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
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="neutral">
                                {inv.inviteType === 'GUEST_ACCESS' ? 'Mời khách' : 'Mời thành viên'}
                              </Badge>
                              <span className="text-xs text-[var(--color-text-secondary)] tabular-nums">
                                Đã dùng {inv.usedCount}/{inv.maxUses || '∞'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs">Hết hạn {formatDateTime(inv.expiresAt)}</p>
                            {inviteUrl && <p className="mt-1 break-all text-xs font-medium">{inviteUrl}</p>}
                          </div>
                          <div className="flex shrink-0 gap-1.5">
                            {inviteUrl && <Button
                              size="sm"
                              variant="secondary"
                              aria-label="Sao chép liên kết mời"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(new URL(inviteUrl, window.location.origin).href);
                                  toast.success('Đã sao chép liên kết mời!');
                                } catch {
                                  toast.error('Không thể sao chép. Bạn có thể chọn và sao chép liên kết hiển thị.');
                                }
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>}
                            <Button size="sm" variant="danger" aria-label="Thu hồi liên kết mời" onClick={() => setRevokeTarget(inv)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                        {inv.maxUses && (
                          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                            <div
                              className="h-full rounded-full bg-[var(--color-brand-action)]"
                              style={{ width: `${usagePct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </PaginatedList>)}
          </Card>}
        </div>
      )}

      <Modal
        open={inviteOpen}
        onClose={() => { setInviteOpen(false); createInviteMutation.reset(); }}
        title="Tạo liên kết mời"
        size="sm"
        formValues={[inviteType, inviteDays]}
        preventClose={createInviteMutation.isPending}
      >
        <div className="space-y-4">
          {createInviteMutation.error && <p role="alert" className="text-sm text-[var(--color-danger)]">{createInviteMutation.error.message}</p>}
          <FormField label="Loại liên kết">
            <Select
              value={inviteType}
              onChange={(e) => setInviteType(e.target.value as 'GUEST_ACCESS' | 'MEMBER_JOIN')}
              options={[
                { value: 'GUEST_ACCESS', label: 'Mời khách (không cần tài khoản)' },
                { value: 'MEMBER_JOIN', label: 'Mời thành viên' },
              ]}
            />
          </FormField>
          <FormField label="Thời hạn">
            <Select
              value={inviteDays}
              onChange={(e) => setInviteDays(e.target.value)}
              options={[{ value: '1', label: '1 ngày' }, { value: '7', label: '7 ngày' }, { value: '30', label: '30 ngày' }]}
            />
          </FormField>
          <p className="text-xs text-[var(--color-text-secondary)]">Hãy sao chép liên kết sau khi tạo. Sau khi tải lại trang, bạn vẫn có thể thu hồi lời mời.</p>
          <div className="flex justify-end gap-2">
            <ModalCancelButton />
            <Button loading={createInviteMutation.isPending} onClick={() => createInviteMutation.mutate()}>
              Tạo liên kết
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Thu hồi lời mời #${revokeTarget?.id ?? ''} của nhóm ${group?.name ?? ''}?`}
        description="Liên kết sẽ hết hiệu lực. Người nhận cần một lời mời mới để tham gia."
        confirmLabel="Thu hồi lời mời"
        danger
        onCancel={() => setRevokeTarget(null)}
        onConfirm={async () => { if (revokeTarget) await revokeInviteMutation.mutateAsync(revokeTarget.id); }}
      />
      <Modal
        open={editOpen}
        onClose={() => { setEditOpen(false); setEditError(''); }}
        title="Sửa nhóm"
        size="sm"
        formValues={[name, description]}
        preventClose={editMutation.isPending}
      >
        <form noValidate className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (editMutation.isPending) return;
          const trimmed = name.trim();
          if (trimmed.length < 2) {
            setEditError('Tên nhóm tối thiểu 2 ký tự.');
            document.getElementById('edit-group-name')?.focus();
            return;
          }
          if (trimmed.length > 150) {
            setEditError('Tên nhóm tối đa 150 ký tự.');
            document.getElementById('edit-group-name')?.focus();
            return;
          }
          setEditError('');
          editMutation.mutate();
        }}>
          {editMutation.error && <Alert tone="danger">{editMutation.error.message}</Alert>}
          <FormField label="Tên nhóm" htmlFor="edit-group-name" required error={editError}>
            <Input id="edit-group-name" value={name} onChange={(e) => { setName(e.target.value); if (editError) setEditError(''); }} maxLength={150} />
          </FormField>
          <FormField label="Mô tả ngắn" htmlFor="edit-group-description">
            <Textarea id="edit-group-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ModalCancelButton />
            <Button type="submit" loading={editMutation.isPending}>Lưu thay đổi</Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction === 'delete' ? 'Giải tán nhóm?' : 'Rời nhóm?'}
        description={actionError || (confirmAction === 'delete'
          ? `Nhóm “${group.name}” và các liên kết mời sẽ ngừng hoạt động.`
          : `Bạn sẽ mất quyền truy cập nhóm “${group.name}” và các sự kiện nhóm tương lai.`)}
        confirmLabel={confirmAction === 'delete' ? 'Giải tán nhóm' : 'Rời nhóm'}
        danger
        onClose={() => { setActionError(''); setConfirmAction(null); }}
        onConfirm={async () => { if (confirmAction) await exitGroup(confirmAction); }}
      />
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Xóa thành viên?"
        description={removeError || `${removeTarget?.fullName ?? ''} sẽ mất quyền truy cập nhóm này và các sự kiện nhóm tương lai.`}
        confirmLabel="Xóa thành viên"
        danger
        onClose={() => { setRemoveError(''); setRemoveTarget(null); }}
        onConfirm={async () => {
          if (!removeTarget) return;
          setRemoveError('');
          try {
            await groupsApi.removeMember(id, removeTarget.userId);
            await refreshGroup();
            setRemoveTarget(null);
            toast.success('Đã xóa thành viên khỏi nhóm.');
          } catch (error) {
            const msg = (error as NormalizedApiError)?.message || 'Không thể xóa thành viên. Vui lòng thử lại.';
            setRemoveError(msg);
            toast.error(msg);
          }
        }}
      />
    </div>
  );
}
