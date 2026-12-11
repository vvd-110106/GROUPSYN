import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Check, Clock, MapPin, UserCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA } from '@/components/media/mediaCatalog';
import { Badge, Button, Card, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { groupsApi } from '@/services/endpoints/groups.api';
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
  const { token } = useParams();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [guestName, setGuestName] = useState('');
  const [nameError, setNameError] = useState('');
  const [joined, setJoined] = useState(false);
  const [selectedSlots, setSelectedSlots] = useState<string[]>([GUEST_SLOTS[2]]);
  const [selectedOptions, setSelectedOptions] = useState<number[]>([101]);

  const { data: polls = [] } = useQuery({
    queryKey: ['guest-polls'],
    queryFn: () => groupsApi.listPolls(1),
    enabled: joined,
  });

  const voteMutation = useMutation({
    mutationFn: ({ pollId, optionIds }: { pollId: number; optionIds: number[] }) =>
      groupsApi.vote(pollId, optionIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guest-polls'] });
      toast.show('Đã gửi bình chọn của khách mời thành công!', 'success');
    },
  });

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (guestName.trim().length < 2) {
      setNameError('Vui lòng nhập tên hiển thị tối thiểu 2 ký tự.');
      return;
    }
    setNameError('');
    setJoined(true);
    toast.show(`Chào mừng ${guestName.trim()} tham gia không gian khách!`, 'info');
  }

  function toggleSlot(slot: string) {
    setSelectedSlots((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot],
    );
  }

  if (!joined) {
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
                GROUPSYNC Dev Team
              </span>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm">
                Không cần đăng nhập
              </span>
            </div>
          </SmartImage>

          <div className="space-y-5 p-6">
            <div className="space-y-2 text-center">
              <h1 className="text-xl font-bold">Lời mời tham gia chọn lịch nhóm</h1>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Nhóm <strong>GROUPSYNC Dev Team</strong> mời bạn đánh dấu khung giờ rảnh và bình
                chọn nhanh mà không cần tạo tài khoản.
              </p>
              <Badge tone="neutral">Mã mời: {token || 'demo-guest-token'}</Badge>
            </div>

            <form onSubmit={handleJoin} className="space-y-4">
              <FormField label="Tên hiển thị của bạn" required error={nameError}>
                <Input
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Ví dụ: Hoàng Nam"
                />
              </FormField>
              <Button type="submit" className="w-full" size="lg">
                Vào không gian khách mời
              </Button>
            </form>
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
              <h1 className="text-xl font-bold tracking-tight">Xin chào, {guestName}</h1>
              <Badge tone="success" dot>
                Khách mời
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
              Đang đồng bộ giờ rảnh với nhóm GROUPSYNC Dev Team · Hoàn tất 2 bước bên dưới
            </p>
          </div>
        </div>
        <Link to={ROUTES.REGISTER}>
          <Button variant="secondary" size="sm">
            Tạo tài khoản để lưu lịch
          </Button>
        </Link>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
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
      </div>
    </div>
  );
}
