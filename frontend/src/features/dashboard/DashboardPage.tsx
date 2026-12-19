import { useNotifications } from '@/features/notifications/useNotifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, startOfDay } from 'date-fns';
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
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveItineraryCover } from '@/components/media/mediaCatalog';
import { EventTiming } from '@/components/travel/SmartTravelCard';
import { buildMapsDirectionsUrl, getTransportLabel } from '@/components/travel/travelUtils';
import {
  AnimatedNumber,
  Badge,
  ButtonLink,
  Card,
  EmptyState,
  Skeleton,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { eventsApi } from '@/services/endpoints/events.api';
import { groupsApi } from '@/services/endpoints/groups.api';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import { useAuthStore } from '@/stores/authStore';
import { EVENT_CATEGORY_LABELS, EVENT_STATUS_LABELS, formatEventTimeRange, formatVnd } from '@/utils/format';

export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const toast = useToast();
  const queryClient = useQueryClient();
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);
  const range = { from: today.toISOString(), to: addDays(today, 7).toISOString() };
  const calendar = useQuery({
    queryKey: ['events', user?.id, range],
    queryFn: () => eventsApi.list(range),
    refetchInterval: 60_000,
  });
  const groups = useQuery({ queryKey: ['groups', user?.id], queryFn: () => groupsApi.list() });
  const plans = useQuery({ queryKey: ['itineraries', user?.id], queryFn: itinerariesApi.list });
  const { items: notifications } = useNotifications();

  const completeMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'COMPLETED' | 'SCHEDULED' }) =>
      eventsApi.update(id, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast.success('Đã cập nhật trạng thái sự kiện');
    },
    onError: () => toast.error('Không thể cập nhật sự kiện. Vui lòng thử lại.'),
  });

  const sortedEvents = (calendar.data ?? []).filter((event) => event.status !== 'CANCELLED')
    .sort((a, b) => Date.parse(a.startTimeUtc) - Date.parse(b.startTimeUtc));
  const todayEvents = sortedEvents.filter((event) => Date.parse(event.startTimeUtc) < tomorrow.getTime()
    && Date.parse(event.endTimeUtc) > today.getTime());
  const nextEvent = todayEvents.find((event) => event.status === 'SCHEDULED' && Date.parse(event.endTimeUtc) > Date.now());
  const itineraries = plans.data ?? [];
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
          <h1 className="gs-page-title mt-1.5">
            Xin chào{user?.fullName && `, ${user.fullName}`}
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <ButtonLink to={ROUTES.CALENDAR} variant="secondary" size="sm">
            <Plus className="h-4 w-4" />
            Tạo sự kiện
          </ButtonLink>
          <ButtonLink to={ROUTES.ITINERARY_NEW} variant="ai" size="sm">
            <Sparkles className="h-4 w-4" />
            Tạo kế hoạch AI
          </ButtonLink>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="primary" dot>
                  Tiếp theo hôm nay
                </Badge>
              </div>
              <h2 className="pt-0.5 text-lg font-bold tracking-tight sm:text-xl">
                {calendar.isError ? 'Không thể tải lịch' : calendar.isPending ? 'Đang tải lịch…'
                  : nextEvent?.title ?? 'Hôm nay không còn sự kiện sắp tới'}
              </h2>
            </div>

            {nextEvent && (
              <span className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-bold text-[var(--color-text-primary)] shadow-xs tabular-nums">
                {formatEventTimeRange(nextEvent.startTimeUtc, nextEvent.endTimeUtc)}
              </span>
            )}
          </div>

          {calendar.isError || calendar.isPending ? null : nextEvent ? (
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
                <EventTiming
                  prepTime={nextEvent.travelPlan.prepReminderTimeUtc}
                  departureTime={nextEvent.travelPlan.departureTimeUtc}
                  startTime={nextEvent.startTimeUtc}
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <ButtonLink to={`${ROUTES.CALENDAR}?eventId=${nextEvent.id}`} size="sm" variant="secondary">
                  Mở trên Lịch
                </ButtonLink>
                {nextEvent.travelPlan?.enabled && (
                  <ButtonLink
                    to={buildMapsDirectionsUrl(
                      nextEvent.travelPlan.originLabel,
                      nextEvent.travelPlan.destinationLabel,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    size="sm"
                    variant="ghost"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở chỉ đường
                  </ButtonLink>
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
                    {calendar.isError ? 'Lỗi tải lịch' : calendar.isPending ? 'Đang tải…' : <><AnimatedNumber value={todayEvents.length} /> sự kiện</>}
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
                    Nhóm của tôi
                  </div>
                  <div className="text-base font-bold tabular-nums">
                    {groups.isError ? 'Lỗi tải nhóm' : groups.isPending ? 'Đang tải…' : <><AnimatedNumber value={groups.data.length} /> nhóm</>}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" />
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
                    {plans.isError ? 'Lỗi tải lịch trình' : plans.isPending ? 'Đang tải…' : <><AnimatedNumber value={itineraries.length} /> lịch trình</>}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" />
            </Card>
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">Lịch trong 7 ngày tới</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Đánh dấu hoàn thành hoặc mở sự kiện để xem chi tiết.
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

            {calendar.isError ? (
              <p role="alert">Không thể tải lịch. <button onClick={() => void calendar.refetch()}>Thử lại</button></p>
            ) : calendar.isPending ? (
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
                  <ButtonLink to={ROUTES.CALENDAR} size="sm">
                    <Plus className="h-4 w-4" />
                    Thêm sự kiện ngay
                  </ButtonLink>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {sortedEvents.slice(0, 5).map((ev) => {
                  const isDone = ev.status === 'COMPLETED';
                  return (
                    <div
                      key={ev.id}
                      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                    >
                      <button
                        type="button"
                        disabled={completeMutation.isPending || Boolean(ev.groupId)}
                        onClick={() =>
                          completeMutation.mutate({
                            id: ev.id,
                            status: isDone ? 'SCHEDULED' : 'COMPLETED',
                          })
                        }
                        aria-label={`Đánh dấu ${ev.title}`}
                        className={`mt-0.5 shrink-0 rounded-full p-0.5 transition ${
                          isDone
                            ? 'text-[var(--color-success)]'
                            : 'text-[var(--color-border-strong)] hover:text-[var(--color-primary)]'
                        }`}
                      >
                        <CheckCircle2 className="h-5 w-5" />
                      </button>
                      <div className="min-w-0">
                        <div
                          className={`wrap-anywhere text-sm font-semibold ${isDone ? 'line-through' : ''}`}
                        >
                          <Link to={`${ROUTES.CALENDAR}?eventId=${ev.id}`}>{ev.title}</Link>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-secondary)]">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5" />
                            {format(new Date(ev.startTimeUtc), 'dd/MM')} · {formatEventTimeRange(ev.startTimeUtc, ev.endTimeUtc)}
                          </span>
                          {ev.travelPlan?.enabled && ev.travelPlan.departureTimeUtc && (
                            <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                              <Bell className="h-3.5 w-3.5" />
                              Xuất phát {format(new Date(ev.travelPlan.departureTimeUtc), 'HH:mm')}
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

                      <div className="col-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-3 sm:max-w-40 sm:justify-end">
                        {ev.groupId && ev.category !== 'GROUP' && (
                          <Badge tone="neutral">Nhóm</Badge>
                        )}
                        <Badge tone="neutral">{EVENT_CATEGORY_LABELS[ev.category]}</Badge>
                        {ev.status !== 'SCHEDULED' && (
                          <Badge tone={isDone ? 'success' : 'neutral'}>
                            {EVENT_STATUS_LABELS[ev.status]}
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

        </div>
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {plans.isError ? <Card><p role="alert">Không thể tải lịch trình. <button onClick={() => void plans.refetch()}>Thử lại</button></p></Card>
            : plans.isPending ? <Skeleton className="h-24" />
            : itineraries.length === 0 ? <Card>Chưa có lịch trình.</Card> : (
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
                            {it.destination || 'Chưa có điểm đến'}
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
                            Ước tính {formatVnd(totalCost)}
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </Card>
          )}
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

          <Card className="space-y-3">
            <h2 className="text-base font-semibold">Nhóm của tôi</h2>
            {groups.isError ? <p role="alert">Không thể tải nhóm. <button onClick={() => void groups.refetch()}>Thử lại</button></p>
              : groups.isPending ? <Skeleton className="h-12" />
              : groups.data.length === 0 ? <p>Bạn chưa tham gia nhóm nào.</p>
              : groups.data.slice(0, 5).map((group) => (
                <Link key={group.id} className="flex items-center justify-between gap-2 text-sm" to={`${ROUTES.GROUPS}/${group.id}`}>
                  <span className="wrap-anywhere">{group.name}</span>
                  <span className="shrink-0">{group.memberCount} thành viên</span>
                </Link>
              ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
