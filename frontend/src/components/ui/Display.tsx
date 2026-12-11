import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';

const cardPadding = {
  none: 'p-0',
  sm: 'p-3.5',
  md: 'p-4 sm:p-5',
  lg: 'p-6',
};

export function Card({
  title,
  action,
  interactive = false,
  padding = 'md',
  className = '',
  children,
}: {
  title?: string;
  action?: ReactNode;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-xs)] ${cardPadding[padding]} ${
        interactive ? 'gs-card-interactive' : ''
      } ${className}`}
    >
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export type BadgeTone = 'neutral' | 'primary' | 'ai' | 'success' | 'warning' | 'danger' | 'info';

const badgeStyles: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] ring-1 ring-inset ring-[var(--color-border)]',
  primary: 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] ring-1 ring-inset ring-[var(--color-primary)]/15',
  ai: 'bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)] ring-1 ring-inset ring-[var(--color-ai-accent)]/15',
  success: 'bg-[var(--color-success-soft)] text-[var(--color-success)] ring-1 ring-inset ring-[var(--color-success)]/20',
  warning: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)] ring-1 ring-inset ring-[var(--color-warning)]/20',
  danger: 'bg-[var(--color-danger-soft)] text-[var(--color-danger)] ring-1 ring-inset ring-[var(--color-danger)]/20',
  info: 'bg-[var(--color-info-soft)] text-[var(--color-info)] ring-1 ring-inset ring-[var(--color-info)]/20',
};

const dotColors: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--color-text-muted)]',
  primary: 'bg-[var(--color-primary)]',
  ai: 'bg-[var(--color-ai-accent)]',
  success: 'bg-[var(--color-success)]',
  warning: 'bg-[var(--color-warning)]',
  danger: 'bg-[var(--color-danger)]',
  info: 'bg-[var(--color-info)]',
};

export function Badge({
  tone,
  variant,
  dot = false,
  className = '',
  children,
}: {
  tone?: BadgeTone;
  variant?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const resolved = tone ?? variant ?? 'neutral';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${badgeStyles[resolved]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotColors[resolved]}`} />}
      {children}
    </span>
  );
}

const AVATAR_PALETTES = [
  'bg-indigo-100 text-indigo-700 ring-indigo-500/20 dark:bg-indigo-950/70 dark:text-indigo-200',
  'bg-violet-100 text-violet-700 ring-violet-500/20 dark:bg-violet-950/70 dark:text-violet-200',
  'bg-emerald-100 text-emerald-700 ring-emerald-500/20 dark:bg-emerald-950/70 dark:text-emerald-200',
  'bg-sky-100 text-sky-700 ring-sky-500/20 dark:bg-sky-950/70 dark:text-sky-200',
  'bg-amber-100 text-amber-800 ring-amber-500/20 dark:bg-amber-950/70 dark:text-amber-200',
  'bg-rose-100 text-rose-700 ring-rose-500/20 dark:bg-rose-950/70 dark:text-rose-200',
];

function getAvatarPalette(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

export function Avatar({
  name,
  src,
  size = 'md',
  className = '',
}: {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-7 w-7 text-xs'
        : size === 'lg'
          ? 'h-12 w-12 text-base'
          : 'h-9 w-9 text-sm';

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`inline-block shrink-0 rounded-full object-cover ring-2 ring-[var(--color-bg-surface)] ${sizeClass} ${className}`}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-1 ${getAvatarPalette(
        name || 'GS',
      )} ${sizeClass} ${className}`}
    >
      {initials || '?'}
    </span>
  );
}

export function AvatarGroup({
  members,
  max = 4,
  size = 'sm',
}: {
  members: Array<{ name: string; src?: string }>;
  max?: number;
  size?: 'xs' | 'sm' | 'md';
}) {
  const visible = members.slice(0, max);
  const overflow = Math.max(0, members.length - max);
  const sizeClass =
    size === 'xs' ? 'h-6 w-6 text-[10px]' : size === 'sm' ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs';

  return (
    <div className="flex items-center -space-x-2">
      {visible.map((m, idx) => (
        <Avatar
          key={`${m.name}-${idx}`}
          name={m.name}
          src={m.src}
          size={size}
          className="ring-2 ring-[var(--color-bg-surface)]"
        />
      ))}
      {overflow > 0 && (
        <span
          className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--color-bg-elevated)] font-semibold text-[var(--color-text-secondary)] ring-2 ring-[var(--color-bg-surface)] ${sizeClass}`}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
}

export function Alert({
  tone,
  variant,
  title,
  children,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  variant?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  children: ReactNode;
}) {
  const resolved = tone ?? variant ?? 'info';
  const icons = {
    info: <Info className="mt-0.5 h-4 w-4 shrink-0" />,
    success: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />,
    warning: <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />,
    danger: <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />,
  };

  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 rounded-xl border border-current/15 p-3.5 text-sm ${badgeStyles[resolved]}`}
    >
      {icons[resolved]}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-8 w-8' : 'h-6 w-6';
  return (
    <Loader2
      role="status"
      aria-label="Đang tải"
      className={`animate-spin text-[var(--color-primary)] ${cls}`}
    />
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[var(--color-bg-elevated)] ${className}`} />;
}
