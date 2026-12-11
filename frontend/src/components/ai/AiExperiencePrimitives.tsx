import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SyncyMascot } from '@/components/ai/SyncyMascot';
import { Badge, Button, Card, Modal, Skeleton } from '@/components/ui';

export type AiFeaturePhase = 'MVP_ACTIVE' | 'RULE_BASED' | 'COMING_SOON';

const PHASE_META: Record<
  AiFeaturePhase,
  { label: string; tone: 'ai' | 'info' | 'neutral' }
> = {
  MVP_ACTIVE: { label: 'AI đã hoạt động', tone: 'ai' },
  RULE_BASED: { label: 'Tính toán thông minh', tone: 'info' },
  COMING_SOON: { label: 'Coming Soon', tone: 'neutral' },
};

/**
 * Nhãn phân biệt minh bạch giữa tính năng AI đã triển khai trong MVP,
 * thuật toán tính toán nghiệp vụ và tính năng sắp ra mắt.
 */
export function AiStatusBadge({ phase = 'MVP_ACTIVE' }: { phase?: AiFeaturePhase }) {
  const meta = PHASE_META[phase];
  return (
    <Badge tone={meta.tone}>
      {phase === 'RULE_BASED' ? (
        <SlidersHorizontal className="h-3 w-3" />
      ) : (
        <Sparkles className="h-3 w-3" />
      )}
      {meta.label}
    </Badge>
  );
}

export function AiInsightCard({
  title,
  summary,
  bullets,
  phase = 'MVP_ACTIVE',
  withMascot = false,
  actions,
  className = '',
}: {
  title: string;
  summary: string;
  bullets?: string[];
  phase?: AiFeaturePhase;
  withMascot?: boolean;
  actions?: ReactNode;
  className?: string;
}) {
  const isRuleBased = phase === 'RULE_BASED';
  return (
    <Card
      className={`space-y-3 bg-[var(--color-bg-surface)] ${
        isRuleBased ? 'border-[var(--color-border)]' : 'border-[var(--color-ai-accent)]/25'
      } ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {withMascot ? (
            <SyncyMascot size="xs" mood="happy" />
          ) : (
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isRuleBased
                  ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                  : 'bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]'
              }`}
            >
              {isRuleBased ? (
                <SlidersHorizontal className="h-4 w-4" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
            </span>
          )}
          <div>
            <h2 className="text-sm font-bold tracking-tight text-[var(--color-text-primary)]">
              {title}
            </h2>
          </div>
        </div>
        <AiStatusBadge phase={phase} />
      </div>

      <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">{summary}</p>

      {bullets && bullets.length > 0 && (
        <ul className="space-y-1.5 text-xs text-[var(--color-text-secondary)]">
          {bullets.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                  isRuleBased ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-ai-accent)]'
                }`}
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}

      {actions && <div className="flex flex-wrap items-center gap-2 pt-0.5">{actions}</div>}
    </Card>
  );
}

export function AiSuggestionCard({
  title,
  reason,
  impactBadge,
  actionLabel = 'Áp dụng đề xuất',
  onApply,
  loading = false,
}: {
  title: string;
  reason: string;
  impactBadge?: string;
  actionLabel?: string;
  onApply?: () => void;
  loading?: boolean;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--color-ai-accent)]/25 bg-[var(--color-bg-surface)] p-3.5 shadow-[var(--shadow-xs)] sm:flex-row sm:items-center">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--color-ai-accent)]" />
          <span className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</span>
          {impactBadge && <Badge tone="ai">{impactBadge}</Badge>}
        </div>
        <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">{reason}</p>
      </div>
      {onApply && (
        <Button size="sm" variant="ai" loading={loading} onClick={onApply} className="shrink-0">
          {actionLabel}
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}

export function AiRecommendationBanner({
  title,
  subtitle,
  phase = 'MVP_ACTIVE',
  children,
}: {
  title: string;
  subtitle?: string;
  phase?: AiFeaturePhase;
  children?: ReactNode;
}) {
  return (
    <Card className="space-y-3 border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-soft)]/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <SyncyMascot size="xs" mood="happy" />
          <div>
            <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{title}</h2>
            {subtitle && (
              <p className="text-xs text-[var(--color-text-secondary)]">{subtitle}</p>
            )}
          </div>
        </div>
        <AiStatusBadge phase={phase} />
      </div>
      {children}
    </Card>
  );
}

export type AiStateKind =
  | 'loading'
  | 'empty'
  | 'error'
  | 'timeout'
  | 'quota_exceeded'
  | 'unavailable'
  | 'coming_soon';

export function AiStatePanel({
  state,
  title,
  description,
  onRetry,
  action,
}: {
  state: AiStateKind;
  title?: string;
  description?: string;
  onRetry?: () => void;
  action?: ReactNode;
}) {
  if (state === 'loading') {
    return (
      <div
        role="status"
        className="space-y-3 rounded-2xl border border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-soft)]/35 p-4"
      >
        <div className="flex items-center gap-3">
          <SyncyMascot size="sm" mood="thinking" />
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ai-accent)]">
              <Sparkles className="h-4 w-4 animate-pulse" />
              <span>{title || 'Syncy AI đang phân tích dữ liệu...'}</span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {description ||
                'Đang tổng hợp địa điểm phù hợp, kiểm tra khoảng cách di chuyển và cân đối ngân sách.'}
            </p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  const stateMeta: Record<
    Exclude<AiStateKind, 'loading'>,
    { icon: typeof Sparkles; defaultTitle: string; defaultDesc: string; toneClass: string }
  > = {
    empty: {
      icon: Sparkles,
      defaultTitle: 'Chưa đủ dữ liệu để gợi ý',
      defaultDesc: 'Hãy thêm sự kiện hoặc sở thích để Syncy AI đưa ra đề xuất chính xác hơn.',
      toneClass: 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-primary)]',
    },
    error: {
      icon: AlertTriangle,
      defaultTitle: 'Không thể tạo đề xuất AI lúc này',
      defaultDesc: 'Đã có lỗi kết nối tạm thời với dịch vụ AI. Bạn có thể thử lại hoặc nhập thủ công.',
      toneClass: 'border-[var(--color-danger)]/35 bg-[var(--color-danger-soft)]/45 text-[var(--color-danger)]',
    },
    timeout: {
      icon: Clock,
      defaultTitle: 'Yêu cầu AI phản hồi quá thời gian',
      defaultDesc: 'Hệ thống AI xử lý lâu hơn dự kiến. Vui lòng thử lại sau vài giây.',
      toneClass: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)]/50 text-[var(--color-warning)]',
    },
    quota_exceeded: {
      icon: ShieldAlert,
      defaultTitle: 'Đã chạm hạn mức AI hôm nay',
      defaultDesc: 'Lượt gọi AI miễn phí trong ngày đã hết. Hệ thống chuyển sang chế độ gợi ý cơ bản.',
      toneClass: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)]/50 text-[var(--color-warning)]',
    },
    unavailable: {
      icon: WifiOff,
      defaultTitle: 'Dữ liệu AI tạm thời không khả dụng',
      defaultDesc: 'Không có dữ liệu hợp lệ từ dịch vụ nguồn. Vui lòng kiểm tra lại kết nối.',
      toneClass: 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]/60 text-[var(--color-text-secondary)]',
    },
    coming_soon: {
      icon: Sparkles,
      defaultTitle: 'Tính năng đang được phát triển (Coming Soon)',
      defaultDesc: 'Trải nghiệm này đang hoàn thiện cho giai đoạn tiếp theo sau MVP.',
      toneClass: 'border-[var(--color-ai-accent)]/30 bg-[var(--color-ai-soft)]/40 text-[var(--color-ai-accent)]',
    },
  };

  const meta = stateMeta[state];
  const Icon = meta.icon;

  return (
    <div
      role={state === 'error' || state === 'timeout' ? 'alert' : 'status'}
      className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center ${meta.toneClass}`}
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-[var(--color-text-primary)]">
            {title || meta.defaultTitle}
          </div>
          <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
            {description || meta.defaultDesc}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap gap-2">
        {onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </Button>
        )}
        {action}
      </div>
    </div>
  );
}

export interface ReplanScenario {
  triggerLabel: string;
  reason: string;
  currentPlanSummary: string[];
  proposedPlanSummary: string[];
  impactSummary: string;
}

/**
 * Hộp thoại AI Smart Replanning so sánh song song phương án hiện tại và phương án thay thế,
 * bắt buộc người dùng xác nhận trước khi thay đổi lịch trình.
 */
export function SmartReplanningModal({
  open,
  onClose,
  scenario,
  loading = false,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  scenario: ReplanScenario | null;
  loading?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Syncy AI · Đề xuất điều chỉnh kế hoạch"
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Giữ nguyên hiện tại
          </Button>
          <Button type="button" variant="ai" loading={loading} onClick={onConfirm}>
            <CheckCircle2 className="h-4 w-4" />
            Xác nhận áp dụng
          </Button>
        </>
      }
    >
      {scenario && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-soft)]/40 p-3.5">
            <SyncyMascot size="sm" mood="thinking" />
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="ai">{scenario.triggerLabel}</Badge>
                <span className="font-semibold text-[var(--color-text-primary)]">
                  Cần xác nhận từ bạn trước khi lưu
                </span>
              </div>
              <p className="leading-relaxed text-[var(--color-text-secondary)]">
                {scenario.reason}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/50 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                Phương án hiện tại
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--color-text-secondary)]">
                {scenario.currentPlanSummary.map((line) => (
                  <li key={line} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-text-muted)]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 rounded-2xl border border-[var(--color-ai-accent)]/40 bg-[var(--color-ai-soft)]/35 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--color-ai-accent)]">
                <Sparkles className="h-3.5 w-3.5" />
                Phương án AI đề xuất thay thế
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--color-text-primary)]">
                {scenario.proposedPlanSummary.map((line) => (
                  <li key={line} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-success)]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)]">
            <strong className="text-[var(--color-text-primary)]">Tác động dự kiến:</strong>{' '}
            {scenario.impactSummary}
          </div>
        </div>
      )}
    </Modal>
  );
}
