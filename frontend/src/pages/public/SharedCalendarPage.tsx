import { useQuery } from '@tanstack/react-query';
import { Calendar, Clock, Download, Eye, Globe, Lock, MapPin, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Avatar, Badge, Button, Card, EmptyState, Skeleton, useToast } from '@/components/ui';
import { eventsApi } from '@/services/endpoints/events.api';
import { formatDateTime } from '@/utils/format';

export function SharedCalendarPage() {
  const { token } = useParams();
  const toast = useToast();
  const [mode, setMode] = useState<'FREE_BUSY' | 'READ_DETAILS'>(
    token?.includes('details') ? 'READ_DETAILS' : 'FREE_BUSY',
  );

  const { data: events = [], isLoading } = useQuery({
    queryKey: ['public-shared-events', token],
    queryFn: () => eventsApi.list(),
  });

  function handleExportIcs() {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//GROUPSYNC//Shared Calendar//VI',
      ...events.flatMap((ev) => [
        'BEGIN:VEVENT',
        `UID:groupsync-${ev.id}@groupsync.vn`,
        `SUMMARY:${mode === 'FREE_BUSY' ? 'Bận' : ev.title}`,
        `DTSTART:${ev.startTimeUtc.replace(/[-:]/g, '').replace('.000', '')}`,
        `DTEND:${ev.endTimeUtc.replace(/[-:]/g, '').replace('.000', '')}`,
        'END:VEVENT',
      ]),
      'END:VCALENDAR',
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `groupsync-shared-${token || 'calendar'}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    toast.show('Đã tải xuống tệp lịch .ics', 'success');
  }

  return (
    <div className="space-y-6">
      <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <Avatar name="Minh Nguyễn" size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold sm:text-2xl">Lịch chia sẻ công khai</h1>
              <Badge tone={mode === 'FREE_BUSY' ? 'neutral' : 'primary'}>
                {mode === 'FREE_BUSY' ? 'Chỉ xem Rảnh / Bận' : 'Xem chi tiết'}
              </Badge>
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)]">
              <span>Lịch của Minh Nguyễn</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                Asia/Ho_Chi_Minh (GMT+7)
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMode(mode === 'FREE_BUSY' ? 'READ_DETAILS' : 'FREE_BUSY')}
          >
            {mode === 'FREE_BUSY' ? <Eye className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            {mode === 'FREE_BUSY' ? 'Xem thử chế độ Chi tiết' : 'Xem thử chế độ Rảnh/Bận'}
          </Button>
          <Button size="sm" onClick={handleExportIcs}>
            <Download className="h-4 w-4" />
            Xuất file .ics
          </Button>
        </div>
      </Card>

      <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2.5 text-xs text-[var(--color-text-secondary)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
        <span>
          {mode === 'FREE_BUSY'
            ? 'Chế độ Rảnh / Bận ẩn toàn bộ tên sự kiện, ghi chú và địa điểm để bảo vệ quyền riêng tư.'
            : 'Chế độ Xem chi tiết hiển thị tiêu đề và địa điểm đã được chủ lịch cho phép.'}
        </span>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : events.length === 0 ? (
        <EmptyState
          title="Chưa có sự kiện nào trong khoảng thời gian này"
          description="Người chia sẻ hiện đang hoàn toàn rảnh."
        />
      ) : (
        <div className="grid gap-3">
          {events.map((ev) => (
            <Card
              key={ev.id}
              interactive
              className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                    <Calendar className="h-4 w-4" />
                  </span>
                  <h2 className="text-sm font-semibold">
                    {mode === 'FREE_BUSY' ? 'Khung giờ bận' : ev.title}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--color-text-secondary)]">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDateTime(ev.startTimeUtc)} – {formatDateTime(ev.endTimeUtc)}
                  </span>
                  {mode === 'READ_DETAILS' && ev.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {ev.location}
                    </span>
                  )}
                </div>
              </div>
              <Badge tone={mode === 'FREE_BUSY' ? 'warning' : 'info'} dot>
                {mode === 'FREE_BUSY' ? 'Bận' : ev.category}
              </Badge>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
