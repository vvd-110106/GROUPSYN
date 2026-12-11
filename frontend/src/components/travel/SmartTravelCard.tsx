import { format } from 'date-fns';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  Edit3,
  MapPin,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  getDataSourceLabel,
  getTransportIcon,
  getTransportLabel,
} from '@/components/travel/travelUtils';
import { Badge, Button, Skeleton } from '@/components/ui';
import type { TravelPlanDto } from '@/types/travel';

interface SmartTravelCardProps {
  plan: TravelPlanDto;
  eventTitle?: string;
  eventStartIso?: string;
  loading?: boolean;
  timeoutError?: string | null;
  onRetry?: () => void;
  onSwitchManual?: () => void;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'HH:mm');
}

export function SmartTravelCard({
  plan,
  eventTitle,
  eventStartIso,
  loading = false,
  timeoutError = null,
  onRetry,
  onSwitchManual,
}: SmartTravelCardProps) {
  const TransportIcon = getTransportIcon(plan.transportMode);

  if (loading) {
    return (
      <div className="space-y-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/60 p-3.5">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-5 w-24" />
        </div>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    );
  }

  if (timeoutError) {
    return (
      <div className="space-y-3 rounded-xl border border-[var(--color-warning)] bg-[var(--color-warning-soft)]/70 p-3.5 text-xs">
        <div className="flex items-start gap-2 font-semibold text-[var(--color-warning)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{timeoutError}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {onRetry && (
            <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" />
              Thử lại
            </Button>
          )}
          {onSwitchManual && (
            <Button type="button" size="sm" variant="primary" onClick={onSwitchManual}>
              <Edit3 className="h-3.5 w-3.5" />
              Nhập thời gian thủ công
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (plan.dataSource === 'UNSUPPORTED' || plan.durationMinutes === null) {
    return (
      <div className="space-y-2.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]/70 p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-text-primary)]">
            <TransportIcon className="h-4 w-4 text-[var(--color-primary)]" />
            {getTransportLabel(plan.transportMode)}
          </span>
          <Badge tone="warning">Chưa hỗ trợ tự động</Badge>
        </div>
        <p className="text-[var(--color-text-secondary)]">
          API định tuyến chưa hỗ trợ tính tự động cho phương tiện này (không hiển thị số liệu giả).
          Vui lòng nhập thời gian di chuyển thủ công để hệ thống tính giờ xuất phát.
        </p>
        {onSwitchManual && (
          <Button type="button" size="sm" variant="secondary" onClick={onSwitchManual}>
            <Edit3 className="h-3.5 w-3.5" />
            Nhập thời gian thủ công
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-[var(--color-primary)]/30 bg-[var(--color-primary-soft)]/45 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-primary)] text-white">
            <TransportIcon className="h-4 w-4" />
          </span>
          <div>
            <div className="text-xs font-semibold text-[var(--color-text-primary)]">
              Đề xuất thời gian di chuyển
              {eventTitle ? ` · ${eventTitle}` : ''}
            </div>
            <div className="text-[11px] text-[var(--color-text-secondary)]">
              {getTransportLabel(plan.transportMode)}
              {plan.distanceKm !== null ? ` · ~${plan.distanceKm} km` : ''}
            </div>
          </div>
        </div>
        <Badge tone={plan.dataSource === 'MANUAL' ? 'info' : 'primary'}>
          {getDataSourceLabel(plan.dataSource)}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--color-bg-surface)] px-2.5 py-2 text-xs">
        <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
        <span className="font-medium">{plan.originLabel || 'Điểm xuất phát'}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
        <span className="font-medium">{plan.destinationLabel || 'Điểm đến'}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg bg-[var(--color-bg-surface)] p-2.5">
          <div className="text-xs text-[var(--color-text-muted)]">Giờ nên xuất phát</div>
          <div className="mt-0.5 flex items-center gap-1 text-sm font-bold text-[var(--color-primary)] tabular-nums">
            <Clock className="h-3.5 w-3.5" />
            {fmtTime(plan.departureTimeUtc)}
          </div>
        </div>
        <div className="rounded-lg bg-[var(--color-bg-surface)] p-2.5">
          <div className="text-xs text-[var(--color-text-muted)]">Di chuyển / Dự phòng</div>
          <div className="mt-0.5 text-xs font-semibold tabular-nums">
            {plan.durationMinutes}p + {plan.bufferMinutes}p
          </div>
        </div>
        <div className="rounded-lg bg-[var(--color-bg-surface)] p-2.5">
          <div className="text-xs text-[var(--color-text-muted)]">Dự kiến đến nơi</div>
          <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--color-success)] tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5" />
            {fmtTime(plan.arrivalTimeUtc)}
          </div>
        </div>
        <div className="rounded-lg bg-[var(--color-bg-surface)] p-2.5">
          <div className="text-xs text-[var(--color-text-muted)]">Nhắc chuẩn bị</div>
          <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--color-ai-accent)] tabular-nums">
            <Bell className="h-3.5 w-3.5" />
            {plan.prepReminderTimeUtc ? fmtTime(plan.prepReminderTimeUtc) : 'Tắt'}
          </div>
        </div>
      </div>

      {eventStartIso && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
          {plan.prepReminderTimeUtc && (
            <>
              <span className="rounded bg-[var(--color-ai-soft)] px-1.5 py-0.5 font-medium text-[var(--color-ai-accent)] tabular-nums">
                {fmtTime(plan.prepReminderTimeUtc)} Nhắc chuẩn bị
              </span>
              <span>→</span>
            </>
          )}
          <span className="rounded bg-[var(--color-bg-surface)] px-1.5 py-0.5 font-medium tabular-nums">
            {fmtTime(plan.departureTimeUtc)}–{fmtTime(plan.arrivalTimeUtc)} Di chuyển
          </span>
          {plan.bufferMinutes > 0 && (
            <>
              <span>→</span>
              <span className="rounded bg-[var(--color-bg-surface)] px-1.5 py-0.5 tabular-nums">
                {plan.bufferMinutes}p dự phòng
              </span>
            </>
          )}
          <span>→</span>
          <span className="rounded bg-[var(--color-primary)] px-1.5 py-0.5 font-medium text-white tabular-nums">
            {fmtTime(eventStartIso)} Bắt đầu
          </span>
        </div>
      )}
    </div>
  );
}
