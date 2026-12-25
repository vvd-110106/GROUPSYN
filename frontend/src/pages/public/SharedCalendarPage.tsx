import { useMutation, useQuery } from '@tanstack/react-query';
import { Calendar, Clock, Download, Globe, MapPin, ShieldCheck } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, Skeleton, useToast } from '@/components/ui';
import { eventsApi } from '@/services/endpoints/events.api';
import type { NormalizedApiError } from '@/types/api';
import type { SharedCalendarDto } from '@/types/calendar';
import { resolveDisplayTimeZone } from '@/utils/format';

export function SharedCalendarPage() {
  const { token = '' } = useParams();
  const toast = useToast();

  const calendar = useQuery<SharedCalendarDto, NormalizedApiError>({
    queryKey: ['public-shared-calendar', token],
    queryFn: ({ signal }) => eventsApi.readSharedCalendar(token, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const download = useMutation<Blob, NormalizedApiError, string>({
    mutationFn: eventsApi.downloadSharedCalendar,
    onSuccess: (file) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'groupsync-shared-calendar.ics';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    onError: (error) => {
      if (error.status === 404 || error.status === 410) {
        void calendar.refetch();
      } else {
        toast.show('Không thể tải tệp lịch. Vui lòng thử lại.', 'error');
      }
    },
  });

  const shared = calendar.data;
  const freeBusy = shared?.permission === 'FREE_BUSY';
  const unavailable = calendar.error?.status === 404 || calendar.error?.status === 410;
  const displayTimeZone = shared ? resolveDisplayTimeZone(shared.timezone) : 'Asia/Ho_Chi_Minh';
  const formatTime = shared && new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short', timeStyle: 'short', timeZone: displayTimeZone,
  });

  return (
    <div className="space-y-6">
      <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="gs-page-title">Lịch chia sẻ công khai</h1>
            {shared && !calendar.isError && (
              <Badge tone={freeBusy ? 'neutral' : 'primary'}>
                {freeBusy ? 'Chỉ xem Rảnh / Bận' : 'Xem chi tiết'}
              </Badge>
            )}
          </div>
          {shared && !calendar.isError && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
              <Globe className="h-3.5 w-3.5" /> {shared.timezone}
            </p>
          )}
        </div>

        {shared && !calendar.isError && (
          <Button size="sm" loading={download.isPending} onClick={() => download.mutate(token)}>
            <Download className="h-4 w-4" />
            Xuất file .ics
          </Button>
        )}
      </Card>

      {calendar.isPending ? (
        <Skeleton className="h-20 w-full" />
      ) : calendar.isError ? (
        <EmptyState
          title={unavailable ? 'Không thể mở liên kết chia sẻ' : 'Không tải được lịch chia sẻ'}
          description={calendar.error.message}
          action={unavailable ? undefined : <Button onClick={() => void calendar.refetch()}>Thử lại</Button>}
        />
      ) : (
        <>
          {freeBusy && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2.5 text-xs text-[var(--color-text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--color-success)]" />
              <span>Liên kết này chỉ hiển thị khung giờ bận.</span>
            </div>
          )}

          {shared?.events.length === 0 ? (
            <EmptyState title="Chưa có sự kiện nào trong lịch chia sẻ" />
          ) : (
            <div className="grid gap-3">
              {shared?.events.map((event) => (
                <Card key={event.uid} className="space-y-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Calendar className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                    {event.title ?? 'Khung giờ bận'}
                  </h2>
                  <p className="flex items-center gap-2 text-xs tabular-nums text-[var(--color-text-secondary)]">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    {event.allDay && 'Cả ngày · '}
                    {formatTime?.formatRange(new Date(event.startTimeUtc), new Date(event.endTimeUtc))}
                  </p>
                  {event.location && (
                    <p className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                      <MapPin className="h-3.5 w-3.5 shrink-0" /> {event.location}
                    </p>
                  )}
                  {event.description && (
                    <p className="whitespace-pre-wrap wrap-anywhere text-sm text-[var(--color-text-secondary)]">
                      {event.description}
                    </p>
                  )}
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
