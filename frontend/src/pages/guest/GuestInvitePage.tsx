import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Check, Clock, MapPin, UserCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { generatePath, Link, useNavigate, useParams } from 'react-router-dom';
import { env } from '@/app/env';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA } from '@/components/media/mediaCatalog';
import { Alert, Badge, Button, Card, FormField, Input, Skeleton, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
import { useAuthStore } from '@/stores/authStore';
import type { NormalizedApiError } from '@/types/api';
import type { GroupInvitePreviewDto } from '@/types/group';
import { formatDateTime } from '@/utils/format';

const GUEST_SLOTS = [
  'Thứ 6 · 09:00 – 11:00',
  'Thứ 6 · 14:00 – 16:00',
  'Thứ 7 · 08:30 – 11:30',
  'Thứ 7 · 14:00 – 17:00',
  'Chủ nhật · 09:00 – 12:00',
  'Chủ nhật · 15:00 – 18:00',
];

export function GuestInvitePage() {
  const { token = '' } = useParams();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [guestName, setGuestName] = useState('');
  const [nameError, setNameError] = useState('');
  const [guestToken, setGuestToken] = useState('');
  const [selectedSlots, setSelectedSlots] = useState<string[]>([GUEST_SLOTS[2]]);
  const [selectedOptions, setSelectedOptions] = useState<number[]>([101]);

  const demoScheduling = env.apiMode === 'mock' && !env.mockPassthrough.includes('groups');
  const inviteQuery = useQuery<GroupInvitePreviewDto, NormalizedApiError>({
    queryKey: ['invite-preview', token],
    queryFn: () => groupsApi.previewInvite(token),
    retry: false,
  });
  const invite = inviteQuery.data;
  const guestGroupId = invite?.inviteType === 'GUEST_ACCESS' && guestToken === token ? invite.groupId : undefined;
  const { data: polls = [] } = useQuery({
    queryKey: ['guest-polls', guestGroupId],
    queryFn: () => guestGroupId ? groupsApi.listPolls(guestGroupId) : Promise.resolve([]),
    enabled: demoScheduling && Boolean(guestGroupId) && !inviteQuery.error,
  });

  const acceptMutation = useMutation({
    mutationFn: () => groupsApi.acceptInvite(token),
    onSuccess: async ({ groupId, alreadyMember }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['group', groupId] }),
      ]);
      toast.success(alreadyMember ? 'Bạn đã là thành viên của nhóm.' : 'Đã tham gia nhóm.');
      navigate(generatePath(ROUTES.GROUP_DETAIL, { groupId: String(groupId) }), { replace: true });
    },
  });

  const voteMutation = useMutation({
    mutationFn: ({ pollId, optionIds }: { pollId: number; optionIds: number[] }) =>
      groupsApi.vote(pollId, optionIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guest-polls'] });
      toast.show('Đã gửi bình chọn của khách mời thành công!', 'success');
    },
  });

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (guestName.trim().length < 2) {
      setNameError('Vui lòng nhập tên hiển thị tối thiểu 2 ký tự.');
      return;
    }
    setNameError('');
    const result = await inviteQuery.refetch();
    if (result.isSuccess && result.data.inviteType === 'GUEST_ACCESS' && result.data.hasRemainingUses) {
      setGuestToken(token);
    }
  }

  function toggleSlot(slot: string) {
    setSelectedSlots((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot],
    );
  }

  if (inviteQuery.isLoading) return <Skeleton className="mx-auto h-56 max-w-md" />;
  if (!invite || inviteQuery.error) {
    return (
      <Card className="mx-auto max-w-md space-y-4">
        <h1 className="gs-page-title">Không thể mở lời mời</h1>
        <Alert tone="danger">{inviteQuery.error?.message ?? 'Liên kết mời không hợp lệ.'}</Alert>
        {inviteQuery.error?.status === 0 && (
          <Button variant="secondary" onClick={() => void inviteQuery.refetch()}>Thử lại</Button>
        )}
      </Card>
    );
  }

  if (!guestGroupId) {
    return (
      <div className="mx-auto max-w-md py-6">
        <Card padding="none" className="overflow-hidden shadow-[var(--shadow-md)]">
          <SmartImage
            src={HERO_MEDIA.teamCollab}
            alt="Tham gia chọn lịch nhóm"
            aspect="16/9"
            loading="eager"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
            <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-white">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Users className="h-4 w-4 text-indigo-300" />
                {invite.groupName}
              </span>
              {invite.inviteType === 'GUEST_ACCESS' && (
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm">
                  Không cần đăng nhập
                </span>
              )}
            </div>
          </SmartImage>

          <div className="space-y-5 p-6">
            <div className="space-y-2 text-center">
              <h1 className="gs-page-title">
                {invite.inviteType === 'GUEST_ACCESS' ? 'Lời mời tham gia chọn lịch nhóm' : 'Lời mời tham gia nhóm'}
              </h1>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Bạn được mời vào nhóm <strong>{invite.groupName}</strong>.
              </p>
              <Badge tone="neutral">Hết hạn {formatDateTime(invite.expiresAt)}</Badge>
            </div>

            {!invite.hasRemainingUses && <Alert tone="warning">Liên kết mời đã hết lượt sử dụng.</Alert>}
            {acceptMutation.error && <Alert tone="danger">{acceptMutation.error.message}</Alert>}
            {invite.inviteType === 'MEMBER_JOIN' ? (
              isAuthenticated ? (
                <Button className="w-full" size="lg" loading={acceptMutation.isPending} onClick={() => acceptMutation.mutate()}>
                  Tham gia nhóm
                </Button>
              ) : invite.hasRemainingUses && (
                <div className="flex flex-wrap justify-center gap-4">
                  <Link to={ROUTES.LOGIN} state={{ inviteToken: token }} className="font-semibold text-[var(--color-primary)]">
                    Đăng nhập để tham gia
                  </Link>
                  <Link to={ROUTES.REGISTER} state={{ inviteToken: token }} className="font-semibold text-[var(--color-primary)]">
                    Tạo tài khoản
                  </Link>
                </div>
              )
            ) : invite.hasRemainingUses && <form onSubmit={handleJoin} className="space-y-4">
              <FormField label="Tên hiển thị của bạn" htmlFor="guest-name" required error={nameError}>
                <Input
                  id="guest-name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Ví dụ: Hoàng Nam"
                />
              </FormField>
              <Button type="submit" className="w-full" size="lg" loading={inviteQuery.isFetching}>
                Vào không gian khách mời
              </Button>
            </form>}
          </div>
        </Card>
      </div>
    );
  }

  const activePoll = polls[0];

  return (
    <div className="space-y-6">
      <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--color-success-soft)] text-[var(--color-success)]">
            <UserCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="gs-page-title">Xin chào, {guestName}</h1>
              <Badge tone="success" dot>
                Khách mời
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
              Không gian khách mời của nhóm {invite.groupName}
            </p>
          </div>
        </div>
        <Link to={ROUTES.REGISTER}>
          <Button variant="secondary" size="sm">
            Tạo tài khoản để lưu lịch
          </Button>
        </Link>
      </Card>

      {demoScheduling ? <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">1. Đánh dấu khung giờ rảnh của bạn</h2>
            <Badge tone="primary">{selectedSlots.length} khung giờ</Badge>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {GUEST_SLOTS.map((slot) => {
              const active = selectedSlots.includes(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => toggleSlot(slot)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                    active
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] font-medium text-[var(--color-primary)] shadow-xs'
                      : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                  }`}
                >
                  <span className="tabular-nums">{slot}</span>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              toast.show(`Đã lưu ${selectedSlots.length} khung giờ rảnh cho ${guestName}`, 'success')
            }
          >
            <CalendarCheck className="h-4 w-4" />
            Lưu khung giờ rảnh
          </Button>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold">2. Bình chọn khung giờ nhóm</h2>
          {activePoll ? (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">{activePoll.title}</h3>
                <p className="text-xs text-[var(--color-text-secondary)]">{activePoll.description}</p>
              </div>
              <div className="space-y-2">
                {activePoll.options.map((opt) => {
                  const checked = selectedOptions.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSelectedOptions((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((id) => id !== opt.id)
                            : [...prev, opt.id],
                        )
                      }
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        checked
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                          : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-sm font-medium">
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                          {formatDateTime(opt.startTimeUtc)}
                        </span>
                        <Badge tone="neutral">{opt.voteCount} phiếu</Badge>
                      </div>
                      {opt.locationHint && (
                        <div className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                          <MapPin className="h-3 w-3" />
                          {opt.locationHint}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              <Button
                size="sm"
                loading={voteMutation.isPending}
                onClick={() =>
                  voteMutation.mutate({ pollId: activePoll.id, optionIds: selectedOptions })
                }
              >
                Gửi bình chọn
              </Button>
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-secondary)]">
              Hiện chưa có phiên bình chọn nào đang mở.
            </p>
          )}
        </Card>
      </div> : (
        <Card>
          <p className="text-sm text-[var(--color-text-secondary)]">
            Chưa có tính năng nhập giờ rảnh và bình chọn dành cho khách mời.
          </p>
        </Card>
      )}
    </div>
  );
}
