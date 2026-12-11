import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format, isSameDay } from 'date-fns';
import { vi } from 'date-fns/locale';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Plus,
  Sparkles,
  Users,
  Vote,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AiInsightCard } from '@/components/ai';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveItineraryCover } from '@/components/media/mediaCatalog';
import { buildMapsDirectionsUrl, getTransportLabel } from '@/components/travel/travelUtils';
import {
  AnimatedNumber,
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { eventsApi } from '@/services/endpoints/events.api';
import { groupsApi } from '@/services/endpoints/groups.api';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import { useAuthStore } from '@/stores/authStore';
import { formatDateTime, formatVnd } from '@/utils/format';

const CATEGORY_META: Record<string, { label: string; border: string; badge: 'primary' | 'ai' | 'info' | 'success' | 'warning' | 'neutral' }> = {
  WORK: { label: 'Công việc', border: 'border-l-indigo-500', badge: 'primary' },
  STUDY: { label: 'Học tập', border: 'border-l-violet-500', badge: 'ai' },
  GROUP: { label: 'Nhóm', border: 'border-l-sky-500', badge: 'info' },
  PERSONAL: { label: 'Cá nhân', border: 'border-l-emerald-500', badge: 'success' },
  HEALTH: { label: 'Sức khỏe', border: 'border-l-amber-500', badge: 'warning' },
  OTHER: { label: 'Khác', border: 'border-l-slate-400', badge: 'neutral' },
};

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
  boxShadow: 'var(--shadow-md)',
};

export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dismissedAiTip, setDismissedAiTip] = useState(false);

  const { data: events = [], isLoading: loadingEvents } = useQuery({
    queryKey: ['events'],
    queryFn: () => eventsApi.list(),
  });
  const { data: groups = [] } = useQuery({
    queryKey: ['groups'],
    queryFn: () => groupsApi.list(),
  });
  const { data: itineraries = [] } = useQuery({
    queryKey: ['itineraries'],
    queryFn: () => itinerariesApi.list(),
  });
  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsApi.list,
  });
  const { data: analytics } = useQuery({
    queryKey: ['analytics', 'WEEK'],
    queryFn: () => notificationsApi.analytics('WEEK'),
  });

  const completeMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'COMPLETED' | 'SCHEDULED' }) =>
      eventsApi.update(id, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.success('Đã cập nhật trạng thái sự kiện');
    },
  });

  const sortedEvents = [...events].sort(
    (a, b) => new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime(),
  );
  const nextEvent = sortedEvents.find((e) => e.status !== 'COMPLETED') ?? sortedEvents[0];
  const todayCount = events.filter((e) => isSameDay(new Date(e.startTimeUtc), new Date())).length;
  const unreadAlerts = notifications.filter(
    (n) => !n.read && (n.type === 'TRAVEL_INSUFFICIENT' || n.type === 'SCHEDULE_CONFLICT'),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-bg-elevated)] px-2.5 py-0.5 text-xs font-medium capitalize text-[var(--color-text-secondary)]">
            <Calendar className="h-3.5 w-3.5 text-[var(--color-primary)]" />
            {format(new Date(), 'EEEE, dd MMMM yyyy', { locale: vi })}
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight">
            Xin chào, {user?.fullName || 'Minh Nguyễn'}
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to={ROUTES.CALENDAR}>
            <Button variant="secondary" size="sm">
              <Plus className="h-4 w-4" />
              Tạo sự kiện
            </Button>
          </Link>
          <Link to={ROUTES.ITINERARY_NEW}>
            <Button variant="ai" size="sm">
              <Sparkles className="h-4 w-4" />
              Tạo kế hoạch AI
            </Button>
          </Link>
        </div>
      </div>

      {/* Hàng trọng tâm: Sự kiện tiếp theo + KPI nhanh */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="relative min-w-0 overflow-hidden border-[var(--color-primary)]/30 bg-gradient-to-br from-[var(--color-bg-surface)] via-[var(--color-bg-surface)] to-[var(--color-primary-soft)]/35 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="primary" dot>
                  Tiếp theo hôm nay
                </Badge>
                {nextEvent?.travelPlan?.enabled && nextEvent.travelPlan.departureTimeUtc && (
                  <Badge tone="info">
                    Xuất phát lúc {format(new Date(nextEvent.travelPlan.departureTimeUtc), 'HH:mm')}
                  </Badge>
                )}
              </div>
              <h2 className="pt-0.5 text-lg font-bold tracking-tight sm:text-xl">
                {nextEvent?.title || 'Hôm nay bạn chưa có lịch nào'}
              </h2>
            </div>

            {nextEvent && (
              <span className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-bold text-[var(--color-text-primary)] shadow-xs tabular-nums">
                {format(new Date(nextEvent.startTimeUtc), 'HH:mm')} –{' '}
                {format(new Date(nextEvent.endTimeUtc), 'HH:mm')}
              </span>
            )}
          </div>

          {nextEvent ? (
            <div className="mt-4 space-y-3.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--color-text-secondary)]">
                {nextEvent.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                    {nextEvent.location}
                  </span>
                )}
                {nextEvent.travelPlan?.enabled && (
                  <span className="inline-flex items-center gap-1.5">
                    <Navigation className="h-3.5 w-3.5 text-[var(--color-info)]" />
                    {getTransportLabel(nextEvent.travelPlan.transportMode)} ·{' '}
                    {nextEvent.travelPlan.durationMinutes} phút (+
                    {nextEvent.travelPlan.bufferMinutes}p dự phòng)
                  </span>
                )}
              </div>

              {nextEvent.travelPlan?.enabled && nextEvent.travelPlan.departureTimeUtc && (
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)]/85 p-2.5 text-[11px]">
                  <div>
                    <div className="text-[var(--color-text-muted)]">Nhắc chuẩn bị</div>
                    <div className="mt-0.5 font-semibold text-[var(--color-ai-accent)] tabular-nums">
                      {nextEvent.travelPlan.prepReminderTimeUtc
                        ? format(new Date(nextEvent.travelPlan.prepReminderTimeUtc), 'HH:mm')
                        : 'Tắt'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--color-text-muted)]">Giờ xuất phát</div>
                    <div className="mt-0.5 font-bold text-[var(--color-primary)] tabular-nums">
                      {format(new Date(nextEvent.travelPlan.departureTimeUtc), 'HH:mm')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--color-text-muted)]">Bắt đầu sự kiện</div>
                    <div className="mt-0.5 font-semibold text-[var(--color-success)] tabular-nums">
                      {format(new Date(nextEvent.startTimeUtc), 'HH:mm')}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Link to={ROUTES.CALENDAR}>
                  <Button size="sm" variant="secondary">
                    Mở trên Lịch
                  </Button>
                </Link>
                {nextEvent.travelPlan?.enabled && (
                  <a
                    href={buildMapsDirectionsUrl(
                      nextEvent.travelPlan.originLabel,
                      nextEvent.travelPlan.destinationLabel,
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button size="sm" variant="ghost">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở chỉ đường
                    </Button>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
              Hãy thêm sự kiện mới hoặc tạo kế hoạch AI cho cuối tuần.
            </p>
          )}
        </Card>

        <div className="grid min-w-0 gap-3 sm:grid-cols-3 md:grid-cols-1 lg:col-span-5">
          <Link to={ROUTES.CALENDAR} className="block">
            <Card interactive padding="sm" className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                  <Calendar className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs text-[var(--color-text-secondary)]">Lịch hôm nay</div>
                  <div className="text-base font-bold tabular-nums">
                    <AnimatedNumber value={todayCount} /> sự kiện
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" />
            </Card>
          </Link>

          <Link to={ROUTES.GROUPS} className="block">
            <Card interactive padding="sm" className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-info-soft)] text-[var(--color-info)]">
                  <Users className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs text-[var(--color-text-secondary)]">
                    Nhóm đang đồng bộ
                  </div>
                  <div className="text-base font-bold tabular-nums">
                    <AnimatedNumber value={groups.length} /> nhóm · 2 bình chọn mở
                  </div>
                </div>
              </div>
              <Vote className="h-4 w-4 text-[var(--color-text-muted)]" />
            </Card>
          </Link>

          <Link to={ROUTES.ITINERARIES} className="block">
            <Card interactive padding="sm" className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]">
                  <Sparkles className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs text-[var(--color-text-secondary)]">
                    Kế hoạch hoạt động
                  </div>
                  <div className="text-base font-bold tabular-nums">
                    <AnimatedNumber value={itineraries.length} /> lịch trình AI
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" />
            </Card>
          </Link>
        </div>
      </div>

      {/* Không gian 2 cột chính */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">Lịch trình hôm nay &amp; Sắp tới</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Đánh dấu hoàn thành nhanh hoặc xem chi tiết giờ xuất phát.
                </p>
              </div>
              <Link
                to={ROUTES.CALENDAR}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                Xem tất cả
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {loadingEvents ? (
              <div className="space-y-2.5">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : sortedEvents.length === 0 ? (
              <EmptyState
                title="Chưa có sự kiện nào sắp tới"
                description="Thêm sự kiện mới vào lịch cá nhân để bắt đầu quản lý thời gian và di chuyển."
                action={
                  <Link to={ROUTES.CALENDAR}>
                    <Button size="sm">
                      <Plus className="h-4 w-4" />
                      Thêm sự kiện ngay
                    </Button>
                  </Link>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {sortedEvents.slice(0, 5).map((ev) => {
                  const isDone = ev.status === 'COMPLETED';
                  const catMeta = CATEGORY_META[ev.category] || CATEGORY_META.OTHER;
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-start justify-between gap-3 rounded-xl border border-[var(--color-border)] border-l-4 p-3 transition hover:bg-[var(--color-bg-elevated)]/45 ${catMeta.border}`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            completeMutation.mutate({
                              id: ev.id,
                              status: isDone ? 'SCHEDULED' : 'COMPLETED',
                            })
                          }
                          aria-label={`Đánh dấu ${ev.title}`}
                          className={`mt-0.5 rounded-full p-0.5 transition ${
                            isDone
                              ? 'text-[var(--color-success)]'
                              : 'text-[var(--color-border-strong)] hover:text-[var(--color-primary)]'
                          }`}
                        >
                          <CheckCircle2 className="h-5 w-5" />
                        </button>
                        <div className="min-w-0">
                          <div className={`text-sm font-semibold ${isDone ? 'line-through opacity-60' : ''}`}>
                            {ev.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-secondary)]">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5" />
                              {formatDateTime(ev.startTimeUtc)}
                            </span>
                            {ev.travelPlan?.enabled && ev.travelPlan.departureTimeUtc && (
                              <span className="inline-flex items-center gap-1 font-medium text-[var(--color-info)] tabular-nums">
                                <Bell className="h-3 w-3" />
                                Rời đi {format(new Date(ev.travelPlan.departureTimeUtc), 'HH:mm')}
                              </span>
                            )}
                            {ev.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5" />
                                {ev.location}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {ev.groupId && <Badge tone="info">Nhóm</Badge>}
                        <Badge tone={catMeta.badge}>{catMeta.label}</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Kế hoạch sắp tới (Visual Cover Cards) */}
          {itineraries.length > 0 && (
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Kế hoạch &amp; Chuyến đi nổi bật</h2>
                <Link
                  to={ROUTES.ITINERARIES}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
                >
                  Xem tất cả
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {itineraries.slice(0, 2).map((it) => {
                  const totalCost = it.items.reduce((sum, i) => sum + i.estimatedCost, 0);
                  const coverUrl = resolveItineraryCover(it);
                  return (
                    <Link
                      key={it.id}
                      to={`/app/itineraries/${it.id}`}
                      className="group overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-canvas)] transition hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-sm)]"
                    >
                      <SmartImage src={coverUrl} alt={it.title} aspect="16/9" zoomOnHover>
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-white">
                          <span className="truncate text-xs font-semibold">
                            {it.destination || 'Hà Nội'}
                          </span>
                          <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm">
                            {it.items.length} điểm dừng
                          </span>
                        </div>
                      </SmartImage>
                      <div className="space-y-1.5 p-3">
                        <div className="truncate text-sm font-semibold">{it.title}</div>
                        <div className="flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
                          <span>{it.planDate}</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-primary)] tabular-nums">
                            <Wallet className="h-3 w-3" />
                            {formatVnd(totalCost)}
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-5 lg:col-span-5">
          {unreadAlerts.length > 0 && (
            <Card className="space-y-2.5 border-[var(--color-warning)]/45 bg-[var(--color-warning-soft)]/35">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-warning)]">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Cảnh báo cần chú ý ({unreadAlerts.length})</span>
                </div>
                <Link
                  to={ROUTES.NOTIFICATIONS}
                  className="text-xs font-semibold text-[var(--color-primary)] hover:underline"
                >
                  Xử lý ngay
                </Link>
              </div>
              <p className="text-xs leading-relaxed text-[var(--color-text-primary)]">
                {unreadAlerts[0].body}
              </p>
            </Card>
          )}

          {!dismissedAiTip && (
            <AiInsightCard
              withMascot
              phase="MVP_ACTIVE"
              title="Syncy AI Insight · Nhịp lịch hôm nay"
              summary="Chủ nhật này bạn và nhóm Weekend Explorers đang trống từ 08:30 – 12:00. 4/4 thành viên đều rảnh và thời tiết dự báo nắng nhẹ đến 14:00."
              bullets={[
                nextEvent?.travelPlan?.enabled && nextEvent.travelPlan.departureTimeUtc
                  ? `Cần chú ý: "${nextEvent.title}" nên xuất phát lúc ${format(
                      new Date(nextEvent.travelPlan.departureTimeUtc),
                      'HH:mm',
                    )} (${getTransportLabel(nextEvent.travelPlan.transportMode)}).`
                  : `Hiện có ${todayCount} sự kiện trong ngày và ${groups.length} nhóm đang đồng bộ.`,
                unreadAlerts.length > 0
                  ? `Cảnh báo lịch trình: Có ${unreadAlerts.length} cảnh báo trùng giờ hoặc thiếu thời gian di chuyển cần kiểm tra.`
                  : 'Lịch trình hiện tại khả thi, chưa ghi nhận xung đột di chuyển.',
              ]}
              actions={
                <>
                  <Button
                    variant="ai"
                    size="sm"
                    onClick={() => navigate('/app/itineraries/1')}
                  >
                    Xem lịch trình gợi ý
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate(ROUTES.CALENDAR)}
                  >
                    Kiểm tra lịch hôm nay
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDismissedAiTip(true)}
                  >
                    Bỏ qua
                  </Button>
                </>
              }
            />
          )}

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Nhịp thời gian tuần này</h2>
              <Link
                to={ROUTES.ANALYTICS}
                className="text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                Chi tiết
              </Link>
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics?.byDay || []}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                  <XAxis dataKey="day" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis fontSize={12} tickLine={false} axisLine={false} width={26} />
                  <ReTooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar
                    dataKey="personal"
                    name="Cá nhân (giờ)"
                    fill="var(--color-primary)"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="group"
                    name="Nhóm (giờ)"
                    fill="var(--color-ai-accent)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
