import { ChevronRight, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Input, Select, type SelectOption } from '@/components/ui/FormControls';

export function SearchInput({
  value,
  onChange,
  id,
  placeholder = 'Tìm kiếm...',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
      <Input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={id ? undefined : placeholder}
        className="h-10 pl-9"
      />
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3">
      {children}
    </div>
  );
}

export function SortSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
}) {
  return (
    <Select
      aria-label="Sắp xếp theo"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={options}
      className="min-w-[160px]"
    />
  );
}

export interface TabItem {
  id?: string;
  key?: string;
  label: string;
  badge?: number;
}

export function Tabs({
  items,
  activeId,
  activeKey,
  onChange,
}: {
  items: TabItem[];
  activeId?: string;
  activeKey?: string;
  onChange: (id: string) => void;
}) {
  const current = activeId ?? activeKey ?? '';
  return (
    <div
      role="tablist"
      className="flex flex-wrap gap-x-1.5 border-b border-[var(--color-divider)] pb-px"
    >
      {items.map((tab) => {
        const tabId = tab.id ?? tab.key ?? tab.label;
        const active = tabId === current;
        return (
          <button
            key={tabId}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tabId)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition ${
              active
                ? 'border-[var(--color-primary)] text-[var(--color-primary)]'
                : 'border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {tab.label}
            {typeof tab.badge === 'number' && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  active
                    ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                    : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav
      aria-label="Đường dẫn"
      className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-text-secondary)]"
    >
      {items.map((item, index) => (
        <span key={item.label} className="inline-flex min-w-0 items-center gap-1.5">
          {index > 0 && (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
          )}
          {item.to ? (
            <Link to={item.to} className="hover:text-[var(--color-primary)] hover:underline">
              {item.label}
            </Link>
          ) : (
            <span className="min-w-0 wrap-anywhere font-medium text-[var(--color-text-primary)]">
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
